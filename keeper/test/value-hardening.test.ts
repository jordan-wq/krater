// F1, F2, F3, F5, F13, shared pools, and calculator edge cases (mocked chain).
import { describe, expect, it } from "vitest";
import { zeroAddress, type Address } from "viem";
import { PINNED } from "../src/pinned.js";
import { sortedKey } from "../src/pricing/poolmath.js";
import type { PriceSource, QuoteOk, QuoteResult } from "../src/pricing/types.js";
import { fmtBps, fmtHype } from "../src/util.js";
import { ValueCalculator, type CompositeInfo } from "../src/value.js";
import { A, fakeReader, rateLimited, revert, type Handler } from "./helpers.js";

const C = A(0x5001), LENS = A(0x5002), Q = A(0x5003), X = A(0x6001), Y = A(0x6002);
const k = (a: Address, f: string) => `${a.toLowerCase()}:${f}`;
const E18 = 10n ** 18n;

interface Setup {
  assets?: Address[];
  bal?: bigint[];
  supply?: bigint;
  over?: Record<string, Handler>;
  probe?: (a: { to: Address }) => boolean;
  price?: (asset: Address, amt: bigint) => Partial<QuoteOk> | string;
}
function setup(o: Setup = {}) {
  const assets = o.assets ?? [X, Y];
  const bal = o.bal ?? assets.map((_, i) => BigInt(i + 1) * 1000n);
  const supply = o.supply ?? E18;
  const info: CompositeInfo = { index: 1, address: C, name: "T", symbol: "T", claimMask: 0n, assets: assets.map((a, i) => ({ address: a, symbol: "S" + i, decimals: 18 })) };
  const handlers: Record<string, Handler> = {
    [k(C, "assets")]: () => assets,
    [k(C, "claimMask")]: () => 0n,
    [k(C, "totalSupply")]: () => supply,
    [k(C, "previewRedeem")]: (c) => bal.map((b) => (supply === 0n ? 0n : (b * (c.args![0] as bigint)) / supply)),
    [k(C, "previewMint")]: (c) => bal.map((b) => (supply === 0n ? 0n : (b * (c.args![0] as bigint) + supply - 1n) / supply)),
    [k(LENS, "earnedMany")]: () => revert(),
    ...Object.fromEntries(assets.flatMap((a, i) => [[k(a, "balanceOf"), () => bal[i]!], [k(a, "decimals"), () => 18]])),
    ...o.over,
  };
  const quote = async (side: "sell" | "buy", asset: Address, amt: bigint): Promise<QuoteResult> => {
    const p = o.price?.(asset, amt) ?? {};
    if (typeof p === "string") return { ok: false, side, asset, amountAsset: amt, confidence: "none", reason: p };
    return { ok: true, side, asset, amountAsset: amt, amountHype: amt, priceImpactBps: 30, block: 5n, stale: false, confidence: "medium", hops: [], route: "mock", notes: [], ...p };
  };
  const prices: PriceSource = {
    quoteSell: (a, n) => quote("sell", a, n),
    quoteBuy: (a, n) => quote("buy", a, n),
    assetPricing: async (a) => ({ asset: a, priceable: true, confidence: "medium", routes: [], reasons: [], skippedPools: [] }),
  };
  const reader = fakeReader({ handlers, ...(o.probe ? { callSucceeds: o.probe } : {}) });
  const calc = new ValueCalculator(reader, { stateView: PINNED.stateView, quoter: Q, lens: LENS }, prices, 2);
  return { calc, info };
}
async function run(o: Setup = {}, shares = E18 / 10n) {
  const s = setup(o);
  const h = await s.calc.inspect(s.info, 5n);
  return { ...s, h, redeem: await s.calc.redeemSide(s.info, h, shares), mint: await s.calc.mintSide(s.info, h, shares) };
}

describe("F1: snapshot versus chain", () => {
  it("different assets() marks the composite broken and nothing is valued", async () => {
    const { h, redeem, mint } = await run({ over: { [k(C, "assets")]: () => [Y, X] } });
    expect(h.broken).toBe(true);
    expect([redeem.totalHype, mint.totalHype]).toEqual([null, null]);
  });
  it("different claimMask or decimals() makes the result non-decision-grade", async () => {
    for (const over of [{ [k(C, "claimMask")]: () => 1n }, { [k(X, "decimals")]: () => 6 }] as Record<string, Handler>[]) {
      const { redeem } = await run({ over });
      expect(redeem.decisionGrade).toBe(false);
      expect(redeem.confidence).toBe("low");
    }
  });
});

describe("F2: a transport error is never read as a revert", () => {
  it("rate-limited frozen probe: broken with rpc-error, no skipped-frozen leg", async () => {
    const { h, redeem } = await run({ probe: () => rateLimited() });
    expect(h.frozen).toEqual([]);
    expect(h.broken).toBe(true);
    expect(h.flags.some((f) => f.code === "rpc-error")).toBe(true);
    expect(h.flags.some((f) => f.code === "frozen-suspect")).toBe(false);
    expect(redeem.totalHype).toBeNull();
  });
  it("rate-limited balanceOf is rpc-error, not balanceOf-reverts", async () => {
    const { h } = await run({ over: { [k(Y, "balanceOf")]: () => rateLimited() } });
    expect(h.broken).toBe(true);
    expect(h.flags.map((f) => f.code)).toContain("rpc-error");
    expect(h.flags.map((f) => f.code)).not.toContain("balanceOf-reverts");
  });
  it("F13: a failing earnedMany read is reported, a reverting one is not", async () => {
    expect((await run()).h.flags).toEqual([]);
    const { h, redeem } = await run({ over: { [k(LENS, "earnedMany")]: () => rateLimited() } });
    expect(h.flags.map((f) => f.code)).toContain("rewards-unknown");
    expect(redeem.decisionGrade).toBe(false);
  });
});

describe("F3: no priced leg means no number", () => {
  it("assets empty", async () => {
    const { redeem } = await run({ assets: [], bal: [] });
    expect(redeem).toMatchObject({ totalHype: null, confidence: "none", complete: false, decisionGrade: false });
  });
  it("0 shares", async () => {
    const { redeem, mint } = await run({}, 0n);
    for (const s of [redeem, mint]) expect(s).toMatchObject({ totalHype: null, confidence: "none" });
  });
  it("all legs zero", async () => {
    const { redeem } = await run({ bal: [0n, 0n] });
    expect(redeem).toMatchObject({ totalHype: null, confidence: "none" });
    expect(redeem.reasons.join()).toMatch(/no leg was priced/);
  });
  it("all legs frozen", async () => {
    const { redeem } = await run({ probe: () => false });
    expect(redeem).toMatchObject({ totalHype: null, confidence: "none" });
    expect(redeem.forfeited).toHaveLength(2);
  });
  it("a zero-HYPE quote for a non-zero amount is unpriceable", async () => {
    const { redeem } = await run({ price: () => ({ amountHype: 0n }) });
    expect(redeem.totalHype).toBeNull();
    expect(redeem.legs.every((l) => l.status === "unpriceable")).toBe(true);
  });
  it("a stale quote is unpriceable", async () => {
    const { redeem } = await run({ price: () => ({ stale: true }) });
    expect(redeem.totalHype).toBeNull();
  });
});

describe("F5: health flags and the formula check", () => {
  it("a clean composite is decision-grade", async () => {
    const { redeem, mint } = await run();
    expect(redeem.decisionGrade).toBe(true);
    expect(mint.decisionGrade).toBe(true);
  });
  it("preview mismatch lowers confidence and is not decision-grade", async () => {
    const { redeem } = await run({ over: { [k(C, "previewRedeem")]: () => [100n, 201n] } });
    expect(redeem).toMatchObject({ confidence: "low", decisionGrade: false });
  });
  it("supply 0 reports that the formula was not checked", async () => {
    const { redeem } = await run({ supply: 0n, over: { [k(C, "previewRedeem")]: () => [1n, 1n] } });
    expect(redeem.reasons.join()).toMatch(/balance formula not checked/);
    expect(redeem.decisionGrade).toBe(false);
  });
  it("tiny supply (only the locked share) is not decision-grade", async () => {
    const { redeem } = await run({ supply: 10n ** 15n }, 10n ** 14n);
    expect(redeem.totalHype).not.toBeNull();
    expect(redeem).toMatchObject({ confidence: "low", decisionGrade: false });
  });
  it("unharvested rewards show up in the mint result", async () => {
    const { mint } = await run({ over: { [k(C, "claimMask")]: () => 3n, [k(LENS, "earnedMany")]: () => [5n] } });
    expect(mint.reasons.join()).toMatch(/unharvested-rewards/);
    expect(mint.decisionGrade).toBe(false);
  });
});

describe("legs that share a pool", () => {
  const key = sortedKey(zeroAddress, A(0x7777), 3000, 60);
  it("are downgraded and the total is not decision-grade", async () => {
    const { redeem } = await run({ price: () => ({ hops: [{ key, kind: "hookless" as const }] }) });
    expect(redeem).toMatchObject({ confidence: "low", decisionGrade: false });
    expect(redeem.legs.every((l) => l.quote!.notes.join().includes("shares a pool"))).toBe(true);
  });
});

describe("edges", () => {
  it("1 wei of shares: redeem has no value, mint rounds up to 1 unit per asset", async () => {
    const { redeem, mint } = await run({}, 1n);
    expect(redeem.totalHype).toBeNull();
    expect(mint.amounts).toEqual([1n, 1n]);
    expect(mint.totalHype).toBe(2n);
  });
  it("huge share amounts stay exact", async () => {
    const shares = 10n ** 40n;
    const { redeem } = await run({}, shares);
    expect(redeem.totalHype).toBe(3000n * (shares / E18));
  });
  it("one-asset composite", async () => {
    const { redeem } = await run({ assets: [X], bal: [5000n] });
    expect(redeem.totalHype).toBe(500n);
  });
});

describe("pool report and display (F13)", () => {
  const stateReads = (cost: bigint): Record<string, Handler> => ({
    [k(PINNED.stateView, "getSlot0")]: () => [1n << 96n, 0, 0, 0],
    [k(PINNED.stateView, "getLiquidity")]: () => 10n ** 24n,
    [k(Q, "quoteExactOutputSingle")]: () => [cost, 0n],
    [k(Q, "quoteExactInputSingle")]: () => [cost, 0n],
  });
  it("a zero buy cost is ignored, never divided by", async () => {
    const r = await run({ over: stateReads(0n) });
    const p = await r.calc.poolReport(r.info, r.h, E18 / 10n, r.redeem, r.mint);
    expect(p.buyCostHype).toBeNull();
    expect(p.buyRedeemBps).toBeNull();
    expect(p.reasons.join()).toMatch(/quote of zero/);
  });
  it("a redeem value of 0 is said out loud, not skipped silently", async () => {
    const r = await run({ over: stateReads(5n) });
    const p = await r.calc.poolReport(r.info, r.h, E18 / 10n, { ...r.redeem, totalHype: 0n }, r.mint);
    expect(p.reasons.join()).toMatch(/redeem value is 0/);
  });
  it("says how much cheaper the pool is than minting, and the other way round", async () => {
    const r = await run({ over: stateReads(240n) }); // minting 0.1 share costs 100 + 200 wei here
    expect(r.mint.totalHype).toBe(300n);
    expect((await r.calc.poolReport(r.info, r.h, E18 / 10n, r.redeem, r.mint)).buyMintBps).toBe(2000);
    const dear = await run({ over: stateReads(360n) });
    expect((await dear.calc.poolReport(dear.info, dear.h, E18 / 10n, dear.redeem, dear.mint)).buyMintBps).toBe(-2000);
    const closed = await dear.calc.poolReport(dear.info, dear.h, E18 / 10n, dear.redeem, { ...dear.mint, totalHype: null });
    expect(closed.buyMintBps).toBeNull();
    expect(closed.buyCostHype).toBe(360n);
  });
  it("never prints a negative zero", () => {
    expect(fmtHype(-1n, 6)).toBe("0.000000");
    expect(fmtHype(-(10n ** 18n), 2)).toBe("-1.00");
    expect(fmtBps(-0)).toBe("0");
  });
});
