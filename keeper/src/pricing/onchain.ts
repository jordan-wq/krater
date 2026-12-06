import { zeroAddress, type Address } from "viem";
import {
  launchHookAbi,
  launchLensAbi,
  launchRouterAbi,
  launchTokenAbi,
  stateViewAbi,
  v4QuoterAbi,
} from "../abis.js";
import type { Reader } from "../reader.js";
import { reasonOf } from "./errors.js";
import { eqAddr, isNative, midIn, midOut, poolId, shortfallBps, solveMinIn, sortedKey, type PoolKey } from "./poolmath.js";
import type { AssetPricing, Confidence, PriceSource, QuoteFail, QuoteOk, QuoteOpts, QuoteResult } from "./types.js";

/** Addresses this source needs. All come from Montra's registry except `stateView` and `whype` (see ../pinned.ts). */
export interface PricingAddresses {
  quoter: Address;
  router: Address; // Montra LaunchRouter
  lens: Address; // Montra LaunchLens
  stateView: Address;
  whype: Address;
  /** Montra hooks the registry lists, lowercased. */
  hooks: ReadonlySet<string>;
}

export interface OnchainOptions {
  /** A quote is stale when the head is more than this many blocks past the quote block. */
  maxAgeBlocks?: bigint;
  /** Upper bound on the HYPE searched when pricing a buy (wei). */
  maxHypeIn?: bigint;
  /** Max pools in a path (the wrap does not count), as Montra's own rules. */
  maxHops?: number;
}

type HopKind = "hookless" | "montra-hook";

interface Hop {
  key: PoolKey;
  id: `0x${string}`;
  kind: HopKind;
  /** Currency paid into the pool on the HYPE-to-asset walk. */
  from: Address;
  /** Currency received on the HYPE-to-asset walk. */
  to: Address;
  label: string;
  launch?: { token: Address; hook: Address };
}

interface Route {
  /** Ordered from HYPE towards the asset. */
  hops: Hop[];
  label: string;
}

interface Discovery {
  routes: Route[];
  skipped: string[];
  reasons: string[];
}

const TIERS: readonly (readonly [number, number])[] = [
  [100, 1],
  [500, 10],
  [3000, 60],
  [10_000, 200],
];
const pct = (fee: number) => `${fee / 10_000}%`;

export class OnchainPriceSource implements PriceSource {
  private discovery = new Map<string, Promise<Discovery>>();
  private head: { block: bigint; at: number } | undefined;
  private readonly maxAge: bigint;
  private readonly maxHypeIn: bigint;
  private readonly maxHops: number;

  constructor(
    private readonly r: Reader,
    private readonly a: PricingAddresses,
    o: OnchainOptions = {},
  ) {
    this.maxAge = o.maxAgeBlocks ?? 50n;
    this.maxHypeIn = o.maxHypeIn ?? 10n ** 24n;
    this.maxHops = o.maxHops ?? 3;
  }

  // ---------- public API ----------

  async assetPricing(asset: Address): Promise<AssetPricing> {
    if (this.isHypeLike(asset)) {
      return { asset, priceable: true, confidence: "high", routes: ["1:1 wrap/unwrap"], reasons: [], skippedPools: [] };
    }
    const d = await this.discover(asset);
    return {
      asset,
      priceable: d.routes.length > 0,
      confidence: d.routes.length > 0 ? "medium" : "none",
      routes: d.routes.map((x) => x.label),
      reasons: d.routes.length > 0 ? d.reasons : d.reasons.length ? d.reasons : ["no pool route found"],
      skippedPools: d.skipped,
    };
  }

  async quoteSell(asset: Address, amountAsset: bigint, opts: QuoteOpts = {}): Promise<QuoteResult> {
    const fail = (reason: string): QuoteFail => ({ ok: false, side: "sell", asset, amountAsset, confidence: "none", reason });
    if (amountAsset <= 0n) return fail("zero amount");
    const block = opts.blockNumber ?? (await this.r.blockNumber());
    if (this.isHypeLike(asset)) return this.parity("sell", asset, amountAsset, block);
    const d = await this.discover(asset);
    if (d.routes.length === 0) return fail(d.reasons.join("; ") || "no pool route found");

    let best: { route: Route; out: bigint } | undefined;
    const failures: string[] = [];
    for (const route of d.routes) {
      try {
        let cur = amountAsset;
        for (const hop of [...route.hops].reverse()) cur = await this.hopIn(hop, hop.to, cur, block);
        if (cur <= 0n) throw new Error("zero output");
        if (!best || cur > best.out) best = { route, out: cur };
      } catch (e) {
        failures.push(`${route.label}: ${reasonOf(e)}`);
      }
    }
    if (!best) return fail(`no route fills this size (${failures.join(" | ")})`);

    const notes = [...failures.map((f) => `other route failed: ${f}`)];
    const mid = await this.midChain(best.route, "sell", amountAsset, block);
    return this.finish("sell", asset, amountAsset, best.out, best.route, mid, block, notes);
  }

  async quoteBuy(asset: Address, amountAsset: bigint, opts: QuoteOpts = {}): Promise<QuoteResult> {
    const fail = (reason: string): QuoteFail => ({ ok: false, side: "buy", asset, amountAsset, confidence: "none", reason });
    if (amountAsset <= 0n) return fail("zero amount");
    const block = opts.blockNumber ?? (await this.r.blockNumber());
    if (this.isHypeLike(asset)) return this.parity("buy", asset, amountAsset, block);
    const d = await this.discover(asset);
    if (d.routes.length === 0) return fail(d.reasons.join("; ") || "no pool route found");

    let best: { route: Route; cost: bigint; how: string } | undefined;
    const failures: string[] = [];
    for (const route of d.routes) {
      try {
        const res = await this.buyCost(route, amountAsset, block);
        if (!best || res.cost < best.cost) best = { route, cost: res.cost, how: res.how };
      } catch (e) {
        failures.push(`${route.label}: ${reasonOf(e)}`);
      }
    }
    if (!best) return fail(`no route fills this size (${failures.join(" | ")})`);

    const notes = [best.how, ...failures.map((f) => `other route failed: ${f}`)];
    // Mid price of what the HYPE paid would buy, compared with what was asked.
    const mid = await this.midChain(best.route, "buy", best.cost, block);
    const asBuy = await this.finish("buy", asset, amountAsset, best.cost, best.route, mid, block, notes);
    return asBuy;
  }

  // ---------- quoting internals ----------

  private async buyCost(route: Route, want: bigint, block: bigint): Promise<{ cost: bigint; how: string }> {
    const single = route.hops.length === 1 ? route.hops[0] : undefined;
    if (single && single.kind === "hookless") {
      const zf = eqAddr(single.key.currency0, single.from);
      const res = (await this.r.simulate({
        address: this.a.quoter,
        abi: v4QuoterAbi,
        functionName: "quoteExactOutputSingle",
        args: [{ poolKey: single.key, zeroForOne: zf, exactAmount: want, hookData: "0x" }],
        blockNumber: block,
      })) as readonly [bigint, bigint];
      return { cost: res[0], how: "buy priced with v4 Quoter exact-out" };
    }
    // Montra pools quote exact-in only: find the least HYPE whose exact-in output reaches `want`.
    let guess = 10n ** 15n;
    const mid = await this.midChainRaw(route, "buyGuess", want, block);
    if (mid !== null && mid > 0n) guess = mid + mid / 50n + 1n;
    const f = async (x: bigint) => {
      let cur = x;
      for (const hop of route.hops) cur = await this.hopIn(hop, hop.from, cur, block);
      return cur;
    };
    const solved = await solveMinIn(f, want, guess, this.maxHypeIn);
    if (!solved) throw new Error(`cannot reach the amount with up to ${this.maxHypeIn} wei of HYPE (pool too thin)`);
    return { cost: solved.x, how: `buy priced by exact-in search (${solved.iterations} quotes, within 1 bps of the least HYPE)` };
  }

  /** Quote a hop for an exact input of currency `tokenIn`. */
  private async hopIn(hop: Hop, tokenIn: Address, amountIn: bigint, block: bigint): Promise<bigint> {
    const zf = eqAddr(hop.key.currency0, tokenIn);
    if (amountIn > (1n << 128n) - 1n) throw new Error("amount exceeds uint128");
    if (hop.kind === "hookless") {
      const res = (await this.r.simulate({
        address: this.a.quoter,
        abi: v4QuoterAbi,
        functionName: "quoteExactInputSingle",
        args: [{ poolKey: hop.key, zeroForOne: zf, exactAmount: amountIn, hookData: "0x" }],
        blockNumber: block,
      })) as readonly [bigint, bigint];
      return res[0];
    }
    return (await this.r.simulate({
      address: this.a.router,
      abi: launchRouterAbi,
      functionName: "quoteExactIn",
      args: [hop.key, zf, amountIn],
      blockNumber: block,
    })) as bigint;
  }

  /** Mid-price output along the route (no fees, no impact). Null if any pool has no price. */
  private async midChainRaw(route: Route, mode: "sell" | "buy" | "buyGuess", amount: bigint, block: bigint): Promise<bigint | null> {
    try {
      const hops = mode === "sell" ? [...route.hops].reverse() : mode === "buy" ? route.hops : [...route.hops].reverse();
      if (mode === "buyGuess") {
        // inverse walk: how much HYPE buys `amount` of the asset at mid prices
        let need = amount;
        for (const hop of [...route.hops].reverse()) {
          const sp = await this.sqrtPrice(hop, block);
          if (sp === 0n) return null;
          need = midIn(sp, eqAddr(hop.key.currency0, hop.from), need);
        }
        return need;
      }
      let cur = amount;
      for (const hop of hops) {
        const sp = await this.sqrtPrice(hop, block);
        if (sp === 0n) return null;
        const tokenIn = mode === "sell" ? hop.to : hop.from;
        cur = midOut(sp, eqAddr(hop.key.currency0, tokenIn), cur);
      }
      return cur;
    } catch {
      return null;
    }
  }

  private async midChain(route: Route, mode: "sell" | "buy", amount: bigint, block: bigint): Promise<bigint | null> {
    return this.midChainRaw(route, mode, amount, block);
  }

  private async sqrtPrice(hop: Hop, block: bigint): Promise<bigint> {
    const s = (await this.r.read({
      address: this.a.stateView,
      abi: stateViewAbi,
      functionName: "getSlot0",
      args: [hop.id],
      blockNumber: block,
    })) as readonly [bigint, number, number, number];
    return s[0];
  }

  private async liquidity(hop: Hop, block: bigint): Promise<bigint> {
    return (await this.r.read({
      address: this.a.stateView,
      abi: stateViewAbi,
      functionName: "getLiquidity",
      args: [hop.id],
      blockNumber: block,
    })) as bigint;
  }

  private async finish(
    side: "sell" | "buy",
    asset: Address,
    amountAsset: bigint,
    amountHype: bigint,
    route: Route,
    mid: bigint | null,
    block: bigint,
    notes: string[],
  ): Promise<QuoteOk> {
    // Impact: sell -> mid HYPE out for the asset sold vs executable; buy -> mid asset out for the HYPE paid vs wanted.
    let impact: number | null = null;
    if (mid !== null) impact = side === "sell" ? shortfallBps(mid, amountHype) : shortfallBps(mid, amountAsset);
    let conf: Confidence = "high";
    const lower = (c: Confidence) => {
      const order: Confidence[] = ["none", "low", "medium", "high"];
      if (order.indexOf(c) < order.indexOf(conf)) conf = c;
    };
    if (impact === null) {
      lower("medium");
      notes.push("no mid price available: impact unknown");
    } else if (impact >= 1000) lower("low");
    else if (impact >= 300) lower("medium");
    if (route.hops.length > 1) lower("medium");
    if (route.hops.some((h) => h.kind === "montra-hook")) lower("medium");

    // In-range liquidity of every pool used.
    for (const hop of route.hops) {
      try {
        if ((await this.liquidity(hop, block)) === 0n) {
          lower("low");
          notes.push(`${hop.label}: zero liquidity at the current tick`);
        }
      } catch (e) {
        lower("low");
        notes.push(`${hop.label}: liquidity unreadable (${reasonOf(e)})`);
      }
    }
    // Anti-snipe: buys into a Montra launch pool pay a fee that falls over up to 30 minutes. Sales are exempt.
    if (side === "buy") {
      for (const hop of route.hops) {
        if (!hop.launch) continue;
        try {
          const s = (await this.r.read({
            address: this.a.lens,
            abi: launchLensAbi,
            functionName: "buyFeeSchedule",
            args: [hop.launch.hook, hop.id],
            blockNumber: block,
          })) as readonly [number, number, bigint, bigint, number];
          if (s[4] > s[1]) {
            lower("low");
            notes.push(`${hop.label}: anti-snipe window active (buy fee ${s[4]} pips, floor ${s[1]} pips)`);
          }
        } catch (e) {
          lower("medium");
          notes.push(`${hop.label}: anti-snipe status unknown (${reasonOf(e)})`);
        }
      }
    }
    const stale = await this.isStale(block);
    if (stale) {
      lower("low");
      notes.push(`quote is stale: head is more than ${this.maxAge} blocks past block ${block}`);
    }
    return {
      ok: true,
      side,
      asset,
      amountAsset,
      amountHype,
      priceImpactBps: impact,
      block,
      stale,
      confidence: conf,
      route: route.label,
      notes,
    };
  }

  private parity(side: "sell" | "buy", asset: Address, amount: bigint, block: bigint): QuoteResult {
    return {
      ok: true,
      side,
      asset,
      amountAsset: amount,
      amountHype: amount,
      priceImpactBps: 0,
      block,
      stale: false,
      confidence: "high",
      route: isNative(asset) ? "native HYPE" : "WHYPE 1:1 wrap/unwrap",
      notes: [],
    };
  }

  private async isStale(block: bigint): Promise<boolean> {
    const now = Date.now();
    if (!this.head || now - this.head.at > 500) this.head = { block: await this.r.blockNumber(), at: now };
    return this.head.block > block && this.head.block - block > this.maxAge;
  }

  private isHypeLike(asset: Address): boolean {
    return isNative(asset) || eqAddr(asset, this.a.whype);
  }

  // ---------- route discovery ----------

  private discover(asset: Address): Promise<Discovery> {
    const k = asset.toLowerCase();
    let p = this.discovery.get(k);
    if (!p) {
      p = this.discoverUncached(asset);
      this.discovery.set(k, p);
    }
    return p;
  }

  private async discoverUncached(asset: Address): Promise<Discovery> {
    const out: Discovery = { routes: [], skipped: [], reasons: [] };
    const routes = await this.routesTo(asset, this.maxHops, new Set([asset.toLowerCase()]), out);
    out.routes = routes;
    return out;
  }

  /** Routes from native HYPE to `token`, as pool paths. Recursion follows a launch token's quote asset. */
  private async routesTo(token: Address, depth: number, seen: Set<string>, ctx: Discovery): Promise<Route[]> {
    if (isNative(token)) return [{ hops: [], label: "HYPE" }];
    if (eqAddr(token, this.a.whype)) return [{ hops: [], label: "HYPE(wrap)>WHYPE" }];
    if (depth <= 0) return [];
    const found: Route[] = [];

    // 1. Hookless v4 pool against native HYPE, at each standard tier. This is the pool kind the Montra site routes through.
    for (const [fee, ts] of TIERS) {
      const key = sortedKey(zeroAddress, token, fee, ts);
      const id = poolId(key);
      const label = `v4 ${pct(fee)}/${ts}`;
      try {
        const s = (await this.r.read({ address: this.a.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [id] })) as readonly [bigint, number, number, number];
        if (s[0] === 0n) continue; // not initialised
        const liq = (await this.r.read({ address: this.a.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [id] })) as bigint;
        if (liq === 0n) {
          ctx.skipped.push(`${label} pool for ${token} initialised but zero in-range liquidity`);
          continue;
        }
        found.push({
          hops: [{ key, id, kind: "hookless", from: zeroAddress, to: token, label }],
          label: `HYPE>(${label})>${short(token)}`,
        });
      } catch (e) {
        ctx.reasons.push(`StateView read failed for ${label}: ${reasonOf(e)}`);
      }
    }

    // 2. A Montra launch token: its own pool (read from the token and its hook), reached through its quote asset.
    const launch = await this.launchPool(token, ctx);
    if (launch) {
      const quote = eqAddr(launch.key.currency0, token) ? launch.key.currency1 : launch.key.currency0;
      if (seen.has(quote.toLowerCase())) {
        ctx.reasons.push(`launch pool of ${token} is quoted in ${quote}, already on this path`);
      } else {
        const next = new Set(seen).add(quote.toLowerCase());
        const lead = await this.routesTo(quote, depth - 1, next, ctx);
        if (lead.length === 0) ctx.reasons.push(`launch pool of ${token} is quoted in ${quote}, which has no priced route to HYPE`);
        for (const l of lead) {
          found.push({
            hops: [...l.hops, launch.hop],
            label: `${l.label}>(${launch.hop.label})>${short(token)}`,
          });
        }
      }
    }
    if (found.length === 0 && ctx.reasons.length === 0 && ctx.skipped.length === 0) {
      ctx.reasons.push(
        `no hookless v4 pool vs native HYPE at 0.01/0.05/0.30/1% and not a Montra launch token: pool unknown (hub routes via USDC/UBTC were not searched)`,
      );
    }
    return found;
  }

  private async launchPool(token: Address, ctx: Discovery): Promise<{ key: PoolKey; hop: Hop } | undefined> {
    let hook: Address, pid: `0x${string}`;
    try {
      hook = (await this.r.read({ address: token, abi: launchTokenAbi, functionName: "hook" })) as Address;
      pid = (await this.r.read({ address: token, abi: launchTokenAbi, functionName: "poolId" })) as `0x${string}`;
    } catch {
      return undefined; // not a Montra launch token
    }
    if (!this.a.hooks.has(hook.toLowerCase())) {
      ctx.reasons.push(`hook ${hook} of ${token} is not in Montra's registry hooks() list: refused`);
      return undefined;
    }
    let key: PoolKey;
    try {
      key = (await this.r.read({ address: hook, abi: launchHookAbi, functionName: "poolKey", args: [pid] })) as PoolKey;
    } catch (e) {
      ctx.reasons.push(`poolKey(${pid}) failed on hook ${hook}: ${reasonOf(e)}`);
      return undefined;
    }
    if (!eqAddr(key.hooks, hook) || !(eqAddr(key.currency0, token) || eqAddr(key.currency1, token)) || poolId(key) !== pid) {
      ctx.reasons.push(`launch pool key of ${token} does not match its hook/poolId: refused`);
      return undefined;
    }
    const quote = eqAddr(key.currency0, token) ? key.currency1 : key.currency0;
    const hop: Hop = {
      key,
      id: pid,
      kind: "montra-hook",
      from: quote,
      to: token,
      label: `montra pool ${short(token)}/${isNative(quote) ? "HYPE" : short(quote)}`,
      launch: { token, hook },
    };
    return { key, hop };
  }
}

const short = (a: string) => `${a.slice(0, 6)}..${a.slice(-4)}`;
