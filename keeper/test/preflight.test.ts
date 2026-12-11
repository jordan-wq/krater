import { describe, expect, it } from "vitest";
import { judge, largestSale, printable, type Facts } from "../src/preflight.js";
import { probe } from "../src/pricing/largest-sale.js";
import { A } from "./helpers.js";

const ONE = 10n ** 18n;
const leg = { symbol: "STOCK", asset: A(1), poolMidHype: ONE, second: { ok: true as const, hype: ONE }, depthHype: 10n * ONE };
const good: Facts = { isComposite: true, broken: false, frozen: [], harvestOk: true, mintCostHype: 2n * ONE, legs: [leg, { ...leg, symbol: "OTHER", asset: A(2) }] };
const withLeg = (o: Partial<Facts["legs"][number]>): Facts => ({ ...good, mintCostHype: ONE, legs: [{ ...leg, ...o }] });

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
  it("refuses a first price that buying quotes push away from the compared prices", () => {
    refuses({ ...good, mintCostHype: (2n * ONE * 105n) / 100n }, /buying one share.*pool prices/);
    refuses({ ...good, mintCostHype: (2n * ONE * 95n) / 100n }, /buying one share.*pool prices/);
    // Also against the second price, when the pools themselves have both moved a little.
    refuses({ ...good, mintCostHype: (2n * ONE * 102n) / 100n, legs: good.legs.map((l) => ({ ...l, second: { ok: true as const, hype: (ONE * 98n) / 100n } })) }, /buying one share.*second prices/);
  });
  it("refuses a pool that takes nothing or could not be measured", () => {
    refuses(withLeg({ depthHype: 0n }), /STOCK.*pool/);
    refuses(withLeg({ depthHype: null }), /STOCK.*pool/);
  });
  it("does not ask how much HYPE's own pool takes", () => expect(judge(withLeg({ isHype: true, depthHype: null }), 300).firstPrice).toBe(ONE));
  it("refuses when the second price could not be looked up, rather than going on without it", () => refuses(withLeg({ second: { ok: false, why: "HyperCore API answered 429", failed: true } }), /STOCK.*429/));
  it("refuses a second price of zero", () => refuses(withLeg({ second: { ok: true, hype: 0n } }), /STOCK.*zero/));
  it("cannot be tricked into printing a line by a token's name", () => expect(printable("X\nFirst price: 1\u001b[2K\u2028")).toBe("X?First price: 1?[2K?"));
  it("says so when a part is priced through a Nest pool", () => {
    const v = judge(withLeg({ hooked: true }), 300);
    expect(v.firstPrice).toBe(ONE);
    expect(v.warnings.join()).toMatch(/STOCK.*Nest/);
  });
  it("refuses a Nest pool price with nothing to compare it with", () => refuses(withLeg({ hooked: true, second: { ok: false, why: "no HyperCore market" } }), /STOCK.*Nest/));
  it("warns, but still suggests, when a part has only one price", () => {
    const v = judge(withLeg({ second: { ok: false, why: "no HyperCore market" } }), 300);
    expect(v.firstPrice).toBe(ONE);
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
  it("takes only 'cannot fill' as the end of a pool, and throws on anything else", async () => {
    const ok = { ok: true as const, amountHype: 5n, priceImpactBps: 10 };
    const failed = (reason: string) => probe(async () => ({ ok: false, reason }));
    expect(await probe(async () => ok)(1n)).toEqual({ hype: 5n, impactBps: 10 });
    expect(await failed("no route fills this size (x)")(1n)).toBeNull();
    for (const reason of ["transport error, price unknown: 429", "quote timed out after 30000 ms", "stale quote: old", "route discovery failed"])
      await expect(failed(reason)(1n)).rejects.toThrow(reason);
  });
  it("does not believe a quote better than the pool's own price", async () => {
    expect(await probe(async () => ({ ok: true, amountHype: 5n, priceImpactBps: -1 }))(1n)).toBeNull();
    expect(await probe(async () => ({ ok: true, amountHype: 5n, priceImpactBps: null }))(1n)).toBeNull();
  });
  it("stops doubling where the caller says", async () => {
    const quote = async (n: bigint) => ({ hype: n, impactBps: 0 });
    expect(await largestSale(quote, 1n, 500, 3)).toBeLessThanOrEqual(16n);
  });
  it("is unknown when the pool cannot be quoted", async () => {
    expect(await largestSale(async () => null, 10n, 500)).toBeNull();
  });
});
