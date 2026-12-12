import { getAddress, keccak256, parseEther, type Address, type PublicClient } from "viem";
import { describe, expect, it } from "vitest";
import { assertZapCode, cheaperWay, main, unitCost, parseBotArgs, plan, priceTime, readNote, worthOpening, writeNote } from "../src/pour-bot.js";

const A = getAddress("0x00000000000000000000000000000000000000a1");
const B = getAddress("0x00000000000000000000000000000000000000b2");
const gwei = 10n ** 9n;

describe("the bot's small decisions", () => {
  it("the note says everything needed to make the list again", () => {
    expect(readNote(writeNote(12n, [B, A, A]))).toEqual({ fromBlock: 12n, exclude: [A, B] });
    expect(readNote(writeNote(0n, []))).toEqual({ fromBlock: 0n, exclude: [] });
    expect(writeNote(12n, [B, A])).toBe(writeNote(12n, [A, B.toLowerCase() as Address]));
    for (const bad of ["", "list", "krater-list-1 from=1 exclude=0x12", "krater-list-1 from=1 exclude= and more"]) expect(() => readNote(bad)).toThrow();
  });
  it("knows when the sale pays enough", () => {
    const r = { start: 1000n, end: 2000n, startPrice: 250n, endPrice: 1500n };
    const at = (t: bigint) => r.startPrice + ((r.endPrice - r.startPrice) * (t - r.start)) / (r.end - r.start); // KraterPour.priceOf
    expect(priceTime(r, 100n)).toBe(1000n);
    for (let p = 251n; p < 1498n; p++) {
      const t = priceTime(r, p)!;
      expect(at(t)).toBeGreaterThanOrEqual(p);
      expect(at(t - 1n)).toBeLessThan(p);
    }
    expect(priceTime(r, 1500n)).toBeUndefined();
    expect(priceTime(r, 9999n)).toBeUndefined();
  });
  it("waits for more HYPE when sending would eat too much of it", () => {
    expect(worthOpening(parseEther("0.1"), 100, gwei / 2n, 0n)).toBe(true); // 0.004 HYPE of gas
    expect(worthOpening(parseEther("0.1"), 1000, gwei / 2n, 0n)).toBe(false); // 0.04
    expect(worthOpening(parseEther("1"), 1000, gwei / 2n, 0n)).toBe(true);
    expect(worthOpening(parseEther("0.1"), 1000, gwei / 2n, 36n * 3600n)).toBe(true); // after a day and a half it accepts up to half
    expect(worthOpening(parseEther("0.1"), 2000, gwei / 2n, 36n * 3600n)).toBe(false);
    expect(worthOpening(parseEther("0.1"), 100_000, gwei / 2n, 54n * 3600n)).toBe(true); // before buying stops after 3 days
  });
  it("is strict about its arguments and has no live mode", async () => {
    const ok = ["--target", "fork", "--pour", A, "--from-block", "5"];
    expect(parseBotArgs(ok, {})).toMatchObject({ pour: A, fromBlock: 5n, exclude: [], maxBuy: parseEther("5"), maxDay: parseEther("10"), maxGasPrice: 5n * gwei, wait: 0n });
    expect(() => parseBotArgs([...ok, "--max-buy", "-1"], {})).toThrow(/number/);
    expect(() => parseBotArgs([...ok, "--max-buy", "1e9"], {})).toThrow(/number/);
    expect(parseBotArgs([...ok, "--trust", `4:0x${"ab".repeat(32)}`], {}).trust).toEqual([{ id: 4n, root: `0x${"ab".repeat(32)}` }]);
    expect(() => parseBotArgs([...ok, "--trust", "4"], {})).toThrow(/round:root/);
    expect(() => parseBotArgs([...ok, "--live", "yes"], {})).toThrow(/unknown argument/);
    expect(() => parseBotArgs(ok, { ELYSIUM_FORK_URL: "https://example.org" })).toThrow(/local/);
    expect(await main(ok, { DRY_RUN: "false" })).toBe(1);
  });
  it("refuses another chain or another contract", async () => {
    const cfg = { pour: A, fromBlock: 1n, exclude: [], step: 10n, maxBuy: 1n, maxDay: 1n, maxGasPrice: 1n };
    await expect(plan({ getChainId: async () => 1 } as never, cfg)).rejects.toThrow(/wrong chain/);
    await expect(plan({ getChainId: async () => 99901, readContract: async () => B } as never, cfg)).rejects.toThrow(/not a KraterPour/);
  });
});

describe("the zap's code is checked before the bot uses it", () => {
  const zap = getAddress("0x8D92c4691A737840C7555Fc00FbbB84df5190490");
  const chain = (code: `0x${string}` | undefined) => ({ getCode: async () => code }) as unknown as PublicClient;

  it("accepts the code that matches the saved fingerprint", async () => {
    await expect(assertZapCode(chain("0x6001"), zap, keccak256("0x6001"))).resolves.toBeUndefined();
  });
  it("refuses other code than the saved one", async () => {
    await expect(assertZapCode(chain("0x6001"), zap)).rejects.toThrow(/zap .*code .*saved/i);
  });
  it("refuses an address with no code", async () => {
    await expect(assertZapCode(chain(undefined), zap)).rejects.toThrow(/no code/i);
  });
});

describe("cheaper-way buying: mint or the basket's own pool", () => {
  const gp = gwei;
  const way = (worst: bigint, gas = 400_000n, shares = 10n ** 18n) => ({ shares, worst, gas });
  it("a share's cost includes the gas and rounds up", () => {
    expect(unitCost(way(parseEther("1"), 0n), gp)).toBe(parseEther("1") + 1n);
    expect(unitCost(way(parseEther("1"), 1_000_000n), gp)).toBe(parseEther("1.001") + 1n);
    expect(unitCost(way(parseEther("1"), 0n, 2n * 10n ** 18n), gp)).toBe(parseEther("0.5") + 1n);
  });
  it("picks whichever costs less a share, gas included", () => {
    expect(cheaperWay(gp, way(parseEther("1")), way(parseEther("0.97")))).toMatchObject({ way: "pool" });
    expect(cheaperWay(gp, way(parseEther("1")), way(parseEther("1.02")))).toMatchObject({ way: "mint" });
    expect(cheaperWay(gp, way(parseEther("1")), way(parseEther("1")))).toMatchObject({ way: "mint", gapBps: 0 }); // a tie stays with minting
    // Cheaper HYPE but far more gas: minting wins.
    expect(cheaperWay(gp, way(parseEther("1"), 0n), way(parseEther("0.999"), 10_000_000n)).way).toBe("mint");
    // Compared per share, so a smaller pool purchase is not mistaken for a cheaper one.
    expect(cheaperWay(gp, way(parseEther("1"), 0n), way(parseEther("0.6"), 0n, 5n * 10n ** 17n)).way).toBe("mint");
    expect(cheaperWay(gp, way(parseEther("1"), 0n), way(parseEther("0.97"), 0n)).gapBps).toBe(299); // 300 bps, rounded down by the +1 wei
  });
  it("uses the pool when minting is closed, and waits with neither", () => {
    expect(cheaperWay(gp, undefined, way(1n))).toEqual({ way: "pool" });
    expect(cheaperWay(gp, way(1n), undefined)).toEqual({ way: "mint" });
    expect(cheaperWay(gp)).toEqual({ way: "none" });
  });
});
