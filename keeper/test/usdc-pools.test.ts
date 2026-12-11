import type { Address } from "viem";
import { describe, expect, it } from "vitest";
import type { PriceSource } from "../src/pricing/types.js";
import { LISTED, USDC, withUsdcPools } from "../src/usdc-pools.js";
import { A, fakeReader } from "./helpers.js";

const stateView = A(0x51), quoter = A(0x52);
const c = { stateView, addresses: { quoter } };
const token = LISTED[0]!.token;
const AMOUNT = 1_000_000n;
type Args = [{ poolKey: { currency0: Address } }];
const isHypePool = (a: Args) => BigInt(a[0].poolKey.currency0) === 0n;

/** Both pools quote one for one at their mid price (sqrt price 2^96). */
const reader = (q: { tokenLeg: bigint; hypeLeg: bigint }) => {
  const answer = (x: { args?: readonly unknown[] }) => [isHypePool(x.args as unknown as Args) ? q.hypeLeg : q.tokenLeg, 0n];
  return fakeReader({
    block: 77n,
    handlers: {
      [`${stateView}:getSlot0`]: () => [2n ** 96n, 0, 0, 0],
      [`${quoter}:quoteExactInputSingle`]: answer,
      [`${quoter}:quoteExactOutputSingle`]: answer,
    },
  });
};
const inner = { quoteSell: async () => "inner", quoteBuy: async () => "inner" } as unknown as PriceSource;

describe("tokens that trade through USDC", () => {
  it("is one of Montra's listed pools, priced in USDC", () => {
    expect(USDC).toBe("0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65");
    expect(LISTED.map((l) => l.symbol)).toContain("EQMU");
  });
  it("sells at the head block when none is given, and says how far under the pool price", async () => {
    const q = await withUsdcPools(inner, reader({ tokenLeg: 990_000n, hypeLeg: 980_000n }), c).quoteSell(token, AMOUNT);
    expect(q).toMatchObject({ ok: true, amountHype: 980_000n, block: 77n, priceImpactBps: 200, confidence: "low" });
  });
  it("quotes buying only when asked to: HYPE for USDC, USDC for the token", async () => {
    const r = reader({ tokenLeg: 1_010_000n, hypeLeg: 1_020_000n });
    expect(await withUsdcPools(inner, r, c).quoteBuy(token, AMOUNT)).toBe("inner");
    const q = await withUsdcPools(inner, r, c, { buys: true }).quoteBuy(token, AMOUNT, { blockNumber: 5n });
    expect(q).toMatchObject({ ok: true, side: "buy", amountHype: 1_020_000n, block: 5n, priceImpactBps: 200 });
  });
  it("refuses a buy the hook prices far from the pool", async () => {
    const q = await withUsdcPools(inner, reader({ tokenLeg: 1_100_000n, hypeLeg: 1_100_000n }), c, { buys: true }).quoteBuy(token, AMOUNT);
    expect(q).toMatchObject({ ok: false });
  });
  it("leaves every other token alone", async () => {
    const s = withUsdcPools(inner, reader({ tokenLeg: 1n, hypeLeg: 1n }), c, { buys: true });
    expect(await s.quoteSell(A(9), AMOUNT)).toBe("inner");
    expect(await s.quoteBuy(A(9), AMOUNT)).toBe("inner");
  });
});
