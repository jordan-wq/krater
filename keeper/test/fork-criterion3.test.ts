// Acceptance criterion 3 and mint() on forks.
//  - Read-only part (ELYSIUM_FORK=true): eth_call / eth_createAccessList against the shared fork.
//  - Mutating part (also ELYSIUM_FORK_MUT_URL): anvil_setCode on a PRIVATE, disposable local anvil. Never point it at a
//    fork somebody else is using. Loopback only. Each test is wrapped in evm_snapshot / evm_revert.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { createPublicClient, encodeErrorResult, encodeFunctionData, http, numberToHex, parseAbi, type Address, type Hex } from "viem";
import { compositeAbi, launchLensAbi } from "../src/abis.js";
import { elysiumMainnet, forkUrl } from "../src/chains.js";
import { poolId } from "../src/pricing/poolmath.js";
import { classifyError } from "../src/reader.js";
import { boot, type Runtime } from "../src/runtime.js";
import { loadSnapshot } from "../src/snapshot.js";
import type { CompositeInfo, Health } from "../src/value.js";
import { mapLimit } from "../src/util.js";

const ON = process.env.ELYSIUM_FORK === "true";
const MUT = process.env.ELYSIUM_FORK_MUT_URL?.trim();
const snap = loadSnapshot(fileURLToPath(new URL("../../deployments/composites.elysium-99901.snapshot.json", import.meta.url)));
const WHO: Address = "0x000000000000000000000000000000000000beef";
const MIN_OK = 0.8;

const abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function mint(uint256 shares, address to, uint256[] maxIn)",
]);

describe.skipIf(!ON)("fork: mint() by eth_call charges exactly previewMint", () => {
  it("succeeds with maxIn = previewMint and reverts with any one entry 1 lower", async () => {
    const url = forkUrl();
    const client = createPublicClient({ ccipRead: false, chain: elysiumMainnet(url), transport: http(url, { timeout: 60_000 }) });
    const rt = await boot("fork");
    const block = await rt.reader.blockNumber();
    const V = 2n ** 96n; // balance and allowance given to WHO inside the eth_call only
    const value = numberToHex(V, { size: 32 });

    /** Finds the storage slot behind a view by access list, then proves it by overriding it. */
    async function slotFor(token: Address, data: Hex): Promise<{ address: Address; slot: Hex } | null> {
      const res = (await client.request({ method: "eth_createAccessList", params: [{ from: WHO, to: token, data }, numberToHex(block)] } as never)) as {
        accessList: { address: Address; storageKeys: Hex[] }[];
      };
      for (const entry of res.accessList) {
        for (const slot of entry.storageKeys) {
          try {
            const out = await client.call({ to: token, data, blockNumber: block, stateOverride: [{ address: entry.address, stateDiff: [{ slot, value }] }] });
            if (out.data && BigInt(out.data) === V) return { address: entry.address, slot };
          } catch (e) {
            if (classifyError(e) !== "revert") throw e; // overriding a proxy slot can break the token: try the next
          }
        }
      }
      return null;
    }

    const shares = 10n ** 16n;
    const verified: number[] = [];
    const skipped: string[] = [];
    let eligible = 0;
    const wrong: string[] = [];
    for (const c of snap.composites) {
      const h = await rt.calc.inspect(c, block);
      if (h.broken || h.flags.some((f) => f.code === "unharvested-rewards")) continue; // mint harvests first
      eligible++;
      const amounts = (await rt.reader.read({ address: c.address, abi: compositeAbi, functionName: "previewMint", args: [shares], blockNumber: block })) as bigint[];
      const diffs = new Map<Address, { slot: Hex; value: Hex }[]>();
      let missing = "";
      for (const a of c.assets) {
        for (const data of [
          encodeFunctionData({ abi, functionName: "balanceOf", args: [WHO] }),
          encodeFunctionData({ abi, functionName: "allowance", args: [WHO, c.address] }),
        ]) {
          const found = await slotFor(a.address, data);
          if (!found) missing = a.symbol;
          else diffs.set(found.address, [...(diffs.get(found.address) ?? []), { slot: found.slot, value }]);
        }
      }
      if (missing) {
        skipped.push(`#${c.index}: no balance/allowance slot for ${missing}`);
        continue;
      }
      const stateOverride = [...diffs].map(([address, stateDiff]) => ({ address, stateDiff }));
      const mint = async (maxIn: bigint[]) => {
        try {
          await client.call({ account: WHO, to: c.address, data: encodeFunctionData({ abi, functionName: "mint", args: [shares, WHO, maxIn] }), blockNumber: block, stateOverride });
          return true;
        } catch (e) {
          if (classifyError(e) !== "revert") throw e;
          return false;
        }
      };
      if (!(await mint(amounts))) {
        skipped.push(`#${c.index}: mint with maxIn=previewMint reverted`);
        continue;
      }
      for (let i = 0; i < amounts.length; i++) {
        if (amounts[i]! > 0n && (await mint(amounts.map((x, j) => (j === i ? x - 1n : x))))) wrong.push(`#${c.index} asset ${i}: charged less than previewMint`);
      }
      verified.push(c.index);
    }
    console.log(`[fork] mint() verified against previewMint for ${verified.length} of ${eligible} eligible composites; not verified: ${skipped.join(" | ") || "none"}`);
    expect(wrong).toEqual([]);
    expect(eligible).toBeGreaterThan(0);
    expect(verified.length).toBeGreaterThanOrEqual(Math.ceil(eligible * MIN_OK));
  }, 900_000);
});

describe.skipIf(!ON)("fork: rewards and anti-snipe as they are on chain", () => {
  let rt: Runtime;
  let block: bigint;
  const health = new Map<number, Health>();
  beforeAll(async () => {
    rt = await boot("fork");
    block = await rt.reader.blockNumber();
    await mapLimit(snap.composites, 4, async (c) => void health.set(c.index, await rt.calc.inspect(c, block)));
  }, 600_000);

  it("composites with unharvested rewards say so in the mint result and are not decision-grade", async () => {
    const claim = snap.composites.filter((c) => health.get(c.index)!.flags.some((f) => f.code === "unharvested-rewards"));
    console.log(`[fork] unharvested rewards on composites: ${claim.map((c) => "#" + c.index).join(",")}`);
    expect(claim.length).toBeGreaterThan(0);
    for (const c of claim) {
      const m = await rt.calc.mintSide(c, health.get(c.index)!, 10n ** 16n);
      expect(m.reasons.join(), `#${c.index}`).toMatch(/unharvested-rewards/);
      expect(m.decisionGrade, `#${c.index}`).toBe(false);
    }
  }, 600_000);

  it("real launch pools: an active anti-snipe window (if any exists) forces low confidence on buys", async () => {
    const assets = new Map(snap.composites.flatMap((c) => c.assets).map((a) => [a.address, a.symbol]));
    let pools = 0, active = 0;
    for (const [asset, sym] of assets) {
      const q = await rt.source.quoteBuy(asset, 10n ** 12n, { blockNumber: block });
      if (!q.ok) continue;
      for (const hop of q.hops) {
        if (hop.kind !== "montra-hook") continue;
        pools++;
        const s = (await rt.reader.read({ address: rt.resolved.addresses.lens, abi: launchLensAbi, functionName: "buyFeeSchedule", args: [hop.key.hooks, poolId(hop.key)], blockNumber: block })) as readonly number[];
        if (s[4]! <= s[1]!) continue;
        active++;
        expect(q.confidence, sym).toBe("low");
        expect(q.notes.join(), sym).toMatch(/anti-snipe/);
      }
    }
    console.log(`[fork] launch pools checked: ${pools}; with an active anti-snipe window: ${active}${active === 0 ? " (the active case is covered only by the stubbed-lens test)" : ""}`);
    expect(pools).toBeGreaterThan(0);
  }, 600_000);
});

// ---- mutating tests on the private anvil ----

/** Runtime code: balanceOf returns `balance`, every other call (including transfer) reverts. */
const frozenToken = (balance: bigint): Hex => `0x60003560e01c6370a082311460145760006000fd5b7f${numberToHex(balance, { size: 32 }).slice(2)}60005260206000f3`;
/** balanceOf returns `balance`; every other call reverts with `data` (appended to the code and copied out). */
const hostileToken = (balance: bigint, data: Hex): Hex => {
  const n = (data.length - 2) / 2;
  const h2 = (x: number) => x.toString(16).padStart(4, "0");
  const head = `60003560e01c6370a082311460${"XX"}57`;
  const fail = `61${h2(n)}61OFFS60003961${h2(n)}6000fd`;
  const ok = `5b7f${numberToHex(balance, { size: 32 }).slice(2)}60005260206000f3`;
  const len = (s: string) => s.length / 2;
  const dest = len(head) + len(fail);
  const offset = dest + len(ok);
  return `0x${head.replace("XX", dest.toString(16).padStart(2, "0"))}${fail.replace("OFFS", h2(offset))}${ok}${data.slice(2)}`;
};
const ALWAYS_REVERT: Hex = "0x60006000fd";
/** Any call returns uint256[]{5}: makes earnedMany report rewards. */
const LENS_EARNED: Hex = "0x60206000526001602052600560405260606000f3";
/** Any call returns (990000, 10000, 0, 0, 500000): buyFeeSchedule with the anti-snipe fee above its floor. */
const LENS_SNIPE: Hex = "0x620f1b30600052612710602052600060405260006060526207a12060805260a06000f3";

describe.skipIf(!ON || !MUT)("private fork: broken and hostile states (anvil_setCode)", () => {
  let rt: Runtime;
  let snapshotId: string;
  const rpc = async (method: string, params: unknown[] = []) => {
    const res = await fetch(MUT!, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const j = (await res.json()) as { result?: unknown; error?: { message: string } };
    if (j.error) throw new Error(`${method}: ${j.error.message}`);
    return j.result;
  };
  const setCode = async (a: Address, code: Hex) => {
    await rpc("anvil_setCode", [a, code]);
    await rpc("anvil_mine");
    return rt.reader.blockNumber();
  };

  // composite #1 (BEDROCK) holds real money and several assets
  const info = snap.composites.find((c) => c.index === 1) as CompositeInfo;

  beforeAll(async () => {
    const host = new URL(MUT!).hostname;
    if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) throw new Error("ELYSIUM_FORK_MUT_URL must be a loopback anvil");
    if (MUT === forkUrl()) throw new Error("ELYSIUM_FORK_MUT_URL must not be the shared fork");
    rt = await boot("fork", { ELYSIUM_FORK_URL: MUT! });
  }, 600_000);
  beforeEach(async () => void (snapshotId = (await rpc("evm_snapshot")) as string));
  afterEach(async () => void (await rpc("evm_revert", [snapshotId])));

  it("baseline: the composite is healthy before any change", async () => {
    const h = await rt.calc.inspect(info, await rt.reader.blockNumber());
    expect(h.broken).toBe(false);
    expect(h.frozen).toEqual([]);
  }, 600_000);

  it("frozen asset: flagged, left out with an explicit forfeit, no total", async () => {
    const asset = info.assets[0]!;
    const block = await setCode(asset.address, frozenToken(10n ** 20n));
    const h = await rt.calc.inspect(info, block);
    expect(h.frozen).toEqual([0]);
    expect(h.flags.some((f) => f.code === "frozen-suspect" && f.asset === asset.address)).toBe(true);
    const red = await rt.calc.redeemSide(info, h, 10n ** 16n);
    expect(red.legs[0]!.status).toBe("skipped-frozen");
    expect(red.totalHype).toBeNull();
    expect(red.forfeited.map((f) => f.asset)).toEqual([asset.address]);
    expect(red.forfeited[0]!.amount).toBeGreaterThan(0n);
    const mnt = await rt.calc.mintSide(info, h, 10n ** 16n);
    expect(mnt.decisionGrade).toBe(false);
  }, 600_000);

  it("reverting balanceOf: composite broken, previews revert, nothing valued", async () => {
    const asset = info.assets[0]!;
    const block = await setCode(asset.address, ALWAYS_REVERT);
    const h = await rt.calc.inspect(info, block);
    expect(h.broken).toBe(true);
    expect(h.flags.some((f) => f.code === "balanceOf-reverts" && f.asset === asset.address)).toBe(true);
    await expect(rt.reader.read({ address: info.address, abi: compositeAbi, functionName: "previewRedeem", args: [10n ** 16n], blockNumber: block })).rejects.toThrow();
    expect((await rt.calc.redeemSide(info, h, 10n ** 16n)).totalHype).toBeNull();
    expect((await rt.calc.mintSide(info, h, 10n ** 16n)).totalHype).toBeNull();
  }, 600_000);

  it("stranded and unharvested rewards: split by the claim mask, and the code change trips the re-check", async () => {
    const block = await setCode(rt.resolved.addresses.lens, LENS_EARNED);
    const h = await rt.calc.inspect(info, block);
    const marked = info.assets.filter((_, i) => (info.claimMask >> BigInt(i)) & 1n).length;
    expect(h.flags.filter((f) => f.code === "unharvested-rewards")).toHaveLength(marked);
    expect(h.flags.filter((f) => f.code === "stranded-rewards")).toHaveLength(info.assets.length - marked);
    expect(info.assets.length - marked).toBeGreaterThan(0);
    const mnt = await rt.calc.mintSide(info, h, 10n ** 16n);
    expect(mnt.reasons.join()).toMatch(/stranded-rewards/);
    expect(mnt.decisionGrade).toBe(false);
    await expect(rt.recheck()).rejects.toThrow(/lens .* code hash/);
  }, 600_000);

  it("a WHYPE implementation swap behind the same proxy code trips the re-check", async () => {
    const IMPL_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
    await rpc("anvil_setStorageAt", [rt.resolved.whype, IMPL_SLOT, numberToHex(BigInt(rt.resolved.addresses.quoter), { size: 32 })]);
    await rpc("anvil_mine");
    await expect(rt.recheck()).rejects.toThrow(/whype .* implementation slot/);
  }, 600_000);

  it("a token that reverts OffchainLookup is a frozen suspect, not a working one", async () => {
    // balanceOf returns 1e20; every other call reverts with OffchainLookup(this, [url], "", 0, "")
    const asset = info.assets[0]!;
    const data = encodeErrorResult({
      abi: parseAbi(["error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData)"]),
      errorName: "OffchainLookup",
      args: [asset.address, ["http://127.0.0.1:1/{sender}/{data}"], "0x", "0x00000000", "0x"],
    });
    const block = await setCode(asset.address, hostileToken(10n ** 20n, data));
    const h = await rt.calc.inspect(info, block);
    expect(h.frozen).toEqual([0]);
    expect(h.broken).toBe(false);
  }, 600_000);

  it("anti-snipe on a real launch token (lens stubbed): buys low confidence, sells unaffected", async () => {
    // PORTED is priced through its Montra launch pool on this fork, so the buy goes through the hook
    const token = snap.composites.flatMap((c) => c.assets).find((a) => a.symbol === "PORTED")!;
    const block = await setCode(rt.resolved.addresses.lens, LENS_SNIPE);
    const buy = await rt.source.quoteBuy(token.address, 10n ** 15n, { blockNumber: block });
    expect(buy.ok).toBe(true);
    if (!buy.ok) return;
    expect(buy.hops.some((h) => h.kind === "montra-hook")).toBe(true);
    expect(buy.confidence).toBe("low");
    expect(buy.notes.join()).toMatch(/anti-snipe window active/);
    const sell = await rt.source.quoteSell(token.address, 10n ** 15n, { blockNumber: block });
    expect(sell.ok && sell.notes.join()).not.toMatch(/anti-snipe/);
  }, 600_000);
});
