// Manual check against the real chain, off unless BASKETS_LIVE=true. Read-only.
import { expect, it } from 'vitest';
import { BASKET_INFOS, loadDetail } from '../src/server/baskets';
import { loadPrices } from '../src/server/prices';
import { connect } from '../src/server/chain';

it.runIf(process.env.BASKETS_LIVE === 'true')('reads the four baskets from Elysium', { timeout: 300_000 }, async () => {
  const t0 = Date.now();
  const c = (await connect()).baskets;
  const t1 = Date.now();
  const details = await Promise.all(BASKET_INFOS.map((info) => loadDetail(c, info)));
  const t2 = Date.now();
  const prices = await loadPrices(c, new Map(details.map((d) => [d.data.basket.id, { ...d.data, checked: d.read }])));
  console.log(JSON.stringify(prices, null, 1));
  console.log(`connect ${t1 - t0} ms, details ${t2 - t1} ms, prices ${Date.now() - t2} ms`);
  expect(Object.keys(prices.data)).toHaveLength(4);
});
