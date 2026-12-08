// Turns the answers of /api/baskets and /api/history into what Home shows. No HTML and no browser code here, so it can be tested.
// A figure that is missing stays null all the way: the page says so in words and never shows 0 for it.
import { isNum } from './html';
import { BASKET_IDS } from './ids';

const list = (value) => (Array.isArray(value) ? value : []);

/** Trades read long before the prices are not set beside them. */
const MAX_LAG_SEC = 900;
export const recent = (vm, history) =>
  history?.phase === 'ready' && vm.phase === 'ready' && vm.network === history.network && vm.read.time - history.read.time <= MAX_LAG_SEC;

/** The four figures under the picture. `state`: ready, old, loading or missing. */
export function homeNumbers(vm, history) {
  const figure = (label, source, value, rest = {}) => ({
    label,
    value: isNum(value) ? value : null,
    state: source.phase === 'loading' ? 'loading' : !isNum(value) ? 'missing' : source.old ? 'old' : 'ready',
    digits: 0, before: '', after: '', ...rest,
  });
  const prices = vm.phase === 'ready' ? vm.data : null;
  // The total is only a total when every basket is in it.
  const days = history.phase === 'ready' ? BASKET_IDS.map((id) => history.data[id]) : [];
  const sum = (key) => (days.length > 0 && days.every((d) => isNum(d?.[key])) ? days.reduce((total, d) => total + d[key], 0) : null);
  const trades = { ...history, old: history.old || (vm.phase === 'ready' && !recent(vm, history)) };
  const volume = sum('volume24hHype');
  return [
    figure('HYPE price', vm, prices?.hypeUsd, { digits: 2, before: '$' }),
    figure('Baskets tracked', vm, prices && list(prices.items).length),
    figure('Volume, 24 hours', trades, volume, { digits: volume !== null && volume < 100 ? 2 : 0, after: ' HYPE' }),
    figure('Trades, 24 hours', trades, sum('trades24h')),
  ];
}

/** What one share holds. Weights only when every token has a value; `total` says why there is none. */
export function insideOf(basket) {
  const rows = list(basket.holdings);
  const weighted = rows.length > 0 && rows.every((h) => isNum(h.valueHype) && isNum(h.weightPct));
  const unpriced = rows.some((h) => !isNum(h.valueHype));
  return {
    rows: rows.map((h) => ({ address: h.address, symbol: h.symbol, amount: h.amount, value: isNum(h.valueHype) ? h.valueHype : null, weight: weighted ? h.weightPct : null, priced: isNum(h.valueHype) })),
    total: isNum(basket.valueHype) ? basket.valueHype : null,
    noTotal: isNum(basket.valueHype) ? null : rows.length === 0 ? 'unread' : unpriced ? 'unpriced' : 'unsure',
    // These two are already said by the list itself.
    warnings: list(basket.warnings).filter((w) => !/^No price for /.test(w)),
  };
}

export const KINDS = {
  buy: ['Bought', 'from the pool'],
  sell: ['Sold', 'to the pool'],
  mint: ['Minted', 'made from its tokens'],
  redeem: ['Redeemed', 'turned back into its tokens'],
};

/** Events of all baskets, newest first. `kind` is one of KINDS or 'all'. */
export function activityOf(history, kind = 'all', max = 8) {
  if (history.phase !== 'ready') return [];
  return BASKET_IDS
    .flatMap((id) => list(history.data[id]?.activity).map((a) => ({ ...a, basket: id, key: `${a.tx}-${a.logIndex}` })))
    .filter((a) => Object.hasOwn(KINDS, a.kind) && (kind === 'all' || a.kind === kind) && isNum(a.shares))
    .sort((a, b) => Number(BigInt(b.block) - BigInt(a.block)) || b.logIndex - a.logIndex)
    .slice(0, max);
}

/** "3 min ago", counted from the moment of the reading, not from the visitor's clock. */
export function ago(time, now) {
  if (!isNum(time) || !isNum(now)) return null;
  const minutes = Math.floor((now - time) / 60);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
