import { zeroAddress, type Abi } from "viem";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { measure, measureToken } from "../src/depth/measure.js";
import { poolId, sortedKey } from "../src/pricing/poolmath.js";
import type { QuoteResult } from "../src/pricing/types.js";
import { boot, type Runtime } from "../src/runtime.js";
import type { Info } from "../src/second-price.js";
import { loadSnapshot, type Snapshot } from "../src/snapshot.js";
import { ValueCalculator } from "../src/value.js";
import { A, fakeReader, revert } from "./helpers.js";

const E = 10n ** 18n;
const ASSET = A(0x10);

/** What a constant-product pool with a 0.30% fee pays for `amount`, and the shortfall against its mid price. */
const swap = (tokens: bigint, hype: bigint, amount: bigint) => {
  const into = (amount * 997n) / 1000n;
  const out = (hype * into) / (tokens + into);
  const mid = (hype * amount) / tokens;
  return { out, impact: mid === 0n ? 0 : Number(((mid - out) * 10_000n) / mid) };
};
const HOPS = [{ key: sortedKey(zeroAddress, ASSET, 3000, 60), kind: "hookless" as const }];
const quote = (amountAsset: bigint, amountHype: bigint, priceImpactBps: number | null, hops = HOPS): QuoteResult => ({
  ok: true, side: "sell", asset: ASSET, amountAsset, amountHype, priceImpactBps, block: 1n, stale: false, confidence: "medium", hops, route: "test route", notes: [],
});
const no = (amountAsset: bigint, reason: string): QuoteResult => ({ ok: false, side: "sell", asset: ASSET, amountAsset, confidence: "none", reason });
const pool = (tokens: bigint, hype: bigint) => async (n: bigint) => {
  const s = swap(tokens, hype, n);
  return s.out > 0n ? quote(n, s.out, s.impact) : no(n, "no route fills this size");
};
/** HYPE from the largest sale whose shortfall stays under 5%: x + 0.997a = 0.997x / 0.95. */
const exact = (tokens: bigint, hype: bigint) => swap(tokens, hype, (tokens * (99_700n - 95_000n) * 1000n) / (95_000n * 997n)).out;

const ok = async (decimals: number, sell: (n: bigint) => Promise<QuoteResult>) => {
  const r = await measureToken({ decimals }, sell);
  if (r.status !== "ok") throw new Error(`unknown: ${r.why}`);
  return r;
};
const within2pc = (got: bigint, want: bigint) => {
  expect(got).toBeGreaterThan((want * 98n) / 100n);
  expect(got).toBeLessThanOrEqual((want * 102n) / 100n);
};

describe("measureToken", () => {
  it("finds the largest sale under 5%", async () => {
    const r = await ok(18, pool(10_000n * E, 20_000n * E));
    within2pc(r.depthWei, exact(10_000n * E, 20_000n * E));
    expect(r.midWei).toBeGreaterThan((2n * E * 999n) / 1000n);
    expect(r.midWei).toBeLessThan((2n * E * 1001n) / 1000n);
    expect(r.hops).toEqual(HOPS);
    expect(r.route).toBe("test route");
  });

  it("an RPC failure mid-search is unknown", async () => {
    const good = pool(10_000n * E, 20_000n * E);
    let calls = 0;
    const r = await measureToken({ decimals: 18 }, async (n) => (++calls === 5 ? no(n, "transport error: timeout") : good(n)));
    expect(r).toEqual({ status: "unknown", why: "transport error: timeout" });
    expect(calls).toBe(5);
  });

  it("a thrown error mid-search is unknown", async () => {
    const good = pool(10_000n * E, 20_000n * E);
    let calls = 0;
    const r = await measureToken({ decimals: 18 }, async (n) => {
      if (++calls === 5) throw new Error("RPC transport error: 429");
      return good(n);
    });
    expect(r).toEqual({ status: "unknown", why: "RPC transport error: 429" });
  });

  it("no route is unknown with the reason", async () => {
    let calls = 0;
    const r = await measureToken({ decimals: 18 }, async (n) => (calls++, no(n, "no pool route found")));
    expect(r.status).toBe("unknown");
    expect(r).not.toHaveProperty("depthWei");
    expect(r.status === "unknown" && r.why).toContain("no pool route found");
    expect(calls).toBe(7); // the first size and six steps up
  });

  it("a cheap token is not cut short", async () => {
    const r = await ok(18, pool(10n ** 12n * E, 1000n * E));
    within2pc(r.depthWei, exact(10n ** 12n * E, 1000n * E));
  });

  it("a dust-sized first quote that fails steps up", async () => {
    const good = pool(10_000n * E, 20_000n * E);
    const r = await ok(18, async (n) => (n < E ? no(n, "no route fills this size") : good(n)));
    within2pc(r.depthWei, exact(10_000n * E, 20_000n * E));
  });

  it("too thin for the smallest sale is ok with depth 0", async () => {
    const r = await ok(18, async (n) => quote(n, n / 2n, 5_000));
    expect(r.depthWei).toBe(0n);
    expect(r.midWei).toBe(E);
    expect(r.hops).toEqual(HOPS);
  });

  it("null price impact is unknown", async () => {
    const r = await measureToken({ decimals: 18 }, async (n) => quote(n, n, null));
    expect(r).toEqual({ status: "unknown", why: "price impact unknown" });
  });
});

// ---- measure(), on a made-up chain ----

const [FACTORY, QUOTER, LENS, STATEVIEW, WHYPE, ROUTER, BASKET, BASKET2] = [A(1), A(2), A(3), A(4), A(5), A(6), A(7), A(8)];
const REG = "0xf1e2fa75422f889e565f3142bdbf60b28dce2aa7";
const [X, Y, Z] = [A(0x10), A(0x11), A(0x12)];
const HUB = A(0x20);
const hubKey = sortedKey(zeroAddress, HUB, 3000, 60);
const asset = (address: typeof X, symbol: string) => ({ address, symbol, decimals: 18 });
const snapshot: Snapshot = {
  chainId: 99901, factory: FACTORY, researchedBlock: 1n,
  composites: [
    { index: 0, address: BASKET, name: "one", symbol: "ONE", claimMask: 1n, assets: [asset(X, "X"), asset(Y, "Y"), asset(WHYPE, "WHYPE")] },
    { index: 1, address: BASKET2, name: "two", symbol: "TWO", claimMask: 0n, assets: [asset(Z, "Z")] },
  ],
};
const noInfo: Info = async () => {
  throw new Error("no HyperCore here");
};

function fakeRuntime(sell: (token: string, n: bigint) => QuoteResult): Runtime {
  const basket = (b: typeof X) => snapshot.composites.find((c) => c.address === b)!;
  const handlers: Record<string, (c: { args?: readonly unknown[] }) => unknown> = {
    [`${FACTORY}:isComposite`]: () => true,
    [`${REG}:get`]: () => ROUTER,
    [`${LENS}:earnedMany`]: () => revert(),
    [`${STATEVIEW}:getSlot0`]: () => [1n << 96n, 0, 0, 0],
    [`${QUOTER}:quoteExactInputSingle`]: (c) => {
      const { exactAmount } = (c.args as [{ exactAmount: bigint }])[0];
      return [swap(1000n * E, 1000n * E, exactAmount).out, 0n];
    },
  };
  for (const b of [BASKET, BASKET2]) {
    handlers[`${b}:assets`] = () => basket(b).assets.map((a) => a.address);
    handlers[`${b}:claimMask`] = () => basket(b).claimMask;
    handlers[`${b}:totalSupply`] = () => 100n * E;
  }
  for (const t of [X, Y, Z, WHYPE]) {
    // Z is held by no basket: nothing to probe.
    handlers[`${t}:balanceOf`] = () => (t === Z ? 0n : E);
    handlers[`${t}:decimals`] = () => 18;
    handlers[`${t}:l1Address`] = () => revert();
  }
  // Y cannot be moved out of its basket.
  const reader = fakeReader({ handlers, callSucceeds: (a) => a.to !== Y });
  const resolved = { addresses: { compositeFactory: FACTORY, quoter: QUOTER, lens: LENS }, stateView: STATEVIEW, whype: WHYPE } as unknown as Runtime["resolved"];
  const source = {
    setNames: () => {},
    assetPricing: async () => ({}),
    quoteSell: async (token: string, n: bigint) => sell(token, n),
  } as unknown as Runtime["source"];
  const calc = new ValueCalculator(reader, { stateView: STATEVIEW, quoter: QUOTER, lens: LENS }, source, 3);
  return { reader, resolved, source, calc, host: "test", maxHeadAgeSec: undefined, crossChecked: false, recheck: async () => {} };
}

describe("measure", () => {
  const now = new Date("2026-12-11T05:41:00Z");
  const two = [{ key: hubKey, kind: "hookless" as const }, ...HOPS];

  it("reads every token once, with its flags and the shared first pool", async () => {
    const rt = fakeRuntime((token, n) => {
      if (token === Z) return no(n, "no pool route found");
      const s = swap(10_000n * E, 10_000n * E, n);
      return quote(n, s.out, s.impact, two);
    });
    const day = await measure(rt, { snapshot, info: noInfo, now });
    expect(day).toMatchObject({ date: "2026-12-11", block: "1000" });
    expect(day.tokens.map((t) => [t.symbol, t.status, t.frozen, t.paysRewards])).toEqual([
      ["X", "ok", "no", true],
      ["Y", "ok", "yes", false],
      ["WHYPE", "ok", "no", false],
      ["Z", "unknown", "not-checked", false],
    ]);
    const [x, , whype, z] = day.tokens;
    expect(x).toMatchObject({ firstPool: poolId(hubKey), route: "test route", gapBps: null, why: null });
    expect(BigInt(x!.depthWei!)).toBeGreaterThan(0n);
    expect(whype).toMatchObject({ depthWei: null, midWei: E.toString(), firstPool: null, route: null, gapBps: null });
    expect(z).toMatchObject({ depthWei: null, midWei: null, firstPool: null, why: "no pool route found" });
    expect(day.shared).toHaveLength(1);
    expect(day.shared[0]!.poolId).toBe(poolId(hubKey));
    // 1000/1000 pool: a 5% move beyond the fee is about 52.6 HYPE in, 50 out.
    const depth = BigInt(day.shared[0]!.depthWei!);
    expect(depth).toBeGreaterThan(48n * E);
    expect(depth).toBeLessThan(51n * E);
  });

  it("a shared pool that cannot be read has no depth", async () => {
    const rt = fakeRuntime((_, n) => quote(n, n, 30, two));
    const simulate = rt.reader.simulate;
    rt.reader.simulate = async (c: { abi: Abi; address: typeof X; functionName: string }) => {
      if (c.address === QUOTER) throw new Error("fetch failed");
      return simulate(c);
    };
    const day = await measure(rt, { snapshot, info: noInfo, now });
    expect(day.shared).toEqual([{ poolId: poolId(hubKey), depthWei: null }]);
  });

  it("throws when nothing but wrapped HYPE could be read", async () => {
    const rt = fakeRuntime((_, n) => no(n, "transport error, price unknown"));
    await expect(measure(rt, { snapshot, info: noInfo, now })).rejects.toThrow(/no token could be measured/);
  });
});

describe.skipIf(process.env.ELYSIUM_FORK !== "true")("measure against a fork at block 18668106", () => {
  it("reads KNTQ and wrapped HYPE", { timeout: 3_600_000 }, async () => {
    const rt = await boot("fork");
    const path = fileURLToPath(new URL("../../deployments/composites.elysium-99901.snapshot.json", import.meta.url));
    const day = await measure(rt, { snapshot: loadSnapshot(path), info: noInfo, now: new Date() });
    const of = (a: string) => day.tokens.find((t) => t.address.toLowerCase() === a.toLowerCase())!;
    const kntq = of("0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0");
    expect(kntq.status).toBe("ok");
    expect(BigInt(kntq.depthWei!)).toBeGreaterThan(0n);
    expect(of(rt.resolved.whype)).toMatchObject({ status: "ok", depthWei: null });
    expect(day.tokens.filter((t) => t.gapBps !== null)).toEqual([]);
  });
});
