// Evaluates one (composite, direction, size) at a fresh block and searches sizes under the caps. DRY RUN ONLY: the
// strongest result is a log line saying a route would pass every guard. Nothing here can send anything.
import { DECISION_MAX_AGE_BLOCKS } from "../pricing/thresholds.js";
import { reasonOf } from "../pricing/errors.js";
import { isTransportError, type Head, type Reader } from "../reader.js";
import type { CompositeInfo, Health, SizeReport, ValueCalculator } from "../value.js";
import type { Address } from "viem";
import { effectiveCap, minProfitFor, type ArbConfig } from "./config.js";
import type { ExecCall, GasQuote, SimEnv, Simulator } from "./executor.js";
import { configGuards, frozenMask, marketGuards, skipMaskFor, type Skip, type SkipReason } from "./guards.js";
import { buildRoute, DIRECTIONS, type Direction, type HopQuoter, type Route } from "./route.js";

export const NOT_ACTIONABLE = "NOT ACTIONABLE";

export type Mode = "actionable" | "what-if";

export interface Result {
  kind: "opportunity" | "skip";
  mode: Mode;
  composite: Address;
  index: number;
  symbol: string;
  direction: Direction;
  shares: bigint | null;
  block: bigint | null;
  /** First (deciding) reason of a skip. */
  reason?: SkipReason;
  detail?: string;
  /** what-if: every guard that would have stopped a real evaluation. */
  blockers?: SkipReason[];
  spend?: bigint;
  /** Executor native + WHYPE delta in the joint simulation. */
  gross?: bigint;
  gasUnits?: bigint;
  l1Gas?: bigint | null;
  gasPrice?: bigint;
  gasCost?: bigint;
  /** gross - gasCost */
  net?: bigint;
  minProfit?: bigint;
  skipMask?: bigint;
  /** The guarded call that passed (opportunities only). */
  call?: ExecCall;
}

export interface EngineDeps {
  reader: Pick<Reader, "head">;
  calc: Pick<ValueCalculator, "inspect" | "size">;
  sim: Simulator;
  hops: HopQuoter;
  config: ArbConfig;
  whype: Address;
  /** Re-runs the startup checks (code hashes, proxy slots including WHYPE). Throwing stops the trade. */
  recheck(): Promise<void>;
  log(record: Record<string, unknown>): void;
  maxSimAgeBlocks?: bigint;
}

interface Quoted {
  head: Head;
  health: Health;
  report: SizeReport;
}

const UNLIMITED = 1n << 255n;

export class ArbEngine {
  constructor(private readonly d: EngineDeps) {}

  /** Health, previews, leg quotes and pool quotes at the current head block. */
  private async quote(info: CompositeInfo, shares: bigint): Promise<Quoted> {
    const head = await this.d.reader.head();
    const health = await this.d.calc.inspect(info, head.number);
    const report = await this.d.calc.size(info, health, shares);
    return { head, health, report };
  }

  /** Logs the result. The guarded calldata is left out of the line. */
  private emit(r: Result): Result {
    const { call: _call, ...rest } = r;
    this.d.log({
      event: r.kind,
      dryRun: true,
      sent: false,
      ...(r.mode === "what-if" ? { label: NOT_ACTIONABLE } : {}),
      ...rest,
    });
    return r;
  }

  private base(info: CompositeInfo, direction: Direction, mode: Mode, shares: bigint | null, block: bigint | null) {
    return { mode, composite: info.address, index: info.index, symbol: info.symbol, direction, shares, block };
  }

  /** One size, quoted and simulated at a fresh block. `quoted` lets what-if share one quote between both directions. */
  async evaluate(info: CompositeInfo, direction: Direction, shares: bigint, mode: Mode, quoted?: Quoted): Promise<Result> {
    const c = this.d.config;
    const actionable = mode === "actionable";
    let out: Omit<Result, "kind"> = this.base(info, direction, mode, shares, null);
    const blockers: SkipReason[] = [];
    const skip = (s: Skip): Result => this.emit({ ...out, kind: "skip", reason: s.reason, detail: s.detail, ...(actionable ? {} : { blockers }) });
    /** True when the evaluation must stop here. what-if records the guard and carries on. */
    const guard = (s: Skip): boolean => {
      blockers.push(s.reason);
      return actionable;
    };
    try {
      for (const s of configGuards(info, c)) if (guard(s)) return skip(s);
      const { head, health, report } = quoted ?? (await this.quote(info, shares));
      const block = head.number;
      out = { ...out, block };

      const market = marketGuards(direction, info, health, report, c);
      for (const s of market) blockers.push(s.reason);
      if (market.length && actionable) return skip(market[0]!);
      // These leave nothing to simulate, in either mode.
      const fatal = market.find((s) => s.reason === "composite-broken" || s.reason === "unpriceable-leg" || s.reason === "no-pool-quote");
      if (fatal) return skip(fatal);

      const configured = skipMaskFor(direction, info, health, c);
      const mask = "mask" in configured ? configured.mask : direction === "buy-redeem" ? frozenMask(health) : 0n;
      const built = buildRoute({ direction, info, report, whype: this.d.whype, skipMask: mask, slippageBps: c.slippageBps });
      if (!built.ok) {
        blockers.push(built.reason);
        return skip({ reason: built.reason, detail: built.detail });
      }
      const route: Route = built.route;
      out = { ...out, spend: route.spend, skipMask: route.skipMask };

      const cap = effectiveCap(c);
      if (route.maxSpend > cap && guard({ reason: "over-cap", detail: "" }))
        return skip({ reason: "over-cap", detail: `needs up to ${route.maxSpend} wei, cap ${cap}` });
      // what-if ignores caps and capital: it measures the route, it does not clear it.
      const env: SimEnv = actionable
        ? { composite: info.address, balance: cap, perTradeCap: c.perTradeCap, dailyCap: cap }
        : { composite: info.address, balance: route.maxSpend * 2n + 10n ** 19n, perTradeCap: UNLIMITED, dailyCap: UNLIMITED };

      const deadline = head.timestamp + c.deadlineSec;
      const probe = route.probe(deadline);
      const first = await this.d.sim.run(probe, env, block);
      if (!first.ok && first.kind === "revert") return skip({ reason: "sim-revert", detail: first.error });
      const gross = first.ok ? first.profit : first.gross;
      out = { ...out, gross };
      if (!first.ok || gross <= 0n) return skip({ reason: "no-gross-profit", detail: `executor balance delta ${gross} wei before gas` });

      let gas: GasQuote;
      try {
        gas = await this.d.sim.gas(probe, env, block);
      } catch (e) {
        return skip({ reason: isTransportError(e) ? "rpc-error" : "gas-estimate-failed", detail: reasonOf(e) });
      }
      const gasCost = gas.gasUnits * gas.gasPrice;
      const minProfit = minProfitFor(c, gasCost, route.spend);
      out = { ...out, gasUnits: gas.gasUnits, l1Gas: gas.l1Gas, gasPrice: gas.gasPrice, gasCost, net: gross - gasCost, minProfit };
      if (gas.gasPrice > c.maxGasPrice && guard({ reason: "gas-price-cap", detail: "" }))
        return skip({ reason: "gas-price-cap", detail: `gas price ${gas.gasPrice} above cap ${c.maxGasPrice}` });
      if (gross < minProfit) return skip({ reason: "below-min-profit", detail: `gross ${gross} < gas ${gasCost} plus margin = ${minProfit}` });

      const call = await route.guarded(this.d.hops, block, minProfit, deadline);
      const final = await this.d.sim.run(call, env, block);
      if (!final.ok)
        return skip({ reason: "sim-revert", detail: `with limits and minProfit: ${final.kind === "revert" ? final.error : `profit guard, delta ${final.gross}`}` });

      if (actionable) {
        const now = await this.d.reader.head();
        const max = this.d.maxSimAgeBlocks ?? DECISION_MAX_AGE_BLOCKS;
        if (now.number - block > max) return skip({ reason: "stale-block", detail: `head moved ${now.number - block} blocks since the quote (limit ${max})` });
        try {
          await this.d.recheck();
        } catch (e) {
          return skip({ reason: "startup-check-failed", detail: reasonOf(e) });
        }
      }
      return this.emit({ ...out, kind: "opportunity", gross: final.profit, net: final.profit - gasCost, call, ...(actionable ? {} : { blockers }) });
    } catch (e) {
      return skip({ reason: isTransportError(e) ? "rpc-error" : "sim-revert", detail: reasonOf(e) });
    }
  }

  /** what-if: both directions of one size from a single quote. */
  async whatIf(info: CompositeInfo, shares: bigint): Promise<Result[]> {
    let quoted: Quoted | undefined;
    try {
      quoted = await this.quote(info, shares);
    } catch {
      quoted = undefined; // evaluate() will try again and log the failure
    }
    const out: Result[] = [];
    for (const direction of DIRECTIONS) out.push(await this.evaluate(info, direction, shares, "what-if", quoted));
    return out;
  }

  /**
   * Size search under the caps: a halving ladder from the largest affordable size, two refinements around the best,
   * then the winner is quoted and simulated again at a fresh block. Only that last result can be acted on.
   */
  async search(info: CompositeInfo, direction: Direction): Promise<Result> {
    const blocked = configGuards(info, this.d.config)[0];
    const stop = (s: Skip) => this.emit({ ...this.base(info, direction, "actionable", null, null), kind: "skip", ...s });
    if (blocked) return stop(blocked);
    let max: bigint;
    try {
      const probe = await this.quote(info, 10n ** 16n);
      const mid = probe.report.pool.midHype;
      if (mid === null || mid <= 0n) return stop({ reason: probe.health.broken ? "composite-broken" : "no-pool-quote", detail: "no pool mid price to size against" });
      // Leave room for slippage, pool fee and impact so the largest rung is not refused by the cap.
      const room = 10_000n - 2n * this.d.config.slippageBps - 500n;
      max = (((effectiveCap(this.d.config) * room) / 10_000n) * 10n ** 16n) / mid;
    } catch (e) {
      return stop({ reason: "rpc-error", detail: reasonOf(e) });
    }
    if (max <= 0n) return stop({ reason: "over-cap", detail: "the cap buys no shares" });

    const tried: Result[] = [];
    const run = async (s: bigint) => tried.push(await this.evaluate(info, direction, s, "actionable"));
    for (let k = 0; k < 5 && max >> BigInt(k) > 0n; k++) await run(max >> BigInt(k));
    const best = () =>
      tried.filter((r) => r.kind === "opportunity").sort((a, b) => (a.net! > b.net! ? -1 : a.net! < b.net! ? 1 : 0))[0];
    const winner = best();
    if (!winner) return tried[0]!;
    for (const s of [(winner.shares! * 3n) / 4n, (winner.shares! * 3n) / 2n]) if (s > 0n && s <= max) await run(s);
    const chosen = best()!.shares!;
    this.d.log({ event: "size-chosen", dryRun: true, composite: info.address, direction, shares: chosen, triedSizes: tried.length });
    return this.evaluate(info, direction, chosen, "actionable");
  }
}

/** One JSON object per line; bigints as decimal strings. */
export const jsonLine = (record: Record<string, unknown>): string =>
  JSON.stringify({ ts: new Date().toISOString(), ...record }, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
