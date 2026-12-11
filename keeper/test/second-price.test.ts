import { describe, expect, it } from "vitest";
import { secondPrices, type Info } from "../src/second-price.js";
import { A, fakeReader, rateLimited, revert } from "./helpers.js";

const ROUTER = A(0xaa), WHYPE = A(0xbb), TOKEN = A(1), L1 = A(0x101);
const ONE = 10n ** 18n;
const NOW = 1_800_000_000_000;

const meta = {
  tokens: [
    { name: "USDC", index: 0, evmContract: null },
    { name: "STOCK", index: 7, evmContract: { address: L1 } },
    { name: "HYPE", index: 150, evmContract: null },
  ],
  universe: [
    { name: "@9", tokens: [7, 0] },
    { name: "@107", tokens: [150, 0] },
  ],
};
type Book = { time: number; levels: [{ px: string; sz: string }[], { px: string; sz: string }[]] };
const book = (bid: string, ask: string, size = "1000", time = NOW): Book => ({ time, levels: [[{ px: bid, sz: size }], [{ px: ask, sz: size }]] });
const api = (token: Book = book("99.9", "100.1"), hype: Book = book("49.99", "50.01")): Info => async (body) =>
  body.type === "spotMeta" ? meta : body.coin === "@9" ? token : hype;

const reader = (back = TOKEN) =>
  fakeReader({
    handlers: {
      [`${TOKEN}:l1Address`]: () => L1,
      [`${ROUTER}:calculateL2TokenAddress`]: () => back,
    },
  });
const one = async (r = reader(), info = api()) => (await secondPrices(r, info, { router: ROUTER, whype: WHYPE, assets: [TOKEN], now: NOW })).get(TOKEN.toLowerCase())!;

describe("the second price from HyperCore", () => {
  it("is the token's mid price in HYPE", async () => {
    expect(await one()).toEqual({ ok: true, hypePerToken: 2n * ONE }); // $100 / $50
  });
  it("WHYPE is HYPE", async () => {
    const m = await secondPrices(reader(), api(), { router: ROUTER, whype: WHYPE, assets: [WHYPE], now: NOW });
    expect(m.get(WHYPE.toLowerCase())).toEqual({ ok: true, hypePerToken: ONE });
  });
  const none = async (p: ReturnType<typeof one>, why: RegExp) => {
    const got = await p;
    expect(got.ok).toBe(false);
    expect(got.ok ? "" : got.why).toMatch(why);
  };
  it("gives none when the bridge does not map back to the token", () => none(one(reader(A(2))), /does not map back/));
  it("gives none for a token with no bridge address", () => none(one(fakeReader({ handlers: { [`${TOKEN}:l1Address`]: () => revert() } })), /no bridge address/));
  it("gives none when HyperCore lists no market for it", () => none(one(reader(), async (b) => (b.type === "spotMeta" ? { ...meta, universe: [meta.universe[1]!] } : book("1", "1"))), /no HyperCore market/));
  it("gives none for a wide spread", () => none(one(reader(), api(book("90", "110"))), /spread/));
  it("gives none for a thin book", () => none(one(reader(), api(book("99.9", "100.1", "0.01"))), /little to buy|depth/));
  it("gives none for an old answer", () => none(one(reader(), api(book("99.9", "100.1", "1000", NOW - 3_600_000))), /old/));
  it("marks a lookup that failed apart from a token with no market", async () => {
    const down = await one(reader(), async () => { throw new Error("down"); });
    expect(down).toMatchObject({ ok: false, failed: true });
    const rpc = await one(fakeReader({ handlers: { [`${TOKEN}:l1Address`]: () => rateLimited() } }));
    expect(rpc).toMatchObject({ ok: false, failed: true });
    const hype = await one(reader(), api(book("99.9", "100.1"), book("40", "60")));
    expect(hype).toMatchObject({ ok: false, failed: true });
    expect(await one(reader(A(2)))).not.toHaveProperty("failed");
  });
  it("gives none when the API is down, without failing the run", () => none(one(reader(), async () => { throw new Error("down"); }), /down/));
});
