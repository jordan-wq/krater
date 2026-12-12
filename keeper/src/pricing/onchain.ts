import { zeroAddress, type Address } from "viem";
import {
  launchHookAbi,
  launchLensAbi,
  launchRouterAbi,
  launchTokenAbi,
  stateViewAbi,
  v4QuoterAbi,
} from "../abis.js";
import { isTransportError, scoped, Unfillable, type Head, type Reader } from "../reader.js";
import { depthProblem } from "./depth.js";
import { reasonOf } from "./errors.js";
import { eqAddr, isNative, midIn, midOut, poolId, shortfallBps, solveMinIn, sortedKey, type PoolKey } from "./poolmath.js";
import {
  DECISION_MAX_AGE_BLOCKS,
  DECISION_MAX_HEAD_AGE_SEC,
  MAX_AGE_BLOCKS,
  MAX_PRICE_IMPACT_BPS,
  MAX_ROUTE_DIVERGENCE_BPS,
  MIN_DEPTH_HYPE,
} from "./thresholds.js";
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
  /** Wall-clock budget for one quote. Deep pool walks on a cold fork or slow RPC otherwise hang a keeper. */
  quoteBudgetMs?: number;
  /**
   * Fail quotes when the head block's timestamp is older than this many seconds against the local clock.
   * Undefined: wall-clock staleness is NOT checked (only for local forks, whose clock does not move).
   */
  maxHeadAgeSec?: number;
  /** How long a route discovery for one (asset, block) stays cached. */
  discoveryTtlMs?: number;
  /** Depth floor in HYPE wei applied to every pool of a route (converted at mid prices for pools not paired with HYPE). */
  minDepthHype?: bigint;
  /** Wall clock in milliseconds (tests). */
  now?: () => number;
  /**
   * Measuring only (`buy-gap`): every quote of a reading is taken at one fixed block, so how many blocks the head has moved
   * on since is not held against it. Elysium makes about 10 blocks a second, so a reading of a many-part basket over a
   * public RPC is always past the block limits. The wall-clock check on the head still runs. Never for anything that acts.
   */
  pinnedReading?: boolean;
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
  /** Something failed unexpectedly: never cache this result. */
  errored: boolean;
  /** Pools or routes that exist (or may) but are not in the comparison. Any entry caps every quote at `low`. */
  caveats: string[];
}

/** What the other routes said about the same trade: HYPE out for a sell, HYPE cost for a buy. */
interface Comparison {
  others: { route: Route; value: bigint }[];
  divergenceBps: bigint;
  /** Reasons that cap the quote at `low` (failed routes, incomplete discovery). */
  caps: string[];
}

/** Fee and tick spacing of the hookless HYPE pools that are compared. */
export const TIERS: readonly (readonly [number, number])[] = [
  [100, 1],
  [500, 10],
  [3000, 60],
  [10_000, 200],
];
const pct = (fee: number) => `${fee / 10_000}%`;

export class OnchainPriceSource implements PriceSource {
  private discovery = new Map<string, { at: number; value: Discovery }>();
  private headCache: { head: Head; at: number } | undefined;
  private readonly maxHeadAgeSec: number | undefined;
  private readonly ttlMs: number;
  private readonly minDepth: bigint;
  private readonly now: () => number;
  private readonly maxAge: bigint;
  private readonly pinned: boolean;
  private readonly maxHypeIn: bigint;
  private readonly maxHops: number;
  private readonly budgetMs: number;

  constructor(
    private readonly r: Reader,
    private readonly a: PricingAddresses,
    o: OnchainOptions = {},
  ) {
    this.maxAge = o.maxAgeBlocks ?? MAX_AGE_BLOCKS;
    this.maxHypeIn = o.maxHypeIn ?? 10n ** 24n;
    this.maxHops = o.maxHops ?? 3;
    this.budgetMs = o.quoteBudgetMs ?? 30_000;
    this.maxHeadAgeSec = o.maxHeadAgeSec;
    this.ttlMs = o.discoveryTtlMs ?? 60_000;
    this.minDepth = o.minDepthHype ?? MIN_DEPTH_HYPE;
    this.now = o.now ?? Date.now;
    this.pinned = o.pinnedReading ?? false;
  }

  private names = new Map<string, string>();
  /** Optional display names (lowercase address -> symbol) used only in route labels. */
  setNames(names: Record<string, string>): void {
    for (const [k, v] of Object.entries(names)) this.names.set(k.toLowerCase(), v);
  }
  private nm(a: string): string {
    return this.names.get(a.toLowerCase()) ?? short(a);
  }

  // ---------- public API ----------

  async assetPricing(asset: Address): Promise<AssetPricing> {
    if (this.isHypeLike(asset)) {
      return { asset, priceable: true, confidence: "high", routes: ["1:1 wrap/unwrap"], reasons: [], skippedPools: [] };
    }
    let d: Discovery;
    try {
      d = await this.discover(this.r, asset, await this.r.blockNumber());
    } catch (e) {
      return { asset, priceable: false, confidence: "none", routes: [], reasons: [`route discovery failed: ${reasonOf(e)}`], skippedPools: [] };
    }
    return {
      asset,
      priceable: d.routes.length > 0,
      confidence: d.routes.length === 0 ? "none" : d.routes.length > 1 && !d.errored && d.caveats.length === 0 ? "medium" : "low",
      routes: d.routes.map((x) => x.label),
      reasons: d.routes.length > 0 ? d.reasons : d.reasons.length ? d.reasons : ["no pool route found"],
      skippedPools: d.skipped,
    };
  }

  quoteSell(asset: Address, amountAsset: bigint, opts: QuoteOpts = {}): Promise<QuoteResult> {
    return this.withBudget("sell", asset, amountAsset, (r) => this.quoteSellInner(r, asset, amountAsset, opts));
  }
  quoteBuy(asset: Address, amountAsset: bigint, opts: QuoteOpts = {}): Promise<QuoteResult> {
    return this.withBudget("buy", asset, amountAsset, (r) => this.quoteBuyInner(r, asset, amountAsset, opts));
  }

  /** Runs `work` with a reader that stops issuing calls once the time budget is gone. Never rejects. */
  private async withBudget(side: "sell" | "buy", asset: Address, amountAsset: bigint, work: (r: Reader) => Promise<QuoteResult>): Promise<QuoteResult> {
    const fail = (reason: string): QuoteFail => ({ ok: false, side, asset, amountAsset, confidence: "none", reason });
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<QuoteResult>((resolve) => {
      timer = setTimeout(() => {
        ctl.abort();
        resolve(fail(`quote timed out after ${this.budgetMs} ms (pool walk too deep, or RPC too slow)`));
      }, this.budgetMs);
    });
    const guarded = work(scoped(this.r, ctl.signal)).catch((e) =>
      fail(isTransportError(e) ? `transport error, price unknown: ${reasonOf(e)}` : `quote failed: ${reasonOf(e)}`),
    );
    try {
      return await Promise.race([guarded, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async quoteSellInner(r: Reader, asset: Address, amountAsset: bigint, opts: QuoteOpts): Promise<QuoteResult> {
    const fail = (reason: string): QuoteFail => ({ ok: false, side: "sell", asset, amountAsset, confidence: "none", reason });
    if (amountAsset <= 0n) return fail("zero amount");
    const block = opts.blockNumber ?? (await r.blockNumber());
    if (this.isHypeLike(asset)) return this.parity(r, "sell", asset, amountAsset, block);
    const d = await this.discover(r, asset, block);
    if (d.routes.length === 0) return fail(noRouteReason(d));

    const found: { route: Route; out: bigint }[] = [];
    const failures: string[] = [];
    await Promise.all(
      d.routes.map(async (route) => {
        try {
          let cur = amountAsset;
          for (const hop of [...route.hops].reverse()) cur = await this.hopIn(r, hop, hop.to, cur, block);
          if (cur <= 0n) throw new Unfillable("zero output");
          found.push({ route, out: cur });
        } catch (e) {
          // A route we could not check might be the one that shows the winner is wrong: fail the whole quote.
          if (isTransportError(e)) throw e;
          failures.push(`${route.label}: ${reasonOf(e)}`);
        }
      }),
    );
    found.sort((a, b) => (a.out > b.out ? -1 : a.out < b.out ? 1 : a.route.label.localeCompare(b.route.label)));
    const best = found[0];
    if (!best) return fail(`no route fills this size (${failures.join(" | ")})`);

    const notes = [...failures.map((f) => `other route failed: ${f}`)];
    const worst = found[found.length - 1]!;
    const divergence = ((best.out - worst.out) * 10_000n) / best.out;
    const mid = await this.midChainRaw(r, best.route, "sell", amountAsset, block);
    return this.finish(r, "sell", asset, amountAsset, best.out, best.route, mid, block, notes, {
      others: found.slice(1).map((x) => ({ route: x.route, value: x.out })),
      divergenceBps: divergence,
      caps: capsOf(d, failures),
    });
  }

  private async quoteBuyInner(r: Reader, asset: Address, amountAsset: bigint, opts: QuoteOpts): Promise<QuoteResult> {
    const fail = (reason: string): QuoteFail => ({ ok: false, side: "buy", asset, amountAsset, confidence: "none", reason });
    if (amountAsset <= 0n) return fail("zero amount");
    const block = opts.blockNumber ?? (await r.blockNumber());
    if (this.isHypeLike(asset)) return this.parity(r, "buy", asset, amountAsset, block);
    const d = await this.discover(r, asset, block);
    if (d.routes.length === 0) return fail(noRouteReason(d));

    const found: { route: Route; cost: bigint; how: string }[] = [];
    const failures: string[] = [];
    await Promise.all(
      d.routes.map(async (route) => {
        try {
          const res = await this.buyCost(r, route, amountAsset, block);
          if (res.cost <= 0n) throw new Unfillable("zero cost quoted for a non-zero amount");
          found.push({ route, cost: res.cost, how: res.how });
        } catch (e) {
          if (isTransportError(e)) throw e;
          failures.push(`${route.label}: ${reasonOf(e)}`);
        }
      }),
    );
    found.sort((a, b) => (a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : a.route.label.localeCompare(b.route.label)));
    const best = found[0];
    if (!best) return fail(`no route fills this size (${failures.join(" | ")})`);

    const notes = [best.how, ...failures.map((f) => `other route failed: ${f}`)];
    const worst = found[found.length - 1]!;
    const divergence = ((worst.cost - best.cost) * 10_000n) / worst.cost;
    // Mid price of what the HYPE paid would buy, compared with what was asked.
    const mid = await this.midChainRaw(r, best.route, "buy", best.cost, block);
    return this.finish(r, "buy", asset, amountAsset, best.cost, best.route, mid, block, notes, {
      others: found.slice(1).map((x) => ({ route: x.route, value: x.cost })),
      divergenceBps: divergence,
      caps: capsOf(d, failures),
    });
  }

  // ---------- quoting internals ----------

  private async buyCost(r: Reader, route: Route, want: bigint, block: bigint): Promise<{ cost: bigint; how: string }> {
    const single = route.hops.length === 1 ? route.hops[0] : undefined;
    if (single && single.kind === "hookless") {
      const zf = eqAddr(single.key.currency0, single.from);
      const res = (await r.simulate({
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
    const mid = await this.midChainRaw(r, route, "buyGuess", want, block);
    if (mid !== null && mid > 0n) guess = mid + mid / 50n + 1n;
    const f = async (x: bigint) => {
      let cur = x;
      for (const hop of route.hops) cur = await this.hopIn(r, hop, hop.from, cur, block);
      return cur;
    };
    const solved = await solveMinIn(f, want, guess, this.maxHypeIn);
    if (!solved) throw new Unfillable(`cannot reach the amount with up to ${this.maxHypeIn} wei of HYPE (pool too thin, or the search did not converge)`);
    return { cost: solved.x, how: `buy priced by exact-in search (${solved.iterations} quotes, within 1 bps of the least HYPE)` };
  }

  /** Quote a hop for an exact input of currency `tokenIn`. */
  private async hopIn(r: Reader, hop: Hop, tokenIn: Address, amountIn: bigint, block: bigint): Promise<bigint> {
    const zf = eqAddr(hop.key.currency0, tokenIn);
    if (amountIn > (1n << 128n) - 1n) throw new Unfillable("amount exceeds uint128");
    if (hop.kind === "hookless") {
      const res = (await r.simulate({
        address: this.a.quoter,
        abi: v4QuoterAbi,
        functionName: "quoteExactInputSingle",
        args: [{ poolKey: hop.key, zeroForOne: zf, exactAmount: amountIn, hookData: "0x" }],
        blockNumber: block,
      })) as readonly [bigint, bigint];
      return res[0];
    }
    return (await r.simulate({
      address: this.a.router,
      abi: launchRouterAbi,
      functionName: "quoteExactIn",
      args: [hop.key, zf, amountIn],
      blockNumber: block,
    })) as bigint;
  }

  /** Mid-price output along the route (no fees, no impact). Null if any pool has no price. */
  private async midChainRaw(r: Reader, route: Route, mode: "sell" | "buy" | "buyGuess", amount: bigint, block: bigint): Promise<bigint | null> {
    try {
      if (mode === "buyGuess") {
        // inverse walk: how much HYPE buys `amount` of the asset at mid prices
        let need = amount;
        for (const hop of [...route.hops].reverse()) {
          const sp = await this.sqrtPrice(r, hop, block);
          if (sp === 0n) return null;
          need = midIn(sp, eqAddr(hop.key.currency0, hop.from), need);
        }
        return need;
      }
      let cur = amount;
      for (const hop of mode === "sell" ? [...route.hops].reverse() : route.hops) {
        const sp = await this.sqrtPrice(r, hop, block);
        if (sp === 0n) return null;
        cur = midOut(sp, eqAddr(hop.key.currency0, mode === "sell" ? hop.to : hop.from), cur);
      }
      return cur;
    } catch (e) {
      if (isTransportError(e)) throw e;
      return null;
    }
  }

  /** Per-block memo for reads that many quotes share (pool state at a pinned block never changes). Successes only. */
  private memo = new Map<string, unknown>();
  private async cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
    if (this.memo.has(key)) return this.memo.get(key) as T;
    const v = await fn();
    this.memo.set(key, v);
    if (this.memo.size > 5000) this.memo.delete(this.memo.keys().next().value as string);
    return v;
  }

  private sqrtPrice(r: Reader, hop: Hop, block: bigint): Promise<bigint> {
    return this.cached(`s0:${hop.id}:${block}`, async () => {
      const s = (await r.read({ address: this.a.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [hop.id], blockNumber: block })) as readonly [bigint, number, number, number];
      return s[0];
    });
  }
  private liquidity(r: Reader, hop: Hop, block: bigint): Promise<bigint> {
    return this.cached(`lq:${hop.id}:${block}`, async () =>
      (await r.read({ address: this.a.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [hop.id], blockNumber: block })) as bigint,
    );
  }

  private async finish(
    r: Reader,
    side: "sell" | "buy",
    asset: Address,
    amountAsset: bigint,
    amountHype: bigint,
    route: Route,
    mid: bigint | null,
    block: bigint,
    notes: string[],
    cmp: Comparison,
  ): Promise<QuoteResult> {
    const stale = await this.staleness(r, block);
    if (stale.fail) return { ok: false, side, asset, amountAsset, confidence: "none", reason: stale.fail };

    // Impact: sell -> mid HYPE out for the asset sold vs executable; buy -> mid asset out for the HYPE paid vs wanted.
    let impact: number | null = null;
    if (mid !== null) impact = side === "sell" ? shortfallBps(mid, amountHype) : shortfallBps(mid, amountAsset);
    // Pool routes are capped at "medium": nothing here defends against a manipulated pool (Phase 1b).
    let conf: Confidence = "medium";
    const low = (note: string) => {
      conf = "low";
      notes.push(note);
    };
    if (stale.aged) low(stale.aged);
    cmp.caps.forEach(low);
    if (impact === null) low("no mid price available: impact unknown");
    else if (impact >= MAX_PRICE_IMPACT_BPS) low(`price impact ${impact} bps`);
    else if (impact < 0) low(`negative price impact (${impact} bps): executable quote beats the mid price, do not trust it`);
    if (cmp.divergenceBps > MAX_ROUTE_DIVERGENCE_BPS)
      low(`routes diverge by ${cmp.divergenceBps} bps: the winning route may be a thin, manipulated or planted pool`);

    // Executable depth of every pool used.
    for (const p of await this.depthProblems(r, side, route, amountHype, block)) low(p);

    // A price is only as good as a second one that does not depend on the same pool.
    if (!(await this.confirmed(r, side, route, amountHype, block, cmp.others)))
      low("no independent price: no other deep route that shares no pool agrees with this one");
    // Anti-snipe: buys into a Montra launch pool pay a fee that falls over up to 30 minutes. Sales are exempt.
    if (side === "buy") {
      for (const hop of route.hops) {
        if (!hop.launch) continue;
        try {
          const launch = hop.launch;
          const s = await this.cached(`bf:${hop.id}:${block}`, async () =>
            (await r.read({
              address: this.a.lens,
              abi: launchLensAbi,
              functionName: "buyFeeSchedule",
              args: [launch.hook, hop.id],
              blockNumber: block,
            })) as readonly [number, number, bigint, bigint, number],
          );
          if (s[4] > s[1]) low(`${hop.label}: anti-snipe window active (buy fee ${s[4]} pips, floor ${s[1]} pips)`);
        } catch (e) {
          if (isTransportError(e)) throw e;
          low(`${hop.label}: anti-snipe status unknown (${reasonOf(e)})`);
        }
      }
    }
    return {
      ok: true,
      side,
      asset,
      amountAsset,
      amountHype,
      priceImpactBps: impact,
      block,
      stale: false,
      confidence: conf,
      hops: route.hops.map((h) => ({ key: h.key, kind: h.kind })),
      route: route.label,
      notes,
    };
  }

  /** Why each pool of `route` is too shallow for this trade (empty when none is). */
  private async depthProblems(r: Reader, side: "sell" | "buy", route: Route, amountHype: bigint, block: bigint): Promise<string[]> {
    const out: string[] = [];
    // Both walk from HYPE towards the asset at mid prices, in each hop's `from` currency.
    let trade = amountHype;
    let floor = this.minDepth;
    for (const hop of route.hops) {
      try {
        const L = await this.liquidity(r, hop, block);
        const sp = await this.sqrtPrice(r, hop, block);
        if (L === 0n || sp === 0n) {
          out.push(`${hop.label}: zero liquidity at the current tick`);
          break; // nothing beyond it can be converted
        }
        const inIs0 = eqAddr(hop.key.currency0, hop.from);
        const tokenIn = side === "sell" ? hop.to : hop.from;
        const problem = await depthProblem({
          virtualReserve: inIs0 ? (L << 96n) / sp : (L * sp) >> 96n,
          floor,
          trade,
          toInput: (x) => (side === "sell" ? midOut(sp, inIs0, x) : x),
          quoteIn: (x) => this.hopIn(r, hop, tokenIn, x, block),
        });
        if (problem) out.push(`${hop.label}: ${problem}`);
        trade = midOut(sp, inIs0, trade);
        floor = midOut(sp, inIs0, floor);
      } catch (e) {
        if (isTransportError(e)) throw e;
        out.push(`${hop.label}: liquidity unreadable (${reasonOf(e)})`);
        break;
      }
    }
    return out;
  }

  /** True when another route sharing no pool with `best` is within the divergence limit and itself deep enough. */
  private async confirmed(r: Reader, side: "sell" | "buy", best: Route, amountHype: bigint, block: bigint, others: Comparison["others"]): Promise<boolean> {
    const used = new Set(best.hops.map((h) => h.id));
    for (const o of others) {
      if (o.route.hops.some((h) => used.has(h.id))) continue;
      const gap = o.value > amountHype ? o.value - amountHype : amountHype - o.value;
      if (gap * 10_000n > amountHype * MAX_ROUTE_DIVERGENCE_BPS) continue;
      const size = side === "sell" ? o.value : amountHype;
      if ((await this.depthProblems(r, side, o.route, size, block)).length === 0) return true;
    }
    return false;
  }

  private async parity(r: Reader, side: "sell" | "buy", asset: Address, amount: bigint, block: bigint): Promise<QuoteResult> {
    const stale = await this.staleness(r, block);
    if (stale.fail) return { ok: false, side, asset, amountAsset: amount, confidence: "none", reason: stale.fail };
    return {
      ok: true,
      side,
      asset,
      amountAsset: amount,
      amountHype: amount,
      priceImpactBps: 0,
      block,
      stale: false,
      confidence: stale.aged ? "low" : "high",
      hops: [],
      route: isNative(asset) ? "native HYPE" : "WHYPE 1:1 wrap/unwrap",
      notes: stale.aged ? [stale.aged] : [],
    };
  }

  /** `fail`: the quote at `block` must not be used. `aged`: usable to look at, not to act on. */
  private async staleness(r: Reader, block: bigint): Promise<{ fail?: string; aged?: string }> {
    const now = this.now();
    if (!this.headCache || now - this.headCache.at > 500) this.headCache = { head: await r.head(), at: now };
    const { head } = this.headCache;
    const behind = this.pinned ? 0n : head.number - block;
    if (behind > this.maxAge) return { fail: `stale quote: head is more than ${this.maxAge} blocks past block ${block}` };
    const age = Math.floor(now / 1000) - Number(head.timestamp);
    if (this.maxHeadAgeSec !== undefined && age > this.maxHeadAgeSec)
      return { fail: `stale quote: head block is ${age}s old by the local clock (limit ${this.maxHeadAgeSec}s)` };
    if (behind > DECISION_MAX_AGE_BLOCKS) return { aged: `quote is ${behind} blocks old (decision limit ${DECISION_MAX_AGE_BLOCKS})` };
    if (this.maxHeadAgeSec !== undefined && age > DECISION_MAX_HEAD_AGE_SEC)
      return { aged: `head block is ${age}s old (decision limit ${DECISION_MAX_HEAD_AGE_SEC}s)` };
    return {};
  }

  private isHypeLike(asset: Address): boolean {
    return isNative(asset) || eqAddr(asset, this.a.whype);
  }

  // ---------- route discovery ----------

  /** Discovery pinned to `block`. Cached per (asset, block) with a TTL, and only when nothing went wrong. */
  private async discover(r: Reader, asset: Address, block: bigint): Promise<Discovery> {
    const k = `${asset.toLowerCase()}:${block}`;
    const hit = this.discovery.get(k);
    if (hit && this.now() - hit.at <= this.ttlMs) return hit.value;
    this.discovery.delete(k);
    const out: Discovery = { routes: [], skipped: [], reasons: [], errored: false, caveats: [] };
    out.routes = await this.routesTo(r, asset, block, this.maxHops, new Set([asset.toLowerCase()]), out);
    if (!out.errored) {
      this.discovery.set(k, { at: this.now(), value: out });
      if (this.discovery.size > 2000) this.discovery.delete(this.discovery.keys().next().value as string);
    }
    return out;
  }

  /** Routes from native HYPE to `token`, as pool paths. Recursion follows a launch token's quote asset. */
  private async routesTo(r: Reader, token: Address, block: bigint, depth: number, seen: Set<string>, ctx: Discovery): Promise<Route[]> {
    if (isNative(token)) return [{ hops: [], label: "HYPE" }];
    if (eqAddr(token, this.a.whype)) return [{ hops: [], label: "HYPE(wrap)>WHYPE" }];
    if (depth <= 0) return [];
    const found: Route[] = [];
    const liqOf = new Map<string, bigint>();

    // 1. Hookless v4 pool against native HYPE, at each standard tier. This is the pool kind the Montra site routes through.
    for (const [fee, ts] of TIERS) {
      const key = sortedKey(zeroAddress, token, fee, ts);
      const id = poolId(key);
      const label = `v4 ${pct(fee)}/${ts}`;
      try {
        const s = (await r.read({ address: this.a.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [id], blockNumber: block })) as readonly [bigint, number, number, number];
        if (s[0] === 0n) continue; // not initialised
        const liq = (await r.read({ address: this.a.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [id], blockNumber: block })) as bigint;
        if (liq === 0n) {
          ctx.skipped.push(`${label} pool for ${token} initialised but zero in-range liquidity`);
          ctx.caveats.push(`${label} pool for ${this.nm(token)} not compared: zero in-range liquidity`);
          continue;
        }
        liqOf.set(id, liq);
        found.push({
          hops: [{ key, id, kind: "hookless", from: zeroAddress, to: token, label }],
          label: `HYPE>(${label})>${this.nm(token)}`,
        });
      } catch (e) {
        if (isTransportError(e)) throw e;
        ctx.errored = true;
        ctx.reasons.push(`StateView read failed for ${label}: ${reasonOf(e)}`);
        ctx.caveats.push(`${label} pool for ${this.nm(token)} not compared: its state could not be read`);
      }
    }
    // Drop hookless tiers with under 1% of the deepest tier's in-range liquidity: a quote that exhausts a nearly empty
    // pool walks the whole tick range (very slow). Reported liquidity is virtual, so a planted pool can push an honest
    // tier under this line: a dropped tier therefore caps every quote at `low`.
    if (found.length > 1) {
      const max = [...liqOf.values()].reduce((a, b) => (b > a ? b : a), 0n);
      for (let i = found.length - 1; i >= 0; i--) {
        const h = found[i]!.hops[0]!;
        const l = liqOf.get(h.id) ?? 0n;
        if (l * 100n < max) {
          ctx.skipped.push(`${h.label} pool for ${token} dropped: in-range liquidity under 1% of the deepest tier`);
          ctx.caveats.push(`${h.label} pool for ${this.nm(token)} not compared: dropped for low reported liquidity`);
          found.splice(i, 1);
        }
      }
    }

    // 2. A Montra launch token: its own pool (read from the token and its hook), reached through its quote asset.
    const launch = await this.launchPool(r, token, block, ctx);
    if (launch) {
      const quote = eqAddr(launch.key.currency0, token) ? launch.key.currency1 : launch.key.currency0;
      if (seen.has(quote.toLowerCase())) {
        ctx.reasons.push(`launch pool of ${token} is quoted in ${quote}, already on this path`);
        ctx.caveats.push(`launch pool of ${this.nm(token)} not compared: its quote asset is already on the path`);
      } else {
        const next = new Set(seen).add(quote.toLowerCase());
        const lead = await this.routesTo(r, quote, block, depth - 1, next, ctx);
        if (lead.length === 0) {
          ctx.reasons.push(`launch pool of ${token} is quoted in ${quote}, which has no priced route to HYPE`);
          ctx.caveats.push(`launch pool of ${this.nm(token)} not compared: no route to its quote asset`);
        }
        for (const l of lead) {
          found.push({
            hops: [...l.hops, launch.hop],
            label: `${l.label}>(${launch.hop.label})>${this.nm(token)}`,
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

  private async launchPool(r: Reader, token: Address, block: bigint, ctx: Discovery): Promise<{ key: PoolKey; hop: Hop } | undefined> {
    let hook: Address, pid: `0x${string}`;
    try {
      hook = (await r.read({ address: token, abi: launchTokenAbi, functionName: "hook", blockNumber: block })) as Address;
      pid = (await r.read({ address: token, abi: launchTokenAbi, functionName: "poolId", blockNumber: block })) as `0x${string}`;
    } catch (e) {
      if (isTransportError(e)) throw e;
      return undefined; // not a Montra launch token
    }
    if (!this.a.hooks.has(hook.toLowerCase())) {
      ctx.reasons.push(`hook ${hook} of ${token} is not in Montra's registry hooks() list: refused`);
      ctx.caveats.push(`launch pool of ${this.nm(token)} not compared: hook not listed`);
      return undefined;
    }
    let key: PoolKey;
    try {
      key = (await r.read({ address: hook, abi: launchHookAbi, functionName: "poolKey", args: [pid], blockNumber: block })) as PoolKey;
    } catch (e) {
      if (isTransportError(e)) throw e;
      ctx.errored = true;
      ctx.reasons.push(`poolKey(${pid}) failed on hook ${hook}: ${reasonOf(e)}`);
      ctx.caveats.push(`launch pool of ${this.nm(token)} not compared: poolKey() failed`);
      return undefined;
    }
    if (!eqAddr(key.hooks, hook) || !(eqAddr(key.currency0, token) || eqAddr(key.currency1, token)) || poolId(key) !== pid) {
      ctx.reasons.push(`launch pool key of ${token} does not match its hook/poolId: refused`);
      ctx.caveats.push(`launch pool of ${this.nm(token)} not compared: pool key mismatch`);
      return undefined;
    }
    const quote = eqAddr(key.currency0, token) ? key.currency1 : key.currency0;
    const hop: Hop = {
      key,
      id: pid,
      kind: "montra-hook",
      from: quote,
      to: token,
      label: `montra pool ${this.nm(token)}/${isNative(quote) ? "HYPE" : this.nm(quote)}`,
      launch: { token, hook },
    };
    return { key, hop };
  }
}

function capsOf(d: Discovery, failures: string[]): string[] {
  return [
    ...(d.errored ? ["route discovery hit an unexpected error"] : []),
    ...d.caveats,
    ...(failures.length ? [`${failures.length} route(s) reverted or could not fill: the comparison is incomplete`] : []),
  ];
}

function noRouteReason(d: Discovery): string {
  const all = [...d.reasons, ...d.skipped];
  return all.length ? all.join("; ") : "no pool route found";
}
const short = (a: string) => `${a.slice(0, 6)}..${a.slice(-4)}`;
