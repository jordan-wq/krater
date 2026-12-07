// Property tests (fast-check, dev dependency only).
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Address } from "viem";
import { PINNED } from "../src/pinned.js";
import { reasonOf } from "../src/pricing/errors.js";
import { ceilDiv, midIn, midOut, solveMinIn } from "../src/pricing/poolmath.js";
import type { PriceSource, QuoteResult } from "../src/pricing/types.js";
import { ValueCalculator, type CompositeInfo } from "../src/value.js";
import { A, fakeReader, revert, type Handler } from "./helpers.js";

const big = (min: bigint, max: bigint) => fc.bigInt({ min, max });
const sqrtP = big(1n << 64n, 1n << 128n);
const amount = big(0n, 10n ** 30n);

describe("pool math", () => {
  it("midIn is the least input whose midOut reaches the target", () => {
    fc.assert(fc.property(sqrtP, fc.boolean(), big(1n, 10n ** 30n), (s, z, out) => {
      const need = midIn(s, z, out);
      expect(midOut(s, z, need)).toBeGreaterThanOrEqual(out);
      expect(midOut(s, z, need - 1n)).toBeLessThan(out);
    }));
  });
  it("round trip never gains", () => {
    fc.assert(fc.property(sqrtP, fc.boolean(), amount, (s, z, x) => {
      expect(midOut(s, !z, midOut(s, z, x))).toBeLessThanOrEqual(x);
    }));
  });
  it("midOut and midIn are monotone", () => {
    fc.assert(fc.property(sqrtP, fc.boolean(), amount, amount, (s, z, a, b) => {
      const [lo, hi] = a < b ? [a, b] : [b, a];
      expect(midOut(s, z, lo)).toBeLessThanOrEqual(midOut(s, z, hi));
      expect(midIn(s, z, lo)).toBeLessThanOrEqual(midIn(s, z, hi));
    }));
  });
  it("ceilDiv bounds", () => {
    fc.assert(fc.property(amount, big(1n, 10n ** 30n), (a, b) => {
      const c = ceilDiv(a, b);
      expect(c * b).toBeGreaterThanOrEqual(a);
      expect(c * b).toBeLessThan(a + b);
    }));
  });
  it("solveMinIn reaches the target and 2 bps less does not (constant product with fee)", async () => {
    await fc.assert(
      fc.asyncProperty(big(10n ** 18n, 10n ** 27n), big(10n ** 18n, 10n ** 27n), big(1n, 8000n), big(1n, 10n ** 24n), async (x, y, shareBps, guess) => {
        const f = async (dx: bigint) => {
          const d = (dx * 997n) / 1000n;
          return (y * d) / (x + d);
        };
        const target = (y * shareBps) / 10_000n;
        const res = await solveMinIn(f, target, guess, 10n ** 40n);
        expect(res).not.toBeNull();
        expect(await f(res!.x)).toBeGreaterThanOrEqual(target);
        expect(await f(res!.x - (res!.x * 2n) / 10_000n - 2n)).toBeLessThan(target);
      }),
      { numRuns: 300 },
    );
  });
});

describe("reasonOf", () => {
  it("never throws and never returns an empty string", () => {
    const cyclic: { cause?: unknown } = {};
    cyclic.cause = cyclic;
    const hostile = fc.oneof(
      fc.anything(),
      fc.record({ data: fc.string().map((s) => "0x" + s), cause: fc.anything(), message: fc.anything(), shortMessage: fc.anything(), details: fc.anything() }),
      fc.constant(Object.create(null)),
      fc.constant({ get message(): string { throw new Error("getter"); } }),
      fc.constant(cyclic),
    );
    fc.assert(
      fc.property(hostile, (e) => {
        const r = reasonOf(e);
        expect(typeof r).toBe("string");
        expect(r.length).toBeGreaterThan(0);
      }),
      { numRuns: 500 },
    );
  });
});

describe("value side invariants", () => {
  const C = A(0x5001), LENS = A(0x5002), Q = A(0x5003);
  const k = (a: Address, f: string) => `${a.toLowerCase()}:${f}`;
  function world(bal: bigint[], supply: bigint, unpriced: boolean[] = []) {
    const assets = bal.map((_, i) => A(0x6000 + i));
    const info: CompositeInfo = { index: 1, address: C, name: "P", symbol: "P", claimMask: 0n, assets: assets.map((a) => ({ address: a, symbol: a.slice(-2), decimals: 18 })) };
    const handlers: Record<string, Handler> = {
      [k(C, "assets")]: () => assets,
      [k(C, "claimMask")]: () => 0n,
      [k(C, "totalSupply")]: () => supply,
      [k(C, "previewRedeem")]: (c) => bal.map((b) => (b * (c.args![0] as bigint)) / supply),
      [k(C, "previewMint")]: (c) => bal.map((b) => ceilDiv(b * (c.args![0] as bigint), supply)),
      [k(LENS, "earnedMany")]: () => revert(),
      ...Object.fromEntries(assets.flatMap((a, i) => [[k(a, "balanceOf"), () => bal[i]!], [k(a, "decimals"), () => 18]])),
    };
    const quote = async (side: "sell" | "buy", asset: Address, amt: bigint): Promise<QuoteResult> =>
      unpriced[assets.indexOf(asset)]
        ? { ok: false, side, asset, amountAsset: amt, confidence: "none", reason: "pool unknown" }
        : { ok: true, side, asset, amountAsset: amt, amountHype: amt, priceImpactBps: 30, block: 1n, stale: false, confidence: "medium", hops: [], route: "m", notes: [] };
    const prices: PriceSource = {
      quoteSell: (a, n) => quote("sell", a, n),
      quoteBuy: (a, n) => quote("buy", a, n),
      assetPricing: async (a) => ({ asset: a, priceable: true, confidence: "medium", routes: [], reasons: [], skippedPools: [] }),
    };
    const calc = new ValueCalculator(fakeReader({ handlers }), { stateView: PINNED.stateView, quoter: Q, lens: LENS }, prices, 3);
    return { calc, info };
  }
  const supply = big(2n * 10n ** 15n, 10n ** 27n);
  const bals = fc.array(big(0n, 10n ** 27n), { minLength: 1, maxLength: 6 });

  it("redeem <= balance, mint - redeem in {0,1}, monotone in shares", async () => {
    await fc.assert(
      fc.asyncProperty(bals, supply, big(1n, 10_000n), big(1n, 10_000n), async (bal, sup, p, q) => {
        const [lo, hi] = p < q ? [p, q] : [q, p];
        const [s1, s2] = [ceilDiv(sup * lo, 10_000n), ceilDiv(sup * hi, 10_000n)];
        const { calc, info } = world(bal, sup);
        const h = await calc.inspect(info, 1n);
        const r1 = await calc.redeemSide(info, h, s1);
        const m1 = await calc.mintSide(info, h, s1);
        const r2 = await calc.redeemSide(info, h, s2);
        const m2 = await calc.mintSide(info, h, s2);
        bal.forEach((b, i) => {
          expect(r2.amounts![i]).toBeLessThanOrEqual(b);
          expect([0n, 1n]).toContain(m1.amounts![i]! - r1.amounts![i]!);
          expect(r1.amounts![i]).toBeLessThanOrEqual(r2.amounts![i]!);
          expect(m1.amounts![i]).toBeLessThanOrEqual(m2.amounts![i]!);
        });
      }),
      { numRuns: 100 },
    );
  });

  it("total is null when any leg is unpriceable or none priced, otherwise the exact sum", async () => {
    await fc.assert(
      fc.asyncProperty(bals, supply, fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }), async (bal, sup, unpriced) => {
        const { calc, info } = world(bal, sup, unpriced);
        const side = await calc.redeemSide(info, await calc.inspect(info, 1n), sup / 2n);
        const nonZero = side.amounts!.map((a) => a > 0n);
        if (nonZero.some((nz, i) => nz && unpriced[i]) || !nonZero.includes(true)) {
          expect(side.totalHype).toBeNull();
          expect(side.confidence).toBe("none");
          expect(side.decisionGrade).toBe(false);
        } else expect(side.totalHype).toBe(side.amounts!.reduce((a, b) => a + b, 0n));
      }),
      { numRuns: 200 },
    );
  });
});
