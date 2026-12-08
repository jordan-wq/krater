// Manual check against the real chain, off unless BASKETS_LIVE=true. Read-only.
import { expect, it } from 'vitest';
import { BASKET_IDS, BASKET_INFOS, loadDetail } from '../src/server/baskets';
import { basketHistoryAnswer, historyAnswer } from '../src/server/history';
import { loadPrices } from '../src/server/prices';
import { connect } from '../src/server/chain';

it.runIf(process.env.BASKETS_LIVE === 'true')('reads the featured baskets from Elysium', { timeout: 300_000 }, async () => {
  const t0 = Date.now();
  const c = (await connect()).baskets;
  const t1 = Date.now();
  const details = await Promise.all(BASKET_INFOS.map((info) => loadDetail(c, info)));
  const t2 = Date.now();
  const prices = await loadPrices(c, new Map(details.map((d) => [d.data.basket.id, { ...d.data, checked: d.read }])));
  console.log(JSON.stringify(prices, null, 1));
  console.log(`connect ${t1 - t0} ms, details ${t2 - t1} ms, prices ${Date.now() - t2} ms`);
  expect(Object.keys(prices.data.baskets)).toHaveLength(BASKET_INFOS.length);
});

it.runIf(process.env.BASKETS_LIVE === 'true')('reads a week of trades from Elysium', { timeout: 300_000 }, async () => {
  for (const turn of ['first', 'again']) {
    const t = Date.now();
    const all = await historyAnswer();
    const one = await basketHistoryAnswer(BASKET_IDS[0]!);
    console.log(`${turn}: ${Date.now() - t} ms`, all.state, all.error, all.read,
      Object.entries(all.data ?? {}).map(([id, h]) => [id, h.dayAgoHype, h.volume24hHype, h.trades24h, h.points.length, h.points.at(-1)]), one.data?.activity.slice(0, 4));
    expect(Object.keys(all.data!)).toHaveLength(BASKET_INFOS.length);
    await new Promise((r) => setTimeout(r, 16_000));
  }
});
