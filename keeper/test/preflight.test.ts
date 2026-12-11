import { describe, expect, it } from "vitest";
import { judge, largestSale, type Facts } from "../src/preflight.js";
import { A } from "./helpers.js";

const ONE = 10n ** 18n;
const leg = { symbol: "STOCK", asset: A(1), poolMidHype: ONE, second: { ok: true as const, hype: ONE }, depthHype: 10n * ONE };
const good: Facts = { isComposite: true, broken: false, frozen: [], harvestOk: true, mintCostHype: 2n * ONE, legs: [leg, { ...leg, symbol: "OTHER", asset: A(2) }] };
const withLeg = (o: Partial<Facts["legs"][number]>): Facts => ({ ...good, legs: [{ ...leg, ...o }] });

describe("the season basket check", () => {
  it("suggests the cost of one share as the first price", () => {
    const v = judge(good, 300);
    expect(v.problems).toEqual([]);
    expect(v.firstPrice).toBe(2n * ONE);
  });
  const refuses = (f: Facts, why: RegExp) => {
    const v = judge(f, 300);
    expect(v.firstPrice).toBeNull();
    expect(v.problems.join()).toMatch(why);
  };
  it("refuses something that is not a Montra basket", () => refuses({ ...good, isComposite: false }, /not a Montra basket/));
  it("refuses a broken basket", () => refuses({ ...good, broken: true }, /could not be checked/));
  it("refuses a frozen token", () => refuses({ ...good, frozen: ["STOCK"] }, /frozen/));
  it("refuses when rewards cannot be collected, since minting would fail", () => refuses({ ...good, harvestOk: false }, /mint/));
  it("refuses when a part has no price", () => refuses({ ...good, mintCostHype: null }, /no price/));
  it("refuses when a pool price is missing, so nothing was compared", () => refuses(withLeg({ poolMidHype: null }), /STOCK.*pool price/));
  it("refuses when the two prices disagree, in either direction", () => {
    refuses(withLeg({ second: { ok: true, hype: (ONE * 104n) / 100n } }), /STOCK.*disagree/);
    refuses(withLeg({ second: { ok: true, hype: (ONE * 96n) / 100n } }), /STOCK.*disagree/);
  });
  it("says so when a part is priced through a Nest pool", () => {
    const v = judge(withLeg({ hooked: true }), 300);
    expect(v.firstPrice).toBe(2n * ONE);
    expect(v.warnings.join()).toMatch(/STOCK.*Nest/);
  });
  it("refuses a Nest pool price with nothing to compare it with", () => refuses(withLeg({ hooked: true, second: { ok: false, why: "no HyperCore market" } }), /STOCK.*Nest/));
  it("warns, but still suggests, when a part has only one price", () => {
    const v = judge(withLeg({ second: { ok: false, why: "no HyperCore market" } }), 300);
    expect(v.firstPrice).toBe(2n * ONE);
    expect(v.warnings.join()).toMatch(/STOCK.*one price only.*no HyperCore market/);
  });
});

describe("how much a pool can take", () => {
  // Impact grows 1 bps per unit sold: the largest sale under 500 bps is 499 units.
  const quote = async (n: bigint) => ({ hype: n * 2n, impactBps: Number(n) });
  it("finds the largest sale under the limit", async () => {
    const got = (await largestSale(quote, 10n, 500))!;
    expect(got).toBeGreaterThan(960n);
    expect(got).toBeLessThanOrEqual(998n);
  });
  it("is zero when even the first sale moves the price too far", async () => {
    expect(await largestSale(async () => ({ hype: 5n, impactBps: 900 }), 10n, 500)).toBe(0n);
  });
  it("is unknown when the pool cannot be quoted", async () => {
    expect(await largestSale(async () => null, 10n, 500)).toBeNull();
  });
});
