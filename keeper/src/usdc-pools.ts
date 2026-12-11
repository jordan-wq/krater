// Tokens that have no plain pool against HYPE and are sold through USDC instead: token > USDC > HYPE.
// Both pools are inside Uniswap's own PoolManager. The token's pool runs extra code (a hook, by Nest) that we have not
// reviewed, so its quote counts only when it is close to the price Uniswap's contract keeps for that pool.
//
// Where the pools come from: Montra's site names them for these tokens (read on 2026-12-08),
// and we found the same ones in the PoolManager's Initialize events on 2026-12-08. EQNVDA is the exception: the site
// names no pool for it. Its pool was made the same way and its hook is the same small proxy as the others, but the proxy points
// to a different, smaller implementation (checked 2026-12-08: see docs/HANDOFF.md, "What the Nest hooks are").
// An id is the hash of everything in the key, so a wrong key cannot pass the check below.
import { zeroAddress, type Abi, type Address, type Hex } from 'viem';
import { stateViewAbi, v4QuoterAbi } from './abis.js';
import { eqAddr, midOut, poolId, shortfallBps, sortedKey, type PoolKey } from './pricing/poolmath.js';
import { MAX_PRICE_IMPACT_BPS } from './pricing/thresholds.js';
import type { PriceSource, QuoteResult } from './pricing/types.js';
import { isTransportError, type Reader } from './reader.js';

/** USDC on Elysium, 6 decimals. From Kinetiq's contract-addresses page (docs/ELYSIUM_BRIEF.md). */
export const USDC: Address = '0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65';

interface Listed { symbol: string; token: Address; id: Hex; hook: Address }

export const LISTED: readonly Listed[] = [
  {
    symbol: 'EQANT',
    token: '0x529f5b123d6782f0a09f59587bc87d86adc65652',
    id: '0xca649062a508eee68b5ddd7719ddbcb331cf74013c29e4ada5b0dcef43dc0228',
    hook: '0x2ee5c05815c88f837864e7831b3adf9680fd3de3',
  },
  {
    symbol: 'EQMU',
    token: '0x85854e22a602fff395240d0739d42e51f542018a',
    id: '0xf695bb4c78e9b6bff477e9cb8330abb9de8b82c10fff479c4e80de4c8ad2e9e5',
    hook: '0xc5ca6d737d9598a7d5ac3f3d24819675f8503de3',
  },
  {
    symbol: 'EQMSFT',
    token: '0x05a297057bc92cea0259d87901a65284e2e32026',
    id: '0x6c518f264432a41de9280b5d6efb4185d1fc00df302f07b8ff5e0def5d3d9938',
    hook: '0x26cc42082572e71fa1747e7113ff463a751f3de3',
  },
  {
    symbol: 'EQGOOG',
    token: '0x3adb8e7a4eda0a1581b59aa168aa5dbcb2880f51',
    id: '0xc006097cf1406da793492ef72792bef23ae9dca18ba780025856d288c4db7d49',
    hook: '0xa995db850294e9f8f1147aff59b4edcd47c93de3',
  },
  {
    symbol: 'EQMETA',
    token: '0x6a62e27ea23a933990e3b444cc23809314e9991b',
    id: '0x2b9e6ba3ea34d047e4ea82c864270b652f81c2ce34d57e11788a3da6d8333f0d',
    hook: '0x82a2dbc9bd75358d2096f9a157bb7fa387b7fde3',
  },
  {
    symbol: 'EQAMZN',
    token: '0xa98485140bc6d87c74b5fd59d11f086221cef0bc',
    id: '0x14b3a25db305ec7ee98f6c490fbd8dd29eedc6b409a9876b18cd583ce3be2b5d',
    hook: '0x9c5dca6557005a06e099bd05fc6c705af627fde3',
  },
  {
    symbol: 'EQNVDA',
    token: '0x5ceff5c7316067b81b537a9ae011d6882f0a558a',
    id: '0xf07e9062c064d8631f8e2eb89a5070b0775e13a4ad859f6692c77ccecc1fb082',
    hook: '0x005a4e0cbf74c3f02f112143b3d04f175833bde3',
  },
  {
    symbol: 'EQAAPL',
    token: '0x60f8bf68d4b85cb9079fe68742edad328d35f004',
    id: '0x4fbad8735628d7cc0017f1bc0c7ab465af51499722bcfa7adddc653f7a088a99',
    hook: '0x50a5dfee4383d0d5a4dad45077f1f5f412c13de3',
  },
];

/** Their quotes may be packed together (sharing-reader.ts). */
export const LISTED_HOOKS: ReadonlySet<string> = new Set(LISTED.map((l) => l.hook));

/** The hook decides the fee of each trade. */
const DYNAMIC_FEE = 0x800000;

const KEYS = new Map(LISTED.map(({ symbol, token, id, hook }) => {
  const key = sortedKey(token, USDC, DYNAMIC_FEE, 50, hook);
  if (poolId(key) !== id) throw new Error(`the listed pool of ${symbol} does not match its id`);
  return [token.toLowerCase(), key] as const;
}));

const HYPE_USDC = sortedKey(zeroAddress, USDC, 3000, 60);
const MAX_UINT128 = (1n << 128n) - 1n;

interface Contracts { stateView: Address; addresses: { quoter: Address } }

const quote = async (r: Reader, c: Contracts, key: PoolKey, zeroForOne: boolean, amount: bigint, block: bigint, functionName = 'quoteExactInputSingle') =>
  ((await r.simulate({
    address: c.addresses.quoter, abi: v4QuoterAbi as Abi, functionName,
    args: [{ poolKey: key, zeroForOne, exactAmount: amount, hookData: '0x' }], blockNumber: block,
  })) as readonly [bigint, bigint])[0];

/** A sale into one pool with a hook. Null when it cannot be filled, or pays more, or over 5% less, than the pool's own price. */
export async function sellPastHook(r: Reader, c: Contracts, key: PoolKey, zeroForOne: boolean, amount: bigint, block: bigint): Promise<bigint | null> {
  try {
    const [slot0, out] = await Promise.all([
      r.read({ address: c.stateView, abi: stateViewAbi as Abi, functionName: 'getSlot0', args: [poolId(key)], blockNumber: block }) as Promise<readonly [bigint, ...unknown[]]>,
      quote(r, c, key, zeroForOne, amount, block),
    ]);
    if (slot0[0] === 0n || out <= 0n) return null;
    const short = shortfallBps(midOut(slot0[0], zeroForOne, amount), out);
    return short === null || out > midOut(slot0[0], zeroForOne, amount) || short > MAX_PRICE_IMPACT_BPS ? null : out;
  } catch (e) {
    if (isTransportError(e)) throw e;
    return null;
  }
}

/** Prices the listed tokens through USDC; everything else is left to `inner`. Buying is quoted only with `buys`. */
export function withUsdcPools(inner: PriceSource, r: Reader, c: Contracts, o: { buys?: boolean } = {}): PriceSource {
  /** What `amount` is worth at both pools' own prices, in HYPE. */
  const midHype = async (key: PoolKey, tokenIsZero: boolean, amount: bigint, block: bigint) => {
    const slot = async (k: PoolKey) => ((await r.read({ address: c.stateView, abi: stateViewAbi as Abi, functionName: 'getSlot0', args: [poolId(k)], blockNumber: block })) as readonly [bigint, ...unknown[]])[0];
    const [token, hype] = [await slot(key), await slot(HYPE_USDC)];
    return token === 0n || hype === 0n ? null : midOut(hype, false, midOut(token, tokenIsZero, amount));
  };
  const price = async (side: 'sell' | 'buy', key: PoolKey, asset: Address, amountAsset: bigint, blockNumber?: bigint): Promise<QuoteResult> => {
    const fail = (reason: string): QuoteResult => ({ ok: false, side, asset, amountAsset, confidence: 'none', reason });
    if (amountAsset <= 0n || amountAsset > MAX_UINT128) return fail('no route fills this amount');
    const block = blockNumber ?? (await r.blockNumber());
    const tokenIsZero = eqAddr(key.currency0, asset);
    let amountHype: bigint;
    let mid: bigint | null;
    try {
      if (side === 'sell') {
        const usdc = await sellPastHook(r, c, key, tokenIsZero, amountAsset, block);
        if (usdc === null) return fail('no route fills this sale near the pool price');
        amountHype = await quote(r, c, HYPE_USDC, false, usdc, block);
      } else {
        const usdc = await quote(r, c, key, !tokenIsZero, amountAsset, block, 'quoteExactOutputSingle');
        amountHype = await quote(r, c, HYPE_USDC, true, usdc, block, 'quoteExactOutputSingle');
      }
      mid = await midHype(key, tokenIsZero, amountAsset, block);
    } catch (e) {
      if (isTransportError(e)) throw e;
      return fail(`no route fills this ${side === 'sell' ? 'sale' : 'purchase'} through USDC`);
    }
    if (mid === null || mid <= 0n || amountHype <= 0n) return fail('a pool on the USDC route has no price');
    // Worse than the pools' own prices, in bps. A hook that quotes better than them is not believed either.
    const impact = Number((((side === 'sell' ? mid - amountHype : amountHype - mid) * 10_000n) / mid));
    if (side === 'buy' && (impact < 0 || impact > MAX_PRICE_IMPACT_BPS)) return fail('no route fills this purchase near the pool price');
    return {
      ok: true, side, asset, amountAsset, amountHype, priceImpactBps: impact, block, stale: false,
      // One pool, with code we have not reviewed.
      confidence: 'low',
      // `kind` only knows plain pools and Montra's hooks. Here it means "not one of Montra's"; the key has the real hook.
      hops: [{ key: HYPE_USDC, kind: 'hookless' }, { key, kind: 'hookless' }],
      route: 'HYPE>USDC(v4 0.30%/60)>token(v4, Nest hook)',
      notes: [],
    };
  };
  return {
    assetPricing: (a) => inner.assetPricing(a),
    quoteSell: (asset, amount, opts) => {
      const key = KEYS.get(asset.toLowerCase());
      return key ? price('sell', key, asset, amount, opts?.blockNumber) : inner.quoteSell(asset, amount, opts);
    },
    quoteBuy: (asset, amount, opts) => {
      const key = KEYS.get(asset.toLowerCase());
      return key && o.buys ? price('buy', key, asset, amount, opts?.blockNumber) : inner.quoteBuy(asset, amount, opts);
    },
  };
}
