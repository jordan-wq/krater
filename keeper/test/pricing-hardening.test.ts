// F4, F6, F7, F10 and routing edges (multi-hop, recursion cap, hook cycle, planted pools) on a mocked chain.
import { describe, expect, it } from "vitest";
import { zeroAddress, type Address } from "viem";
import { PINNED } from "../src/pinned.js";
import { OnchainPriceSource, type OnchainOptions } from "../src/pricing/onchain.js";
import { poolId, sortedKey, type PoolKey } from "../src/pricing/poolmath.js";
import { A, fakeReader, rateLimited, revert, type Handler } from "./helpers.js";

const Q = A(0x1001), R = A(0x1002), L = A(0x1003), SV = PINNED.stateView, W = PINNED.whype, HOOK = A(0x2001);
const [T, U, V, S, X] = [A(0x3001), A(0x3002), A(0x3003), A(0x3004), A(0x3005)] as const;
const k = (a: Address, f: string) => `${a.toLowerCase()}:${f}`;
const DEEP = 10n ** 24n;

interface Pool { key: PoolKey; liq: bigint; /** output per input, bps (mid price is 1) */ mult: bigint }
const hookless = (token: Address, mult = 9970n, liq = DEEP, fee = 3000, ts = 60): Pool => ({ key: sortedKey(zeroAddress, token, fee, ts), liq, mult });
const launchPool = (token: Address, quote: Address, mult = 9900n, liq = DEEP): Pool => ({ key: sortedKey(quote, token, 0x800000, 200, HOOK), liq, mult });

function market(
  pools: Pool[],
  launches: Record<string, Pool> = {},
  o: OnchainOptions = {},
  over: Record<string, Handler> = {},
  head: { block?: bigint; timestamp?: bigint } = {},
) {
  const byId = new Map([...pools, ...Object.values(launches)].map((p) => [poolId(p.key) as string, p]));
  // price impact follows the reported liquidity (negligible for DEEP pools and small amounts)
  const out = (key: PoolKey, amt: bigint) => {
    const p = byId.get(poolId(key))!;
    const base = (amt * p.mult) / 10_000n;
    return base - (base * amt) / (p.liq + amt);
  };
  const handlers: Record<string, Handler> = {
    [k(SV, "getSlot0")]: (c) => [byId.has(c.args![0] as string) ? 1n << 96n : 0n, 0, 0, 0],
    [k(SV, "getLiquidity")]: (c) => byId.get(c.args![0] as string)?.liq ?? 0n,
    [k(Q, "quoteExactInputSingle")]: (c) => { const p = c.args![0] as { poolKey: PoolKey; exactAmount: bigint }; return [out(p.poolKey, p.exactAmount), 0n]; },
    [k(Q, "quoteExactOutputSingle")]: (c) => { const p = c.args![0] as { poolKey: PoolKey; exactAmount: bigint }; return [(p.exactAmount * 10_000n) / byId.get(poolId(p.poolKey))!.mult + 1n, 0n]; },
    [k(R, "quoteExactIn")]: (c) => out(c.args![0] as PoolKey, c.args![2] as bigint),
    [k(L, "buyFeeSchedule")]: () => [990000, 10000, 0n, 0n, 10000],
    [k(HOOK, "poolKey")]: (c) => Object.values(launches).find((p) => poolId(p.key) === c.args![0])!.key,
  };
  for (const t of [T, U, V, S, X]) {
    const l = launches[t];
    handlers[k(t, "hook")] = () => (l ? HOOK : revert());
    handlers[k(t, "poolId")] = () => (l ? poolId(l.key) : revert());
  }
  Object.assign(handlers, over);
  const r = fakeReader({ handlers, block: head.block ?? 500n, ...(head.timestamp === undefined ? {} : { timestamp: head.timestamp }) });
  const src = new OnchainPriceSource(r, { quoter: Q, router: R, lens: L, stateView: SV, whype: W, hooks: new Set([HOOK.toLowerCase()]) }, o);
  return { r, src };
}
type Market = ReturnType<typeof market>;
const sell = (m: Market, asset: Address, amt = 10n ** 18n, block = 500n) => m.src.quoteSell(asset, amt, { blockNumber: block });
const okQ = async (p: ReturnType<typeof sell>) => { const q = await p; if (!q.ok) throw new Error(q.reason); return q; };
const failQ = async (p: ReturnType<typeof sell>) => { const q = await p; if (q.ok) throw new Error("expected a failure"); return q; };

describe("F4: confidence", () => {
  it("two deep agreeing pools are medium, never high", async () => {
    const m = market([hookless(T), hookless(T, 9970n, DEEP, 500, 10)]);
    expect((await okQ(sell(m, T))).confidence).toBe("medium");
  });
  it("depth floor in HYPE", async () => {
    const q = await okQ(sell(market([hookless(T, 9970n, 10n ** 19n)]), T, 10n ** 15n));
    expect(q.confidence).toBe("low");
    expect(q.notes.join()).toMatch(/under the floor/);
  });
  it("trade large against the in-range depth", async () => {
    const q = await okQ(sell(market([hookless(T)]), T, DEEP / 10n));
    expect(q.notes.join()).toMatch(/in-range depth/);
    expect(q.confidence).toBe("low");
  });
  it("a planted hookless pool cannot win silently over the launch pool", async () => {
    const m = market([hookless(T, 20_000n)], { [T]: launchPool(T, zeroAddress, 9900n) });
    const q = await okQ(sell(m, T));
    expect(q.route).not.toMatch(/montra/); // the planted pool still quotes best
    expect(q.confidence).toBe("low");
    expect(q.notes.join()).toMatch(/diverge/);
  });
  it("a planted hookless pool for the quote asset (launch-token recursion) is flagged", async () => {
    // T is quoted in U; U has an honest 0.30% pool and a planted 1% pool paying far more
    const m = market([hookless(U, 9970n), hookless(U, 30_000n, DEEP, 10_000, 200)], { [T]: launchPool(T, U) });
    const q = await okQ(sell(m, T));
    expect(q.confidence).toBe("low");
    expect(q.notes.join()).toMatch(/diverge/);
  });
  it("negative impact (better than mid) is flagged", async () => {
    const q = await okQ(sell(market([hookless(T, 10_100n)]), T));
    expect(q.priceImpactBps).toBeLessThan(0);
    expect(q.confidence).toBe("low");
    expect(q.notes.join()).toMatch(/negative price impact/);
  });
});

describe("F6: discovery is pinned to the quote block and cached carefully", () => {
  it("every discovery read carries the quote block", async () => {
    const seen: (bigint | undefined)[] = [];
    const m = market([hookless(T)], {}, {}, {
      [k(SV, "getSlot0")]: (c) => { seen.push(c.blockNumber); return [1n << 96n, 0, 0, 0]; },
      [k(T, "hook")]: (c) => { seen.push(c.blockNumber); return revert(); },
    });
    await sell(m, T, 1000n, 480n);
    expect(seen.length).toBeGreaterThan(3);
    expect(new Set(seen)).toEqual(new Set([480n]));
  });
  const probes = (m: Market) => m.r.calls.filter((c) => c === k(T, "hook")).length;
  it("cached per block, expiring after the TTL", async () => {
    let now = Date.now();
    const m = market([hookless(T)], {}, { now: () => now, discoveryTtlMs: 1000 });
    await sell(m, T);
    await sell(m, T);
    expect(probes(m)).toBe(1);
    await sell(m, T, 1000n, 499n);
    expect(probes(m)).toBe(2);
    now += 1001;
    await sell(m, T);
    expect(probes(m)).toBe(3);
  });
  it("a result produced after an error is not cached", async () => {
    let fail = true;
    const m = market([hookless(T)], {}, {}, { [k(T, "hook")]: () => (fail ? rateLimited() : revert()) });
    expect((await failQ(sell(m, T))).reason).toMatch(/transport error/);
    fail = false;
    expect((await sell(m, T)).ok).toBe(true);
  });
});

describe("F2/F10: transport errors and time budget in quoting", () => {
  it("a 429 on one route fails the whole quote instead of picking another", async () => {
    const m = market([hookless(T)], { [T]: launchPool(T, zeroAddress) }, {}, { [k(R, "quoteExactIn")]: () => rateLimited() });
    expect((await failQ(sell(m, T))).reason).toMatch(/transport error/);
  });
  it("a timed-out quote stops issuing calls", async () => {
    let calls = 0;
    const slow = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 15));
      return 0n; // never reaches the target: the search doubles its input (about 14 calls) until the cap
    };
    const m = market([], { [T]: launchPool(T, zeroAddress) }, { quoteBudgetMs: 60 }, { [k(R, "quoteExactIn")]: slow });
    const q = await m.src.quoteBuy(T, 10n ** 20n, { blockNumber: 500n });
    expect(q.ok).toBe(false);
    if (!q.ok) expect(q.reason).toMatch(/timed out/);
    const at = calls;
    await new Promise((r) => setTimeout(r, 80));
    expect(calls).toBe(at);
  });
});

describe("F7: wall-clock staleness", () => {
  const old = BigInt(Math.floor(Date.now() / 1000) - 600);
  it("an old head makes pool and parity quotes unpriceable when a limit is set", async () => {
    const m = market([hookless(T)], {}, { maxHeadAgeSec: 60 }, {}, { timestamp: old });
    for (const a of [T, W]) expect((await failQ(sell(m, a))).reason).toMatch(/old by the local clock/);
  });
  it("without a limit (forks) the age is not checked", async () => {
    expect((await sell(market([hookless(T)], {}, {}, {}, { timestamp: old }), T)).ok).toBe(true);
  });
});

describe("a reading pinned to one block (buy-gap)", () => {
  it("the head moving on does not age it, while the normal source refuses it", async () => {
    const far = { block: 2_000n }; // 1,500 blocks on: under 3 minutes on Elysium
    expect((await failQ(sell(market([hookless(T)], {}, {}, {}, far), T))).reason).toMatch(/stale quote: head is more than 50 blocks/);
    const q = await okQ(sell(market([hookless(T)], {}, { pinnedReading: true }, {}, far), T));
    expect(q.notes.join()).not.toMatch(/blocks old/);
    expect(q.confidence).toBe("low"); // one pool only: still low for other reasons
  });
  it("still checks the head's age by the clock", async () => {
    const old = BigInt(Math.floor(Date.now() / 1000) - 600);
    const m = market([hookless(T)], {}, { pinnedReading: true, maxHeadAgeSec: 60 }, {}, { timestamp: old });
    expect((await failQ(sell(m, T))).reason).toMatch(/old by the local clock/);
  });
});

describe("routing edges", () => {
  it("multi-hop sell walks asset -> quote asset -> HYPE", async () => {
    const m = market([hookless(U)], { [T]: launchPool(T, U) });
    const q = await okQ(sell(m, T, 1_000_000n));
    expect(q.hops).toHaveLength(2);
    expect(q.amountHype).toBe((((1_000_000n * 9900n) / 10_000n) * 9970n) / 10_000n);
  });
  it("recursion is capped at maxHops pools", async () => {
    // T -> U -> V -> S -> HYPE needs 4 pools
    const chain = { [T]: launchPool(T, U), [U]: launchPool(U, V), [V]: launchPool(V, S) };
    expect((await sell(market([hookless(S)], chain), T)).ok).toBe(false);
    expect((await okQ(sell(market([hookless(S)], chain), U))).hops).toHaveLength(3);
  });
  it("a hook cycle terminates with a reason", async () => {
    const q = await failQ(sell(market([], { [T]: launchPool(T, U), [U]: launchPool(U, T) }), T));
    expect(q.reason).toMatch(/already on this path/);
  });
  it("amounts over uint128 are unpriceable, 1 wei that rounds to nothing too", async () => {
    const m = market([hookless(T)]);
    expect((await failQ(sell(m, T, 1n << 128n))).reason).toMatch(/uint128/);
    expect((await failQ(sell(m, T, 1n))).reason).toMatch(/zero output/);
  });
  it("a zero buy cost is rejected", async () => {
    const m = market([hookless(T)], {}, {}, { [k(Q, "quoteExactOutputSingle")]: () => [0n, 0n] });
    const q = await m.src.quoteBuy(T, 1000n, { blockNumber: 500n });
    expect(q.ok).toBe(false);
    if (!q.ok) expect(q.reason).toMatch(/zero cost/);
  });
  it("WHYPE and native HYPE mix: both 1:1", async () => {
    const m = market([]);
    for (const a of [W, zeroAddress as Address]) expect((await okQ(sell(m, a, 7n))).amountHype).toBe(7n);
  });
});
