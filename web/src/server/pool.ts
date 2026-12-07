// Price and depth of a hookless HYPE/share pool (0.30%, tick spacing 60): basket pools and launch pools alike.
// A failure to reach the node THROWS, so the cache keeps its last good answer. Only what the chain itself answered
// (no pool, no liquidity, the quote cannot fill) becomes a null with a reason.
import { formatEther, parseAbi, zeroAddress, type Address, type Hex } from 'viem';
import { stateViewAbi, v4QuoterAbi } from '../../../keeper/src/abis.js';
import { midOut, poolId, sortedKey } from '../../../keeper/src/pricing/poolmath.js';
import { isTransportError } from '../../../keeper/src/reader.js';
import type { Chain } from './chain';
import type { PoolFigures } from './types';

const Q96 = 1n << 96n;
const PIPS = 1_000_000n;
const SHARE = 10n ** 18n; // basket shares have 18 decimals
const MAX_UINT128 = (1n << 128n) - 1n;

const SPACING = 60;
const tickAbi = parseAbi([
  'function getTickBitmap(bytes32 poolId, int16 word) view returns (uint256)',
  'function getTickLiquidity(bytes32 poolId, int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet)',
]);

const sqrtBig = (n: bigint): bigint => {
  let x = n;
  let y = (x + 1n) >> 1n;
  while (y < x) {
    x = y;
    y = (x + n / x) >> 1n;
  }
  return x;
};
/** sqrtPriceX96 at a tick, close to 1 part in 10^13: enough for the check against the quoter. */
export const sqrtAtTick = (tick: number): bigint => BigInt(Math.round(Math.exp((tick * Math.log1p(1e-4)) / 2) * 2 ** 48)) << 48n;

/** The price after the HYPE-per-share price has risen 2%. Native HYPE is currency0, so buying LOWERS sqrtPriceX96. */
const twoPercentUp = (sqrtPriceX96: bigint): bigint => sqrtBig((sqrtPriceX96 * sqrtPriceX96 * 100n) / 102n);

/** Initialised ticks the price crosses on that move, nearest first, with the liquidity change at each. */
async function ticksCrossed(c: Chain, id: Hex, tick: number, target: bigint, block: bigint) {
  const candidates: number[] = [];
  for (let t = Math.floor(tick / SPACING) * SPACING; sqrtAtTick(t) > target; t -= SPACING) candidates.push(t);
  const at = { address: c.resolved.stateView, abi: tickAbi, blockNumber: block } as const;
  const words = new Map<number, bigint>();
  for (const word of new Set(candidates.map((t) => (t / SPACING) >> 8))) {
    words.set(word, (await c.reader.read({ ...at, functionName: 'getTickBitmap', args: [id, word] })) as bigint);
  }
  const out: { tick: number; net: bigint }[] = [];
  for (const t of candidates) {
    const compressed = t / SPACING;
    if (((words.get(compressed >> 8)! >> BigInt(compressed & 255)) & 1n) === 0n) continue;
    const res = (await c.reader.read({ ...at, functionName: 'getTickLiquidity', args: [id, t] })) as readonly [bigint, bigint];
    out.push({ tick: t, net: res[1] });
  }
  return out;
}

/**
 * HYPE (fees included) that lifts the price by 2%, and the shares that purchase returns, walking each change of
 * liquidity on the way. Null when liquidity runs out first.
 */
export function twoPercentBuy(
  sqrtPriceX96: bigint,
  liquidity: bigint,
  feePips: bigint,
  crossed: readonly { tick: number; net: bigint }[],
): { hypeIn: bigint; sharesOut: bigint } | null {
  const target = twoPercentUp(sqrtPriceX96);
  let from = sqrtPriceX96;
  let l = liquidity;
  let hypeIn = 0n;
  let sharesOut = 0n;
  const stops = [...crossed.map((x) => ({ at: sqrtAtTick(x.tick), net: x.net })), { at: target, net: 0n }];
  for (const stop of stops) {
    if (l <= 0n) return null;
    const to = stop.at > from ? from : stop.at < target ? target : stop.at;
    const net = (l * Q96 * (from - to)) / (from * to);
    hypeIn += (net * PIPS + PIPS - feePips - 1n) / (PIPS - feePips);
    sharesOut += (l * (from - to)) / Q96;
    from = to;
    l -= stop.net; // moving down through a tick removes its net liquidity
  }
  return { hypeIn, sharesOut };
}

/** The pool {native HYPE, shareToken, 0.30%, spacing 60, no hooks}, read at `block`. */
export async function poolFigures(c: Chain, shareToken: Address, block: bigint): Promise<PoolFigures> {
  const key = sortedKey(zeroAddress, shareToken, 3000, 60);
  const id = poolId(key);
  const stateView = { address: c.resolved.stateView, abi: stateViewAbi, args: [id], blockNumber: block } as const;
  const [slot0, liquidity] = (await Promise.all([
    c.reader.read({ ...stateView, functionName: 'getSlot0' }),
    c.reader.read({ ...stateView, functionName: 'getLiquidity' }),
  ])) as [readonly [bigint, number, number, number], bigint];
  const [sqrt, tick, protocolFee, lpFee] = slot0;

  const none = (reason: string): PoolFigures => ({ priceHype: null, depthHype: null, reason });
  if (sqrt === 0n) return none('there is no pool yet');
  if (liquidity === 0n) return none('the pool has nothing to trade against at its current price');
  const price = midOut(sqrt, false, SHARE);
  if (price === 0n) return none('the pool price is too small to show');
  const priceHype = Number(formatEther(price));
  const noDepth = (reason: string): PoolFigures => ({ priceHype, depthHype: null, reason });

  // v4 charges the protocol fee of this direction first, then the pool fee on what is left.
  const protocol = BigInt(protocolFee & 0xfff);
  const fee = protocol + BigInt(lpFee) - (protocol * BigInt(lpFee)) / PIPS;
  if (fee >= PIPS) return noDepth('the pool fee is too high to measure depth');
  const buy = twoPercentBuy(sqrt, liquidity, fee, await ticksCrossed(c, id, tick, twoPercentUp(sqrt), block));
  if (!buy) return noDepth('liquidity runs out before the price moves 2%');
  const { hypeIn, sharesOut } = buy;
  if (hypeIn <= 0n || sharesOut <= 0n || hypeIn > MAX_UINT128) return noDepth('the pool is too small to measure depth');

  let quoted: bigint;
  try {
    const res = (await c.reader.simulate({
      address: c.resolved.addresses.quoter,
      abi: v4QuoterAbi,
      functionName: 'quoteExactInputSingle',
      args: [{ poolKey: key, zeroForOne: true, exactAmount: hypeIn, hookData: '0x' }],
      blockNumber: block,
    })) as readonly [bigint, bigint];
    quoted = res[0];
  } catch (e) {
    if (isTransportError(e)) throw e;
    return noDepth('a test quote could not be filled before the price moved 2%');
  }
  // A real quote of that size must return what the tick arithmetic expects (to 1 part in a million).
  const off = quoted > sharesOut ? quoted - sharesOut : sharesOut - quoted;
  if (off > sharesOut / PIPS + 4n) return noDepth('a test quote did not match the pool figures, so the depth is not confirmed');
  return { priceHype, depthHype: Number(formatEther(hypeIn)), reason: null };
}
