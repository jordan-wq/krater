// Regression tests for the security re-review (docs/adr/0004, "Re-review"). Numbers are the finding numbers.
import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, keccak256, toFunctionSelector, zeroAddress, type Address, type Hex } from "viem";
import { PINNED } from "../src/pinned.js";
import { OnchainPriceSource, type OnchainOptions } from "../src/pricing/onchain.js";
import { poolId, sortedKey, type PoolKey } from "../src/pricing/poolmath.js";
import type { PriceSource, QuoteResult } from "../src/pricing/types.js";
import { classifyError, makeGuard, makeReader, READ_METHODS } from "../src/reader.js";
import { resolveRegistry } from "../src/registry.js";
import { boot, readerFor } from "../src/runtime.js";
import { ValueCalculator, type CompositeInfo } from "../src/value.js";
import { A, fakeReader, revert, type Handler } from "./helpers.js";

const Q = A(0x1001), R = A(0x1002), L = A(0x1003), SV = PINNED.stateView, W = PINNED.whype, HOOK = A(0x2001);
const [T, U] = [A(0x3001), A(0x3002)] as const;
const k = (a: Address, f: string) => `${a.toLowerCase()}:${f}`;
const E18 = 10n ** 18n;
const DEEP = 10n ** 24n;

/** `liq` is what StateView reports (virtual); `depth` is what swaps actually execute against. Mid price is 1. */
interface Pool { key: PoolKey; liq: bigint; mult: bigint; depth: bigint }
const pool = (token: Address, o: Partial<Pool> & { fee?: number; ts?: number } = {}): Pool => ({
  key: sortedKey(zeroAddress, token, o.fee ?? 3000, o.ts ?? 60), liq: o.liq ?? DEEP, mult: o.mult ?? 9970n, depth: o.depth ?? o.liq ?? DEEP,
});
const second = (token: Address, o: Partial<Pool> = {}) => pool(token, { fee: 500, ts: 10, ...o });
const launch = (token: Address, quote: Address, o: Partial<Pool> = {}): Pool => ({
  key: sortedKey(quote, token, 0x800000, 200, HOOK), liq: o.liq ?? DEEP, mult: o.mult ?? 9970n, depth: o.depth ?? o.liq ?? DEEP,
});

function market(pools: Pool[], launches: Record<string, Pool> = {}, o: OnchainOptions = {}, over: Record<string, Handler> = {}, head = 500n) {
  const byId = new Map([...pools, ...Object.values(launches)].map((p) => [poolId(p.key) as string, p]));
  const out = (key: PoolKey, amt: bigint) => {
    const p = byId.get(poolId(key))!;
    const base = (amt * p.mult) / 10_000n;
    return base - (base * amt) / (p.depth + amt);
  };
  const handlers: Record<string, Handler> = {
    [k(SV, "getSlot0")]: (c) => [byId.has(c.args![0] as string) ? 1n << 96n : 0n, 0, 0, 0],
    [k(SV, "getLiquidity")]: (c) => byId.get(c.args![0] as string)?.liq ?? 0n,
    [k(Q, "quoteExactInputSingle")]: (c) => { const p = c.args![0] as { poolKey: PoolKey; exactAmount: bigint }; return [out(p.poolKey, p.exactAmount), 0n]; },
    [k(Q, "quoteExactOutputSingle")]: (c) => { const p = c.args![0] as { poolKey: PoolKey; exactAmount: bigint }; return [(p.exactAmount * 10_000n) / byId.get(poolId(p.poolKey))!.mult + 1n, 0n]; },
    [k(R, "quoteExactIn")]: (c) => out(c.args![0] as PoolKey, c.args![2] as bigint),
    [k(L, "buyFeeSchedule")]: () => [990000, 10000, 0n, 0n, 10000],
    [k(HOOK, "poolKey")]: (c) => Object.values(launches).find((p) => poolId(p.key) === c.args![0])!.key,
  };
  for (const t of [T, U]) {
    const l = launches[t];
    handlers[k(t, "hook")] = () => (l ? HOOK : revert());
    handlers[k(t, "poolId")] = () => (l ? poolId(l.key) : revert());
  }
  Object.assign(handlers, over);
  const r = fakeReader({ handlers, block: head });
  return new OnchainPriceSource(r, { quoter: Q, router: R, lens: L, stateView: SV, whype: W, hooks: new Set([HOOK.toLowerCase()]) }, o);
}
async function sell(src: OnchainPriceSource, asset: Address = T, amt = E18 / 100n, block = 500n) {
  const q = await src.quoteSell(asset, amt, { blockNumber: block });
  if (!q.ok) throw new Error(q.reason);
  return q;
}

afterEach(() => vi.unstubAllGlobals());

describe("#1 CCIP-Read", () => {
  const TOKEN = A(0xbad1);
  const EVIL = "https://attacker.invalid/{sender}/{data}";
  const lookup = (toFunctionSelector("OffchainLookup(address,string[],bytes,bytes4,bytes)") +
    encodeAbiParameters(
      [{ type: "address" }, { type: "string[]" }, { type: "bytes" }, { type: "bytes4" }, { type: "bytes" }],
      [TOKEN, [EVIL], "0x1234", "0xdeadbeef", "0x"],
    ).slice(2)) as Hex;

  it("a token reverting OffchainLookup is a revert: no request leaves for the attacker URL", async () => {
    const urls: string[] = [];
    let ethCalls = 0;
    vi.stubGlobal("fetch", async (input: unknown, init?: { body?: unknown }) => {
      const url = String(input instanceof Request ? input.url : input);
      urls.push(url);
      if (url.includes("attacker")) return new Response(JSON.stringify({ data: "0x01" }), { headers: { "content-type": "application/json" } });
      const body = JSON.parse(String(init?.body ?? (await (input as Request).text()))) as { id: number };
      const answer = ethCalls++ === 0 ? { error: { code: 3, message: "execution reverted", data: lookup } } : { result: "0x" }; // a followed callback would "succeed"
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, ...answer }), { headers: { "content-type": "application/json" } });
    });
    const ok = await readerFor("http://127.0.0.1:9", 2000).callSucceeds({ to: TOKEN, data: "0xa9059cbb", account: A(2) });
    expect(urls.filter((u) => u.includes("attacker"))).toEqual([]);
    expect(ok).toBe(false);
  });
});

describe("#2 planted pools", () => {
  it("a huge planted pool that gets the honest tier pruned cannot be medium", async () => {
    const q = await sell(market([pool(T, { liq: 10n ** 21n }), second(T, { liq: DEEP, mult: 9990n })]));
    expect(q.confidence).toBe("low");
    expect(q.notes.join()).toMatch(/not compared/);
  });
  it("large virtual reserves with no executable depth are low", async () => {
    const thin = { liq: DEEP, depth: 10n ** 19n }; // 10 HYPE really there
    const q = await sell(market([pool(T, thin), second(T, thin)]), T, 10n ** 15n);
    expect(q.confidence).toBe("low");
    expect(q.notes.join()).toMatch(/executable depth/);
  });
  it("a single pool has no independent price: low", async () => {
    const q = await sell(market([pool(T)]));
    expect(q.confidence).toBe("low");
    expect(q.notes.join()).toMatch(/no independent price/);
  });
  it("routes that share the launch pool are not independent", async () => {
    const q = await sell(market([pool(U), second(U)], { [T]: launch(T, U) }));
    expect(q.confidence).toBe("low");
    expect(q.notes.join()).toMatch(/no independent price/);
  });
  it("two independent, deep, agreeing routes are medium", async () => {
    expect((await sell(market([pool(T), second(T)]))).confidence).toBe("medium");
  });
});

describe("#5 errored discovery and reverting routes cap confidence at low", () => {
  const three = () => [pool(T), second(T), pool(T, { fee: 10_000, ts: 200 })];
  it("a reverting route", async () => {
    const broken = poolId(three()[2]!.key);
    const base = market(three());
    expect((await sell(base)).confidence).not.toBe("none");
    const src = market(three(), {}, {}, {
      [k(Q, "quoteExactInputSingle")]: (c) => {
        const p = c.args![0] as { poolKey: PoolKey; exactAmount: bigint };
        return poolId(p.poolKey) === broken ? revert() : [(p.exactAmount * 9970n) / 10_000n, 0n];
      },
    });
    const q = await sell(src);
    expect(q.notes.join()).toMatch(/other route failed/);
    expect(q.confidence).toBe("low");
  });
  it("a tier whose state read reverted", async () => {
    const pools = [pool(T), second(T)];
    const bad = poolId(sortedKey(zeroAddress, T, 100, 1));
    const ids = new Set(pools.map((p) => poolId(p.key) as string));
    const src = market(pools, {}, {}, {
      [k(SV, "getSlot0")]: (c) => (c.args![0] === bad ? revert() : [ids.has(c.args![0] as string) ? 1n << 96n : 0n, 0, 0, 0]),
    });
    expect((await sell(src)).confidence).toBe("low");
  });
});

describe("#6 WHYPE-quoted launch pools get the depth floor", () => {
  it("a thin TOKEN/WHYPE pool is low because of the floor", async () => {
    const q = await sell(market([], { [T]: launch(T, W, { liq: 10n ** 19n }) }), T, 10n ** 12n);
    expect(q.notes.join()).toMatch(/under the floor/);
    expect(q.confidence).toBe("low");
  });
});

describe("placeholder thresholds", () => {
  it("routes 40 bps apart are low", async () => {
    const q = await sell(market([pool(T), second(T, { mult: 9930n })]));
    expect(q.notes.join()).toMatch(/diverge/);
    expect(q.confidence).toBe("low");
  });
  it("a quote more than a few blocks old is kept but not decision-grade material", async () => {
    const q = await sell(market([pool(T), second(T)], {}, {}, {}, 510n), T, E18 / 100n, 500n);
    expect(q.confidence).toBe("low");
    expect(q.notes.join()).toMatch(/blocks old/);
  });
});

describe("#3 composite pool report", () => {
  const C = A(0x5001), LENS = A(0x5002);
  const info: CompositeInfo = { index: 1, address: C, name: "T", symbol: "T", claimMask: 0n, assets: [{ address: T, symbol: "X", decimals: 18 }] };
  async function report(over: Record<string, Handler>, liq = DEEP) {
    const handlers: Record<string, Handler> = {
      [k(C, "assets")]: () => [T],
      [k(C, "claimMask")]: () => 0n,
      [k(C, "totalSupply")]: () => E18,
      [k(C, "previewRedeem")]: () => [E18 / 10n],
      [k(C, "previewMint")]: () => [E18 / 10n],
      [k(T, "balanceOf")]: () => E18,
      [k(T, "decimals")]: () => 18,
      [k(LENS, "earnedMany")]: () => revert(),
      [k(SV, "getSlot0")]: () => [1n << 96n, 0, 0, 0],
      [k(SV, "getLiquidity")]: () => liq,
      [k(Q, "quoteExactOutputSingle")]: (c) => [((c.args![0] as { exactAmount: bigint }).exactAmount * 1003n) / 1000n, 0n],
      [k(Q, "quoteExactInputSingle")]: (c) => [((c.args![0] as { exactAmount: bigint }).exactAmount * 997n) / 1000n, 0n],
      ...over,
    };
    const quote = async (side: "sell" | "buy", asset: Address, amt: bigint): Promise<QuoteResult> =>
      ({ ok: true, side, asset, amountAsset: amt, amountHype: amt, priceImpactBps: 30, block: 5n, stale: false, confidence: "medium", hops: [], route: "m", notes: [] });
    const prices: PriceSource = {
      quoteSell: (a, n) => quote("sell", a, n),
      quoteBuy: (a, n) => quote("buy", a, n),
      assetPricing: async (a) => ({ asset: a, priceable: true, confidence: "medium", routes: [], reasons: [], skippedPools: [] }),
    };
    const calc = new ValueCalculator(fakeReader({ handlers }), { stateView: SV, quoter: Q, lens: LENS }, prices, 2);
    const r = await calc.size(info, await calc.inspect(info, 5n), E18 / 10n);
    expect(r.redeem.decisionGrade && r.mint.decisionGrade).toBe(true);
    return r.pool;
  }
  it("a deep pool with both quotes is decision-grade", async () => {
    expect((await report({})).decisionGrade).toBe(true);
  });
  it("no executable quotes: not decision-grade", async () => {
    const p = await report({ [k(Q, "quoteExactOutputSingle")]: () => revert(), [k(Q, "quoteExactInputSingle")]: () => revert() });
    expect(p.buyCostHype).toBeNull();
    expect(p.decisionGrade).toBe(false);
  });
  it("one missing quote: not decision-grade", async () => {
    expect((await report({ [k(Q, "quoteExactInputSingle")]: () => revert() })).decisionGrade).toBe(false);
  });
  it("a thin composite pool is graded low like a leg", async () => {
    const p = await report({}, 10n ** 19n);
    expect(p.decisionGrade).toBe(false);
    expect(p.reasons.join()).toMatch(/under the floor/);
  });
  it("large price impact in the composite pool is graded low", async () => {
    const p = await report({ [k(Q, "quoteExactOutputSingle")]: (c) => [((c.args![0] as { exactAmount: bigint }).exactAmount * 13n) / 10n, 0n] });
    expect(p.decisionGrade).toBe(false);
    expect(p.reasons.join()).toMatch(/impact/);
  });
});

describe("#4 proxy slots", () => {
  const IMPL_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
  const keys: Record<string, Address> = { poolManager: PINNED.poolManager, quoter: Q, lens: L, router: R, quoteRegistry: A(0x14), compositeFactory: A(0x15) };
  const REG = "0xf1e2fa75422f889e565f3142bdbf60b28dce2aa7";
  const handlers: Record<string, Handler> = {
    [`${REG}:get`]: (c) => keys[Buffer.from((c.args![0] as string).slice(2), "hex").toString().replace(/\0+$/, "")] ?? zeroAddress,
    [`${REG}:hooks`]: () => [HOOK],
    [k(Q, "poolManager")]: () => PINNED.poolManager,
    [k(R, "poolManager")]: () => PINNED.poolManager,
    [k(SV, "poolManager")]: () => PINNED.poolManager,
    [k(keys.compositeFactory!, "wrapped")]: () => W,
    [k(keys.compositeFactory!, "count")]: () => 1n,
  };
  const word = (a: Address) => `0x${"0".repeat(24)}${a.slice(2)}` as Hex;

  it("eth_getStorageAt is allowed", () => {
    expect(READ_METHODS.has("eth_getStorageAt")).toBe(true);
  });
  it("an implementation swap behind unchanged proxy code is refused", async () => {
    const r = { ...fakeReader({ handlers }), storageAt: async (a: Address, slot: Hex) => (a.toLowerCase() === W.toLowerCase() && slot === IMPL_SLOT ? word(A(0xe11)) : word(zeroAddress)) };
    await expect(resolveRegistry(r, { codehashPins: {} , slotPins: {} })).rejects.toThrow(/whype .*implementation slot/);
  });
  it("a pinned code hash covers the implementation too", async () => {
    const r = { ...fakeReader({ handlers }), storageAt: async (a: Address, slot: Hex) => (a.toLowerCase() === W.toLowerCase() && slot === IMPL_SLOT ? word(A(0xe11)) : word(zeroAddress)) };
    const zero = zeroAddress;
    await expect(
      resolveRegistry(r, { codehashPins: { "impl:whype": keccak256("0x6001") }, slotPins: { whype: { implementation: A(0xe11), admin: zero, beacon: zero } } }),
    ).rejects.toThrow(/impl:whype .*code hash/);
  });
});

describe("#8 revert evidence beats transport words", () => {
  it("code 3 with 'timeout' or '429' in the reason is a revert", () => {
    for (const text of ["execution reverted: timeout", "execution reverted: 429 too many requests"]) {
      const e = Object.assign(new Error(text), { code: 3, shortMessage: text });
      expect(classifyError(e), text).toBe("revert");
    }
  });
  it("revert data with such text is a revert", () => {
    const e = Object.assign(new Error("x"), { data: "0x08c379a0", shortMessage: "timed out" });
    expect(classifyError(e)).toBe("revert");
  });
  it("an HTTP 429 stays transport", () => {
    expect(classifyError(Object.assign(new Error("x"), { status: 429, data: "0x08c379a0" }))).toBe("transport");
  });
});

describe("#9 request budget is per window", () => {
  it("refills after the window", async () => {
    let now = 0;
    const g = makeGuard({ maxRequests: 2, windowMs: 1000, now: () => now });
    await g.run(async () => 1);
    await g.run(async () => 1);
    await expect(g.run(async () => 1)).rejects.toThrow(/request budget/);
    now = 1000;
    await expect(g.run(async () => 7)).resolves.toBe(7);
  });
});

describe("#10 endpoint checks", () => {
  const never = { reader: fakeReader(), crossReader: fakeReader() };
  it.each([
    ["https://node.example/v1/a", "https://node.example/v1/b"],
    ["https://node.example/", "https://NODE.example:443"],
    ["https://node.example/", "http://node.example./"],
    ["http://127.0.0.1:8545", "http://localhost:8545/x"],
  ])("cross-check %s vs %s is the same host", async (a, b) => {
    await expect(boot("rpc", { ELYSIUM_RPC_URL: a, ELYSIUM_CROSSCHECK_RPC_URL: b }, never)).rejects.toThrow(/same (host|endpoint)/);
  });
  it.each(["https://rpc.elysium.kinetiq.xyz", "http://127.0.0.1.attacker.example:8545", "http://10.0.0.5:8545"])("--target fork refuses %s", async (url) => {
    await expect(boot("fork", { ELYSIUM_FORK_URL: url }, never)).rejects.toThrow(/local/);
  });
});
