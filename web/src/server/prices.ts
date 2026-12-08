// The fast part of the basket figures: what selling one share's tokens brings now and the pool price, for all baskets at
// one block. It follows the sale routes the slow part found (baskets.ts), so it needs only a few requests.
// A failure to reach the node THROWS, so the cache keeps its last good answer, marked old.
import { zeroAddress, type Abi, type Address } from 'viem';
import { launchRouterAbi, stateViewAbi, v4QuoterAbi } from '../../../keeper/src/abis.js';
import { eqAddr, midOut, poolId, sortedKey, type PoolKey } from '../../../keeper/src/pricing/poolmath.js';
import { isTransportError } from '../../../keeper/src/reader.js';
import type { SideResult } from '../../../keeper/src/value.js';
import type { Fresh } from './cache';
import { USDC } from './config';
import { pin, type Chain } from './chain';
import type { Detail } from './baskets';
import type { BasketList, Holding, PoolFigures, ReadPoint } from './types';
import { sellPastHook } from './usdc-pools';
import { hype } from './valuation';

const SHARE = 10n ** 18n;
const MAX_UINT128 = (1n << 128n) - 1n;

/** Below this many HYPE of (virtual) reserve, the HYPE/USDC pool is too easy to push to show dollars from it. */
const MIN_USD_POOL = 1000n * SHARE;

/** How to sell each holding, in the order of the holdings. Plain JSON: amounts are decimal strings. */
export type Recipe = {
  amount: string;
  /** From the token to HYPE. Empty: worth its amount in HYPE (WHYPE). Null: no sale was found. */
  hops: { key: PoolKey; zeroForOne: boolean; montra: boolean }[] | null;
}[];

export function recipeOf(side: SideResult): Recipe {
  return side.legs.map((l) => {
    const amount = l.amount.toString();
    if (l.status === 'zero-amount') return { amount, hops: [] };
    if (!l.quote) return { amount, hops: null };
    let token: Address = l.asset;
    // The keeper lists hops from HYPE to the token.
    const hops = [...l.quote.hops].reverse().map(({ key, kind }) => {
      const zeroForOne = eqAddr(key.currency0, token);
      token = zeroForOne ? key.currency1 : key.currency0;
      return { key, zeroForOne, montra: kind === 'montra-hook' };
    });
    return { amount, hops };
  });
}

/** HYPE wei for the sale, or null when the chain says it cannot be filled. */
async function sell(c: Chain, { amount, hops }: Recipe[number], block: bigint): Promise<bigint | null> {
  if (hops === null) return null;
  let cur = BigInt(amount);
  try {
    for (const { key, zeroForOne, montra } of hops) {
      if (cur <= 0n || cur > MAX_UINT128) return null;
      if (!montra && !eqAddr(key.hooks, zeroAddress)) {
        const out = await sellPastHook(c.reader, c.resolved, key, zeroForOne, cur, block);
        if (out === null) return null;
        cur = out;
        continue;
      }
      cur = montra
        ? ((await c.reader.simulate({
            address: c.resolved.addresses.router, abi: launchRouterAbi as Abi, functionName: 'quoteExactIn',
            args: [key, zeroForOne, cur], blockNumber: block,
          })) as bigint)
        : ((await c.reader.simulate({
            address: c.resolved.addresses.quoter, abi: v4QuoterAbi as Abi, functionName: 'quoteExactInputSingle',
            args: [{ poolKey: key, zeroForOne, exactAmount: cur, hookData: '0x' }], blockNumber: block,
          })) as readonly [bigint, bigint])[0];
    }
  } catch (e) {
    if (isTransportError(e)) throw e;
    return null;
  }
  return hops.length > 0 && cur === 0n ? null : cur;
}

async function poolNow(c: Chain, basket: Detail['basket'], block: bigint): Promise<PoolFigures | null> {
  const { pool } = basket;
  if (!pool) return null;
  const id = poolId(sortedKey(zeroAddress, basket.address as Address, 3000, 60));
  const at = { address: c.resolved.stateView, abi: stateViewAbi as Abi, args: [id], blockNumber: block };
  const [slot0, liquidity] = (await Promise.all([
    c.reader.read({ ...at, functionName: 'getSlot0' }),
    c.reader.read({ ...at, functionName: 'getLiquidity' }),
  ])) as [readonly [bigint, ...unknown[]], bigint];
  const none = (reason: string): PoolFigures => ({ priceHype: null, depthHype: null, reason });
  if (slot0[0] === 0n) return none('there is no pool yet');
  if (liquidity === 0n) return none('the pool has nothing to trade against at its current price');
  const price = midOut(slot0[0], false, SHARE);
  if (price === 0n) return none('the pool price is too small to show');
  // The pool had no price when its depth was last checked, so the reason given then is about that moment.
  const reason = pool.priceHype === null ? 'the pool depth has not been measured since the pool got a price' : pool.reason;
  return { priceHype: hype(price), depthHype: pool.depthHype, reason };
}

async function reprice(c: Chain, { basket, recipe }: Detail, block: bigint): Promise<Detail['basket']> {
  const [pool, sales] = await Promise.all([poolNow(c, basket, block), Promise.all(recipe.map((r) => sell(c, r, block)))]);
  // No total then means something other than a price stood in its way (a frozen token, amounts that do not add up).
  const total = basket.valueHype !== null && sales.every((x) => x !== null) ? hype(sales.reduce((a, b) => a! + b!, 0n)!) : null;
  const warnings = [...basket.warnings];
  const holdings = basket.holdings.map((h, i): Holding => {
    const wei = sales[i] ?? null;
    const lost = wei === null && h.valueHype !== null;
    if (lost) warnings.push(`No price for ${h.symbol}, so there is no total value.`);
    const valueHype = wei === null ? null : hype(wei);
    return {
      ...h,
      valueHype,
      weightPct: total !== null && total > 0 && valueHype !== null ? (valueHype / total) * 100 : null,
      reason: lost ? 'no price: its pools could not fill this sale' : h.reason,
    };
  });
  const price = pool?.priceHype ?? null;
  return {
    ...basket, holdings, pool, warnings, valueHype: total,
    gapPct: total !== null && total > 0 && price !== null ? ((price - total) / total) * 100 : null,
  };
}

/** USDC for one HYPE at the price of the plain 0.30% pool, the deepest one on 2026-12-07. Not an oracle. */
async function usdPerHype(c: Chain, block: bigint): Promise<number | null> {
  const at = { address: c.resolved.stateView, abi: stateViewAbi as Abi, args: [poolId(sortedKey(zeroAddress, USDC, 3000, 60))], blockNumber: block };
  const [slot0, liquidity] = (await Promise.all([
    c.reader.read({ ...at, functionName: 'getSlot0' }),
    c.reader.read({ ...at, functionName: 'getLiquidity' }),
  ])) as [readonly [bigint, ...unknown[]], bigint];
  const sqrt = slot0[0];
  if (sqrt === 0n || (liquidity << 96n) / sqrt < MIN_USD_POOL) return null;
  return Number(midOut(sqrt, true, SHARE)) / 1e6;
}

export interface Priced {
  baskets: Record<string, { basket: Detail['basket']; checked: ReadPoint }>;
  hypeUsd: number | null;
  contracts: BasketList['contracts'];
}

/** Prices of all the baskets given, at one new block. */
export async function loadPrices(c: Chain, details: ReadonlyMap<string, Detail & { checked: ReadPoint }>): Promise<Fresh<Priced>> {
  const { block, read } = await pin(c);
  const [hypeUsd, entries] = await Promise.all([
    usdPerHype(c, block),
    Promise.all([...details].map(async ([id, d]) => [id, { basket: await reprice(c, d, block), checked: d.checked }] as const)),
  ]);
  return { read, data: { baskets: Object.fromEntries(entries), hypeUsd, contracts: { registry: c.resolved.registry, poolManager: c.resolved.addresses.poolManager } } };
}
