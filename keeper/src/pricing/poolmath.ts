import { encodeAbiParameters, keccak256, zeroAddress, type Address, type Hex } from "viem";

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

const Q192 = 1n << 192n;

export const eqAddr = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const isNative = (a: string) => eqAddr(a, zeroAddress);

export function sortedKey(a: Address, b: Address, fee: number, tickSpacing: number, hooks: Address = zeroAddress): PoolKey {
  const [currency0, currency1] = BigInt(a) < BigInt(b) ? [a, b] : [b, a];
  return { currency0, currency1, fee, tickSpacing, hooks };
}

export function poolId(k: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks],
    ),
  );
}

/** Mid output for `amountIn` through one pool at sqrtPriceX96 (raw base units, fee not applied). */
export function midOut(sqrtPriceX96: bigint, zeroForOne: boolean, amountIn: bigint): bigint {
  const p2 = sqrtPriceX96 * sqrtPriceX96; // token1 per token0, scaled by 2^192
  return zeroForOne ? (amountIn * p2) / Q192 : (amountIn * Q192) / p2;
}

/** Mid input needed for `amountOut` (inverse of midOut, rounded up). */
export function midIn(sqrtPriceX96: bigint, zeroForOne: boolean, amountOut: bigint): bigint {
  const p2 = sqrtPriceX96 * sqrtPriceX96;
  return zeroForOne ? ceilDiv(amountOut * Q192, p2) : ceilDiv(amountOut * p2, Q192);
}

export function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/** (mid - actual) / mid in bps, truncated toward zero; null if mid is 0. */
export function shortfallBps(mid: bigint, actual: bigint): number | null {
  if (mid <= 0n) return null;
  return Number(((mid - actual) * 10_000n) / mid);
}

/**
 * Smallest x (within `tolBps` of the true minimum) with f(x) >= target, for a nondecreasing f.
 * Used to price a buy through pools that can only quote exact-in. Returns the bracket's upper end, so
 * f(result) >= target is always known to hold. Null if no x up to `maxIn` reaches the target.
 */
export async function solveMinIn(
  f: (x: bigint) => Promise<bigint>,
  target: bigint,
  guess: bigint,
  maxIn: bigint,
  tolBps = 1,
  maxIter = 40,
): Promise<{ x: bigint; out: bigint; iterations: number } | null> {
  let lo = 0n; // f(lo) < target (f(0) = 0 < target)
  let hi: bigint | null = null;
  let hiOut = 0n;
  let x = guess > 0n ? guess : 1n;
  let loOut = 0n;
  for (let i = 1; i <= maxIter; i++) {
    if (x > maxIn) x = maxIn;
    const out = await f(x);
    if (out >= target) {
      hi = x;
      hiOut = out;
    } else {
      lo = x;
      loOut = out;
      if (x === maxIn) return null;
    }
    if (hi !== null && (hi - lo) * 10_000n <= hi * BigInt(tolBps)) return { x: hi, out: hiOut, iterations: i };
    // next guess: proportional step from the best bracket end, kept strictly inside the bracket
    if (hi === null) {
      const base = loOut > 0n ? (lo * target) / loOut : lo * 2n;
      x = base > lo ? base + base / 100n + 1n : lo * 2n + 1n;
      if (x <= lo) x = lo * 2n + 1n;
    } else {
      // secant between (lo, loOut) and (hi, hiOut)
      let nx: bigint;
      if (hiOut > loOut) nx = lo + ((hi - lo) * (target - loOut)) / (hiOut - loOut);
      else nx = (lo + hi) / 2n;
      nx += (hi * BigInt(tolBps)) / 20_000n + 1n; // aim just above the root so hi tightens too
      if (nx <= lo || nx >= hi) nx = (lo + hi) / 2n;
      if (nx === lo || nx === hi) return { x: hi, out: hiOut, iterations: i };
      x = nx;
    }
  }
  return hi !== null ? { x: hi, out: hiOut, iterations: maxIter } : null;
}
