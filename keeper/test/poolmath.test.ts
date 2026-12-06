import { describe, expect, it } from "vitest";
import { zeroAddress } from "viem";
import { midIn, midOut, poolId, shortfallBps, solveMinIn, sortedKey } from "../src/pricing/poolmath.js";
import { loadSnapshot } from "../src/snapshot.js";

const snapRaw = (await import("../../deployments/composites.elysium-99901.snapshot.json", { with: { type: "json" } })).default as {
  composites: { composite: `0x${string}`; hooklessPools: { quote: string; fee: number; tickSpacing: number; poolId: string }[] }[];
};

describe("pool id", () => {
  it("matches the snapshot pool id for every hookless native pool (independent derivation)", () => {
    let n = 0;
    for (const c of snapRaw.composites) {
      for (const p of c.hooklessPools) {
        if (p.quote !== "native") continue;
        expect(poolId(sortedKey(zeroAddress, c.composite, p.fee, p.tickSpacing))).toBe(p.poolId);
        n++;
      }
    }
    expect(n).toBeGreaterThan(10);
  });
});

describe("mid price math", () => {
  const sqrt = 1n << 96n; // price 1
  it("is identity at price 1", () => {
    expect(midOut(sqrt, true, 12345n)).toBe(12345n);
    expect(midOut(sqrt, false, 12345n)).toBe(12345n);
  });
  it("price 4 (sqrt 2): token0 -> 4x token1, token1 -> 1/4 token0", () => {
    const s = 2n << 96n;
    expect(midOut(s, true, 100n)).toBe(400n);
    expect(midOut(s, false, 100n)).toBe(25n);
    expect(midIn(s, true, 400n)).toBe(100n);
  });
  it("shortfall in bps", () => {
    expect(shortfallBps(10_000n, 9_970n)).toBe(30);
    expect(shortfallBps(0n, 5n)).toBeNull();
    expect(shortfallBps(1000n, 1100n)).toBe(-1000);
  });
});

describe("solveMinIn (exact-in search used for buys through Montra pools)", () => {
  // constant product x*y=k with 0.3% fee
  const X = 10n ** 21n, Y = 5n * 10n ** 20n;
  const f = async (dx: bigint) => {
    const d = (dx * 997n) / 1000n;
    return (Y * d) / (X + d);
  };
  it("finds an input that reaches the target and is within 1 bps of the minimum", async () => {
    for (const target of [10n ** 15n, 10n ** 18n, 10n ** 19n, 10n ** 20n]) {
      const calls: bigint[] = [];
      const res = await solveMinIn(async (x) => { calls.push(x); return f(x); }, target, 10n ** 15n, 10n ** 30n);
      expect(res).not.toBeNull();
      expect(await f(res!.x)).toBeGreaterThanOrEqual(target);
      // minimality: 2 bps less must fall short
      const less = res!.x - (res!.x * 2n) / 10_000n - 1n;
      expect(await f(less)).toBeLessThan(target);
      expect(calls.length).toBeLessThan(40);
    }
  });
  it("returns null when the pool can never reach the target", async () => {
    expect(await solveMinIn(f, Y, 10n ** 18n, 10n ** 24n)).toBeNull(); // wants the whole reserve
  });
});
