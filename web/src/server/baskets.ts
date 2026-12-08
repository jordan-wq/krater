// The featured Montra baskets. Which composites exist and what they hold comes from the snapshot file, which is
// not trusted: the factory, membership, assets and decimals are all checked on chain at the block being read.
//
// Read in two parts. The slow part (about 30 requests a basket, every ten minutes) finds what a share holds, whether it
// can be moved, how to sell it, and the pool depth. The fast part (prices.ts, every 3 seconds while someone is looking)
// asks only for prices, all at one block, and every page uses that one answer.
import { zeroAddress, type Address, type Hex } from 'viem';
import { stateViewAbi } from '../../../keeper/src/abis.js';
import { TIERS } from '../../../keeper/src/pricing/onchain.js';
import { eqAddr, poolId, sortedKey } from '../../../keeper/src/pricing/poolmath.js';
import { parseSnapshot, verifySnapshot } from '../../../keeper/src/snapshot.js';
import type { CompositeInfo } from '../../../keeper/src/value.js';
import snapshotFile from '../../../deployments/composites.elysium-99901.snapshot.json';
import featured from '../featured.json';
import { within, type Fresh } from './cache';
import { pin, type Chain } from './chain';
import { THIN_POOL_HYPE } from './config';
import { defaultDeps, settings, type Deps } from './deps';
import { poolFigures } from './pool';
import { loadPrices, recipeOf, type Recipe } from './prices';
import { cleanText } from './text';
import type { Basket, BasketEntry, BasketList, Envelope, PoolFigures } from './types';
import { describe } from './valuation';

/** Page id and the composite's index in the factory, in the order shown. To change the list, edit ../featured.json. */
const FEATURED: readonly (readonly [string, number])[] = featured.map((f) => [f.id, f.index] as const);

export const BASKET_IDS: readonly string[] = FEATURED.map(([id]) => id);

const snapshot = parseSnapshot(snapshotFile);

export const BASKET_INFOS: readonly CompositeInfo[] = FEATURED.map(([id, index]) => {
  const info = snapshot.composites.find((c) => c.index === index);
  if (!info || info.symbol.toLowerCase() !== id) throw new Error(`snapshot entry ${index} is not ${id}`);
  return info;
});

const SHARE = 10n ** 18n;

/** The slow part of one basket. Plain JSON, because copies of the server share it. */
export interface Detail {
  basket: Omit<Basket, 'checked' | 'checkedOld' | 'poolId'>;
  recipe: Recipe;
}

async function one(c: Chain, id: string, info: CompositeInfo, block: bigint): Promise<Detail> {
  const health = await c.calc.inspect(info, block);
  const side = await c.calc.redeemSide(info, health, SHARE);
  const { holdings, valueHype: total, warnings } = describe(cleanText(info.symbol), health, side);

  const recipe = recipeOf(side);
  const hooked = holdings.filter((_, i) => recipe[i]?.hops?.some((h) => !h.montra && !eqAddr(h.key.hooks, zeroAddress))).map((h) => h.symbol);
  if (hooked.length) warnings.push(`${new Intl.ListFormat('en-GB').format(hooked)}: the price comes from one USDC pool each, run with extra code by others that we have not reviewed.`);

  let pool: PoolFigures | null = null;
  if (c.sitePools.get(info.address.toLowerCase()) === poolId(sortedKey(zeroAddress, info.address, 3000, 60))) {
    pool = await poolFigures(c, info.address, block);
    if (pool.depthHype === null) warnings.push(`Pool depth is not shown: ${pool.reason}.`);
    else if (pool.depthHype < THIN_POOL_HYPE)
      warnings.push(`Thin pool: buying about ${pool.depthHype.toPrecision(2)} HYPE of shares moves the price 2%.`);
  } else {
    warnings.push('This basket has no listed pool.');
  }

  const price = pool?.priceHype ?? null;
  return {
    basket: {
      id,
      symbol: cleanText(info.symbol),
      name: cleanText(info.name),
      address: info.address,
      holdings,
      valueHype: total,
      pool,
      gapPct: total !== null && total > 0 && price !== null ? ((price - total) / total) * 100 : null,
      warnings,
    },
    recipe,
  };
}

// Baskets asked for together are read at the same block, so that what they have in common is read once.
const PIN_SHARED_MS = 2_000;
const pins = new WeakMap<Chain, { at: number; pinned: ReturnType<typeof pin> }>();
function sharedPin(c: Chain): ReturnType<typeof pin> {
  const last = pins.get(c);
  if (last && Date.now() - last.at < PIN_SHARED_MS) return last.pinned;
  const pinned = pin(c);
  pins.set(c, { at: Date.now(), pinned });
  pinned.catch(() => pins.delete(c));
  return pinned;
}

/** Asks for the pool states the price search will need, all at once: the reader packs them and remembers the answers. */
async function readAhead(c: Chain, info: CompositeInfo, block: bigint): Promise<void> {
  const ids: Hex[] = [poolId(sortedKey(zeroAddress, info.address, 3000, 60))];
  for (const a of info.assets) for (const [fee, spacing] of TIERS) ids.push(poolId(sortedKey(zeroAddress, a.address, fee, spacing)));
  const at = { address: c.resolved.stateView, abi: stateViewAbi, blockNumber: block } as const;
  // A failure here is met again, and handled, where the answer is used.
  await Promise.allSettled(ids.flatMap((id) => [
    c.reader.read({ ...at, functionName: 'getSlot0', args: [id] }),
    c.reader.read({ ...at, functionName: 'getLiquidity', args: [id] }),
  ]));
}

/** The slow part of one basket at one pinned block. Throws if anything could not be read. */
export async function loadDetail(c: Chain, info: CompositeInfo): Promise<Fresh<Detail>> {
  const { block, read } = await sharedPin(c);
  await readAhead(c, info, block);
  return c.queue(async () => {
    const { rejected } = await verifySnapshot(c.reader, { ...snapshot, composites: [info] }, c.resolved.addresses.compositeFactory, block);
    if (rejected.length) throw new Error(`${cleanText(info.symbol)} is not a basket of Montra's factory`);
    return { read, data: await one(c, FEATURED.find(([, index]) => index === info.index)![0], info, block) };
  });
}

/** Once one basket can be shown, how long to wait for the others before answering without them. */
const OTHERS_WAIT_MS = 300;
/** A server that has just started checks the contracts before its first price: do not make a visitor wait for that. */
const FIRST_PRICES_WAIT_MS = 1_500;

/** A page asks at the same pace. One that is a moment early must still get new prices, or they change only every other time. */
const PRICES_EARLY_MS = 500;

/** The one answer behind every basket figure on the site. Baskets still being read are left out, not waited for. */
export async function basketsAnswer(deps: Deps = defaultDeps): Promise<Envelope<BasketList>> {
  const s = settings(deps);
  if ('broken' in s) return s.broken;
  const { config } = s;

  const details = new Map<string, Envelope<Detail>>();
  const reads = BASKET_INFOS.map(async (info, i) => {
    const id = BASKET_IDS[i]!;
    const load = async () => loadDetail(await deps.chain('baskets'), info);
    const d = await deps.cached(`basket:${id}`, config.cacheSeconds.baskets * 1000, config.network, load, { share: true });
    details.set(id, d);
    if (!d.data) throw new Error('not read');
  });
  const all = Promise.allSettled(reads).then(() => {});
  await Promise.any(reads).catch(() => {});
  await within(all, OTHERS_WAIT_MS);

  const known = [...details].flatMap(([id, d]) => (d.data && d.read ? [[id, { ...d.data, checked: d.read }] as const] : []));
  const failed = [...details.values()].find((d) => !d.data);
  if (known.length === 0) return { state: 'unavailable', network: config.network, read: null, error: failed?.error ?? null, data: null };

  // One read for all baskets and all visitors, so no two figures on the site can be from different blocks.
  let prices = await deps.cached(
    'prices',
    config.cacheSeconds.prices * 1000 - PRICES_EARLY_MS,
    config.network,
    async () => loadPrices(await deps.chain('baskets'), new Map(known)),
    { wait: true, fromStart: true, firstWaitMs: FIRST_PRICES_WAIT_MS },
  );
  if (!prices.data) {
    // No prices yet, but the slow part came with its own. Shown as old, with the time of the oldest one.
    const read = known.map(([, d]) => d.checked).reduce((a, b) => (BigInt(b.block) < BigInt(a.block) ? b : a));
    prices = { ...prices, state: 'stale', read, data: { baskets: Object.fromEntries(known), hypeUsd: null, contracts: null } };
  }
  const items = BASKET_IDS.map((id): BasketEntry => {
    const d = details.get(id);
    const priced = prices.data?.baskets[id];
    // A basket whose slow part has just arrived gets its prices with the next read.
    if (!priced || !d?.data) return { id, basket: null, pending: !d || !!d.data, error: d?.error ?? null };
    // `pool` is only set when Montra's site lists exactly this pool.
    const pool = priced.basket.pool && poolId(sortedKey(zeroAddress, priced.basket.address as Address, 3000, 60));
    return { id, basket: { ...priced.basket, poolId: pool, checked: priced.checked, checkedOld: d.state === 'stale' }, pending: false, error: null };
  });
  return { ...prices, data: { items, hypeUsd: prices.data?.hypeUsd ?? null, contracts: prices.data?.contracts ?? null } };
}
