import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getAddress, parseEther } from "viem";
import { describe, expect, it } from "vitest";
import { cheaperOf, main, parseGapArgs, parseReadings, readingOf, summarize, type GapReading } from "../src/buy-gap.js";
import type { SizeReport } from "../src/value.js";

const C = getAddress("0x0000000000000000000000000000000000005001");
const D = getAddress("0x0000000000000000000000000000000000005002");
const E18 = 10n ** 18n;

const report = (mint: bigint | null, pool: bigint | null, dg = true): SizeReport =>
  ({
    shares: E18,
    redeem: { decisionGrade: dg, reasons: [] },
    mint: { legs: [], totalHype: mint, decisionGrade: dg && mint !== null, reasons: mint === null ? ["a part has no route"] : [] },
    pool: { buyCostHype: pool, decisionGrade: dg && mint !== null && pool !== null, reasons: pool === null ? ["no pool: not in Montra's site pool list"] : [] },
  }) as unknown as SizeReport;
const health = (broken = false) => ({ block: 7n, frozen: [], broken });
const reading = (over: Partial<GapReading>): GapReading => ({
  at: 1, block: "7", composite: C, symbol: "ELON", shares: E18.toString(), mintHype: "100", poolHype: "90", gapBps: 1000, cheaper: "pool", decisionGrade: true, frozen: 0, reasons: [], ...over,
});

describe("which way is cheaper", () => {
  it("compares the two prices and says when only one way works", () => {
    expect(cheaperOf(100n, 90n)).toBe("pool");
    expect(cheaperOf(90n, 100n)).toBe("mint");
    expect(cheaperOf(90n, 90n)).toBe("even");
    expect(cheaperOf(null, 90n)).toBe("pool-only");
    expect(cheaperOf(90n, null)).toBe("mint-only");
    expect(cheaperOf(null, null)).toBe("neither");
  });
  it("a reading has the gap as a share of the mint cost, positive when the pool is cheaper", () => {
    const r = readingOf({ address: C, symbol: "ELON" }, health(), report(parseEther("1"), parseEther("0.97")), 5);
    expect(r).toMatchObject({ gapBps: 300, cheaper: "pool", decisionGrade: true, mintHype: E18.toString(), block: "7", at: 5 });
    expect(readingOf({ address: C, symbol: "ELON" }, health(), report(parseEther("1"), parseEther("1.02")), 5).gapBps).toBe(-200);
  });
  it("says why a side failed the checks when only a part's quote was weak", () => {
    const rep = report(E18, E18 / 2n, false);
    (rep.mint as unknown as { legs: unknown[] }).legs = [
      { symbol: "wNVDAx", quote: { confidence: "low", notes: ["no independent price: no other deep route agrees"] } },
      { symbol: "OK", quote: { confidence: "medium", notes: [] } },
    ];
    const r = readingOf({ address: C, symbol: "MEGA" }, health(), rep, 5);
    expect(r.reasons.join()).toMatch(/wNVDAx quote is low: no independent price/);
    expect(r.reasons.join()).not.toMatch(/OK quote/);
  });
  it("no gap without both prices, and a broken basket never counts as minting", () => {
    const noPool = readingOf({ address: C, symbol: "X" }, health(), report(E18, null), 5);
    expect(noPool).toMatchObject({ gapBps: null, cheaper: "mint-only", decisionGrade: false });
    expect(noPool.reasons.join()).toMatch(/site pool list/);
    const broken = readingOf({ address: C, symbol: "X" }, health(true), report(E18, E18 / 2n), 5);
    expect(broken).toMatchObject({ mintHype: null, cheaper: "pool-only", decisionGrade: false, gapBps: null });
    expect(broken.reasons[0]).toMatch(/broken/);
    expect(readingOf({ address: C, symbol: "X" }, health(), report(0n, 5n), 5).gapBps).toBeNull(); // never divides by zero
  });
});

describe("how often the pool was cheaper", () => {
  it("counts only readings that passed every check, per basket and size", () => {
    const rows = summarize([
      reading({ at: 1, gapBps: 100 }),
      reading({ at: 2, gapBps: -50, cheaper: "mint" }),
      reading({ at: 3, gapBps: 300 }),
      reading({ at: 4, gapBps: 900, decisionGrade: false }), // a big gap on a thin pool does not count
      reading({ at: 5, mintHype: null, gapBps: null, cheaper: "pool-only", decisionGrade: false }),
      reading({ at: 6, composite: D, symbol: "MEGA", gapBps: 20 }),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ symbol: "ELON", readings: 5, compared: 3, poolCheaper: 2, mintCheaper: 1, poolOnly: 1, medianGapBps: 100, bestGapBps: 300, first: 1, last: 5 });
    expect(rows[0]).toMatchObject({ priced: 4, pricedPoolCheaper: 3, pricedMedianGapBps: 200 }); // the thin-pool reading counts here only
    expect(rows[1]).toMatchObject({ symbol: "MEGA", compared: 1, medianGapBps: 20 });
    expect(summarize([reading({ gapBps: 10 }), reading({ gapBps: 31 })])[0]!.medianGapBps).toBe(21);
    expect(summarize([reading({ decisionGrade: false })])[0]).toMatchObject({ compared: 0, medianGapBps: null, bestGapBps: null });
  });
  it("reads its own file back and refuses anything else", () => {
    const rs = [reading({}), reading({ at: 2 })];
    expect(parseReadings(rs.map((r) => JSON.stringify(r)).join("\n") + "\n")).toEqual(rs);
    expect(() => parseReadings('{"hello":1}')).toThrow(/line 1/);
    expect(() => parseReadings("not json")).toThrow();
  });
  it("prints a summary from a file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gap-"));
    const file = join(dir, "r.jsonl");
    writeFileSync(file, JSON.stringify(reading({})) + "\n");
    expect(await main(["--summary", file], {})).toBe(0);
    expect(await main(["--summary", join(dir, "missing.jsonl")], {})).toBe(1);
  });
});

describe("its arguments", () => {
  it("is strict", () => {
    expect(parseGapArgs(["--target", "fork"], {})).toMatchObject({ target: "fork", sizes: [E18 / 10n, E18], rounds: 1, everyMin: 10 });
    expect(parseGapArgs(["--target", "rpc", "--rounds", "6", "--every", "30", "--out", "r.jsonl", "--composite", "3"], {})).toMatchObject({ rounds: 6, everyMin: 30, out: "r.jsonl", only: 3 });
    expect(() => parseGapArgs(["--target", "rpc", "--rounds", "6"], {})).toThrow(/needs --out/);
    expect(() => parseGapArgs(["--target", "rpc", "--every", "0"], {})).toThrow(/at least 1/);
    expect(() => parseGapArgs(["--target", "rpc", "--sizes", "-1"], {})).toThrow(/bad size/);
    expect(() => parseGapArgs(["--target", "rpc", "--live", "yes"], {})).toThrow(/unknown argument/);
    expect(() => parseGapArgs(["--target"], {})).toThrow(/needs a value/);
  });
});
