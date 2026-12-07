import { zeroAddress, type Address } from "viem";
import { describe, expect, it } from "vitest";
import { poolId, sortedKey } from "../src/pricing/poolmath.js";
import { loadSitePools, parseSitePools } from "../src/sitepools.js";
import { ValueCalculator, type CompositeInfo, type Health, type SideResult } from "../src/value.js";
import { A, fakeReader } from "./helpers.js";

const WHYPE = A(0x999);
const TOKEN = A(0x111);
const COMP = A(0xc0);
const E = 10n ** 18n;

const info: CompositeInfo = {
  index: 1, address: COMP, name: "T", symbol: "T", claimMask: 0n,
  assets: [{ address: TOKEN, symbol: "TOK", decimals: 18 }, { address: WHYPE, symbol: "WHYPE", decimals: 18 }],
};
const side = (kind: "redeem" | "mint"): SideResult => ({
  kind, shares: E, block: 100n, amounts: [10n * E, E], legs: [], totalHype: 2n * E, complete: true, forfeited: [],
  reasons: [], confidence: "medium", decisionGrade: true,
});
const health = (over: Partial<Health> = {}): Health => ({ composite: COMP, block: 100n, supply: E, balances: [E, E], frozen: [], broken: false, flags: [], ...over });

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
