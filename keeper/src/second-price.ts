// A second price for a token from HyperCore's public API (no key). It only ever warns: it never replaces our value and
// never fills a missing one. It is not a price you can sell at from Elysium, and the same issuer may move both.
import { parseAbi, parseUnits, type Address } from "viem";
import { reasonOf } from "./pricing/errors.js";
import { isTransportError, type Reader } from "./reader.js";

export type Info = (body: { type: string; coin?: string }) => Promise<unknown>;
/** `failed`: the lookup itself did not work, so it is not known whether there is a second price. */
export type Second = { ok: true; hypePerToken: bigint } | { ok: false; why: string; failed?: boolean };

// PLACEHOLDERS, not calibrated: when a HyperCore book is too poor to compare with.
const MAX_SPREAD_BPS = 100n;
const MIN_BID_USD = 1_000n; // bids within 2% of the mid
const MAX_AGE_MS = 60_000;

const ONE = 10n ** 18n;
const tokenAbi = parseAbi(["function l1Address() view returns (address)"]);
const routerAbi = parseAbi(["function calculateL2TokenAddress(address) view returns (address)"]);

interface Meta {
  tokens: { name: string; index: number; evmContract: { address: string } | null }[];
  universe: { name: string; tokens: [number, number] }[];
}
interface Book {
  time: number;
  levels: [{ px: string; sz: string }[], { px: string; sz: string }[]];
}

export const hyperliquid: Info = async (body) => {
  const res = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HyperCore API answered ${res.status}`);
  return res.json();
};

/** Dollar mid of one market, 18 decimals, or why the book is no good to compare with. */
async function midUsd(info: Info, coin: string, now: number): Promise<bigint | string> {
  const book = (await info({ type: "l2Book", coin })) as Book;
  const [bids, asks] = book.levels;
  if (!bids[0] || !asks[0]) return "the book has an empty side";
  if (Math.abs(now - book.time) > MAX_AGE_MS) return "the book is old";
  const bid = parseUnits(bids[0].px, 18), ask = parseUnits(asks[0].px, 18);
  const mid = (bid + ask) / 2n;
  if (mid <= 0n || ((ask - bid) * 10_000n) / mid > MAX_SPREAD_BPS) return "the spread is too wide";
  const depth = bids.filter((l) => parseUnits(l.px, 18) * 100n >= mid * 98n).reduce((s, l) => s + (parseUnits(l.px, 18) * parseUnits(l.sz, 18)) / ONE, 0n);
  if (depth < MIN_BID_USD * ONE) return "too little to buy it near that price (thin book depth)";
  return mid;
}

/** The market is matched by the bridge address the chain itself confirms, never by ticker name. Keys are lowercased. */
export async function secondPrices(r: Reader, info: Info, o: { router: Address; whype: Address; assets: readonly Address[]; now?: number }): Promise<Map<string, Second>> {
  const now = o.now ?? Date.now();
  const out = new Map<string, Second>();
  let market: Promise<{ meta: Meta; usdc: (token: number) => string | undefined; hype: bigint | string }> | undefined;
  const load = async () => {
    const meta = (await info({ type: "spotMeta" })) as Meta;
    const usdc = (token: number) => meta.universe.find((u) => u.tokens[0] === token && u.tokens[1] === 0)?.name;
    const hypes = meta.tokens.filter((t) => t.name === "HYPE");
    const coin = hypes.length === 1 ? usdc(hypes[0]!.index) : undefined;
    return { meta, usdc, hype: coin ? await midUsd(info, coin, now) : "no HYPE market" };
  };
  for (const asset of o.assets) {
    const set = (v: Second) => void out.set(asset.toLowerCase(), v);
    if (asset.toLowerCase() === o.whype.toLowerCase()) {
      set({ ok: true, hypePerToken: ONE });
      continue;
    }
    let l1: Address;
    try {
      l1 = (await r.read({ address: asset, abi: tokenAbi, functionName: "l1Address" })) as Address;
    } catch (e) {
      set(isTransportError(e) ? { ok: false, why: reasonOf(e), failed: true } : { ok: false, why: `no bridge address (${reasonOf(e)})` });
      continue;
    }
    try {
      const back = (await r.read({ address: o.router, abi: routerAbi, functionName: "calculateL2TokenAddress", args: [l1] })) as Address;
      if (back.toLowerCase() !== asset.toLowerCase()) {
        set({ ok: false, why: "the bridge does not map back to this token" });
        continue;
      }
      const { meta, usdc, hype } = await (market ??= load());
      const listed = meta.tokens.find((t) => t.evmContract?.address.toLowerCase() === l1.toLowerCase());
      const coin = listed && usdc(listed.index);
      if (!coin) set({ ok: false, why: "no HyperCore market" });
      else if (typeof hype === "string") set({ ok: false, why: `HYPE: ${hype}`, failed: true });
      else {
        const mid = await midUsd(info, coin, now);
        set(typeof mid === "string" ? { ok: false, why: mid } : { ok: true, hypePerToken: (mid * ONE) / hype });
      }
    } catch (e) {
      set({ ok: false, why: reasonOf(e), failed: true });
    }
  }
  return out;
}
