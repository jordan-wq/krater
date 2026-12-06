import { describe, expect, it } from "vitest";
import type { Address } from "viem";
import { PINNED } from "../src/pinned.js";
import type { PriceSource, QuoteResult } from "../src/pricing/types.js";
import { ValueCalculator, type CompositeInfo } from "../src/value.js";
import { A, fakeReader, revert, type Handler } from "./helpers.js";

const C = A(0x5001), LENS = A(0x5002), Q = A(0x5003);
const [X, Y, Z] = [A(0x6001), A(0x6002), A(0x6003)];
const info: CompositeInfo = {
  index: 1, address: C, name: "T", symbol: "T", claimMask: 0n,
  assets: [X, Y, Z].map((a, i) => ({ address: a, symbol: "ABC"[i]!, decimals: 18 })),
};
const bal = [1000n, 2000n, 3000n];
const supply = 10n ** 18n;

function reader(over: Record<string, Handler> = {}, cs?: (a: { to: Address }) => boolean) {
  const h: Record<string, Handler> = {
    [`${C.toLowerCase()}:assets`]: () => [X, Y, Z],
    [`${C.toLowerCase()}:claimMask`]: () => 0n,
    [`${C.toLowerCase()}:totalSupply`]: () => supply,
    [`${C.toLowerCase()}:previewRedeem`]: (c) => bal.map((b) => (b * (c.args![0] as bigint)) / supply),
    [`${C.toLowerCase()}:previewMint`]: (c) => bal.map((b) => (b * (c.args![0] as bigint) + supply - 1n) / supply),
    ...Object.fromEntries([X, Y, Z].map((a, i) => [`${a.toLowerCase()}:balanceOf`, () => bal[i]!])),
    ...Object.fromEntries([X, Y, Z].map((a) => [`${a.toLowerCase()}:decimals`, () => 18])),
    [`${LENS.toLowerCase()}:earnedMany`]: () => revert("not a launch token"),
    ...over,
  };
  return fakeReader({ handlers: h, callSucceeds: cs ? (a) => cs(a) : () => true });
}
// price: each asset sells at 2 HYPE-wei per unit and buys at 3
const prices = (unpriced: Address[] = []): PriceSource => ({
  async quoteSell(asset, amt): Promise<QuoteResult> {
    if (unpriced.includes(asset)) return { ok: false, side: "sell", asset, amountAsset: amt, confidence: "none", reason: "pool unknown" };
    return { ok: true, side: "sell", asset, amountAsset: amt, amountHype: amt * 2n, priceImpactBps: 30, block: 1n, stale: false, confidence: "high", hops: [], route: "mock", notes: [] };
  },
  async quoteBuy(asset, amt): Promise<QuoteResult> {
    if (unpriced.includes(asset)) return { ok: false, side: "buy", asset, amountAsset: amt, confidence: "none", reason: "pool unknown" };
    return { ok: true, side: "buy", asset, amountAsset: amt, amountHype: amt * 3n, priceImpactBps: 30, block: 1n, stale: false, confidence: "medium", hops: [], route: "mock", notes: [] };
  },
  async assetPricing(asset) { return { asset, priceable: !unpriced.includes(asset), confidence: "high", routes: [], reasons: [], skippedPools: [] }; },
});
const calc = (r: ReturnType<typeof reader>, p: PriceSource) => new ValueCalculator(r, { stateView: PINNED.stateView, quoter: Q, lens: LENS }, p, 2);

describe("ValueCalculator (mocked)", () => {
  it("redeem value = sum of previewRedeem amounts priced by sell quotes (bigint exact)", async () => {
    const r = reader(); const c = calc(r, prices());
    const h = await c.inspect(info, 5n);
    const s = await c.redeemSide(info, h, 10n ** 17n); // 0.1 share: amounts 100, 200, 300
    expect(s.amounts).toEqual([100n, 200n, 300n]);
    expect(s.totalHype).toBe((100n + 200n + 300n) * 2n);
    expect(s.complete).toBe(true);
    expect(s.reasons).toEqual([]);
  });

  it("mint cost = sum of buy quotes of previewMint amounts (rounded up)", async () => {
    const r = reader(); const c = calc(r, prices());
    const h = await c.inspect(info, 5n);
    const s = await c.mintSide(info, h, 1n); // ceil(bal*1/1e18) = 1 each
    expect(s.amounts).toEqual([1n, 1n, 1n]);
    expect(s.totalHype).toBe(9n);
  });

  it("an unpriceable asset makes the total null (no partial figure) and names the asset and reason", async () => {
    const r = reader(); const c = calc(r, prices([Y]));
    const h = await c.inspect(info, 5n);
    const s = await c.redeemSide(info, h, 10n ** 17n);
    expect(s.totalHype).toBeNull();
    expect(s.complete).toBe(false);
    expect(s).not.toHaveProperty("pricedHype"); // no partial sum is exposed
    expect(s.decisionGrade).toBe(false);
    expect(s.reasons.join(" ")).toContain(`${Y}`);
    expect(s.reasons.join(" ")).toContain("pool unknown");
    expect(s.confidence).toBe("none");
  });

  it("an amount that rounds to zero is not priced and not an error", async () => {
    const r = reader(); const c = calc(r, prices());
    const h = await c.inspect(info, 5n);
    const s = await c.redeemSide(info, h, 10n ** 15n); // 1, 2, 3 units
    const s2 = await c.redeemSide(info, h, 10n ** 14n); // 0, 0, 0 units
    expect(s.legs.every((l) => l.status === "priced")).toBe(true);
    expect(s2.legs.every((l) => l.status === "zero-amount")).toBe(true);
    expect(s2.totalHype).toBeNull(); // never "0 HYPE, high confidence"
    expect(s2.confidence).toBe("none");
  });

  it("a reverting balanceOf flags the composite as broken and nothing is valued", async () => {
    const r = reader({ [`${Y.toLowerCase()}:balanceOf`]: () => revert() });
    const c = calc(r, prices());
    const h = await c.inspect(info, 5n);
    expect(h.broken).toBe(true);
    expect(h.flags.some((f) => f.code === "balanceOf-reverts" && f.asset === Y)).toBe(true);
    const s = await c.redeemSide(info, h, 10n ** 17n);
    expect(s.totalHype).toBeNull();
    expect(s.reasons[0]).toMatch(/broken/);
  });

  it("a frozen suspect (transfer from the composite reverts) gives no total, lists the forfeit and is flagged", async () => {
    const r = reader({}, (a) => a.to !== Z);
    const c = calc(r, prices());
    const h = await c.inspect(info, 5n);
    expect(h.frozen).toEqual([2]);
    const s = await c.redeemSide(info, h, 10n ** 17n);
    expect(s.legs[2]!.status).toBe("skipped-frozen");
    expect(s.totalHype).toBeNull();
    expect(s.complete).toBe(false);
    expect(s.forfeited).toEqual([{ asset: Z, symbol: "C", amount: 300n }]);
    expect(h.flags.some((f) => f.code === "frozen-suspect")).toBe(true);
  });

  it("flags stranded rewards (earned, claim bit unset) and unharvested ones (bit set)", async () => {
    const r = reader({ [`${C.toLowerCase()}:claimMask`]: () => 2n, [`${LENS.toLowerCase()}:earnedMany`]: (c) => [c.args![0] === X ? 5n : c.args![0] === Y ? 7n : 0n] });
    const c = calc(r, prices());
    const h = await c.inspect({ ...info, claimMask: 2n }, 5n); // bit 1 = Y is marked
    expect(h.flags.find((f) => f.code === "stranded-rewards")?.asset).toBe(X);
    expect(h.flags.find((f) => f.code === "unharvested-rewards")?.asset).toBe(Y);
  });

  it("flags a preview that disagrees with the balance formula instead of trusting it", async () => {
    const r = reader({ [`${C.toLowerCase()}:previewRedeem`]: () => [100n, 200n, 301n] });
    const c = calc(r, prices());
    const h = await c.inspect(info, 5n);
    const s = await c.redeemSide(info, h, 10n ** 17n);
    expect(s.reasons.join(" ")).toMatch(/C: preview 301 != balance formula 300/);
  });

  it("a reverting previewRedeem yields a null value with the reason", async () => {
    const r = reader({ [`${C.toLowerCase()}:previewRedeem`]: () => revert("boom") });
    const c = calc(r, prices());
    const h = await c.inspect(info, 5n);
    const s = await c.redeemSide(info, h, 10n ** 17n);
    expect(s.totalHype).toBeNull();
    expect(s.reasons[0]).toMatch(/previewRedeem reverts/);
  });
});
