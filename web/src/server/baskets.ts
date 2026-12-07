// The four featured Montra baskets. Which composites exist and what they hold comes from the snapshot file, which is
// not trusted: the factory, membership, assets and decimals are all checked on chain at the block being read.
import { zeroAddress } from 'viem';
import { poolId, sortedKey } from '../../../keeper/src/pricing/poolmath.js';
import { parseSnapshot, verifySnapshot } from '../../../keeper/src/snapshot.js';
import { mapLimit } from '../../../keeper/src/util.js';
import type { CompositeInfo } from '../../../keeper/src/value.js';
import snapshotFile from '../../../deployments/composites.elysium-99901.snapshot.json';
import featured from '../featured.json';
import type { Fresh } from './cache';
import { pin, type Chain } from './chain';
import { THIN_POOL_HYPE } from './config';
import { defaultDeps, settings, type Deps } from './deps';
import { poolFigures } from './pool';
import { cleanText } from './text';
import type { Basket, Envelope, PoolFigures } from './types';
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
async function one(c: Chain, id: string, info: CompositeInfo, block: bigint): Promise<Basket> {
  const health = await c.calc.inspect(info, block);
  const side = await c.calc.redeemSide(info, health, SHARE);
  const { holdings, valueHype: total, warnings } = describe(cleanText(info.symbol), health, side);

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
    id,
    symbol: cleanText(info.symbol),
    name: cleanText(info.name),
    address: info.address,
    holdings,
    valueHype: total,
    pool,
    gapPct: total !== null && total > 0 && price !== null ? ((price - total) / total) * 100 : null,
    warnings,
  };
}

/** All featured baskets at one pinned block. Throws if anything could not be read. */
export async function loadBaskets(c: Chain, infos: readonly CompositeInfo[] = BASKET_INFOS): Promise<Fresh<Basket[]>> {
  const { block, read } = await pin(c);
  const { rejected } = await verifySnapshot(
    c.reader,
    { ...snapshot, composites: [...infos] },
    c.resolved.addresses.compositeFactory,
    block,
  );
  if (rejected.length) throw new Error(`${cleanText(rejected[0]!.info.symbol)} is not a basket of Montra's factory`);
  // One basket at a time at the default setting: the public RPC refuses bursts (HTTP 429), and one refused call fails
  // the whole read.
  const data = await mapLimit(infos, Math.max(1, Math.floor(c.config.parallel / 3)), (info) =>
    one(c, FEATURED.find(([, index]) => index === info.index)![0], info, block),
  );
  return { read, data };
}

/** The one shared read behind both basket addresses, so the two never disagree. */
export async function basketsAnswer(deps: Deps = defaultDeps): Promise<Envelope<Basket[]>> {
  const s = settings(deps);
  if ('broken' in s) return s.broken;
  const { config } = s;
  return deps.cached(`baskets:${BASKET_IDS.join()}`, config.cacheSeconds.baskets * 1000, config.network, async () => loadBaskets(await deps.chain('baskets')), { share: true });
}
