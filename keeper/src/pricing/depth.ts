import { isTransportError } from "../reader.js";
import { reasonOf } from "./errors.js";
import { probeImpactBps } from "./poolmath.js";
import { MAX_DEPTH_SHARE_BPS } from "./thresholds.js";

export interface DepthCheck {
  /** StateView's in-range virtual reserve of the pool's HYPE-side currency. Can only fail a pool, never pass it. */
  virtualReserve: bigint;
  /** The depth floor and the trade size, both in that same currency. */
  floor: bigint;
  trade: bigint;
  /** Turns an amount of that currency into an amount of the currency actually paid in (identity for a buy). */
  toInput: (x: bigint) => bigint;
  /** Executable exact-in quote in the trade's direction. */
  quoteIn: (amountIn: bigint) => Promise<bigint>;
}

/**
 * Why a pool is too shallow for a trade, or null. Virtual reserves describe only the current tick range and are cheap
 * to fake with a narrow position, so a pool that passes them must also execute a real probe of max(trade, 5% of the
 * floor) with limited price impact. Transport errors throw.
 */
export async function depthProblem(c: DepthCheck): Promise<string | null> {
  if (c.virtualReserve < c.floor) return `in-range HYPE depth ${c.virtualReserve} is under the floor of ${c.floor}`;
  if ((c.trade * 10_000n) / c.virtualReserve >= MAX_DEPTH_SHARE_BPS) return `trade is ${MAX_DEPTH_SHARE_BPS} bps or more of the in-range depth`;
  const min = (c.floor * MAX_DEPTH_SHARE_BPS) / 10_000n;
  const probe = c.toInput(c.trade > min ? c.trade : min);
  try {
    const impact = await probeImpactBps(c.quoteIn, probe);
    if (impact === null) return "executable depth could not be measured";
    if (BigInt(impact) >= MAX_DEPTH_SHARE_BPS) return `executable depth too small: a probe of ${probe} moves the price ${impact} bps`;
    return null;
  } catch (e) {
    if (isTransportError(e)) throw e;
    return `executable depth probe failed: ${reasonOf(e)}`;
  }
}
