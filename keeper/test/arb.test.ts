// Unit tests for the route builder and guards (ADR 0001 task 1.5): one per skip reason, plus calldata rules.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { decodeFunctionData, encodeErrorResult, parseEther, parseGwei, zeroAddress, type Address } from "viem";
import { describe, expect, it } from "vitest";
import { parseSimulateArgs, summarize } from "../src/arb/command.js";
import { effectiveCap, minProfitFor, parseArbConfig, type ArbConfig } from "../src/arb/config.js";
import { ArbEngine, jsonLine, type EngineDeps } from "../src/arb/engine.js";
import {
  decodeRevert, encodeExecCall, executorOverride, loadArtifact, mappingSlot, OverrideSimulator, SIM_EXECUTOR, SLOTS,
  type ExecCall, type GasQuote, type SimOutcome, type Simulator,
} from "../src/arb/executor.js";
import type { SkipReason } from "../src/arb/guards.js";
import { buildRoute, pathFromPools, type HopQuoter } from "../src/arb/route.js";
import { poolId, sortedKey } from "../src/pricing/poolmath.js";
import { loadSitePools, parseSitePools } from "../src/sitepools.js";
import { ValueCalculator, type CompositeInfo, type Health, type Leg, type SideResult, type SizeReport } from "../src/value.js";
import { A, fakeReader, rateLimited, revert } from "./helpers.js";

const WHYPE = A(0x999);
const TOKEN = A(0x111);
const OTHER = A(0x222);
const COMP = A(0xc0);
const E = 10n ** 18n;

const info: CompositeInfo = {
  index: 1, address: COMP, name: "T", symbol: "T", claimMask: 0n,
  assets: [{ address: TOKEN, symbol: "TOK", decimals: 18 }, { address: WHYPE, symbol: "WHYPE", decimals: 18 }],
};
const key = sortedKey(zeroAddress, TOKEN, 3000, 60);

function leg(index: number, asset: Address, amount: bigint, over: Partial<Leg> = {}): Leg {
  const hops = asset === WHYPE ? [] : [{ key, kind: "hookless" as const }];
  return {
    index, asset, symbol: asset === WHYPE ? "WHYPE" : "TOK", decimals: 18, amount, status: "priced",
    quote: { ok: true, side: "sell", asset, amountAsset: amount, amountHype: amount, priceImpactBps: 1, block: 100n, stale: false, confidence: "medium", hops, route: "r", notes: [] },
    ...over,
  };
}
function side(kind: "redeem" | "mint", over: Partial<SideResult> = {}): SideResult {
  return {
    kind, shares: E, block: 100n, amounts: [10n * E, E], legs: [leg(0, TOKEN, 10n * E), leg(1, WHYPE, E)],
    totalHype: 2n * E, complete: true, forfeited: [], reasons: [], confidence: "medium", decisionGrade: true, ...over,
  };
}
function report(over: { redeem?: Partial<SideResult>; mint?: Partial<SideResult>; pool?: Partial<SizeReport["pool"]>; shares?: bigint } = {}): SizeReport {
  return {
    shares: over.shares ?? E,
    redeem: side("redeem", over.redeem),
    mint: side("mint", over.mint),
    pool: {
      key: sortedKey(zeroAddress, COMP, 3000, 60), poolId: "0x00", exists: true, liquidity: 1n, midHype: 2n * E,
      buyCostHype: 2n * E, sellProceedsHype: 2n * E, midGapBps: 0, buyRedeemBps: 0, mintSellBps: 0, reasons: [],
      confidence: "medium", decisionGrade: true, ...over.pool,
    },
  };
}
const health = (over: Partial<Health> = {}): Health => ({ composite: COMP, block: 100n, supply: E, balances: [E, E], frozen: [], broken: false, flags: [], ...over });

const config = (over: Partial<ArbConfig> = {}): ArbConfig => ({
  ...parseArbConfig({}),
  allowlist: new Set([COMP.toLowerCase()]),
  perTradeCap: parseEther("10"), dailyCap: parseEther("100"), maxGasPrice: parseGwei("2"),
  ...over,
});

const gasQuote: GasQuote = { gasUnits: 1_000_000n, l1Gas: 0n, gasPrice: parseGwei("0.5") };
const hops: HopQuoter = { exactIn: async (_k, _t, x) => x, exactOut: async (_k, _t, x) => x };

interface Setup {
  config?: Partial<ArbConfig>;
  health?: Partial<Health>;
  report?: Parameters<typeof report>[0];
  info?: CompositeInfo;
  probe?: SimOutcome;
  final?: SimOutcome;
  gas?: () => Promise<GasQuote>;
  heads?: bigint[];
  recheck?: () => Promise<void>;
  inspect?: () => Promise<Health>;
}

function setup(s: Setup = {}) {
  const logs: Record<string, unknown>[] = [];
  const calls: ExecCall[] = [];
  const outcomes: SimOutcome[] = [s.probe ?? { ok: true, profit: E / 10n }, s.final ?? { ok: true, profit: E / 10n }];
  let runs = 0;
  const sim: Simulator = {
    run: async (c) => { calls.push(c); return outcomes[runs++ % 2]!; },
    gas: s.gas ?? (async () => gasQuote),
  };
  const heads = [...(s.heads ?? [])];
  let sized = 0;
  const deps: EngineDeps = {
    reader: { head: async () => ({ number: heads.shift() ?? 100n, timestamp: 1000n }) },
    calc: {
      inspect: s.inspect ?? (async () => health(s.health)),
      size: async (_i, _h, shares) => { sized++; return report({ ...s.report, shares }); },
    },
    sim, hops, config: config(s.config), whype: WHYPE,
    recheck: s.recheck ?? (async () => {}),
    log: (r) => logs.push(r),
  };
  return { engine: new ArbEngine(deps), logs, calls, sized: () => sized };
}

const evaluate = (s: Setup = {}, dir: "buy-redeem" | "mint-sell" = "buy-redeem") =>
  setup(s).engine.evaluate(s.info ?? info, dir, E, "actionable");

describe("every skip reason", () => {
  const stale = () => ({ code: "stranded-rewards" as const, detail: "stuck" });
  const cases: [SkipReason, Setup, ("buy-redeem" | "mint-sell")?][] = [
    ["not-allowlisted", { config: { allowlist: new Set() } }],
    ["caps-zero", { config: { perTradeCap: 0n } }],
    ["caps-zero", { config: { dailyCap: 0n } }],
    ["daily-cap-exhausted", { config: { spentToday: parseEther("100") } }],
    ["over-cap", { config: { perTradeCap: E } }],
    ["over-cap", { config: { dailyCap: parseEther("3"), spentToday: parseEther("2") } }],
    ["gas-price-cap", { config: { maxGasPrice: 0n } }],
    ["composite-broken", { health: { broken: true } }],
    ["stranded-rewards", { health: { flags: [stale()] } }],
    ["frozen-leg", { health: { frozen: [0] } }],
    ["unpriceable-leg", { report: { redeem: { legs: [leg(0, TOKEN, E, { status: "unpriceable", reason: "no route", quote: undefined }), leg(1, WHYPE, E)] } } }],
    ["no-pool-quote", { report: { pool: { buyCostHype: null } } }],
    ["no-pool-quote", { report: { pool: { sellProceedsHype: null } } }, "mint-sell"],
    ["not-decision-grade", { report: { redeem: { decisionGrade: false } } }],
    ["not-decision-grade", { report: { mint: { decisionGrade: false } } }, "mint-sell"],
    ["not-decision-grade", { report: { pool: { decisionGrade: false } } }],
    ["unsupported-route", { report: { redeem: { legs: [leg(0, TOKEN, E, { quote: { ...leg(0, TOKEN, E).quote!, hops: [{ key: sortedKey(WHYPE, TOKEN, 3000, 60), kind: "montra-hook" }] } }), leg(1, WHYPE, E)] } } }],
    ["missing-asset-limit", { health: { frozen: [0] }, config: { skipMasks: new Map([[COMP.toLowerCase(), 1n]]) }, report: { redeem: { amounts: [E, 0n], legs: [leg(0, TOKEN, E, { status: "skipped-frozen", quote: undefined }), leg(1, WHYPE, 0n, { status: "zero-amount", quote: undefined })] } } }],
    ["no-gross-profit", { probe: { ok: false, kind: "profit-guard", gross: -5n } }],
    ["below-min-profit", { probe: { ok: true, profit: 1000n } }],
    ["sim-revert", { probe: { ok: false, kind: "revert", error: "PartialFill()" } }],
    ["sim-revert", { final: { ok: false, kind: "revert", error: "HopLimit()" } }],
    ["sim-revert", { final: { ok: false, kind: "profit-guard", gross: 1n } }],
    ["gas-estimate-failed", { gas: async () => revert() }],
    ["rpc-error", { gas: async () => rateLimited() }],
    ["rpc-error", { inspect: async () => rateLimited() }],
    ["stale-block", { heads: [100n, 104n] }],
    ["startup-check-failed", { recheck: async () => { throw new Error("whype implementation slot changed"); } }],
  ];
  it.each(cases)("%s (case %#)", async (reason, s, dir) => {
    const t = setup(s);
    const r = await t.engine.evaluate(info, dir ?? "buy-redeem", E, "actionable");
    expect(r.kind).toBe("skip");
    expect(r.reason).toBe(reason);
    expect(t.logs).toHaveLength(1);
    expect(t.logs[0]).toMatchObject({ event: "skip", reason, dryRun: true, sent: false, composite: COMP });
    expect(() => jsonLine(t.logs[0]!)).not.toThrow();
  });
});

describe("an opportunity", () => {
  it("passes every guard, reports gross, gas and net, and sends nothing", async () => {
    const t = setup();
    const r = await t.engine.evaluate(info, "buy-redeem", E, "actionable");
    expect(r).toMatchObject({ kind: "opportunity", gross: E / 10n, gasCost: 1_000_000n * parseGwei("0.5") });
    expect(r.net).toBe(E / 10n - r.gasCost!);
    expect(r.minProfit!).toBeGreaterThan(r.gasCost!);
    expect(t.logs[0]).toMatchObject({ event: "opportunity", sent: false, dryRun: true });
    expect(t.logs[0]).not.toHaveProperty("call");
    // probe first (open limits, minProfit 1), then the guarded call
    expect(t.calls[0]!.params.minProfit).toBe(1n);
    expect(t.calls[1]!.params.minProfit).toBe(r.minProfit);
    expect(t.calls[1]!.params.deadline).toBe(1000n + 15n);
  });
  it("a configured skipMask equal to the frozen set is not a frozen-leg skip", async () => {
    const r = await evaluate({
      health: { frozen: [0] }, config: { skipMasks: new Map([[COMP.toLowerCase(), 1n]]) },
      report: { redeem: { legs: [leg(0, TOKEN, E, { status: "skipped-frozen", quote: undefined }), leg(1, WHYPE, E)] } },
    });
    expect(r.reason).not.toBe("frozen-leg");
    expect(r.skipMask).toBe(1n);
  });
  it("mint-sell never takes a skipMask", async () => {
    const r = await evaluate({ health: { frozen: [0] }, config: { skipMasks: new Map([[COMP.toLowerCase(), 1n]]) } }, "mint-sell");
    expect(r.reason).toBe("frozen-leg");
  });
});

describe("what-if", () => {
  it("shows the math for a non-decision-grade, unconfigured composite, labelled NOT ACTIONABLE", async () => {
    const t = setup({ config: parseArbConfig({}), report: { redeem: { decisionGrade: false }, mint: { decisionGrade: false }, pool: { decisionGrade: false } } });
    const rows = await t.engine.whatIf(info, E);
    expect(rows).toHaveLength(2);
    expect(t.sized()).toBe(1);
    for (const r of rows) expect(r.blockers).toEqual(expect.arrayContaining(["not-allowlisted", "caps-zero", "not-decision-grade"]));
    expect(rows[0]).toMatchObject({ kind: "opportunity", mode: "what-if", gross: E / 10n });
    expect(t.logs.every((l) => l.label === "NOT ACTIONABLE")).toBe(true);
    const s = summarize([], rows);
    expect(s.actionable).toBe(0);
    expect(s.whatIf).toMatchObject({ netPositiveAfterGas: 2, clearsAllMarketGuards: 0 });
  });
});

describe("size search", () => {
  it("does not touch the chain for a composite the config blocks", async () => {
    const t = setup({ config: parseArbConfig({}) });
    const r = await t.engine.search(info, "buy-redeem");
    expect(r.reason).toBe("not-allowlisted");
    expect(t.sized()).toBe(0);
    expect(t.calls).toHaveLength(0);
  });
  it("tries a ladder under the cap and re-quotes the winner", async () => {
    const t = setup();
    const r = await t.engine.search(info, "buy-redeem");
    expect(r.kind).toBe("opportunity");
    // 1 screen + 5 rungs + refinements within the cap + 1 fresh re-quote
    expect(t.sized()).toBeGreaterThanOrEqual(7);
    // midHype 2e18 per 0.01 share: cap 10 HYPE buys under 0.05 share
    expect(r.shares!).toBeLessThanOrEqual((parseEther("10") * 10n ** 16n) / (2n * E));
    expect(t.logs.some((l) => l.event === "size-chosen")).toBe(true);
  });
});

describe("route and calldata", () => {
  const input = { info, whype: WHYPE, skipMask: 0n, slippageBps: 100n };
  it("orders paths from HYPE and refuses ones the executor cannot take", () => {
    const second = sortedKey(TOKEN, OTHER, 3000, 60);
    const p = pathFromPools(OTHER, [{ key }, { key: second }]);
    expect(Array.isArray(p) && p.map((h) => h.currency)).toEqual([TOKEN, OTHER]);
    expect(pathFromPools(OTHER, [{ key: second }])).toHaveProperty("error");
    expect(pathFromPools(TOKEN, [])).toHaveProperty("error");
    expect(pathFromPools(OTHER, [{ key }])).toHaveProperty("error");
  });
  it("redeem limits: minimum out per hop and per asset, WHYPE has no path", async () => {
    const built = buildRoute({ ...input, direction: "buy-redeem", report: report() });
    if (!built.ok) throw new Error(built.detail);
    const c = await built.route.guarded(hops, 100n, 7n, 9n);
    if (c.fn !== "buyAndRedeem") throw new Error("wrong fn");
    expect(c.params).toMatchObject({ hypeIn: 2n * E, minShares: (E * 99n) / 100n, skipMask: 0n, harvest: false, minProfit: 7n, deadline: 9n });
    expect(c.params.legs[0]!.path[0]!.limit).toBe((10n * E * 99n) / 100n);
    expect(c.params.legs[0]!.assetLimit).toBe((10n * E * 99n) / 100n);
    expect(c.params.legs[1]!.path).toEqual([]);
  });
  it("mint limits: maximum in per hop and per asset, never zero", async () => {
    const built = buildRoute({ ...input, direction: "mint-sell", report: report() });
    if (!built.ok) throw new Error(built.detail);
    expect(built.route.maxSpend).toBe((2n * E * 101n) / 100n);
    const c = await built.route.guarded(hops, 100n, 7n, 9n);
    if (c.fn !== "mintAndSell") throw new Error("wrong fn");
    expect(c.params).toMatchObject({ shares: E, minHypeOut: (2n * E * 99n) / 100n });
    expect(c.params.legs[0]!.path[0]!.limit).toBe((10n * E * 101n) / 100n + 1n);
    expect(c.params.legs[0]!.assetLimit).toBe((10n * E * 101n) / 100n + 1n);
    expect(c.params.legs[1]!.assetLimit).toBeGreaterThan(E);
  });
  it("calldata encodes against the exported ABI and decodes back", async () => {
    const { abi } = loadArtifact();
    for (const direction of ["buy-redeem", "mint-sell"] as const) {
      const built = buildRoute({ ...input, direction, report: report() });
      if (!built.ok) throw new Error(built.detail);
      const call = built.route.probe(5n);
      expect(decodeFunctionData({ abi, data: encodeExecCall(abi, call) }).functionName).toBe(call.fn);
    }
  });
});

describe("executor override and revert decoding", () => {
  it("the hard-coded storage slots match the built artifact's source layout", () => {
    // The keeper writes these slots in the override; the source declares them in this order.
    const src = readFileSync(fileURLToPath(new URL("../../contracts/src/KraterArbExecutor.sol", import.meta.url)), "utf8");
    const order = ["address public guardian;", "bool public paused;", "address public operator;", "mapping(address => bool) public allowedComposite;", "uint256 public perTradeCap;", "uint256 public dailyCap;"];
    const at = order.map((d) => src.indexOf(d));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(SLOTS).toEqual({ operator: 1n, allowedComposite: 2n, perTradeCap: 3n, dailyCap: 4n });
    const [o] = executorOverride("0x00", { composite: COMP, balance: 5n, perTradeCap: 6n, dailyCap: 7n });
    expect(o).toMatchObject({ address: SIM_EXECUTOR, balance: 5n });
    expect(o!.stateDiff!.map((d) => d.slot)).toContain(mappingSlot(COMP, 2n));
  });
  it("ProfitTooSmall carries the measured delta; unknown data is a revert; empty return is not a profit", async () => {
    const { abi, bytecode } = loadArtifact();
    const data = encodeErrorResult({ abi, errorName: "ProfitTooSmall", args: [100n, 60n, 1n] });
    expect(decodeRevert(abi, data, "")).toEqual({ ok: false, kind: "profit-guard", gross: -40n });
    expect(decodeRevert(abi, "0xdeadbeef", "")).toMatchObject({ kind: "revert" });
    const r = fakeReader();
    r.rawCall = async (a) => ({ ok: true, data: a.to ? "0x" : "0x60" });
    const sim = new OverrideSimulator({ reader: r, artifact: { abi, bytecode }, poolManager: A(1), factory: A(2), registry: A(3) });
    const built = buildRoute({ info, whype: WHYPE, skipMask: 0n, slippageBps: 50n, direction: "buy-redeem", report: report() });
    if (!built.ok) throw new Error(built.detail);
    expect(await sim.run(built.route.probe(1n), { composite: COMP, balance: 0n, perTradeCap: 0n, dailyCap: 0n }, 1n)).toMatchObject({ ok: false, kind: "revert" });
  });
});

describe("composite pools come from Montra's site list only", () => {
  const calc = (pools: ReturnType<typeof parseSitePools>, r = fakeReader()) =>
    new ValueCalculator(r, { stateView: A(1), quoter: A(2), lens: A(3) }, {} as never, 1, pools);
  const report_ = (c: ValueCalculator) => c.poolReport(info, health(), E, side("redeem"), side("mint"));

  it("the committed list has four pools, each the hash of our PoolKey", () => {
    const pools = loadSitePools();
    expect(pools.size).toBe(4);
    for (const [composite, id] of pools) expect(poolId(sortedKey(zeroAddress, composite as Address, 3000, 60))).toBe(id);
  });
  it("an unlisted composite, or a listed id that does not match the key, is no pool and nothing is read", async () => {
    for (const [pools, why] of [
      [new Map(), /not in Montra's site pool list/],
      [new Map([[COMP.toLowerCase(), `0x${"1".repeat(64)}` as const]]), /does not match/],
    ] as const) {
      const r = fakeReader();
      const rep = await report_(calc(pools, r));
      expect(rep).toMatchObject({ exists: false, buyCostHype: null, sellProceedsHype: null, decisionGrade: false });
      expect(rep.reasons[0]).toMatch(why);
      expect(r.calls).toEqual([]);
    }
  });
  it("a listed pool with no liquidity gives no quote", async () => {
    const id = poolId(sortedKey(zeroAddress, COMP, 3000, 60));
    const r = fakeReader({ handlers: { [`${A(1)}:getSlot0`]: () => [1n << 96n, 0, 0, 3000], [`${A(1)}:getLiquidity`]: () => 0n } });
    const rep = await report_(calc(new Map([[COMP.toLowerCase(), id]]), r));
    expect(rep).toMatchObject({ buyCostHype: null, sellProceedsHype: null, decisionGrade: false });
  });
  it("a malformed list refuses to load", () => {
    const e = { composite: COMP, poolId: `0x${"1".repeat(64)}` };
    for (const bad of ["{}", JSON.stringify({ compositePools: [{ ...e, poolId: "0x1" }] }), JSON.stringify({ compositePools: [e, e] })])
      expect(() => parseSitePools(bad)).toThrow();
  });
});

describe("config and arguments", () => {
  it("defaults act on nothing", () => {
    const c = parseArbConfig({});
    expect(c.allowlist.size).toBe(0);
    expect([c.perTradeCap, c.dailyCap, c.maxGasPrice]).toEqual([0n, 0n, 0n]);
    expect(effectiveCap(c)).toBe(0n);
  });
  it("rejects malformed values instead of defaulting", () => {
    for (const env of [
      { KEEPER_ALLOWLIST: "0x123" }, { KEEPER_PER_TRADE_CAP_HYPE: "-1" }, { KEEPER_DAILY_CAP_HYPE: "1e3" },
      { KEEPER_SLIPPAGE_BPS: "5000" }, { KEEPER_DEADLINE_SEC: "0" }, { KEEPER_SKIP_MASKS: "abc" },
    ]) expect(() => parseArbConfig(env), JSON.stringify(env)).toThrow();
  });
  it("minProfit is above gas plus margin and never zero", () => {
    const c = parseArbConfig({});
    expect(minProfitFor(c, 1000n, parseEther("10"))).toBe(1500n + parseEther("0.02"));
    expect(minProfitFor(c, 0n, 0n)).toBe(parseEther("0.001"));
    expect(minProfitFor({ minProfit: 0n, minProfitBps: 0n, gasMarginBps: 0n }, 0n, 0n)).toBe(1n);
  });
  it("parses simulate arguments strictly", () => {
    const p = (a: string[]) => parseSimulateArgs(a, {}, "f");
    expect(p(["--target", "fork", "--what-if"])).toMatchObject({ whatIf: true, target: "fork" });
    expect(() => p([])).toThrow(/target/);
    expect(() => p(["--target", "fork", "--sizes", "1"])).toThrow(/what-if/);
    expect(() => p(["--target", "fork", "--live"])).toThrow(/unknown/);
  });
});
