import { describe, expect, it } from "vitest";
import { zeroAddress, type Address } from "viem";
import { OnchainPriceSource } from "../src/pricing/onchain.js";
import { poolId, sortedKey } from "../src/pricing/poolmath.js";
import { PINNED } from "../src/pinned.js";
import { A, fakeReader, revert, type Handler } from "./helpers.js";

const Q = A(0x1001), R = A(0x1002), L = A(0x1003), SV = PINNED.stateView, W = PINNED.whype, HOOK = A(0x2001);
const T = A(0x3001); // hookless 0.30% pool vs HYPE, 4 T per HYPE
const U = A(0x3002); // no pool anywhere
const LT = A(0x3003); // Montra launch token quoted in native HYPE
const BAD = A(0x3004); // launch token whose hook is not listed
const Z = A(0x3005); // pool exists, zero liquidity
const SQRT2 = 2n << 96n; // price 4 token1 per token0

const keyT = sortedKey(zeroAddress, T, 3000, 60);
const keyZ = sortedKey(zeroAddress, Z, 3000, 60);
const keyLT = sortedKey(zeroAddress, LT, 0x800000, 200, HOOK);
const idT = poolId(keyT), idZ = poolId(keyZ), idLT = poolId(keyLT);

function world(extra: Record<string, Handler> = {}, opts: { antiSnipe?: boolean; block?: bigint } = {}) {
  const sv = SV.toLowerCase();
  const pools: Record<string, { sqrt: bigint; liq: bigint }> = {
    [idT]: { sqrt: SQRT2, liq: 10n ** 24n }, [idZ]: { sqrt: SQRT2, liq: 0n }, [idLT]: { sqrt: SQRT2, liq: 10n ** 24n },
  };
  // exact-in with 0.3% fee at price 4 (token1 per token0)
  const exactIn = (key: { currency0: string }, zeroForOne: boolean, amt: bigint, fee: bigint) => {
    const net = (amt * (10000n - fee)) / 10000n;
    return zeroForOne ? net * 4n : net / 4n;
  };
  const h: Record<string, Handler> = {
    [`${sv}:getSlot0`]: (c) => { const p = pools[c.args![0] as string]; return [p?.sqrt ?? 0n, 0, 0, 0]; },
    [`${sv}:getLiquidity`]: (c) => pools[c.args![0] as string]?.liq ?? 0n,
    [`${Q.toLowerCase()}:quoteExactInputSingle`]: (c) => { const p = c.args![0] as any; return [exactIn(p.poolKey, p.zeroForOne, p.exactAmount, 30n), 0n]; },
    [`${Q.toLowerCase()}:quoteExactOutputSingle`]: (c) => { const p = c.args![0] as any; const want = p.exactAmount as bigint; return [p.zeroForOne ? (want * 10000n) / (4n * 9970n) + 1n : want * 4n * 10000n / 9970n + 1n, 0n]; },
    [`${R.toLowerCase()}:quoteExactIn`]: (c) => exactIn(c.args![0] as any, c.args![1] as boolean, c.args![2] as bigint, 100n),
    [`${L.toLowerCase()}:buyFeeSchedule`]: () => (opts.antiSnipe ? [990000, 10000, 0n, 0n, 500000] : [990000, 10000, 0n, 0n, 10000]),
    [`${LT.toLowerCase()}:hook`]: () => HOOK,
    [`${LT.toLowerCase()}:poolId`]: () => idLT,
    [`${BAD.toLowerCase()}:hook`]: () => A(0x6666),
    [`${BAD.toLowerCase()}:poolId`]: () => idLT,
    [`${HOOK.toLowerCase()}:poolKey`]: () => keyLT,
    ...extra,
  };
  for (const t of [T, U, Z]) { h[`${t.toLowerCase()}:hook`] = () => revert("not a launch token"); h[`${t.toLowerCase()}:poolId`] = h[`${t.toLowerCase()}:hook`]!; }
  const r = fakeReader({ handlers: h, block: opts.block ?? 500n });
  const src = new OnchainPriceSource(r, { quoter: Q, router: R, lens: L, stateView: SV, whype: W, hooks: new Set([HOOK.toLowerCase()]) });
  return { r, src };
}

describe("OnchainPriceSource (mocked chain)", () => {
  it("WHYPE and native HYPE are 1:1 with high confidence", async () => {
    const { src } = world();
    for (const a of [W, zeroAddress as Address]) {
      const q = await src.quoteSell(a, 123n);
      expect(q.ok && q.amountHype).toBe(123n);
      const b = await src.quoteBuy(a, 123n);
      expect(b.ok && b.amountHype).toBe(123n);
      expect(q.ok && q.confidence).toBe("high");
    }
  });

  it("sells through a hookless pool: executable out, impact includes the 0.30% fee, block recorded", async () => {
    const { src } = world();
    const q = await src.quoteSell(T, 400_000n, { blockNumber: 500n });
    expect(q.ok).toBe(true);
    if (!q.ok) return;
    expect(q.amountHype).toBe(99_700n); // 400000/4 * 0.997
    expect(q.priceImpactBps).toBe(30);
    expect(q.block).toBe(500n);
    expect(q.confidence).toBe("low"); // one pool, so no independent price
  });

  it("buy uses the Quoter exact-out for a single hookless pool", async () => {
    const { src } = world();
    const q = await src.quoteBuy(T, 4_000_000n);
    expect(q.ok).toBe(true);
    if (q.ok) { expect(q.amountHype).toBeGreaterThan(1_000_000n); expect(q.notes[0]).toMatch(/exact-out/); }
  });

  it("an asset with no pool is unpriceable with a reason, never a guessed price", async () => {
    const { src } = world();
    const q = await src.quoteSell(U, 1000n);
    expect(q.ok).toBe(false);
    if (!q.ok) { expect(q.confidence).toBe("none"); expect(q.reason).toMatch(/pool unknown/); }
    const p = await src.assetPricing(U);
    expect(p.priceable).toBe(false);
  });

  it("a pool with zero in-range liquidity is skipped and recorded", async () => {
    const { src } = world();
    const p = await src.assetPricing(Z);
    expect(p.priceable).toBe(false);
    expect(p.skippedPools.join(" ")).toMatch(/zero in-range liquidity/);
  });

  it("prices a Montra launch token through its hook pool via LaunchRouter, a single pool is low", async () => {
    const { src } = world();
    const q = await src.quoteSell(LT, 400_000n);
    expect(q.ok).toBe(true);
    if (q.ok) { expect(q.amountHype).toBe(99_000n); expect(q.confidence).toBe("low"); expect(q.route).toMatch(/montra pool/); }
  });

  it("buy through a hook pool is found by exact-in search and reaches the target", async () => {
    const { src } = world();
    const want = 4_000_000n;
    const q = await src.quoteBuy(LT, want);
    expect(q.ok).toBe(true);
    if (!q.ok) return;
    expect(q.notes[0]).toMatch(/exact-in search/);
    // at the quoted cost the pool must pay at least `want` (99% after fee, price 4)
    expect((q.amountHype * 9900n / 10000n) * 4n).toBeGreaterThanOrEqual(want);
  });

  it("flags an active anti-snipe window on buys as low confidence, but not on sells", async () => {
    const { src } = world({}, { antiSnipe: true });
    const b = await src.quoteBuy(LT, 4_000_000n);
    expect(b.ok && b.confidence).toBe("low");
    expect(b.ok && b.notes.join(" ")).toMatch(/anti-snipe/);
    const s = await src.quoteSell(LT, 400_000n);
    expect(s.ok && s.notes.join(" ")).not.toMatch(/anti-snipe/);
  });

  it("refuses a launch token whose hook is not in the registry list", async () => {
    const { src } = world();
    const p = await src.assetPricing(BAD);
    expect(p.priceable).toBe(false);
    expect(p.reasons.join(" ")).toMatch(/not in Montra's registry hooks\(\)/);
  });

  it("a quote whose block is too far behind the head is unpriceable", async () => {
    const { src } = world({}, { block: 10_000n });
    const q = await src.quoteSell(T, 400_000n, { blockNumber: 100n });
    expect(q.ok).toBe(false);
    if (!q.ok) expect(q.reason).toMatch(/stale/);
  });

  it("reports a failing route's revert reason when nothing fills (PartialFillRejected)", async () => {
    const { src } = world({
      [`${R.toLowerCase()}:quoteExactIn`]: () => { const e: any = new Error("reverted"); e.shortMessage = "execution reverted: PartialFillRejected"; throw e; },
    });
    const q = await src.quoteSell(LT, 1000n);
    expect(q.ok).toBe(false);
    if (!q.ok) expect(q.reason).toMatch(/PartialFillRejected/);
  });
});
