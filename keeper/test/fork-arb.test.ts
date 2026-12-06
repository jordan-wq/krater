// Fork tests for ADR 0001 task 1.5. On a PRIVATE, DISPOSABLE anvil (ELYSIUM_FORK_MUT_URL) the tests manufacture a
// price gap, let the keeper find and simulate the route (state override, nothing deployed), then deploy the executor
// there from anvil's unlocked accounts and execute the same calldata. TEST CODE ONLY: src/ cannot send anything.
// The gaps are made by the test, so the profits say nothing about live opportunities.
import { fileURLToPath } from "node:url";
import { encodeDeployData, encodeFunctionData, parseAbi, parseEther, toHex, zeroAddress, type Address, type Hex } from "viem";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { engineFor } from "../src/arb/command.js";
import { parseArbConfig } from "../src/arb/config.js";
import { ArbEngine, type Result } from "../src/arb/engine.js";
import { encodeExecCall, loadArtifact, OverrideSimulator, type ExecCall } from "../src/arb/executor.js";
import { OnchainHopQuoter, type Direction } from "../src/arb/route.js";
import { launchRouterAbi } from "../src/abis.js";
import { sortedKey } from "../src/pricing/poolmath.js";
import { boot, type Runtime } from "../src/runtime.js";
import { loadSnapshot } from "../src/snapshot.js";
import type { CompositeInfo, ValueCalculator } from "../src/value.js";

const URL_MUT = process.env.ELYSIUM_FORK_MUT_URL?.trim();
const d = describe.skipIf(process.env.ELYSIUM_FORK !== "true" || !URL_MUT);
const snap = loadSnapshot(fileURLToPath(new URL("../../deployments/composites.elysium-99901.snapshot.json", import.meta.url)));
const BEDROCK = snap.composites.find((c) => c.symbol === "BEDROCK")!;
const WHALE: Address = "0x000000000000000000000000000000000000a11e";

const admin = parseAbi([
  "function setOperator(address)",
  "function setComposite(address,bool)",
  "function operator() view returns (address)",
]);
const balanceAbi = parseAbi(["function balanceOf(address) view returns (uint256)"]);

async function rpc<T>(method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(URL_MUT!, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await res.json()) as { result?: T; error?: { message: string } };
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result as T;
}

interface Receipt { status: Hex; gasUsed: Hex; contractAddress: Address | null; blockNumber: Hex }
/** Sends from an account anvil itself unlocks. No key exists in this code. */
async function send(tx: { from: Address; to?: Address; data?: Hex; value?: bigint }): Promise<Receipt> {
  const hash = await rpc<Hex>("eth_sendTransaction", [{ ...tx, value: toHex(tx.value ?? 0n), gas: toHex(15_000_000n) }]);
  for (let i = 0; i < 200; i++) {
    const r = await rpc<Receipt | null>("eth_getTransactionReceipt", [hash]);
    if (r) {
      if (r.status !== "0x1") throw new Error(`transaction reverted: ${hash}`);
      return r;
    }
    await new Promise((s) => setTimeout(s, 100));
  }
  throw new Error("no receipt");
}

let rt: Runtime;
let snapshotId: Hex;
const artifact = loadArtifact();
const log: Record<string, unknown>[] = [];

const config = () =>
  parseArbConfig({
    KEEPER_ALLOWLIST: BEDROCK.address,
    KEEPER_PER_TRADE_CAP_HYPE: "5",
    KEEPER_DAILY_CAP_HYPE: "20",
    KEEPER_MAX_GAS_PRICE_GWEI: "100",
  });

/** Buys `token` with native HYPE in its hookless pool, from a funded test account: this moves the pool price. */
async function push(token: Address, value: bigint, fee = 3000, spacing = 60): Promise<void> {
  const args = [{ key: sortedKey(zeroAddress, token, fee, spacing), zeroForOne: true, amountIn: value, minAmountOut: 0n, recipient: WHALE, deadline: 2n ** 40n }] as const;
  await send({ from: WHALE, to: rt.resolved.addresses.router, value, data: encodeFunctionData({ abi: launchRouterAbi, functionName: "swapExactIn", args }) });
}

/** Moves the redeem value above the share price by buying every asset that has a native hookless pool. */
async function raiseAssets(value: bigint): Promise<string[]> {
  const pushed: string[] = [];
  for (const a of BEDROCK.assets) {
    if (a.address.toLowerCase() === rt.resolved.whype.toLowerCase()) continue;
    const q = await rt.source.quoteSell(a.address, 10n ** 15n, { blockNumber: await rt.reader.blockNumber() });
    if (!q.ok || q.hops.length !== 1 || q.hops[0]!.key.hooks !== zeroAddress) continue;
    await push(a.address, value, q.hops[0]!.key.fee, q.hops[0]!.key.tickSpacing);
    pushed.push(a.symbol);
  }
  return pushed;
}

async function deploy(owner: Address, operator: Address, capital: bigint): Promise<Address> {
  const a = rt.resolved.addresses;
  const r = await send({
    from: owner,
    data: encodeDeployData({ abi: artifact.abi, bytecode: artifact.bytecode, args: [owner, owner, a.poolManager, a.compositeFactory, rt.resolved.registry, parseEther("5"), parseEther("20")] }),
  });
  const exec = r.contractAddress!;
  await send({ from: owner, to: exec, data: encodeFunctionData({ abi: admin, functionName: "setOperator", args: [operator] }) });
  await send({ from: owner, to: exec, data: encodeFunctionData({ abi: admin, functionName: "setComposite", args: [BEDROCK.address, true] }) });
  await send({ from: owner, to: exec, value: capital });
  return exec;
}

async function hypeValue(who: Address): Promise<bigint> {
  const native = BigInt(await rpc<Hex>("eth_getBalance", [who, "latest"]));
  const whype = (await rt.reader.read({ address: rt.resolved.whype, abi: balanceAbi, functionName: "balanceOf", args: [who] })) as bigint;
  return native + whype;
}

/** Execute the keeper's calldata on the private fork and compare with what it simulated. */
async function executeAndCompare(r: Result, label: string): Promise<void> {
  const [owner, operator] = await rpc<Address[]>("eth_accounts");
  const exec = await deploy(owner!, operator!, parseEther("5"));
  const call = r.call as ExecCall;
  // Blocks mined for the deployment move the clock past nothing that matters; the deadline is renewed.
  const head = await rt.reader.head();
  const fresh = { ...call, params: { ...call.params, deadline: head.timestamp + 3600n } } as ExecCall;
  const before = await hypeValue(exec);
  const receipt = await send({ from: operator!, to: exec, data: encodeExecCall(artifact.abi, fresh) });
  const delta = (await hypeValue(exec)) - before;
  console.log(`[fork-arb] ${label}: shares ${r.shares} simulated profit ${r.gross} executed ${delta}; gas estimate ${r.gasUnits} used ${BigInt(receipt.gasUsed)}`);
  expect(delta).toBe(r.gross);
  expect(delta).toBeGreaterThanOrEqual(r.minProfit!);
  expect(BigInt(receipt.gasUsed)).toBeLessThanOrEqual(r.gasUnits!);
}

/** The real calculator, with only its decision-grade verdicts forced. Today no pooled composite is decision-grade. */
function forcedGrade(calc: ValueCalculator): Pick<ValueCalculator, "inspect" | "size"> {
  return {
    inspect: (i, b) => calc.inspect(i, b),
    size: async (i, h, s) => {
      const r = await calc.size(i, h, s);
      return {
        ...r,
        redeem: { ...r.redeem, decisionGrade: r.redeem.complete },
        mint: { ...r.mint, decisionGrade: r.mint.complete },
        pool: { ...r.pool, decisionGrade: true },
      };
    },
  };
}

function forcedEngine(): ArbEngine {
  const a = rt.resolved.addresses;
  return new ArbEngine({
    reader: rt.reader,
    calc: forcedGrade(rt.calc),
    sim: new OverrideSimulator({ reader: rt.reader, artifact, poolManager: a.poolManager, factory: a.compositeFactory, registry: rt.resolved.registry }),
    hops: new OnchainHopQuoter(rt.reader, { quoter: a.quoter, router: a.router, stateView: rt.resolved.stateView }),
    config: config(),
    whype: rt.resolved.whype,
    recheck: rt.recheck,
    log: (x) => log.push(x),
  });
}

d("fork (private anvil): a manufactured gap, simulated by override and then executed", () => {
  beforeAll(async () => {
    rt = await boot("fork", { ...process.env, ELYSIUM_FORK_URL: URL_MUT });
    await rpc("anvil_mine", ["0x1"]);
    await rpc("anvil_setBalance", [WHALE, toHex(parseEther("1000000"))]);
    await rpc("anvil_impersonateAccount", [WHALE]);
  }, 300_000);
  beforeEach(async () => { snapshotId = await rpc<Hex>("evm_snapshot"); log.length = 0; });
  afterEach(async () => { await rpc("evm_revert", [snapshotId]); }, 120_000);

  const check = async (c: CompositeInfo, direction: Direction, label: string) => {
    const r = await forcedEngine().search(c, direction);
    expect(r.kind, `${r.reason}: ${r.detail}`).toBe("opportunity");
    expect(r.spend!).toBeLessThanOrEqual(parseEther("5"));
    expect(log.some((l) => l.event === "size-chosen")).toBe(true);
    await executeAndCompare(r, label);
  };

  it("mint-sell: share price pushed up", async () => {
    await push(BEDROCK.address, parseEther("20"));
    await check(BEDROCK, "mint-sell", "mint-sell");
  }, 600_000);

  it("buy-redeem: asset prices pushed up", async () => {
    const pushed = await raiseAssets(parseEther("2000"));
    expect(pushed.length).toBeGreaterThan(0);
    await check(BEDROCK, "buy-redeem", `buy-redeem (pushed ${pushed.join(",")})`);
  }, 600_000);

  it("the real calculator's verdict is respected: the same gap with an unforced grade is not acted on", async () => {
    await push(BEDROCK.address, parseEther("20"));
    const engine = engineFor(rt, config(), artifact, (x) => log.push(x));
    const real = await engine.evaluate(BEDROCK, "mint-sell", 10n ** 18n, "actionable");
    expect(real).toMatchObject({ kind: "skip", reason: "not-decision-grade" });
    const [, mint] = await engine.whatIf(BEDROCK, 10n ** 18n);
    expect(mint!.gross!).toBeGreaterThan(0n);
    expect(log.filter((l) => l.mode === "what-if").every((l) => l.label === "NOT ACTIONABLE")).toBe(true);
  }, 600_000);

  it("without a gap the joint simulation reports a loss in both directions, not an opportunity", async () => {
    for (const direction of ["buy-redeem", "mint-sell"] as const) {
      const r = await forcedEngine().evaluate(BEDROCK, direction, 10n ** 18n, "actionable");
      expect(r).toMatchObject({ kind: "skip", reason: "no-gross-profit" });
      expect(r.gross!).toBeLessThan(0n);
    }
  }, 600_000);
});
