import { describe, expect, it } from "vitest";
import type { DayReading, TokenReading } from "../src/depth/measure.js";
import { amounts, bestMix, candidates, type Candidate } from "../src/depth/mix.js";
import { A } from "./helpers.js";

const E = 10n ** 18n;
const TODAY = "2026-12-31";
const ago = (n: number) => new Date(Date.parse(TODAY) - n * 86_400_000).toISOString().slice(0, 10);
const hype = (n: number) => (BigInt(n) * E).toString();

const reading = (n: number, depth: number, over: Partial<TokenReading> = {}): TokenReading => ({
  address: A(n), symbol: `T${n}`, decimals: 18, status: "ok", why: null, depthWei: hype(depth), midWei: hype(1),
  firstPool: `p${n}`, route: null, frozen: "no", paysRewards: false, gapBps: null, ...over,
});
const failed = (n: number) => reading(n, 0, { status: "unknown", why: "timed out", depthWei: null, midWei: null });
const day = (daysAgo: number, tokens: TokenReading[], shared: DayReading["shared"] = []): DayReading =>
  ({ date: ago(daysAgo), block: "1", time: 0, tokens, shared });
/** Oldest first; the last reading is today's. */
const series = (readings: TokenReading[]) => readings.map((r, i) => day(readings.length - 1 - i, [r]));
const same = (count: number, r: TokenReading) => Array.from({ length: count }, () => r);

const cand = (n: number, depth: number | null, over: Partial<Candidate> = {}): Candidate => ({
  address: A(n), symbol: `T${n}`, decimals: 18, depthWei: depth === null ? null : BigInt(depth) * E,
  latestWei: depth === null ? null : BigInt(depth) * E, midWei: E, pool: `p${n}`, paysRewards: false, ...over,
});
const weights = (m: NonNullable<ReturnType<typeof bestMix>>) => m.parts.map((p) => p.weightBps);
const symbols = (m: NonNullable<ReturnType<typeof bestMix>>) => m.parts.map((p) => p.token.symbol);
const none = new Map<string, bigint>();

describe("candidates", () => {
  it("uses the lowest of the last 14 days", () => {
    const r = candidates(series([100, 40, 90, 100, 100, 100, 100, 100].map((d) => reading(1, d))), TODAY);
    expect(r.in).toHaveLength(1);
    expect(r.in[0]).toMatchObject({ depthWei: 40n * E, latestWei: 100n * E, midWei: E, pool: "p1" });
  });

  it("ignores readings older than 14 days", () => {
    const recent = series(same(7, reading(1, 100)));
    const r = candidates([day(14, [reading(1, 30)]), ...recent], TODAY);
    expect(r.in[0]?.depthWei).toBe(100n * E);
    expect(candidates([day(13, [reading(1, 30)]), ...recent], TODAY).in[0]?.depthWei).toBe(30n * E);
  });

  it("six readings are too few", () => {
    // Six files only: the other days of the window have none.
    const r = candidates(series(same(6, reading(1, 100))), TODAY);
    expect(r.in).toEqual([]);
    expect(r.out).toEqual([{ symbol: "T1", why: "fewer than 7 readings" }]);
    // The same day twice is still one reading.
    const twice = [...series(same(6, reading(1, 100))), day(0, [reading(1, 100)])];
    expect(candidates(twice, TODAY).in).toEqual([]);
  });

  it("unknown is not zero", () => {
    const ok = reading(1, 100);
    const r = candidates(series([...same(4, ok), failed(1), failed(1), ...same(3, ok)]), TODAY);
    expect(r.in[0]?.depthWei).toBe(100n * E);

    const late = candidates(series([...same(7, ok), failed(1)]), TODAY);
    expect(late.in).toEqual([]);
    expect(late.out).toEqual([{ symbol: "T1", why: "newest reading is unknown: timed out" }]);
  });

  it("a token missing from the newest file is out", () => {
    const r = candidates([day(0, []), ...Array.from({ length: 7 }, (_, i) => day(i + 1, [reading(1, 100)]))], TODAY);
    expect(r.out).toEqual([{ symbol: "T1", why: "not in the newest reading" }]);
  });

  it("frozen in the latest reading is out", () => {
    const r = candidates(series([...same(7, reading(1, 100)), reading(1, 100, { frozen: "yes" })]), TODAY);
    expect(r.out).toEqual([{ symbol: "T1", why: "frozen" }]);
  });

  it("under 25 HYPE is out", () => {
    expect(candidates(series(same(7, reading(1, 24))), TODAY).out).toEqual([{ symbol: "T1", why: "depth under 25 HYPE" }]);
    expect(candidates(series(same(7, reading(1, 25))), TODAY).in).toHaveLength(1);
  });

  it("no limit stays no limit", () => {
    const r = candidates(series(same(7, reading(1, 0, { depthWei: null }))), TODAY);
    expect(r.in[0]).toMatchObject({ depthWei: null, latestWei: null });
  });

  it("a shared pool keeps its lowest depth, and a never-read one takes the smallest member depth", () => {
    const tokens = [reading(1, 100, { firstPool: "s" }), reading(2, 60, { firstPool: "s" }), reading(3, 90, { firstPool: "u" })];
    const days = Array.from({ length: 7 }, (_, i) =>
      day(i, tokens, [{ poolId: "s", depthWei: i === 0 ? null : hype(i === 3 ? 70 : 200) }, { poolId: "u", depthWei: null }]));
    expect(candidates(days, TODAY).shared).toEqual(new Map([["s", 70n * E], ["u", 90n * E]]));
  });
});

describe("bestMix", () => {
  it("the cap binds", () => {
    const m = bestMix([cand(1, null), cand(2, 1000), cand(3, 100), cand(4, 100)], none)!;
    expect(weights(m)).toEqual([4000, 4000, 1000, 1000]);
    expect(m.capacityWei).toBe(1000n * E);
    expect(m.limitedBy).toBe("T3, T4");
  });

  it("three tokens at least", () => {
    expect(bestMix([cand(1, null), cand(2, 1_000_000)], none)).toBeNull();
    expect(bestMix([], none)).toBeNull();
  });

  it("shared pool limits its members together", () => {
    const c = [cand(1, 100, { pool: "s" }), cand(2, 100, { pool: "s" }), cand(3, null), cand(4, 100)];
    const m = bestMix(c, new Map([["s", 100n * E]]))!;
    const behind = m.parts.filter((p) => p.token.pool === "s").reduce((a, p) => a + p.weightBps, 0);
    expect((m.capacityWei * BigInt(behind)) / 10_000n).toBeLessThanOrEqual(100n * E);
    expect(weights(m).reduce((a, b) => a + b, 0)).toBe(10_000);
    expect(m.capacityWei).toBeLessThan(bestMix(c, none)!.capacityWei);
    expect(m.limitedBy).toContain("shared pool of T1, T2");
  });

  it("oneOf allows only one of the listed", () => {
    const HYPE = cand(1, null, { symbol: "HYPE" });
    const KNTQ = cand(2, 5000, { symbol: "KNTQ" });
    const c = [HYPE, KNTQ, cand(3, 100), cand(4, 100)];
    expect(symbols(bestMix(c, none)!)).toEqual(expect.arrayContaining(["HYPE", "KNTQ"]));
    const m = bestMix(c, none, { oneOf: [HYPE.address, KNTQ.address] })!;
    expect(symbols(m).filter((s) => s === "HYPE" || s === "KNTQ")).toHaveLength(1);
    expect(weights(m).reduce((a, b) => a + b, 0)).toBe(10_000);
  });

  it("no part is under 1%", () => {
    const c = [cand(1, 4000, { pool: "s" }), cand(2, 4000, { pool: "s" }), cand(3, 4000), cand(4, 1999)];
    const m = bestMix(c, new Map([["s", 4001n * E]]))!;
    expect(m.capacityWei).toBe(10_000n * E);
    expect(Math.min(...weights(m))).toBeGreaterThanOrEqual(100);
    expect(Math.max(...weights(m))).toBeLessThanOrEqual(4000);
    expect(weights(m).reduce((a, b) => a + b, 0)).toBe(10_000);
    for (const p of m.parts) expect((m.capacityWei * BigInt(p.weightBps)) / 10_000n).toBeLessThanOrEqual(p.token.depthWei!);
    const behind = m.parts.filter((p) => p.token.pool === "s").reduce((a, p) => a + p.weightBps, 0);
    expect((m.capacityWei * BigInt(behind)) / 10_000n).toBeLessThanOrEqual(4001n * E);
  });

  it("never more than 16 tokens, Montra's most", () => {
    const m = bestMix(Array.from({ length: 30 }, (_, i) => cand(i + 1, 100)), none)!;
    expect(m.parts).toHaveLength(16);
    expect(weights(m).reduce((a, b) => a + b, 0)).toBe(10_000);
    for (const w of weights(m)) expect((m.capacityWei * BigInt(w)) / 10_000n).toBeLessThanOrEqual(100n * E);
    expect(m.capacityWei).toBe(1600n * E);
  });
});

describe("amounts", () => {
  it("amounts are ascending by address and at least 1e6", () => {
    const parts = [
      { token: cand(9, 100), weightBps: 4000 },
      { token: cand(2, 100, { decimals: 8, midWei: 50n * E }), weightBps: 300 },
      { token: cand(5, 100, { midWei: 2n * E }), weightBps: 5700 },
    ];
    const r = amounts(parts);
    expect(r.assets).toEqual([A(2), A(5), A(9)]);
    expect(r.shareWei).toBeGreaterThan(E);
    expect(r.units[0]).toBe(1_000_000n);
    expect(r.units[1]).toBe((r.shareWei * 5700n) / 20_000n);
    expect(r.units[2]).toBe((r.shareWei * 4000n) / 10_000n);
  });

  it("keeps one share when every amount is large enough", () => {
    const r = amounts([{ token: cand(1, 100), weightBps: 10_000 }]);
    expect(r).toEqual({ shareWei: E, assets: [A(1)], units: [E] });
  });
});
