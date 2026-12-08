import { describe, expect, it } from 'vitest';
import { chart, chartModel } from '../src/live/chart.js';
import { basketsView, basketView } from '../src/live/views.js';

const NOW = 10 * 86_400;
const read = { block: '9', time: NOW };
const history = (over: object = {}) => ({ dayAgoHype: 2, volume24hHype: 5, trades24h: 3, points: [[NOW - 100, 2.5]], activity: [], ...over });
const basket = {
  id: 'elon', symbol: 'ELON', name: 'Elon', address: '0x', holdings: [], warnings: [], valueHype: 2, gapPct: 10, checked: read,
  pool: { priceHype: 3, depthHype: 10 },
};
const prices = { phase: 'ready', network: 'elysium', read, data: { hypeUsd: 50, items: [{ id: 'elon', basket }] } };
const ready = (data: unknown, time = NOW) => ({ phase: 'ready', network: 'elysium', read: { block: '9', time }, data });
const page = (h: unknown, p: unknown = prices) => basketView(p, '/b', { id: 'elon', canUseMix: () => false, history: h, historyUrl: '/h', range: 'day' });

describe('price chart', () => {
  it('starts at the price from 24 hours ago and ends at the live price', () => {
    const m = chartModel(history(), 3, NOW, 'day')!;
    expect(m.points).toEqual([[NOW - 86_400, 2], [NOW - 100, 2.5], [NOW, 3]]);
    expect([m.x(m.from), m.x(m.to), m.late]).toEqual([0, 100, false]);
  });

  it('handles a flat price, very small prices and no trades', () => {
    for (const price of [2, 3e-9]) {
      const m = chartModel(history({ dayAgoHype: price, points: [[NOW - 50, price]] }), price, NOW, 'day')!;
      expect(m.y(price)).toBeGreaterThan(0);
      expect(m.y(price)).toBeLessThan(100);
      expect(new Set(m.ticks.map((t: number) => t.toFixed(m.digits))).size).toBe(m.ticks.length);
      expect(chart('elon', m, 'day')).not.toMatch(/NaN|Infinity/);
    }
    expect(chartModel(history({ dayAgoHype: null, points: [] }), 3, NOW, 'week')).toBeNull();
  });
});

describe('basket views with history', () => {
  it('shows dollars and the change on cards, and only HYPE when there is no dollar price', () => {
    const html = basketsView(prices, '/b', { history: ready({ elon: history() }) });
    expect(html).toContain('about $150.00');
    expect(html).toContain('+50.0%');
    const plain = basketsView({ ...prices, data: { ...prices.data, hypeUsd: null } }, '/b', { history: { phase: 'loading' } });
    expect(plain).toContain('3.00 HYPE');
    expect(plain).not.toMatch(/\$|24h/);
  });

  it('keeps the price figures when history fails, and gives no 24-hour change from an old reading', () => {
    expect(page({ phase: 'failed', message: '<b>no</b>' })).toContain('3.00 HYPE');
    expect(page({ phase: 'failed', message: '<b>no</b>' })).not.toContain('<b>no');
    const old = page({ ...ready(history(), NOW - 3600), old: true });
    expect(old).toContain('Not shown: old reading');
    expect(old).not.toContain('+50.0%');
  });

  it('does not put a malformed transaction id in the page', () => {
    const activity = [{ kind: 'buy', time: NOW, tx: '"><img>', shares: 1, hype: 1, logIndex: 0 }, { kind: 'constructor', time: NOW, tx: '0x', shares: 1 }];
    const html = page(ready(history({ activity })));
    expect(html).toContain('Bought');
    expect(html).not.toContain('<img>');
  });
});
