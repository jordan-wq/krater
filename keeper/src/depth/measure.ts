/** One day's reading of how much of every basket token can be sold. Read-only. HYPE amounts are wei. */
import { parseAbi, stringToHex, zeroAddress, type Abi, type Address } from "viem";
import { stateViewAbi, v4QuoterAbi } from "../abis.js";
import { REGISTRY } from "../pinned.js";
import { largestSale } from "../preflight.js";
import { reasonOf } from "../pricing/errors.js";
import { eqAddr, midOut, poolId, probeImpactBps, type PoolKey } from "../pricing/poolmath.js";
import { MAX_PRICE_IMPACT_BPS } from "../pricing/thresholds.js";
import type { QuoteOk, QuoteResult } from "../pricing/types.js";
import type { Runtime } from "../runtime.js";
import { isTransportError, scrubUrls } from "../reader.js";
import { secondPrices, type Info } from "../second-price.js";
import { verifySnapshot, type Snapshot } from "../snapshot.js";
import { withUsdcPools } from "../usdc-pools.js";
import type { AssetInfo } from "../value.js";

export interface TokenReading {
  address: Address; symbol: string; decimals: number;
  status: "ok" | "unknown"; why: string | null;
  /** HYPE wei as a decimal string. null with status "ok" means no limit (wrapped HYPE). */
  depthWei: string | null;
  midWei: string | null;          // HYPE wei per whole token
  firstPool: string | null;       // poolId of the HYPE-side pool
  route: string | null;           // the quote's route text
  frozen: "no" | "yes" | "not-checked";
  paysRewards: boolean;
  gapBps: number | null;
}

export interface DayReading {
  date: string; block: string; time: number;   // date is YYYY-MM-DD (UTC)
  tokens: TokenReading[];
  shared: { poolId: string; depthWei: string | null }[];
}

/** "We could not find out", as opposed to "it cannot be sold" (as web/src/server/valuation.ts). */
const NOT_READ = /transport error|could not be read|timed out|time budget|request budget|stale quote/i;
const ONE = 10n ** 18n;
/** Enough for a token with billions of units per HYPE. */
const DOUBLINGS = 64;
const MAX_UINT128 = (1n << 128n) - 1n;
const registryGetAbi = parseAbi(["function get(bytes32) view returns (address)"]);

const short = (why: string) => scrubUrls(why).slice(0, 200);

type Measured =
  | { status: "ok"; depthWei: bigint; midWei: bigint; hops: QuoteOk["hops"]; route: string }
  | { status: "unknown"; why: string };

/** The largest sale of one token that moves its price less than 5%, fees counted. Any failed read makes it unknown. */
export async function measureToken(token: { decimals: number }, sell: (amount: bigint) => Promise<QuoteResult>): Promise<Measured> {
  const ask = async (amount: bigint) => {
    const r = await sell(amount);
    if (!r.ok) {
      if (NOT_READ.test(r.reason)) throw new Error(r.reason);
      return r;
    }
    if (r.priceImpactBps === null) throw new Error("price impact unknown");
    return { ...r, priceImpactBps: r.priceImpactBps };
  };
  const one = 10n ** BigInt(token.decimals);
  try {
    let start = one / 1000n || 1n;
    let first = await ask(start);
    // A sale too small to be quoted at all: try bigger ones.
    for (let i = 0; i < 6 && !first.ok; i++) first = await ask((start *= 1000n));
    if (!first.ok) return { status: "unknown", why: short(first.reason) };
    let passed: QuoteOk = first;
    const depthWei = await largestSale(
      async (n) => {
        const r = await ask(n);
        if (!r.ok) return null;
        if (r.priceImpactBps < MAX_PRICE_IMPACT_BPS) passed = r;
        return { hype: r.amountHype, impactBps: r.priceImpactBps };
      },
      start, MAX_PRICE_IMPACT_BPS, DOUBLINGS,
    );
    if (depthWei === null) return { status: "unknown", why: "the first sale could not be quoted a second time" };
    const impact = BigInt(Math.min(Math.max(first.priceImpactBps, 0), 9_999));
    const midWei = (first.amountHype * 10_000n * one) / ((10_000n - impact) * start);
    return { status: "ok", depthWei, midWei, hops: passed.hops, route: passed.route };
  } catch (e) {
    return { status: "unknown", why: short(reasonOf(e)) };
  }
}

/**
 * HYPE that one HYPE-side pool pays before its own price moves 5% (its fee not counted, as probeImpactBps compares two
 * sales). Several tokens sell through such a pool, so together they are held to this. Null when it cannot be read.
 */
async function poolDepth(rt: Runtime, key: PoolKey): Promise<bigint | null> {
  const hypeIsZero = eqAddr(key.currency0, zeroAddress) || eqAddr(key.currency0, rt.resolved.whype);
  try {
    const slot = (await rt.reader.read({ address: rt.resolved.stateView, abi: stateViewAbi as Abi, functionName: "getSlot0", args: [poolId(key)] })) as readonly [bigint, ...unknown[]];
    if (slot[0] === 0n) return null;
    return await largestSale(
      async (n) => {
        if (n > MAX_UINT128) return null;
        const blockNumber = await rt.reader.blockNumber();
        let out = 0n;
        try {
          const impactBps = await probeImpactBps(async (x) => {
            const r = (await rt.reader.simulate({
              address: rt.resolved.addresses.quoter, abi: v4QuoterAbi as Abi, functionName: "quoteExactInputSingle",
              args: [{ poolKey: key, zeroForOne: !hypeIsZero, exactAmount: x, hookData: "0x" }], blockNumber,
            })) as readonly [bigint, bigint];
            return (out = r[0]);
          }, n);
          if (impactBps === null) throw new Error("the sale is too small to compare");
          return { hype: out, impactBps };
        } catch (e) {
          if (isTransportError(e)) throw e;
          return null; // the pool cannot fill this size
        }
      },
      // The other token worth about 0.01 HYPE at the pool's own price.
      midOut(slot[0], hypeIsZero, ONE / 100n), MAX_PRICE_IMPACT_BPS, DOUBLINGS,
    );
  } catch {
    return null;
  }
}

/** Reads every token of every verified basket in the snapshot. Throws, so that nothing is saved, if none could be read. */
export async function measure(rt: Runtime, o: { snapshot: Snapshot; info: Info; now: Date }): Promise<DayReading> {
  const head = await rt.reader.head();
  const { composites } = await verifySnapshot(rt.reader, o.snapshot, rt.resolved.addresses.compositeFactory);

  const assets = new Map<string, AssetInfo>();
  const rewards = new Set<string>();
  const frozen = new Set<string>();
  const moved = new Set<string>();
  const mismatched = new Set<string>();
  for (const c of composites) {
    const health = await rt.calc.inspect(c, head.number);
    c.assets.forEach((a, i) => {
      const k = a.address.toLowerCase();
      assets.set(k, assets.get(k) ?? a);
      if ((c.claimMask >> BigInt(i)) & 1n) rewards.add(k);
      const flags = health.flags.filter((f) => f.asset?.toLowerCase() === k);
      if (flags.some((f) => f.code === "snapshot-mismatch")) mismatched.add(k);
      if (health.frozen.includes(i)) frozen.add(k);
      else if ((health.balances[i] ?? 0n) > 0n && !flags.some((f) => f.code === "rpc-error")) moved.add(k);
    });
  }

  const router = (await rt.reader.read({ address: REGISTRY, abi: registryGetAbi, functionName: "get", args: [stringToHex("gatewayRouter", { size: 32 })] })) as Address;
  if (router === zeroAddress) throw new Error("the registry names no gatewayRouter");

  const source = withUsdcPools(rt.source, rt.reader, rt.resolved);
  rt.source.setNames(Object.fromEntries([...assets.values()].map((a) => [a.address, a.symbol])));
  const isWhype = (a: Address) => eqAddr(a, rt.resolved.whype);

  const tokens: TokenReading[] = [];
  const firstPools = new Map<string, PoolKey>(); // HYPE-side pools of routes with two or more hops
  for (const [k, a] of assets) {
    const t: TokenReading = {
      address: a.address, symbol: a.symbol, decimals: a.decimals, status: "ok", why: null,
      depthWei: null, midWei: null, firstPool: null, route: null,
      frozen: frozen.has(k) ? "yes" : moved.has(k) ? "no" : "not-checked",
      paysRewards: rewards.has(k), gapBps: null,
    };
    tokens.push(t);
    if (isWhype(a.address)) {
      t.midWei = ONE.toString(); // unwrapped one for one: no sale, so no limit
      continue;
    }
    if (mismatched.has(k)) {
      Object.assign(t, { status: "unknown", why: "decimals could not be confirmed against the snapshot" });
      continue;
    }
    // Finding pools is slow and a quote on a block over 50 old counts as stale: look them up first (as preflight.ts).
    await rt.source.assetPricing(a.address);
    const m = await measureToken(a, (n) => source.quoteSell(a.address, n));
    if (m.status === "unknown") {
      Object.assign(t, { status: "unknown", why: m.why });
      continue;
    }
    const first = m.hops[0];
    Object.assign(t, { depthWei: m.depthWei.toString(), midWei: m.midWei.toString(), firstPool: first ? poolId(first.key) : null, route: m.route });
    if (first && m.hops.length >= 2) firstPools.set(poolId(first.key), first.key);
  }

  const others = tokens.filter((t) => !isWhype(t.address));
  if (others.every((t) => t.status === "unknown")) throw new Error(`no token could be measured: ${others[0]?.why ?? "none listed"}`);

  // The second price only ever informs: a token without one keeps gapBps null.
  const seconds = await secondPrices(rt.reader, o.info, { router, whype: rt.resolved.whype, assets: others.map((t) => t.address) });
  for (const t of others) {
    const s = seconds.get(t.address.toLowerCase());
    if (t.midWei !== null && s?.ok && s.hypePerToken > 0n) t.gapBps = Number(((BigInt(t.midWei) - s.hypePerToken) * 10_000n) / s.hypePerToken);
  }

  const shared: DayReading["shared"] = [];
  for (const [id, key] of firstPools) shared.push({ poolId: id, depthWei: (await poolDepth(rt, key))?.toString() ?? null });

  await rt.recheck(); // throws if the startup checks no longer hold
  return { date: o.now.toISOString().slice(0, 10), block: head.number.toString(), time: Number(head.timestamp), tokens, shared };
}
