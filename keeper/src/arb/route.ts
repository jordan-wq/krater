// Turns a priced SizeReport into KraterArbExecutor parameters. Paths are the pools the pricing quotes used, ordered
// from native HYPE towards the asset. `probe` has open limits (to measure the route as a whole); `guarded` has per-hop
// and per-asset limits from executable quotes at the same block, widened by the configured slippage.
import { zeroAddress, type Address } from "viem";
import { stateViewAbi, v4QuoterAbi, launchRouterAbi } from "../abis.js";
import { eqAddr, midIn, poolId, solveMinIn, type PoolKey } from "../pricing/poolmath.js";
import type { Reader } from "../reader.js";
import type { CompositeInfo, Leg, SizeReport } from "../value.js";
import type { ExecCall, ExecHop, ExecLeg } from "./executor.js";

export type Direction = "buy-redeem" | "mint-sell";
export const DIRECTIONS: readonly Direction[] = ["buy-redeem", "mint-sell"];

const MAX_HOPS = 3;
const U128 = (1n << 128n) - 1n;
const U256 = (1n << 256n) - 1n;

export interface HopQuoter {
  /** Output for an exact input of `tokenIn`. */
  exactIn(key: PoolKey, tokenIn: Address, amountIn: bigint, block: bigint): Promise<bigint>;
  /** Least input of `tokenIn` that yields `amountOut` of the other currency. */
  exactOut(key: PoolKey, tokenIn: Address, amountOut: bigint, block: bigint): Promise<bigint>;
}

export class OnchainHopQuoter implements HopQuoter {
  constructor(private readonly r: Reader, private readonly a: { quoter: Address; router: Address; stateView: Address }) {}

  async exactIn(key: PoolKey, tokenIn: Address, amountIn: bigint, block: bigint): Promise<bigint> {
    const zeroForOne = eqAddr(key.currency0, tokenIn);
    if (eqAddr(key.hooks, zeroAddress)) {
      const res = (await this.r.simulate({
        address: this.a.quoter, abi: v4QuoterAbi, functionName: "quoteExactInputSingle",
        args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: "0x" }], blockNumber: block,
      })) as readonly [bigint, bigint];
      return res[0];
    }
    return (await this.r.simulate({
      address: this.a.router, abi: launchRouterAbi, functionName: "quoteExactIn", args: [key, zeroForOne, amountIn], blockNumber: block,
    })) as bigint;
  }

  async exactOut(key: PoolKey, tokenIn: Address, amountOut: bigint, block: bigint): Promise<bigint> {
    const zeroForOne = eqAddr(key.currency0, tokenIn);
    if (eqAddr(key.hooks, zeroAddress)) {
      const res = (await this.r.simulate({
        address: this.a.quoter, abi: v4QuoterAbi, functionName: "quoteExactOutputSingle",
        args: [{ poolKey: key, zeroForOne, exactAmount: amountOut, hookData: "0x" }], blockNumber: block,
      })) as readonly [bigint, bigint];
      return res[0];
    }
    // Montra pools quote exact-in only.
    const s = (await this.r.read({
      address: this.a.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId(key)], blockNumber: block,
    })) as readonly [bigint, number, number, number];
    const mid = s[0] === 0n ? 10n ** 15n : midIn(s[0], zeroForOne, amountOut);
    const solved = await solveMinIn((x) => this.exactIn(key, tokenIn, x, block), amountOut, mid + mid / 50n + 1n, 10n ** 30n);
    if (!solved) throw new Error("no input amount reaches the wanted output");
    return solved.x;
  }
}

export interface PathError {
  error: string;
}

/** HYPE-to-asset hops from a quote's pools. Fails for WHYPE-quoted pools and long paths, which the executor refuses. */
export function pathFromPools(asset: Address, pools: readonly { key: PoolKey }[]): ExecHop[] | PathError {
  if (pools.length === 0 || pools.length > MAX_HOPS) return { error: `path of ${pools.length} pools (1 to ${MAX_HOPS} supported)` };
  let at: Address = zeroAddress;
  const out: ExecHop[] = [];
  for (const { key } of pools) {
    const far = eqAddr(key.currency0, at) ? key.currency1 : eqAddr(key.currency1, at) ? key.currency0 : null;
    if (far === null) return { error: "path does not connect from native HYPE (a WHYPE-quoted pool is not supported)" };
    out.push({ currency: far, fee: key.fee, tickSpacing: key.tickSpacing, hooks: key.hooks, limit: 0n });
    at = far;
  }
  return eqAddr(at, asset) ? out : { error: "path does not end at the asset" };
}

/** A path the contract's shape check accepts for a leg that is never swapped (skipped, or a zero amount). */
const unusedPath = (asset: Address): ExecHop[] => [{ currency: asset, fee: 3000, tickSpacing: 60, hooks: zeroAddress, limit: 0n }];

const down = (v: bigint, bps: bigint) => (v * (10_000n - bps)) / 10_000n;
const up = (v: bigint, bps: bigint) => (v * (10_000n + bps) + 9_999n) / 10_000n;

export interface RouteInput {
  direction: Direction;
  info: CompositeInfo;
  report: SizeReport;
  whype: Address;
  /** Redeem only; mint-sell never skips. */
  skipMask: bigint;
  slippageBps: bigint;
}

export interface Route {
  /** Quoted HYPE spent to acquire the shares (buy-redeem) or the assets (mint-sell). */
  spend: bigint;
  /** `spend` widened by slippage: the most the simulated executor may need. */
  maxSpend: bigint;
  skipMask: bigint;
  probe(deadline: bigint): ExecCall;
  guarded(q: HopQuoter, block: bigint, minProfit: bigint, deadline: bigint): Promise<ExecCall>;
}

export type RouteResult = { ok: true; route: Route } | { ok: false; reason: "unsupported-route" | "missing-asset-limit" | "unpriceable-leg" | "no-pool-quote"; detail: string };

interface LegPlan {
  asset: Address;
  amount: bigint;
  path: ExecHop[];
  pools: PoolKey[];
  /** Swapped at all (not WHYPE, not skipped, not zero). */
  swapped: boolean;
  skipped: boolean;
}

export function buildRoute(i: RouteInput): RouteResult {
  const redeem = i.direction === "buy-redeem";
  const side = redeem ? i.report.redeem : i.report.mint;
  const skipMask = redeem ? i.skipMask : 0n;
  const price = redeem ? i.report.pool.buyCostHype : i.report.pool.sellProceedsHype;
  if (price === null || price <= 0n) return { ok: false, reason: "no-pool-quote", detail: `no executable ${redeem ? "buy" : "sell"} quote in the composite pool` };
  if (side.amounts === null || side.legs.length !== i.info.assets.length) return { ok: false, reason: "unpriceable-leg", detail: side.reasons.join("; ") || "no preview amounts" };
  if (!redeem && side.totalHype === null) return { ok: false, reason: "unpriceable-leg", detail: "mint cost incomplete" };

  const plans: LegPlan[] = [];
  for (let n = 0; n < i.info.assets.length; n++) {
    const asset = i.info.assets[n]!.address;
    const leg: Leg = side.legs[n]!;
    const skipped = ((skipMask >> BigInt(n)) & 1n) === 1n;
    const isWhype = eqAddr(asset, i.whype);
    const plan: LegPlan = { asset, amount: side.amounts[n]!, path: isWhype ? [] : unusedPath(asset), pools: [], swapped: false, skipped };
    if (!skipped) {
      if (leg.status === "unpriceable" || leg.status === "skipped-frozen") return { ok: false, reason: "unpriceable-leg", detail: `${leg.symbol}: ${leg.reason ?? leg.status}` };
      if (skipMask !== 0n && plan.amount === 0n) return { ok: false, reason: "missing-asset-limit", detail: `${leg.symbol}: zero amount cannot carry the nonzero assetLimit a skipMask requires` };
      if (!isWhype && plan.amount > 0n) {
        if (!leg.quote) return { ok: false, reason: "unpriceable-leg", detail: `${leg.symbol}: no quote` };
        const path = pathFromPools(asset, leg.quote.hops);
        if (!Array.isArray(path)) return { ok: false, reason: "unsupported-route", detail: `${leg.symbol}: ${path.error}` };
        plan.path = path;
        plan.pools = leg.quote.hops.map((h) => h.key);
        plan.swapped = true;
      }
    }
    plans.push(plan);
  }

  const shares = i.report.shares;
  const spend = redeem ? price : side.totalHype!;
  const maxSpend = redeem ? price : up(side.totalHype!, i.slippageBps);
  if (maxSpend > U128 || shares > U128 || price > U128) return { ok: false, reason: "unsupported-route", detail: "amount exceeds uint128" };

  const assemble = (legs: ExecLeg[], minOut: bigint, minProfit: bigint, deadline: bigint): ExecCall =>
    redeem
      ? { fn: "buyAndRedeem", params: { composite: i.info.address, hypeIn: price, minShares: minOut, skipMask, harvest: false, legs, minProfit, deadline } }
      : { fn: "mintAndSell", params: { composite: i.info.address, shares, minHypeOut: minOut, legs, minProfit, deadline } };

  const probe = (deadline: bigint): ExecCall => {
    const legs = plans.map((p) => ({
      // Selling: no minimum. Buying: no maximum.
      path: p.path.map((h) => ({ ...h, limit: redeem ? 0n : U128 })),
      // A skipMask requires a nonzero limit on every unskipped leg.
      assetLimit: redeem ? (skipMask !== 0n && !p.skipped ? 1n : 0n) : U256,
    }));
    return assemble(legs, 0n, 1n, deadline);
  };

  const guarded = async (q: HopQuoter, block: bigint, minProfit: bigint, deadline: bigint): Promise<ExecCall> => {
    const legs: ExecLeg[] = [];
    for (const p of plans) {
      const path = p.path.map((h) => ({ ...h }));
      if (p.swapped) {
        // From the asset end towards HYPE: selling feeds each output forward, buying works out each input backwards.
        let amount = p.amount;
        for (let j = path.length - 1; j >= 0; j--) {
          const near = j === 0 ? zeroAddress : path[j - 1]!.currency;
          if (redeem) {
            amount = await q.exactIn(p.pools[j]!, path[j]!.currency, amount, block);
            path[j]!.limit = down(amount, i.slippageBps);
          } else {
            amount = await q.exactOut(p.pools[j]!, near, amount, block);
            path[j]!.limit = up(amount, i.slippageBps) + 1n;
          }
          if (path[j]!.limit > U128) path[j]!.limit = U128;
        }
      }
      let assetLimit: bigint;
      if (redeem) {
        assetLimit = p.skipped ? 0n : down(p.amount, i.slippageBps);
        if (skipMask !== 0n && !p.skipped && assetLimit === 0n) assetLimit = 1n;
      } else assetLimit = p.amount === 0n ? 0n : up(p.amount, i.slippageBps) + 1n;
      legs.push({ path, assetLimit });
    }
    return assemble(legs, redeem ? down(shares, i.slippageBps) : down(price, i.slippageBps), minProfit, deadline);
  };

  return { ok: true, route: { spend, maxSpend, skipMask, probe, guarded } };
}
