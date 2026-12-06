// Reasons not to trade. Pure functions of what was read, so each has a unit test.
import type { CompositeInfo, Health, SizeReport } from "../value.js";
import { effectiveCap, type ArbConfig } from "./config.js";
import type { Direction } from "./route.js";

export type SkipReason =
  | "not-allowlisted"
  | "caps-zero"
  | "daily-cap-exhausted"
  | "over-cap"
  | "gas-price-cap"
  | "composite-broken"
  | "stranded-rewards"
  | "frozen-leg"
  | "unpriceable-leg"
  | "no-pool-quote"
  | "not-decision-grade"
  | "unsupported-route"
  | "missing-asset-limit"
  | "no-gross-profit"
  | "below-min-profit"
  | "sim-revert"
  | "gas-estimate-failed"
  | "stale-block"
  | "startup-check-failed"
  | "rpc-error";

export interface Skip {
  reason: SkipReason;
  detail: string;
}

/** Checks that need no RPC call. */
export function configGuards(info: CompositeInfo, c: ArbConfig): Skip[] {
  const out: Skip[] = [];
  if (!c.allowlist.has(info.address.toLowerCase())) out.push({ reason: "not-allowlisted", detail: "composite is not in KEEPER_ALLOWLIST" });
  if (c.perTradeCap === 0n || c.dailyCap === 0n) out.push({ reason: "caps-zero", detail: `per-trade cap ${c.perTradeCap}, daily cap ${c.dailyCap}` });
  else if (effectiveCap(c) === 0n) out.push({ reason: "daily-cap-exhausted", detail: `spent ${c.spentToday} of ${c.dailyCap}` });
  return out;
}

export const frozenMask = (h: Health): bigint => h.frozen.reduce((m, i) => m | (1n << BigInt(i)), 0n);

/** The skipMask to use, or why the frozen legs forbid the trade. A mask is only ever the configured one. */
export function skipMaskFor(direction: Direction, info: CompositeInfo, h: Health, c: ArbConfig): { mask: bigint } | Skip {
  const frozen = frozenMask(h);
  const configured = direction === "buy-redeem" ? (c.skipMasks.get(info.address.toLowerCase()) ?? 0n) : 0n;
  if (frozen === configured) return { mask: configured };
  return { reason: "frozen-leg", detail: `frozen mask ${frozen}, configured skipMask ${configured}${direction === "mint-sell" ? " (mint cannot skip)" : ""}` };
}

/** Checks on what was read for one size and direction. */
export function marketGuards(direction: Direction, info: CompositeInfo, h: Health, r: SizeReport, c: ArbConfig): Skip[] {
  if (h.broken) return [{ reason: "composite-broken", detail: h.flags.map((f) => f.detail).join("; ").slice(0, 300) }];
  const out: Skip[] = [];
  const stranded = h.flags.filter((f) => f.code === "stranded-rewards");
  if (stranded.length) out.push({ reason: "stranded-rewards", detail: stranded.map((f) => f.detail).join("; ").slice(0, 300) });
  const mask = skipMaskFor(direction, info, h, c);
  if ("reason" in mask) out.push(mask);
  const side = direction === "buy-redeem" ? r.redeem : r.mint;
  const unpriced = side.legs.filter((l) => l.status === "unpriceable");
  if (side.amounts === null || unpriced.length)
    out.push({ reason: "unpriceable-leg", detail: (unpriced.map((l) => `${l.symbol}: ${l.reason}`).join("; ") || side.reasons.join("; ")).slice(0, 300) });
  const quote = direction === "buy-redeem" ? r.pool.buyCostHype : r.pool.sellProceedsHype;
  if (quote === null) out.push({ reason: "no-pool-quote", detail: r.pool.reasons.join("; ").slice(0, 300) || "no composite pool quote" });
  if (!side.decisionGrade || !r.pool.decisionGrade) {
    const why = [...side.reasons, ...r.pool.reasons];
    const legNotes = side.legs.filter((l) => l.quote && l.quote.confidence === "low").map((l) => `${l.symbol}: ${l.quote!.notes.at(-1)}`);
    out.push({
      reason: "not-decision-grade",
      detail: `side ${side.decisionGrade ? "ok" : side.confidence}, pool ${r.pool.decisionGrade ? "ok" : r.pool.confidence}: ${[...why, ...legNotes].join("; ")}`.slice(0, 400),
    });
  }
  return out;
}
