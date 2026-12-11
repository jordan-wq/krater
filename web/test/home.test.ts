import { describe, expect, it } from 'vitest';
import { activityOf, ago, homeNumbers, insideOf } from '../src/live/home-data.js';
import { homeActivityView, homeBasketsView, homeCheckView, homeNumbersView } from '../src/live/home-views.js';
import { homeLinks, renderHomeBottom, renderHomeTop, renderHomeView } from '../src/ui/pages/home.js';
import krater from '../src/ui/planned/krater.js';
import launches from '../src/ui/planned/launches.js';
import roadmap from '../src/ui/planned/roadmap.js';

const NOW = 10 * 86_400;
const IDS = ['elon', 'megacap', 'compute', 'bedrock', 'aib'];
const ADDRESS = `0x${'a'.repeat(40)}`;
const ready = (data: unknown, over: object = {}) => ({ phase: 'ready', network: 'elysium', read: { block: '900', time: NOW }, old: false, note: null, data, ...over });
const loading = { phase: 'loading' };
const failed = { phase: 'failed', message: 'The server took too long to answer.' };

const holding = (symbol: string, valueHype: number | null, weightPct: number | null) => ({ symbol, valueHype, weightPct, amount: '1', address: ADDRESS, reason: null });
const basket = (id: string, over: object = {}) => ({
  id, symbol: id.toUpperCase(), name: id, address: ADDRESS, poolId: `0x${'b'.repeat(64)}`, valueHype: 0.15, gapPct: 1, warnings: [], checkedOld: false,
  checked: { block: '800', time: NOW - 100 }, pool: { priceHype: 0.16, depthHype: 30, reason: null },
  holdings: [holding('EQTSLA', 0.09, 60), holding('EQSPCX', 0.06, 40)], ...over,
});
const prices = (items: unknown[] = IDS.map((id) => ({ id, basket: basket(id), pending: false, error: null })), over: object = {}, hypeUsd: number | null = 50) =>
  ready({ items, hypeUsd, contracts: { registry: `0x${'c'.repeat(40)}`, poolManager: `0x${'d'.repeat(40)}` } }, over);
const day = (over: object = {}) => ({ dayAgoHype: 0.2, volume24hHype: 10.5, trades24h: 3, points: [[NOW - 100, 0.16]], activity: [], ...over });
const history = (over: Record<string, object> = {}, envelope: object = {}) => ready(Object.fromEntries(IDS.map((id) => [id, day(over[id])])), envelope);
const event = (kind: string, block: number, logIndex = 0, over: object = {}) => ({ kind, block: String(block), logIndex, time: NOW - 60, tx: `0x${block}`, shares: 2, hype: kind === 'buy' || kind === 'sell' ? 1.5 : null, ...over });
const explorer = (vm: unknown, h: unknown, week: unknown, id = 'elon', range = 'day') => homeBasketsView(vm, h, week, { id, range, urls: ['/p', '/h', '/w'] });

describe('Home figures', () => {
  it('adds up volume and trades of every basket', () => {
    expect(homeNumbers(prices(), history()).map((f) => [f.value, f.state])).toEqual([[50, 'ready'], [5, 'ready'], [52.5, 'ready'], [15, 'ready']]);
  });

  it('keeps a real 0, and never makes one out of a missing figure', () => {
    const quiet = Object.fromEntries(IDS.map((id) => [id, { volume24hHype: 0, trades24h: 0 }]));
    expect(homeNumbers(prices(), history(quiet)).map((f) => f.value)).toEqual([50, 5, 0, 0]);
    const gap = history();
    delete (gap.data as Record<string, unknown>).compute;
    expect(homeNumbers(prices(undefined, {}, null), gap).map((f) => [f.value, f.state])).toEqual([[null, 'missing'], [5, 'ready'], [null, 'missing'], [null, 'missing']]);
    for (const vm of [loading, failed]) {
      const html = homeNumbersView(vm, vm);
      expect(html).not.toMatch(/data-count|>0/);
      expect(html).toContain(vm === loading ? 'Reading' : 'Not available');
    }
  });

  it('marks old readings, also trades that are far behind the prices', () => {
    expect(homeNumbers(prices(undefined, { old: true }), history()).map((f) => f.state)).toEqual(['old', 'old', 'ready', 'ready']);
    expect(homeNumbers(prices(), history({}, { read: { block: '1', time: NOW - 1000 } })).map((f) => f.state)).toEqual(['ready', 'ready', 'old', 'old']);
  });
});

describe('Home basket explorer', () => {
  it('shows price, dollars, change, weights and value', () => {
    const html = explorer(prices(), history(), ready(day()));
    for (const text of ['0.1600 <small>HYPE', 'about $8.00', '-20.0% in 24 hours', '60.0%', '0.1500 HYPE', 'about $7.50', 'Two tokens tied to', 'chart down']) expect(html).toContain(text);
    expect(html).not.toMatch(/Sample|NaN|undefined|null/);
  });

  it('takes the 7-day change from the week, and gives none when the pool is younger', () => {
    const week = day({ points: [[NOW - 8 * 86_400, 0.08], [NOW - 100, 0.16]] });
    expect(explorer(prices(), history(), ready(week), 'elon', 'week')).toContain('+100.0% in 7 days');
    const young = explorer(prices(), history(), ready(day()), 'elon', 'week');
    expect(young).not.toContain('% in 7 days');
    expect(young).toContain('starts at the first trade');
  });

  it('says No total when a token has no price, with no weights', () => {
    const holdings = [holding('wNVDAx', 0.1, null), holding('EQSPCX', 0.1, null), holding('EQANT', null, null), holding('EQMU', null, null)];
    const compute = basket('compute', { holdings, valueHype: null, warnings: ['No price for EQANT, so there is no total value.', 'Thin pool: x'] });
    const html = explorer(prices([{ id: 'compute', basket: compute }]), history(), ready(day()), 'compute');
    expect(html).toContain('<strong>No total.</strong> Some tokens have no usable price.');
    expect(html.match(/No usable price/g)).toHaveLength(2);
    expect(html).not.toContain('t-bar');
    expect(html).toContain('Thin pool: x');
    expect(insideOf(basket('elon', { valueHype: null })).noTotal).toBe('unsure');
  });

  it('handles loading, empty, failed, waiting and old', () => {
    expect(explorer(loading, loading, loading)).toContain('Reading the baskets');
    expect(explorer(failed, loading, loading)).toMatch(/could not be read[\s\S]*Try again/);
    expect(explorer(prices([]), history(), loading)).toContain('No baskets to show yet');
    expect(explorer(prices([{ id: 'elon', basket: null, pending: true }]), history(), loading)).toContain('Still reading this basket');
    expect(explorer(prices([{ id: 'elon', basket: null, pending: false, error: 'it broke' }]), history(), loading)).toContain('it broke');
    expect(explorer(prices(), failed, failed)).toContain('Past prices could not be read');
    expect(explorer(prices(), history(), loading)).toContain('data-chart="elon"');
    expect(explorer(prices(), loading, loading)).toContain('Reading the trades');
    const old = explorer(prices(undefined, { old: true }), history(), ready(day()));
    expect(old).toContain('Old reading.');
    expect(old).not.toContain('<span>Now</span>');
    const none = explorer(prices([{ id: 'elon', basket: basket('elon', { pool: null, poolId: null }) }]), history(), ready(day({ points: [], dayAgoHype: null })));
    expect(none).toContain('No pool price');
    expect(none).toContain('No pool trades found');
  });

  it('does not set a change beside trades read long ago, and drops words that no longer fit', () => {
    const late = { read: { block: '1', time: NOW - 1000 } };
    expect(explorer(prices(), history({}, late), ready(day(), late))).not.toContain('% in 24 hours');
    expect(explorer(prices([{ id: 'elon', basket: basket('elon', { holdings: [holding('KNTQ', 1, 100)] }) }]), history(), loading)).not.toContain('Two tokens');
  });

  it('shows amount, value and logo of each token, and picks the logo by address', () => {
    const real = { ...holding('EQTSLA', 0.09, 60), address: '0x7559191F12413d122493Fe43dE6d0B4544C6579F' };
    const html = explorer(prices([{ id: 'elon', basket: basket('elon', { holdings: [real, holding('EQSPCX', 0.06, 40)] }) }]), history(), loading);
    for (const text of ['/brand/tokens/EQTSLA.svg', 'Tesla stock token', '1 per share', '<small>$4.50</small>', '<small>$3.00</small>']) expect(html).toContain(text);
    expect(html).not.toMatch(/EQSPCX\.svg|SpaceX token/);
    expect(explorer(prices(undefined, {}, null), history(), loading)).toContain('<small>0.09 HYPE</small>');
  });

  it('escapes names from the chain', () => {
    const html = explorer(prices([{ id: 'elon', basket: basket('elon', { symbol: '<img>', holdings: [holding('<b>x', 1, 100)], warnings: ['<i>w'] }) }]), history(), ready(day()));
    expect(html).not.toMatch(/<img>|<b>x|<i>w/);
  });
});

describe('Home activity', () => {
  const h = history({
    elon: { activity: [event('buy', 30), event('redeem', 10)] },
    bedrock: { activity: [event('mint', 20, 1), event('sell', 20, 2)] },
  });

  it('mixes the baskets, newest first, and filters by kind', () => {
    expect(activityOf(h).map((a) => [a.basket, a.kind])).toEqual([['elon', 'buy'], ['bedrock', 'sell'], ['bedrock', 'mint'], ['elon', 'redeem']]);
    expect(activityOf(h, 'mint').map((a) => a.key)).toEqual(['0x20-1']);
    expect(activityOf(h, 'all', 2)).toHaveLength(2);
  });

  const view = (history: unknown, over: object = {}) => homeActivityView(prices(), history, { kind: 'all', paused: false, known: null, url: '/h', ...over });
  it('shows HYPE only where the chain gave it, and marks only new rows', () => {
    const html = view(h);
    expect(html.match(/1\.50 HYPE/g)).toHaveLength(2);
    expect(html.match(/in tokens/g)).toHaveLength(2);
    expect(html).not.toContain('fresh');
    expect(view(h, { known: new Set(['0x20-1', '0x20-2', '0x10-0']) }).match(/ fresh/g)).toHaveLength(1);
  });

  it('handles loading, empty, failed and old', () => {
    expect(view(loading)).toContain('Reading recent trades');
    expect(view(failed)).toMatch(/could not be read[\s\S]*Try again/);
    expect(view(history())).toContain('No trades in the last 7 days');
    expect(view(h, { kind: 'buy' })).toContain('aria-pressed="true">Bought');
    expect(view({ ...h, old: true })).not.toContain('min ago');
  });

  it('counts time from the reading', () => {
    expect([30, 60, 3600, 7200, 3 * 86_400].map((s) => ago(NOW - s, NOW))).toEqual(['Just now', '1 min ago', '1 hour ago', '2 hours ago', '3 days ago']);
    expect(ago(null, NOW)).toBeNull();
  });
});

describe('Home addresses', () => {
  it('shows only addresses from the answer', () => {
    const html = homeCheckView(prices(), { id: 'elon' });
    for (const a of [ADDRESS, `0x${'b'.repeat(64)}`, `0x${'c'.repeat(40)}`, `0x${'d'.repeat(40)}`]) expect(html).toContain(`<code>${a}</code>`);
    expect(homeCheckView(loading, { id: 'elon' })).not.toContain('0x');
    expect(homeCheckView(failed, { id: 'elon' })).toContain('Could not be read');
  });
});

describe('Home planned parts', () => {
  const page = (parts: Parameters<typeof renderHomeTop>[0]) => renderHomeTop(parts) + renderHomeView(parts) + renderHomeBottom(parts);
  const all = { krater, roadmap, launches };
  const off = { krater: null, roadmap: null, launches: null };

  it('has a section for every menu link, whatever is switched on', () => {
    for (const parts of [all, off, { ...all, krater: null }, { ...all, roadmap: null }, { ...all, launches: null }]) {
      for (const [id] of homeLinks(parts)) expect(page(parts)).toContain(`id="${id}"`);
    }
  });

  it('says nothing about KRATER, its fees or seasons when that is off', () => {
    for (const parts of [off, { ...all, krater: null }]) expect(page(parts)).not.toMatch(/KRATER|[Ss]eason|[Bb]urn|[Hh]olders|#hold|#fees/);
    expect(page(off)).not.toMatch(/roadmap|launches-title/i);
  });

  it('puts the warning beside each KRATER part, marks made-up figures, and says open launches are coming soon', () => {
    const html = renderHomeView(all);
    expect(html).not.toMatch(/In development/);
    // "How it is built" names what is planned and what is built but not launched (founder, 2026-12-11).
    const build = html.slice(html.indexOf('<section id="build"')).split('</section>')[0]!;
    expect(build).toContain('tag-soon">Planned');
    expect(build).toContain('Not launched');
    expect(html.replace(build, '')).not.toMatch(/Planned/);
    expect(krater.render()).not.toContain('would');
    for (const id of ['hero', 'launches', 'roadmap']) expect(html.slice(html.indexOf(`<section id="${id}"`)).split('</section>')[0]!, id).toMatch(/coming&?.*soon/i);
    for (const id of ['fees', 'seasons']) expect(html.slice(html.indexOf(`<section id="${id}"`)).split('</section>')[0]!, id).toContain('tag-sample');
    for (const id of ['hero', 'hold', 'fees', 'seasons', 'roadmap']) {
      const section = html.slice(html.indexOf(`<section id="${id}"`)).split('</section>')[0]!;
      if (id !== 'seasons') expect(section, id).toContain(krater.risk);
    }
    expect(html).not.toMatch(/guaranteed|risk-free|passive income|APY/i);
  });

  it('has no address or figure typed in by hand', () => {
    expect(page(all)).not.toMatch(/0x[0-9a-f]{6}/i);
    for (const slot of ['home-numbers', 'home-baskets', 'home-activity', 'home-check']) expect(page(all)).toMatch(new RegExp(`data-live="${slot}"></`));
  });
});
