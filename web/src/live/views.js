// HTML for the figures read from the chain. Rules: a missing figure is said to be missing, never filled in,
// and every string from the API goes through esc().
import { chart, chartModel, RANGES, sparkline } from './chart';
import { recent } from './home-data';
import { amount, blockNo, esc, hype, isNum, num, readAt, shortAddr, shortWhen, usd, when } from './html';
import { BASKET_IDS, isAddress } from './ids';
import { tokenLogo, tokenName } from './tokens';

const COLORS = ['#6EF2C4', '#7DB7F0', '#E2A84B', '#8C9690', '#F3ECE0', '#147A65', '#8B6B2E', '#DF6C62'];
const color = (i) => COLORS[i % COLORS.length];
const list = (value) => (Array.isArray(value) ? value : []);

const BTN = 'px-4 h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium';
const PRIMARY = 'px-5 h-11 rounded-lg bg-accent hover:bg-accentHover text-obsidian font-semibold text-sm';

const button = (action, label, attrs = '', cls = BTN) =>
  `<button type="button" data-live-action="${action}" data-focus="${action}" ${attrs} class="${cls}">${label}</button>`;

// ------------------------------------------------------------------ states

const skeleton = (what) => `
  <div class="card-surface p-5 space-y-3" aria-busy="true">
    <p class="text-sm text-ash">Reading ${what} from the chain. The first read can take up to a minute.</p>
    <div class="h-3.5 w-48 max-w-full rounded skeleton-bar"></div>
    <div class="h-2.5 w-full rounded skeleton-bar"></div>
    <div class="h-2.5 w-2/3 rounded skeleton-bar"></div>
  </div>
`;

const failure = (vm, url, what) => `
  <div class="card-surface p-5 space-y-3 border-redMuted/45" role="alert">
    <h3 class="font-display text-xl font-normal text-parchment">Could not load ${what}</h3>
    <p class="text-sm text-ash live-text">${esc(vm.message || 'The chain could not be read.')} No figures are shown in their place.</p>
    ${button('retry', 'Try again', `data-url="${esc(url)}"`, PRIMARY)}
  </div>
`;

/** The warning above data that could not be refreshed. */
function oldNotice(vm, url) {
  if (!vm.old) return '';
  return `
    <div class="rounded-lg border border-amberMuted/50 bg-amberMuted/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <p class="text-xs text-parchment live-text"><strong class="text-amberMuted">Old reading.</strong> These figures are from ${esc(readAt(vm.read))}. ${esc(vm.note || 'A newer read failed.')}</p>
      ${button('retry', 'Try again', `data-url="${esc(url)}"`, `${BTN} shrink-0`)}
    </div>
  `;
}

/** Handles loading and failure; returns null when there is data to draw. */
function notReady(vm, url, what) {
  if (vm.phase === 'loading') return skeleton(what);
  if (vm.phase === 'ready') return null;
  return failure(vm, url, what);
}

/** Amounts, depth and warnings are read less often than prices, so they say when. */
const checkedStamp = (b) =>
  `<p class="text-[11px] tnum ${b.checkedOld ? 'text-amberMuted' : 'text-ash'}">Amounts, pool depth and warnings ${b.checkedOld ? 'last checked' : 'checked'}: ${esc(readAt(b.checked))}${b.checkedOld ? '. A newer check is due.' : ''}</p>`;

/** 0x1234…abcd: tokens are told apart by address, since anyone can make a token and call it NVDA. */
const shortAddress = (a) => (/^0x[0-9a-fA-F]{40}$/.test(String(a)) ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');

const stamp = (vm) =>
  `<p class="text-[11px] tnum ${vm.old ? 'text-amberMuted' : 'text-ash'}">${vm.old ? 'Old read' : 'Read'}: ${esc(readAt(vm.read))}${vm.network === 'local-fork' ? ' · local test chain' : ''}</p>`;

// ------------------------------------------------------------------ shared pieces

// Weights exist only when every holding has a value. Otherwise no bar and no percentages.
const weighted = (holdings) => holdings.length > 0 && holdings.every((h) => isNum(h.valueHype) && isNum(h.weightPct));

function mix(holdings, legend = true) {
  const rows = list(holdings);
  if (rows.length === 0) return '<p class="text-xs text-ash">Holdings not read.</p>';
  if (!weighted(rows)) {
    return `
      <ul class="space-y-1 text-[11px] tnum">
        ${rows.map((h) => `
          <li class="flex justify-between gap-2">
            <span class="text-parchment live-text min-w-0 inline-flex items-center gap-1.5">${tokenLogo(h)} ${amount(h.amount)} ${esc(h.symbol)}</span>
            <span class="shrink-0 ${isNum(h.valueHype) ? 'text-ash' : 'text-amberMuted'}">${isNum(h.valueHype) ? hype(h.valueHype) : 'no price'}</span>
          </li>
        `).join('')}
      </ul>
      <p class="text-[11px] text-ash mt-1.5">No weights or total while a token has no price.</p>
    `;
  }
  const pct = (h) => Math.max(0, Math.min(100, h.weightPct));
  const words = rows.map((h) => `${h.symbol} ${h.weightPct.toFixed(1)}%`).join(', ');
  return `
    <div class="w-full h-2 rounded-sm bg-obsidian flex overflow-hidden gap-px border border-ash/15" role="img" aria-label="Basket mix by value: ${esc(words)}">
      ${rows.map((h, i) => `<div style="width:${pct(h)}%;background-color:${color(i)};" class="h-full"></div>`).join('')}
    </div>
    ${legend ? `
      <ul class="flex flex-col gap-0.5 mt-1.5 text-[11px] text-ash tnum">
        ${rows.map((h, i) => `
          <li class="flex items-center gap-1.5">
            ${tokenLogo(h, color(i))}
            <span class="live-text min-w-0">${amount(h.amount)} ${esc(h.symbol)} · ${h.weightPct.toFixed(1)}%</span>
          </li>
        `).join('')}
      </ul>
    ` : ''}
  `;
}

const shareValue = (item) => hype(item.valueHype, 'No total');

function gap(pct) {
  if (!isNum(pct)) return '<span class="text-xs text-ash">No gap figure</span>';
  const tone = Math.abs(pct) >= 5 ? 'text-amberMuted' : 'text-ash';
  return `<span class="tnum text-xs font-medium ${tone}">${pct > 0 ? '+' : ''}${pct.toFixed(1)}% vs value</span>`;
}

const poolPrice = (pool) => (pool ? hype(pool.priceHype) : 'No pool listed');
const poolDepth = (pool) => (pool ? hype(pool.depthHype) : 'No pool listed');

// ------------------------------------------------------------------ dollars and history

const dollars = (n, hypeUsd, cls = 'text-xs text-ash') => {
  const text = usd(n, hypeUsd);
  return text && `<div class="tnum ${cls}">${text}</div>`;
};

const DOLLAR_NOTE = 'Dollars use the price of HYPE in one HYPE/USDC pool on Elysium. They are an estimate.';

/** The pool price now against 24 hours ago, both in HYPE. */
export function change(price, dayAgo) {
  if (!isNum(price) || !isNum(dayAgo) || dayAgo <= 0) return null;
  const pct = (price / dayAgo - 1) * 100;
  const shown = pct.toFixed(1);
  const flat = Number(shown) === 0;
  return { text: `${!flat && pct > 0 ? '+' : ''}${flat ? '0.0' : shown}%`, tone: flat ? 'text-ash' : pct > 0 ? 'text-mint' : 'text-redMuted' };
}

/** Under the pool price on a card: the change and a small line. Nothing when there is no history to show. */
function cardHistory(b, vm, history) {
  const h = recent(vm, history) ? history.data[b.id] : null;
  if (!h || !b.pool) return '';
  const c = change(b.pool.priceHype, h.dayAgoHype);
  const m = chartModel(h, b.pool.priceHype, vm.read.time, 'day');
  return `
    <div class="pt-2 border-t border-ash/15 text-xs space-y-1">
      <div class="flex justify-between gap-2">
        <span class="text-ash">24h change, in HYPE</span>
        <span class="tnum font-semibold ${c ? c.tone : 'text-ash'}">${c ? c.text : 'Pool is too new'}</span>
      </div>
      ${m ? sparkline(m) : ''}
      <div class="flex justify-between gap-2">
        <span class="text-ash">24h volume</span>
        <span class="tnum text-parchment">${hype(h.volume24hHype)}</span>
      </div>
    </div>
  `;
}

function priceHistory(b, vm, history, url, range) {
  const early = notReady(history, url, 'trades and price history');
  if (early !== null) return early;
  const h = history.data;
  // An old reading is drawn up to its own time, without the live price.
  const live = recent(vm, history);
  const price = live ? b.pool?.priceHype : null;
  const m = chartModel(h, price, live ? vm.read.time : history.read.time, range);
  const c = change(price, h.dayAgoHype);
  const fact = (label, value) => `<div class="min-w-0"><div class="text-xs text-ash">${label}</div><div class="tnum font-semibold text-parchment live-text">${value}</div></div>`;
  return `
    <section class="card-surface p-4 sm:p-6 space-y-4 min-w-0">
      ${oldNotice(history, url)}
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="font-display text-xl font-normal text-parchment">Pool price, <em class="italic">in HYPE</em></h2>
        <div class="flex gap-1.5" role="group" aria-label="Chart period">
          ${Object.entries(RANGES).map(([key, r]) => `<button type="button" data-live-action="range" data-focus="range-${key}" data-value="${key}" aria-pressed="${key === range}" class="px-3 h-9 rounded-lg text-xs font-medium ${key === range ? 'bg-accent text-obsidian font-semibold' : 'bg-basalt border border-ash/25 text-ash hover:text-parchment'}">${r.label}</button>`).join('')}
        </div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        ${fact('24h change, in HYPE', c ? `<span class="${c.tone}">${c.text}</span>` : live ? 'No price from 24h ago' : 'Not shown: old reading')}
        ${fact('24h volume', `${hype(h.volume24hHype)}${live && usd(h.volume24hHype, vm.data.hypeUsd) ? `<span class="font-normal text-xs text-ash"> ${usd(h.volume24hHype, vm.data.hypeUsd)}</span>` : ''}`)}
        ${fact('24h pool trades', Number(h.trades24h).toLocaleString('en-US'))}
      </div>
      ${m ? chart(b.id, m, range) : `<p class="text-sm text-ash">No pool trades found in the last ${RANGES[range].label}.</p>`}
      <p class="text-[11px] text-ash">The price after each trade in this basket's own pool; a long history is shown with fewer points.${m?.late ? ' The line starts at the first trade found in this period.' : ''} Past prices say nothing about future ones.</p>
      ${stamp(history)}
    </section>
  `;
}

const TRADES = {
  buy: ['Bought', 'bg-mint'], sell: ['Sold', 'bg-redMuted'], mint: ['Minted', 'bg-ash'], redeem: ['Redeemed', 'bg-ash'],
};

function activityList(history) {
  if (history.phase !== 'ready') return '';
  const rows = list(history.data.activity).filter((a) => Object.hasOwn(TRADES, a.kind));
  const shares = (n) => (isNum(n) ? n.toLocaleString('en-US', { maximumSignificantDigits: 5 }) : 'Not shown');
  return `
    <section class="card-surface p-4 sm:p-6 space-y-3 min-w-0">
      <h2 class="font-display text-xl font-normal text-parchment">Activity</h2>
      ${rows.length === 0 ? '<p class="text-sm text-ash">No trades, mints or redeems found in the last 7 days.</p>' : `
        <div class="overflow-auto max-h-96 pr-2" style="color-scheme:dark;scrollbar-width:thin" tabindex="0" role="region" aria-label="Newest activity" data-focus="activity">
          <table class="w-full text-left border-collapse tnum text-xs">
            <thead>
              <tr class="border-b border-ash/20 text-ash">
                <th class="py-2 pr-2">Time</th><th class="py-2 px-2">What</th><th class="py-2 px-2 text-right">Shares</th><th class="py-2 px-2 text-right">HYPE</th><th class="py-2 pl-2 text-right" aria-label="Transaction id">Tx id</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ash/15">
              ${rows.map((a) => `
                <tr>
                  <td class="py-2 pr-2 text-ash sm:whitespace-nowrap">${esc(shortWhen(a.time))}</td>
                  <td class="py-2 px-2 text-parchment whitespace-nowrap"><span class="inline-block w-2 h-2 rounded-full mr-1.5 ${TRADES[a.kind][1]}"></span>${TRADES[a.kind][0]}</td>
                  <td class="py-2 px-2 text-right">${shares(a.shares)}</td>
                  <td class="py-2 px-2 text-right">${isNum(a.hype) ? num(a.hype) : '<span class="text-ash">none</span>'}</td>
                  <td class="py-2 pl-2 text-right">${/^0x[0-9a-f]{64}$/i.test(a.tx) ? `<button type="button" data-live-action="copy" data-focus="tx-${a.tx}-${Number(a.logIndex)}" data-value="${a.tx}" data-label="Transaction id copied." aria-label="Copy transaction id ${shortAddr(a.tx)}" class="text-mint hover:underline py-1">Copy</button>` : ''}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <p class="text-[11px] text-ash">The newest ${rows.length}, from the last 7 days. Bought and sold: shares traded for HYPE in the pool. Minted: tokens put in for new shares. Redeemed: shares given back for the tokens. One transaction can do both, so it can appear twice.</p>
      `}
      ${stamp(history)}
    </section>
  `;
}

function figures(item, cls, hypeUsd) {
  const cell = (label, value, extra = '') => `
    <div class="min-w-0">
      <div class="text-ash">${label}</div>
      <div class="tnum font-semibold text-parchment mt-0.5 live-text">${value}</div>
      ${extra}
    </div>
  `;
  return `
    <div class="grid ${cls} gap-2 pt-2 border-t border-ash/15 text-xs">
      ${cell('Value now / share', shareValue(item), dollars(item.valueHype, hypeUsd))}
      ${cell('Pool price', poolPrice(item.pool), `${dollars(item.pool?.priceHype, hypeUsd)}<div>${gap(item.gapPct)}</div>`)}
      ${cell('Pool depth (+2%)', poolDepth(item.pool))}
    </div>
    ${item.pool?.reason ? `<p class="text-[11px] text-amberMuted live-text">${esc(item.pool.reason)}</p>` : ''}
  `;
}

function warnings(items) {
  const all = list(items);
  if (all.length === 0) return '';
  return `
    <ul class="space-y-1">
      ${all.map((w) => `<li class="text-xs text-amberMuted bg-amberMuted/10 border border-amberMuted/40 rounded-md px-2 py-1 live-text">${esc(w)}</li>`).join('')}
    </ul>
  `;
}

function address(label, value) {
  if (!isAddress(value)) return `<span>${label}: <span class="text-parchment">not read</span></span>`;
  return `
    <span class="inline-flex items-center gap-1.5">
      ${label}: <span class="tnum text-parchment" title="${value}">${shortAddr(value)}</span>
      <button type="button" data-live-action="copy" data-focus="copy-${label}-${value}" data-value="${value}" data-label="${label} address copied." class="text-mint hover:underline py-1">Copy</button>
    </span>
  `;
}

// ------------------------------------------------------------------ baskets

function basketCard(b, vm, quiet, history) {
  return `
    <article class="card-surface-interactive p-4 flex flex-col gap-3 min-w-0">
      <div class="min-w-0">
        <h3 class="font-display font-normal text-base text-parchment live-text">${esc(b.symbol)}</h3>
        <p class="text-[11px] text-ash mt-0.5 live-text">${esc(b.name)}</p>
      </div>
      <div>
        <div class="text-[11px] text-ash mb-1.5">One share holds</div>
        ${mix(b.holdings)}
      </div>
      <div class="mt-auto space-y-2">
        ${figures(b, 'grid-cols-1', vm.data.hypeUsd)}
        ${cardHistory(b, vm, history)}
        ${warnings(b.warnings)}
        ${quiet ? '' : stamp(vm)}
        ${quiet && !b.checkedOld ? '' : checkedStamp(b)}
        ${BASKET_IDS.includes(b.id) ? `<button type="button" data-live-action="open-basket" data-focus="open-${b.id}" data-id="${b.id}" class="w-full h-11 rounded-lg border border-ash/25 hover:border-mint text-xs font-medium text-parchment hover:text-mint">Inspect ${b.id.toUpperCase()} basket</button>` : ''}
      </div>
    </article>
  `;
}

/** A basket with no figures yet, or none to be had. The others are shown all the same. */
const basketGap = (item) => `
  <article class="card-surface p-4 flex flex-col gap-3 min-w-0" ${item.pending ? 'aria-busy="true"' : ''}>
    <h3 class="font-display font-normal text-base text-parchment">${esc(String(item.id).toUpperCase())}</h3>
    ${item.pending
      ? '<p class="text-xs text-ash">Still reading this basket from the chain.</p><div class="h-2.5 w-full rounded skeleton-bar"></div><div class="h-2.5 w-2/3 rounded skeleton-bar"></div>'
      : `<p class="text-xs text-ash live-text">No figures for this basket right now: ${esc(item.error || 'it could not be read')}.</p>`}
  </article>
`;

export function basketsView(vm, url, { quiet, history } = {}) {
  const early = notReady(vm, url, 'the baskets');
  if (early !== null) return early;
  return `
    <div class="space-y-3">
      ${oldNotice(vm, url)}
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        ${list(vm.data.items).map((i) => (i.basket ? basketCard(i.basket, vm, quiet, history) : basketGap(i))).join('')}
      </div>
      ${isNum(vm.data.hypeUsd) ? `<p class="text-[11px] text-ash">${DOLLAR_NOTE}</p>` : ''}
    </div>
  `;
}

function holdingsTable(rows, hypeUsd) {
  if (rows.length === 0) return '<p class="text-sm text-ash">Holdings not read.</p>';
  const showWeights = weighted(rows);
  return `
    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse tnum">
        <thead>
          <tr class="border-b border-ash/20 text-ash">
            <th class="py-2 pr-2">Token</th>
            <th class="py-2 px-2 text-right">Amount per share</th>
            ${showWeights ? '<th class="py-2 px-2 text-right">Weight</th>' : ''}
            <th class="py-2 pl-2 text-right">Value now</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-ash/15">
          ${rows.map((h, i) => `
            <tr>
              <td class="py-2.5 pr-2 font-medium text-parchment">
                <span class="inline-flex items-center gap-2.5 token-big">
                  ${tokenLogo(h, color(i))}
                  <span class="live-text">${esc(h.symbol)}<span class="block text-[11px] font-normal text-ash">${tokenName(h.address) ? esc(tokenName(h.address)) : '<span class="text-amberMuted">Not a featured token</span>'} · <span class="tnum" title="${esc(h.address)}">${esc(shortAddress(h.address))}</span></span></span>
                </span>
              </td>
              <td class="py-2.5 px-2 text-right">${amount(h.amount)}</td>
              ${showWeights ? `<td class="py-2.5 px-2 text-right">${h.weightPct.toFixed(1)}%</td>` : ''}
              <td class="py-2.5 pl-2 text-right ${isNum(h.valueHype) ? '' : 'text-amberMuted'}">
                ${isNum(h.valueHype) ? hype(h.valueHype) : 'no price'}
                ${dollars(h.valueHype, hypeUsd, 'text-[11px] text-ash')}
                ${h.reason ? `<div class="text-[11px] text-ash live-text">${esc(h.reason)}</div>` : ''}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function basketView(vm, url, { id, canUseMix, history, historyUrl, range, depth = '' }) {
  const early = notReady(vm, url, 'this basket');
  if (early !== null) return early;
  const item = list(vm.data.items).find((i) => i.id === id);
  if (!item?.basket) return item?.pending ? skeleton('this basket') : failure({ message: item?.error && `This basket could not be read: ${item.error}.` }, url, 'this basket');
  const b = item.basket;
  const rows = list(b.holdings);
  const metric = (label, value, note) => `
    <div class="space-y-1 min-w-0">
      <div class="text-xs text-ash">${label}</div>
      <div class="kpi-figure text-2xl sm:text-3xl text-parchment live-text">${value}</div>
      <div class="text-xs text-ash">${note}</div>
    </div>
  `;
  return `
    <div class="space-y-8">
      ${oldNotice(vm, url)}
      <section class="card-surface p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-6">
        <div class="space-y-2.5 max-w-2xl min-w-0">
          <h1 class="font-display text-3xl sm:text-4xl font-normal text-parchment live-text">${esc(b.symbol)} <em class="italic">Basket</em></h1>
          <p class="text-sm text-parchment/80 live-text">${esc(b.name)}. A basket made with Montra, not a Krater launch. Not advice.</p>
          <div class="text-xs text-ash">${address('Basket', b.address)}</div>
          ${warnings(b.warnings)}
          ${stamp(vm)}
          ${checkedStamp(b)}
        </div>
        ${canUseMix(b) ? `
          <div class="shrink-0 lg:w-64 space-y-2">
            ${button('start-mix', 'Start a launch with this mix', `data-id="${esc(b.id)}"`, `${PRIMARY} w-full`)}
            <p class="text-[11px] text-ash">Open launches are coming soon. This opens the form with the tokens a launch may use. Weights are not copied, and nothing is sent.</p>
          </div>
        ` : ''}
      </section>

      <section class="grid grid-cols-1 sm:grid-cols-3 gap-6 border-b border-ash/20 pb-6">
        ${metric('Value now, per share', shareValue(b), isNum(b.valueHype) ? `${dollars(b.valueHype, vm.data.hypeUsd, 'text-sm text-parchment')}What selling the tokens would bring, after fees` : 'Not every token has a price')}
        ${metric('Pool price', poolPrice(b.pool), `${dollars(b.pool?.priceHype, vm.data.hypeUsd, 'text-sm text-parchment')}${gap(b.gapPct)}`)}
        ${metric('Pool depth', poolDepth(b.pool), 'HYPE that moves the pool price up 2%')}
      </section>
      ${b.pool?.reason ? `<p class="text-xs text-amberMuted live-text">${esc(b.pool.reason)}</p>` : ''}
      ${isNum(vm.data.hypeUsd) ? `<p class="text-[11px] text-ash">${DOLLAR_NOTE}</p>` : ''}

      ${priceHistory(b, vm, history, historyUrl, range)}

      ${depth}

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section class="lg:col-span-7 card-surface p-4 sm:p-6 space-y-4 min-w-0">
          <h2 class="font-display text-xl font-normal text-parchment">What one share <em class="italic">holds</em></h2>
          ${weighted(rows) ? mix(rows, false) : '<p class="text-xs text-amberMuted">Not every token has a price, so no weights or total are shown.</p>'}
          ${holdingsTable(rows, vm.data.hypeUsd)}
          ${stamp(vm)}
        </section>

        <div class="lg:col-span-5 space-y-6">
          ${activityList(history)}
          <section class="card-surface p-5 sm:p-6 border-amberMuted/45 space-y-3">
            <div class="text-xs font-semibold text-amberMuted uppercase tracking-wider">Basket risks</div>
            <ul class="space-y-2.5 text-sm text-parchment/90 list-disc pl-5">
              <li><strong class="text-parchment">Stock tokens are not the stocks.</strong> Their issuers can freeze, pause, or change them without notice.</li>
              <li><strong class="text-parchment">No krater attached.</strong> Trading this basket does not feed its holdings or deepen its pool automatically.</li>
              <li>Pool price can drift above or below what the tokens would sell for.</li>
              <li>Krater does not represent the companies whose names and logos are shown, and none of them endorses Montra or Krater.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  `;
}

// ------------------------------------------------------------------ launches

const STATE_WORDS = { filling: 'Filling', full: 'Full', erupting: 'Erupting', waiting: 'Waiting' };

function stateBadge(state) {
  const known = Object.hasOwn(STATE_WORDS, state);
  const tone = state === 'waiting' || !known
    ? 'bg-amberMuted/15 border-amberMuted/45 text-amberMuted'
    : state === 'erupting' ? 'bg-sky/20 border-sky/50 text-parchment' : 'bg-mint/10 border-mint/40 text-mint';
  return `<span class="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold border ${tone}">${known ? STATE_WORDS[state] : 'State not read'}</span>`;
}

function pot(item, vessel) {
  const known = isNum(item.fillHype) && isNum(item.sizeHype) && item.sizeHype > 0;
  const fillPct = known ? Math.max(0, Math.min(100, (item.fillHype / item.sizeHype) * 100)) : 0;
  // Not the "erupting" drawing: it shows an hour count, which the chain does not give.
  const shape = item.state === 'waiting' ? 'waiting' : fillPct >= 100 ? 'full' : 'filling';
  return `
    <div class="flex items-center gap-3 bg-obsidian/70 rounded-lg p-3 border border-ash/15">
      ${known ? vessel({ fillPct, state: shape, size: 96 }) : ''}
      <div class="min-w-0 flex-1 space-y-1.5">
        <div>${stateBadge(item.state)}</div>
        <div class="tnum text-sm font-semibold text-parchment">${known ? `${num(item.fillHype)} of ${num(item.sizeHype)} HYPE` : 'Pot fill not read'}</div>
        <div class="text-[11px] text-ash">Counting towards the next eruption</div>
        ${item.waitReason ? `<div class="text-xs text-amberMuted live-text">${esc(item.waitReason)}</div>` : ''}
      </div>
    </div>
  `;
}

const noLaunchWords = (network) => (network === 'local-fork'
  ? 'No launcher is set up on this local test chain, so there are no launches.'
  : 'Open launches are coming soon. The first ones will show up here.');

export function launchesView(vm, url, { vessel, paged, quiet }) {
  if (vm.phase === 'not-deployed') return `<div class="card-surface p-5"><p class="text-sm text-parchment">${noLaunchWords(vm.network)}</p></div>`;
  const early = notReady(vm, url, 'the launches');
  if (early !== null) return early;
  const items = list(vm.data.items);
  const total = Number(vm.data.total) || 0;
  const offset = Number(vm.data.offset) || 0;
  const limit = Number(vm.data.limit) || items.length;
  // Launches are read one by one: each card has its own block and time, and one that could not be read says so.
  const open = (address) => (isAddress(address) ? `<button type="button" data-live-action="open-launch" data-focus="open-${address}" data-address="${address}" class="w-full h-11 rounded-lg border border-ash/30 hover:border-mint text-parchment hover:text-mint text-sm font-medium">Open launch ${shortAddr(address)}</button>` : '');
  const unread = (e) => `
    <article class="card-surface p-4 sm:p-5 flex flex-col gap-3 min-w-0">
      <h3 class="font-display font-normal text-base text-parchment">Launch not shown</h3>
      <p class="text-xs text-ash live-text">No figures for this launch right now: ${esc(e.error || 'it could not be read')}.</p>
      <div class="mt-auto">${open(e.basket)}</div>
    </article>
  `;
  const cards = items.map(({ launch: k, ...e }) => (!k ? unread(e) : `
    <article class="card-surface-interactive p-4 sm:p-5 flex flex-col gap-3 min-w-0">
      <div class="min-w-0">
        <h3 class="font-display font-normal text-base text-parchment live-text">${esc(k.tokenName)} <span class="text-ash font-sans font-medium text-xs">${esc(k.tokenSymbol)}</span></h3>
        <p class="text-xs text-ash live-text">Basket: ${esc(k.basketName)} (${esc(k.basketSymbol)})</p>
      </div>
      ${pot(k, vessel)}
      ${figures(k, 'grid-cols-3')}
      ${warnings(k.warnings)}
      <div class="mt-auto space-y-2">
        ${quiet && !e.old ? '' : stamp({ ...vm, read: e.read, old: e.old })}
        ${open(k.basket)}
      </div>
    </article>
  `)).join('');

  let more = '';
  if (paged && (offset > 0 || offset + limit < total)) {
    more = `
      <div class="flex flex-wrap items-center justify-between gap-3">
        <span class="text-xs text-ash tnum">${items.length ? `${offset + 1} to ${offset + items.length}` : 'None'} of ${total}, newest first</span>
        <div class="flex gap-2">
          ${offset > 0 ? button('page', 'Newer', `data-offset="${Math.max(0, offset - limit)}"`) : ''}
          ${offset + limit < total ? button('page', 'Older', `data-offset="${offset + limit}"`) : ''}
        </div>
      </div>
    `;
  } else if (!paged && total > items.length) {
    more = `<button type="button" data-live-action="nav" data-focus="nav" data-route="explore" class="editorial-link text-xs">See all ${total} launches</button>`;
  }

  return `
    <div class="space-y-3">
      ${oldNotice(vm, url)}
      ${items.length === 0
        ? `<div class="card-surface p-5 space-y-1"><p class="text-sm text-parchment">${total ? 'No launches on this page.' : 'No launches yet.'}</p>${quiet ? '' : stamp(vm)}</div>`
        : `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${cards}</div>`}
      ${more}
    </div>
  `;
}

const KINDS = {
  launched: 'Launched',
  collected: 'Fees collected into the pot',
  ignited: 'Pot full: money set aside',
  erupted: 'Eruption payout',
  redirected: 'Deepen money moved to Feed',
  'fees-sent': 'Pool fees sent to the pot',
};

function historyRow(h) {
  const parts = [];
  if (h.kind === 'erupted') parts.push(h.side === 'feed' ? 'Feed' : h.side === 'deepen' ? 'Deepen' : 'side not read');
  if (isNum(h.hype)) parts.push(hype(h.hype));
  if (isNum(h.toFeedHype)) parts.push(`${num(h.toFeedHype)} to Feed`);
  if (isNum(h.toDeepenHype)) parts.push(`${num(h.toDeepenHype)} to Deepen`);
  if (isNum(h.shares)) parts.push(h.side === 'feed' ? `tokens for ${num(h.shares)} shares` : `${num(h.shares)} shares`);
  if (isNum(h.tipHype)) parts.push(`tip ${hype(h.tipHype)}`);
  const tx = /^0x[0-9a-fA-F]{64}$/.test(h.tx) ? h.tx : null;
  return `
    <li class="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-1.5">
      <div class="min-w-0">
        <div class="text-sm font-medium text-parchment live-text">${Object.hasOwn(KINDS, h.kind) ? KINDS[h.kind] : esc(h.kind)}</div>
        ${parts.length ? `<div class="text-xs text-ash tnum live-text">${parts.join(' · ')}</div>` : ''}
      </div>
      <div class="text-xs text-ash tnum sm:text-right shrink-0">
        <div>${isNum(h.time) ? esc(when(h.time)) : 'time not read'} · block ${blockNo(h.block)}</div>
        ${tx ? `<button type="button" data-live-action="copy" data-focus="tx-${tx}-${esc(h.kind)}-${esc(h.side)}" data-value="${tx}" data-label="Transaction hash copied." class="text-mint hover:underline py-1">Copy tx ${shortAddr(tx)}</button>` : ''}
      </div>
    </li>
  `;
}

export function launchView(vm, url, { vessel }) {
  const back = `<button type="button" data-live-action="nav" data-focus="back" data-route="explore" class="px-3 h-9 rounded-lg bg-basalt border border-ash/25 hover:border-mint text-xs text-parchment font-medium">Back to Explore</button>`;
  const message = (title, text) => `
    <div class="space-y-4">
      ${back}
      <div class="card-surface p-6 space-y-2">
        <h1 class="font-display text-3xl font-normal text-parchment">${title}</h1>
        <p class="text-sm text-ash">${text}</p>
      </div>
    </div>
  `;
  if (vm.phase === 'not-deployed') return message('No launch here', noLaunchWords(vm.network));
  if (vm.phase === 'missing') return message('Not a Krater launch', 'The configured Krater launcher did not make a basket at this address.');
  if (vm.phase === 'bad') return message('Not a valid address', 'Check the address and try again.');
  const early = notReady(vm, url, 'this launch');
  if (early !== null) return `<div class="space-y-4">${back}${early}</div>`;

  const k = vm.data;
  const metric = (label, value, note) => `
    <div class="sharp-well p-4 space-y-1 min-w-0">
      <div class="text-xs text-ash">${label}</div>
      <div class="font-display text-xl text-parchment tnum live-text">${value}</div>
      <div class="text-[11px] text-ash">${note}</div>
    </div>
  `;
  const side = (title, text, s) => `
    <div class="sharp-well p-4 space-y-2">
      <div class="text-sm font-medium text-parchment">${title}</div>
      <div class="text-[11px] text-ash">${text}</div>
      <dl class="grid grid-cols-2 gap-2 text-xs tnum">
        <div><dt class="text-ash">Set aside, not spent</dt><dd class="font-semibold text-parchment">${hype(s?.reserveHype)}</dd></div>
        <div><dt class="text-ash">May be spent now</dt><dd class="font-semibold text-parchment">${hype(s?.availableHype)}</dd></div>
      </dl>
    </div>
  `;
  const history = list(k.history);
  const locked = k.lockedAtLaunch;

  return `
    <div class="space-y-6">
      ${back}
      ${oldNotice(vm, url)}
      <section class="card-surface p-5 sm:p-6 space-y-3">
        <h1 class="font-display text-3xl sm:text-4xl font-normal text-parchment live-text">${esc(k.tokenName)} <span class="font-sans text-sm text-ash">${esc(k.tokenSymbol)}</span></h1>
        <p class="text-sm text-parchment/85 live-text">Basket: ${esc(k.basketName)} (${esc(k.basketSymbol)}). Names are chosen by whoever launched and are not checked.</p>
        <div class="flex flex-col sm:flex-row sm:flex-wrap gap-x-4 gap-y-1 text-xs text-ash">
          ${address('Basket', k.basket)}
          ${address('Token', k.token)}
          ${address('Pot', k.pot)}
          ${address('Launched by', k.sender)}
        </div>
        <p class="text-xs text-ash tnum">Launched ${isNum(k.launchedAt) ? esc(when(k.launchedAt)) : 'at a time not read'}, block ${blockNo(k.launchBlock)}. The contracts are not audited.</p>
        ${warnings(k.warnings)}
        ${stamp(vm)}
      </section>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section class="lg:col-span-5 card-surface p-4 sm:p-5 space-y-3">
          <h2 class="font-display text-xl font-normal text-parchment">The <em class="italic">pot</em></h2>
          ${pot(k, vessel)}
          ${side('Feed', 'Buys more tokens into the basket.', k.feed)}
          ${side('Deepen', 'Adds liquidity to the basket pool.', k.deepen)}
          ${stamp(vm)}
        </section>

        <div class="lg:col-span-7 space-y-6 min-w-0">
          <section class="card-surface p-4 sm:p-5 space-y-3">
            <h2 class="font-display text-xl font-normal text-parchment">Value <em class="italic">now</em></h2>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              ${metric('Basket value per share', shareValue(k), 'What selling the tokens would bring, after fees')}
              ${metric('Locked pool value', hype(k.lockedPoolHype), 'Both sides of the pool liquidity held by Krater’s contracts. It moves with prices.')}
              ${metric('Pool price', poolPrice(k.pool), gap(k.gapPct))}
              ${metric('Pool depth', poolDepth(k.pool), 'HYPE that moves the pool price up 2%')}
              ${metric('Launching wallet holds', isNum(k.creatorSharePct) ? `${num(k.creatorSharePct)}% of shares` : 'Not read', 'The sending wallet only. Other wallets of theirs cannot be seen.')}
              ${metric('Seed at launch', hype(k.seedHype), `Locked then: ${hype(locked?.hype)} and ${isNum(locked?.shares) ? `${num(locked.shares)} shares` : 'shares not read'}. Not today’s value.`)}
            </div>
            ${k.pool?.reason ? `<p class="text-xs text-amberMuted live-text">${esc(k.pool.reason)}</p>` : ''}
            ${stamp(vm)}
          </section>

          <section class="card-surface p-4 sm:p-5 space-y-3">
            <h2 class="font-display text-xl font-normal text-parchment">What one share <em class="italic">holds</em></h2>
            ${holdingsTable(list(k.holdings))}
            ${stamp(vm)}
          </section>
        </div>
      </div>

      <section class="card-surface p-4 sm:p-5 space-y-2">
        <h2 class="font-display text-xl font-normal text-parchment">Eruption <em class="italic">history</em></h2>
        ${k.historyShortened ? '<p class="text-xs text-ash">Only the newest events are shown.</p>' : ''}${k.historyComplete === false ? '<p class="text-xs text-amberMuted">Part of the history could not be read. This list is not complete.</p>' : ''}
        ${history.length === 0
          ? `<p class="text-sm text-ash">${k.historyComplete === false ? 'No events could be read.' : 'Nothing has happened yet.'}</p>`
          : `<ul class="divide-y divide-ash/15">${history.map(historyRow).join('')}</ul>`}
      </section>
    </div>
  `;
}

// ------------------------------------------------------------------ price readings

function readingsTable(title, rows, needed, empty) {
  return `
    <section class="card-surface overflow-hidden">
      <div class="p-5 border-b border-ash/15 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <h2 class="font-display text-xl font-normal text-parchment">${title}</h2>
        <span class="text-xs text-ash">Needs ${esc(needed)} of the last 6 ten-minute periods</span>
      </div>
      ${rows.length === 0 ? `<p class="p-5 text-sm text-ash">${empty}</p>` : `
        <ul class="divide-y divide-ash/15 tnum">
          ${rows.map((r) => {
            if (!Array.isArray(r.periods)) {
              return `<li class="px-5 py-3 text-sm text-ash">The readings of ${isAddress(r.address) ? shortAddr(r.address) : 'one pot'} could not be read.</li>`;
            }
            const periods = r.periods;
            const count = periods.filter(Boolean).length;
            return `
              <li class="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span class="font-semibold text-sm text-parchment live-text sm:w-32">${esc(r.symbol)}</span>
                <div class="flex items-center gap-1.5" role="img" aria-label="${count} of ${periods.length} full periods recorded">
                  ${periods.map((p, i) => `<span class="w-7 h-3 rounded-xs ${p ? 'bg-mint' : 'bg-amberMuted/35 border border-amberMuted/60'}" title="Period ${i + 1} of ${periods.length}, oldest first: ${p ? 'recorded' : 'missed'}"></span>`).join('')}
                </div>
                <span class="text-xs text-ash">Running period: ${r.current ? 'recorded' : 'no reading yet'}</span>
                <span class="text-xs font-medium sm:text-right ${r.ready ? 'text-mint' : 'text-amberMuted'}">${count}/${periods.length} · ${r.ready ? 'Ready' : 'Waiting'}</span>
              </li>
            `;
          }).join('')}
        </ul>
      `}
    </section>
  `;
}

export function recordersView(vm, url) {
  if (vm.phase === 'not-deployed') {
    const words = vm.network === 'local-fork'
      ? 'No launcher is set up on this local test chain, so there are no price readings to show.'
      : 'Open launches are coming soon. The price readings they need will show up here.';
    return `<div class="card-surface p-5 sm:p-6"><p class="text-sm text-parchment">${words}</p></div>`;
  }
  const early = notReady(vm, url, 'the price readings');
  if (early !== null) return early;
  const { needed, launcher, pots, potsTotal } = vm.data;
  const older = Number(potsTotal) - list(pots).length;
  return `
    <div class="space-y-5">
      ${oldNotice(vm, url)}
      ${stamp(vm)}
      ${readingsTable('Launch tokens', list(launcher), needed, 'No tokens are listed.')}
      ${readingsTable('Launch pots', list(pots), needed, 'No launch pots yet.')}
      ${older > 0 ? `<p class="text-xs text-ash">Only the newest pots are read. ${older} older ${older === 1 ? 'pot is' : 'pots are'} not shown.</p>` : ''}
      <p class="text-xs text-ash">Squares run oldest to newest. Who sent each reading is not shown: the contracts do not log it.</p>
    </div>
  `;
}

// ------------------------------------------------------------------ home strip, ticker, network

export const networkName = (network) => (network === 'local-fork' ? 'Local test chain' : 'Elysium');

export function statsView(baskets, launches) {
  const cell = (label, value, note) => `
    <div class="space-y-1 min-w-0">
      <div class="text-xs text-ash">${label}</div>
      <div class="kpi-figure text-2xl sm:text-3xl text-parchment live-text">${value}</div>
      <div class="text-xs text-ash tnum">${note}</div>
    </div>
  `;
  const waiting = (vm) => (vm.phase === 'loading' ? 'Reading...' : 'Not read');
  const ready = baskets.phase === 'ready';
  const note = (vm) => (vm.old ? 'Old reading' : 'Read from the chain');
  const launchCell = launches.phase === 'ready'
    ? cell('Krater launches', Number(launches.data.total) || 0, note(launches))
    : launches.phase === 'not-deployed'
      ? cell('Krater launches', 'None', launches.network === 'local-fork' ? 'No launcher on this test chain' : 'Open launches are coming soon')
      : cell('Krater launches', waiting(launches), 'From the launcher');
  const network = baskets.network || launches.network;
  return `
    ${launchCell}
    ${cell('Montra baskets shown', ready ? list(baskets.data.items).filter((i) => i.basket).length : waiting(baskets), ready ? note(baskets) : 'From the chain')}
    ${cell('Network', network ? networkName(network) : waiting(baskets), network === 'local-fork' ? 'A test copy, not the real chain' : 'Where the figures are read')}
  `;
}

export function tickerView(vm) {
  const text = (words) => `<span class="text-ash whitespace-nowrap py-1">${words}</span>`;
  if (vm.phase === 'loading') return { still: true, html: text('Reading basket prices...') };
  if (vm.phase !== 'ready') return { still: true, html: text('Basket prices are not available right now.') };
  const head = `<span class="whitespace-nowrap font-semibold tnum ${vm.old ? 'text-amberMuted' : 'text-mint'}">${vm.old ? `OLD PRICES · ${esc(when(vm.read?.time))}` : 'POOL PRICES'}${vm.network === 'local-fork' ? ' · LOCAL TEST CHAIN' : ''}</span>`;
  const item = (b, clone) => `
    <button type="button" ${BASKET_IDS.includes(b.id) ? `data-ticker-basket="${b.id}"` : ''} data-focus="t-${esc(b.id)}" ${clone ? 'tabindex="-1" aria-hidden="true"' : ''} class="inline-flex items-center gap-2 py-1 text-xs hover:text-mint whitespace-nowrap">
      <span class="font-semibold text-parchment tracking-tight">${esc(b.symbol)}</span>
      <span class="text-ash">${b.pool && isNum(b.pool.priceHype) ? `pool ${hype(b.pool.priceHype)}` : 'no pool price'}</span>
      ${gap(b.gapPct)}
    </button>
  `;
  // Two equal halves, so the scroll loops without a jump.
  const baskets = list(vm.data.items).flatMap((i) => i.basket ?? []);
  const half = (clone) => head + [0, 1, 2].map((n) => baskets.map((b) => item(b, clone || n > 0)).join('')).join('');
  return { still: false, html: half(false) + half(true) };
}
