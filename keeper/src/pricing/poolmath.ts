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
 * Price impact in bps of swapping `amountIn` compared with swapping a thousandth of it, both executed (so the pool fee
 * cancels out). Null when the amounts are too small to compare.
 */
export async function probeImpactBps(f: (x: bigint) => Promise<bigint>, amountIn: bigint): Promise<number | null> {
  const ref = amountIn / 1000n;
  if (ref <= 0n) return null;
  const small = await f(ref);
  if (small <= 0n) return null;
  const big = await f(amountIn);
  return Number(10_000n - (big * ref * 10_000n) / (small * amountIn));
}

/**
 * Smallest x (within `tolBps` of the true minimum) with f(x) >= target, for a nondecreasing f.
 * Used to price a buy through pools that can only quote exact-in. Returns the bracket's upper end, so
 * f(result) >= target is always known to hold. Null if no x up to `maxIn` reaches the target, or if the
 * search does not close the bracket within `maxIter` calls: an unconverged figure is never returned.
 */
export async function solveMinIn(
  f: (x: bigint) => Promise<bigint>,
  target: bigint,
  guess: bigint,
  maxIn: bigint,
  tolBps = 1,
  maxIter = 80,
): Promise<{ x: bigint; out: bigint; iterations: number } | null> {
  const tol = BigInt(tolBps);
  let lo = 0n; // f(lo) < target (f(0) = 0 < target)
  let loOut = 0n;
  let hi: bigint | null = null; // f(hi) >= target
  let hiOut = 0n;
  let width: bigint | null = null;
  let slow = 0; // consecutive steps that did not halve the bracket
  let x = guess > 0n ? guess : 1n;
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
    if (hi === null) {
      // still below the target: scale up proportionally, with a little extra for price impact
      const base = loOut > 0n ? (lo * target) / loOut : lo * 2n;
      x = base > lo ? base + base / 100n + 1n : lo * 2n + 1n;
      continue;
    }
    if ((hi - lo) * 10_000n <= hi * tol || hi - lo <= 1n) return { x: hi, out: hiOut, iterations: i };
    slow = width !== null && (hi - lo) * 2n > width ? slow + 1 : 0;
    width = hi - lo;
    let nx: bigint;
    if (slow >= 2) {
      // interpolation is crawling: cut the bracket instead (faster than halving while the lower end is still 0)
      nx = lo === 0n ? hi / 16n : (lo + hi) / 2n;
    } else if (slow === 1 && out >= target) {
      // For a concave f the chord lands above the root, so lo would never move: probe just under hi.
      nx = hi - (hi * tol) / 10_000n - 1n;
    } else {
      nx = hiOut > loOut ? lo + ((hi - lo) * (target - loOut)) / (hiOut - loOut) : (lo + hi) / 2n;
    }
    if (nx <= lo || nx >= hi) nx = (lo + hi) / 2n;
    x = nx;
  }
  return null;
}
