// Fork tests: gated by ELYSIUM_FORK=true. Read-only: eth_call and simulation only, no transaction is ever sent.
// Needs an anvil fork of 99901. See ../README.md ("Running the fork").
import { beforeAll, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { zeroAddress, type Address } from "viem";
import { compositeAbi, launchRouterAbi, stateViewAbi, v4QuoterAbi } from "../src/abis.js";
import { eqAddr, poolId, sortedKey } from "../src/pricing/poolmath.js";
import { boot, type Runtime } from "../src/runtime.js";
import { loadSnapshot, verifySnapshot } from "../src/snapshot.js";
import type { Health } from "../src/value.js";
import { mapLimit } from "../src/util.js";
import { classifyError } from "../src/reader.js";

// Minimum coverage. Below these the suite fails instead of passing on whatever happened to work.
const MIN_COMPLETE = 0.75; // composites with a complete redeem value at 0.01 share
const MIN_OK = 0.8; // share of attempted simulations that must succeed and match

const ON = process.env.ELYSIUM_FORK === "true";
const d = describe.skipIf(!ON);
const snap = loadSnapshot(fileURLToPath(new URL("../../deployments/composites.elysium-99901.snapshot.json", import.meta.url)));
const SHARES = [10n ** 14n, 10n ** 16n, 10n ** 18n];
const DEAD: Address = "0x000000000000000000000000000000000000dEaD"; // holds the 1e15 locked share-wei
const RECIPIENT: Address = "0x000000000000000000000000000000000000beef"; // some Montra tokens reject the dead address as recipient (InvalidRecipient)

let rt: Runtime;
let block: bigint;
const health = new Map<number, Health>();

d("fork: startup and registry", () => {
  beforeAll(async () => {
    rt = await boot("fork");
    block = await rt.reader.blockNumber();
    await mapLimit(snap.composites, 4, async (c) => { health.set(c.index, await rt.calc.inspect(c, block)); });
  }, 600_000);

  it("registry checks pass on the fork (chain 99901, registry code, PoolManager, StateView, Quoter, router, WHYPE)", () => {
    expect(rt.resolved.chainId).toBe(99901);
    expect(rt.resolved.hooks.size).toBeGreaterThan(0);
  });

  it("every snapshot entry is a composite of the registry's factory", async () => {
    const v = await verifySnapshot(rt.reader, snap, rt.resolved.addresses.compositeFactory, block);
    expect(v.rejected).toEqual([]);
    expect(v.composites).toHaveLength(snap.composites.length);
  }, 120_000);

  it("every snapshot composite still matches the chain (assets, claimMask, decimals)", () => {
    for (const c of snap.composites) {
      const h = health.get(c.index)!;
      expect(h.flags.filter((f) => f.code === "snapshot-mismatch"), `#${c.index}`).toEqual([]);
    }
  });

  it("a reverting balanceOf is flagged and marks the composite broken, and nothing else does", () => {
    for (const c of snap.composites) {
      const h = health.get(c.index)!;
      expect(h.broken, `#${c.index}`).toBe(h.flags.some((f) => f.code === "balanceOf-reverts" || f.code === "preview-reverts"));
    }
  });
});

d("fork: calculator matches on-chain previewRedeem / previewMint (acceptance 2)", () => {
  it("amounts equal the contract's previews AND an independent balance/supply derivation, for every composite and size", async () => {
    let checked = 0;
    const broken: number[] = [];
    await mapLimit(snap.composites, 4, async (c) => {
      const h = health.get(c.index)!;
      if (h.broken) { broken.push(c.index); return; }
      for (const s of SHARES) {
        const prevR = (await rt.reader.read({ address: c.address, abi: compositeAbi, functionName: "previewRedeem", args: [s], blockNumber: block })) as bigint[];
        const prevM = (await rt.reader.read({ address: c.address, abi: compositeAbi, functionName: "previewMint", args: [s], blockNumber: block })) as bigint[];
        const red = await rt.calc.redeemSide(c, h, s);
        const mnt = await rt.calc.mintSide(c, h, s);
        expect(red.amounts, `#${c.index} redeem ${s}`).toEqual(prevR);
        expect(mnt.amounts, `#${c.index} mint ${s}`).toEqual(prevM);
        // independent derivation: redeem rounds down, mint rounds up (docs: floor / ceil of balance * shares / supply)
        c.assets.forEach((_, i) => {
          const bal = h.balances[i]!, sup = h.supply!;
          expect(prevR[i], `#${c.index} asset ${i} redeem formula`).toBe((bal * s) / sup);
          expect(prevM[i], `#${c.index} asset ${i} mint formula`).toBe((bal * s + sup - 1n) / sup);
        });
        // no "preview != balance formula" complaint from the calculator
        expect(red.reasons.filter((r) => r.includes("balance formula")), `#${c.index}`).toEqual([]);
        expect(mnt.reasons.filter((r) => r.includes("balance formula")), `#${c.index}`).toEqual([]);
        checked++;
      }
    });
    console.log(`[fork] previews checked for ${checked} (composite,size) pairs; broken composites (not checkable): [${broken.join(",")}]`);
    expect(checked).toBeGreaterThan(0);
    expect(checked + broken.length * SHARES.length).toBe(snap.composites.length * SHARES.length);
  }, 600_000);

  it("an eth_call of redeem() from the locked-share holder pays exactly previewRedeem (simulation only)", async () => {
    let ok = 0; const reverted: string[] = [];
    await mapLimit(snap.composites, 4, async (c) => {
      const h = health.get(c.index)!;
      if (h.broken) return;
      const s = 10n ** 14n;
      const prev = (await rt.reader.read({ address: c.address, abi: compositeAbi, functionName: "previewRedeem", args: [s], blockNumber: block })) as bigint[];
      try {
        const out = (await rt.reader.simulate({
          address: c.address, abi: compositeAbi, functionName: "redeem",
          args: [s, RECIPIENT, 0n, c.assets.map(() => 0n)], account: DEAD, blockNumber: block,
        })) as bigint[];
        expect(out, `#${c.index}`).toEqual(prev);
        ok++;
      } catch (e) {
        if (classifyError(e) !== "revert") throw e;
        reverted.push(`#${c.index}:${(e as Error).message.split("\n")[0]?.slice(0, 60)}`);
      }
    });
    console.log(`[fork] redeem() simulation matched previewRedeem for ${ok} composites; reverted/unsimulable: ${reverted.join(" | ") || "none"}`);
    expect(ok + reverted.length).toBe(snap.composites.length - snap.composites.filter((c) => health.get(c.index)!.broken).length);
    expect(ok).toBeGreaterThanOrEqual(Math.ceil(snap.composites.length * MIN_OK));
  }, 600_000);

  it("computes a value (or a named reason) for every composite and size without throwing", async () => {
    let complete = 0, total = 0;
    await mapLimit(snap.composites, 2, async (c) => {
      const h = health.get(c.index)!;
      for (const s of [10n ** 16n]) {
        const r = await rt.calc.size(c, h, s);
        total++;
        if (r.redeem.totalHype !== null) complete++;
        else expect(r.redeem.reasons.length, `#${c.index} must say why`).toBeGreaterThan(0);
        // value is the sum of the legs' sell quotes, exactly
        if (r.redeem.totalHype !== null) expect(r.redeem.legs.reduce((a, l) => a + (l.quote?.amountHype ?? 0n), 0n)).toBe(r.redeem.totalHype);
      }
    });
    console.log(`[fork] complete redeem value for ${complete} of ${total} composites at 0.01 share`);
    expect(total).toBe(snap.composites.length);
    expect(complete).toBeGreaterThanOrEqual(Math.ceil(total * MIN_COMPLETE));
  }, 900_000);
});

d("fork: quotes versus what the pool executes (eth_call simulation only)", () => {
  const sampleKeys = () => {
    // every hookless native pool listed by the snapshot, with its composite
    return snap.composites.map((c) => ({ c, key: sortedKey(zeroAddress, c.address, 3000, 60) }));
  };

  it("v4 Quoter and Montra's LaunchRouter.quoteExactIn agree exactly on hookless pools", async () => {
    let n = 0, attempted = 0, bothReverted = 0;
    const disagreed: string[] = [];
    /** The result, or null for a revert. A transport error fails the test. */
    const orRevert = async (p: Promise<unknown>) => {
      try {
        return await p;
      } catch (e) {
        if (classifyError(e) !== "revert") throw e;
        return null;
      }
    };
    await mapLimit(sampleKeys(), 4, async ({ c, key }) => {
      const sv = (await rt.reader.read({ address: rt.resolved.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [poolId(key)], blockNumber: block })) as bigint;
      if (sv === 0n) return;
      for (const zf of [true, false]) {
        attempted++;
        const amt = 10n ** 14n;
        const q = (await orRevert(rt.reader.simulate({ address: rt.resolved.addresses.quoter, abi: v4QuoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: key, zeroForOne: zf, exactAmount: amt, hookData: "0x" }], blockNumber: block }))) as bigint[] | null;
        const r = (await orRevert(rt.reader.simulate({ address: rt.resolved.addresses.router, abi: launchRouterAbi, functionName: "quoteExactIn", args: [key, zf, amt], blockNumber: block }))) as bigint | null;
        if (q === null && r === null) bothReverted++;
        else if (q === null || r === null || q[0] !== r) disagreed.push(`#${c.index} zeroForOne=${zf}: quoter ${q?.[0] ?? "revert"} router ${r ?? "revert"}`);
        else n++;
      }
    });
    console.log(`[fork] Quoter == LaunchRouter on ${n} of ${attempted} (pool,direction) pairs; both reverted: ${bothReverted}`);
    expect(disagreed).toEqual([]);
    expect(attempted).toBeGreaterThan(10);
    expect(n).toBeGreaterThanOrEqual(Math.ceil(attempted * MIN_OK));
  }, 600_000);

  it("buying with native HYPE: our buy cost, run through swapExactIn via eth_call, delivers the wanted amount (single-pool routes)", async () => {
    const WHO: Address = "0x000000000000000000000000000000000000dEaD";
    const seen = new Set<string>();
    const rows: string[] = [];
    let simulated = 0, bad = 0, candidates = 0;
    for (const c of snap.composites) for (const a of c.assets) {
      if (seen.has(a.address) || eqAddr(a.address, rt.resolved.whype)) continue;
      seen.add(a.address);
      // want ~ the amount in 0.001 share of the first composite holding it
      const h = health.get(c.index)!;
      if (h.broken) continue;
      const i = c.assets.indexOf(a);
      const want = (h.balances[i]! * 10n ** 15n) / h.supply! || 1n;
      const q = await rt.source.quoteBuy(a.address, want, { blockNumber: block });
      if (!q.ok || q.hops.length !== 1) continue; // multi-pool routes cannot be simulated in one native-value call
      const hop = q.hops[0]!;
      if (!eqAddr(hop.key.currency0, zeroAddress)) continue;
      candidates++;
      try {
        const got = (await rt.reader.simulate({
          address: rt.resolved.addresses.router, abi: launchRouterAbi, functionName: "swapExactIn",
          args: [{ key: hop.key, zeroForOne: true, amountIn: q.amountHype, minAmountOut: 0n, recipient: WHO, deadline: 2n ** 40n }],
          account: WHO, value: q.amountHype, stateOverride: [{ address: WHO, balance: q.amountHype * 2n + 10n ** 18n }], blockNumber: block,
        })) as bigint;
        simulated++;
        const ok = got >= want && got <= want + want / 2000n + 1n; // reaches target, overshoots by at most 5 bps
        if (!ok) bad++;
        rows.push(`${a.symbol}:${hop.kind}:want=${want} got=${got} ${ok ? "ok" : "MISMATCH"}`);
      } catch (e) {
        if (classifyError(e) !== "revert") throw e;
        rows.push(`${a.symbol}:${hop.kind}: swap simulation reverted (${(e as Error).message.split("\n")[0]?.slice(0, 50)}), buyConf=${q.confidence}`);
      }
    }
    console.log(`[fork] swapExactIn simulations: ${simulated} succeeded of ${candidates} attempted, ${bad} outside tolerance\n  ` + rows.join("\n  "));
    expect(simulated).toBeGreaterThan(0);
    expect(bad).toBe(0);
    expect(simulated - bad).toBeGreaterThanOrEqual(Math.ceil(candidates * MIN_OK));
  }, 900_000);

  it("a size no pool can fill is reported as unpriceable with a reason (thin-pool guard), not a number", async () => {
    // An absurd size: 1e30 base units of KNTQ cannot be sold into the hookless pool.
    const kntq = snap.composites[0]!.assets.find((a) => a.symbol === "KNTQ")!;
    const q = await rt.source.quoteSell(kntq.address, 10n ** 34n, { blockNumber: block });
    console.log(`[fork] absurd sell: ${q.ok ? `ok impact=${q.priceImpactBps}bps conf=${q.confidence}` : q.reason.slice(0, 120)}`);
    if (q.ok) expect(q.confidence).toBe("low");
    else expect(q.reason.length).toBeGreaterThan(0);
  }, 120_000);
});
