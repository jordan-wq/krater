// The live parts of Home: figures, basket explorer, activity and addresses. What to show is worked out in home-data.js.
// Same rules as views.js: a missing figure is said to be missing, and every string from the API goes through esc().
import { SITE } from '../site';
import { chartModel, linePath, RANGES, remember } from './chart';
import { activityOf, ago, homeNumbers, insideOf, KINDS, recent } from './home-data';
import { amount, esc, isNum, num, readAt, shortWhen, usd } from './html';
import { isAddress } from './ids';
import { tokenLogo, tokenName } from './tokens';
import { change } from './views';

const fixed = (n, digits) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const OLD = '<span class="tag tag-old">Old reading</span>';
const retry = (url) => `<button class="btn btn-quiet" type="button" data-live-action="retry" data-focus="retry" data-url="${esc(url)}">Try again</button>`;
const loading = (words) => `<div class="state" role="status"><div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div><p>${words}</p></div>`;
const why = (vm) => esc(vm.message || 'The chain could not be read.');

const oldNotice = (vm, url, what) => (vm.old ? `
  <div class="old-note"><p><strong>Old reading.</strong> ${what} are from ${esc(readAt(vm.read))}. ${esc(vm.note || 'A newer read failed.')}</p>${retry(url)}</div>` : '');

// ------------------------------------------------------------------ numbers

export const homeNumbersView = (vm, history) => homeNumbers(vm, history).map((f) => `
  <div><dt>${f.label}${f.state === 'old' ? ` ${OLD}` : ''}</dt>
  <dd${f.value === null ? ' class="no-figure"' : ''}>${f.value === null
    ? (f.state === 'loading' ? 'Reading…' : 'Not available')
    : `${f.before}<span data-count="${f.value}" data-digits="${f.digits}">${fixed(f.value, f.digits)}</span>${f.after ? `<small>${f.after}</small>` : ''}`}</dd></div>`).join('');

// ------------------------------------------------------------------ baskets

// Words about the featured baskets. Shown only while a basket holds exactly these tokens.
const ABOUT = {
  elon: ['EQTSLA EQSPCX', 'Two tokens tied to companies run by Elon Musk.'],
  megacap: ['wNVDAx wSPYx wQQQx', 'One large chip maker and two stock market funds.'],
  compute: ['wNVDAx EQSPCX EQANT EQMU', 'Four tokens around chips, AI and space.'],
  bedrock: ['MONTRA WHYPE KNTQ', 'Three tokens the chain itself runs on.'],
  aib: ['EQNVDA EQMSFT EQGOOG EQMETA EQAMZN EQMU EQANT', 'Seven tokens around AI. Made by someone outside Montra, and very small.'],
};
const same = (a, b) => [...a].sort().join(' ') === [...b].sort().join(' ');

const priceText = (n) => (n < 0.01 ? num(n) : fixed(n, 4));

/** In dollars when the price of HYPE is known. The total below them says "about". */
const tokenValue = (n, hypeUsd) => usd(n, hypeUsd).replace('about ', '') || `${num(n)} HYPE`;

function inside(b, hypeUsd) {
  const m = insideOf(b);
  const about = Object.hasOwn(ABOUT, b.id) && same(ABOUT[b.id][0].split(' '), m.rows.map((r) => r.symbol)) ? ABOUT[b.id][1] : null;
  const none = {
    unpriced: '<p><strong>No total.</strong> Some tokens have no usable price.</p><p>Weights need a price for each token, so they are left out too.</p>',
    unsure: '<p><strong>No total.</strong> The tokens have prices, but the basket did not pass every check just now.</p>',
    unread: '<p><strong>No total.</strong> What one share holds could not be read.</p>',
  };
  return `
    <h3>Inside one ${esc(b.symbol)} share</h3>
    ${about ? `<p class="about">${about}</p>` : '<p class="about"></p>'}
    <ul class="inside">${m.rows.map((t) => `
      <li${t.weight === null ? ' class="no-weight"' : ''}>
        ${tokenLogo(t)}
        <span class="t-name live-text"><strong>${esc(t.symbol)}</strong> ${esc(tokenName(t.address))}<small>${amount(t.amount)} per share</small></span>
        <span class="t-weight">${t.weight === null ? (t.priced ? 'Has a price' : 'No usable price') : `${t.weight.toFixed(1)}%`}${t.value === null ? '' : `<small>${tokenValue(t.value, hypeUsd)}</small>`}</span>
        ${t.weight === null ? '' : `<span class="t-bar"><i style="width:${Math.max(0, Math.min(100, t.weight)).toFixed(2)}%"></i></span>`}
      </li>`).join('')}
    </ul>
    <div class="total${m.total === null ? ' total-none' : ''}">
      ${m.total === null ? none[m.noTotal] : `<p>Value of the tokens inside</p><p class="fig">${priceText(m.total)} HYPE <span>${usd(m.total, hypeUsd)}</span></p>`}
      ${m.warnings.map((w) => `<p class="warn live-text">${esc(w)}</p>`).join('')}
      ${b.checkedOld ? `<p class="warn">What a share holds was last checked at ${esc(readAt(b.checked))}. A newer check is due.</p>` : ''}
    </div>
  `;
}

function chartView(b, m, range, tone, live) {
  remember(b.id, m);
  const span = RANGES[range].label;
  const words = `Pool price of ${b.symbol} over ${span}, in HYPE. Lowest ${num(m.low)}, highest ${num(m.high)}, latest ${num(m.points.at(-1)[1])}. Use the left and right arrow keys to read single points.`;
  const line = linePath(m);
  const marks = m.late ? [shortWhen(m.from)] : range === 'day' ? ['24 hours ago', '12 hours ago'] : ['7 days ago', '3.5 days ago'];
  return `
    <div class="chart ${tone}" tabindex="0" role="img" data-chart="${esc(b.id)}" data-focus="chart" aria-label="${esc(words)}">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        ${[m.high, m.low].map((v) => `<line class="guide" x1="0" x2="100" y1="${m.y(v).toFixed(2)}" y2="${m.y(v).toFixed(2)}"/>`).join('')}
        <path class="area" d="${line}V100H0Z"/>
        <path class="stroke" d="${line}"/>
      </svg>
      <span class="y" style="top:${m.y(m.high).toFixed(2)}%">${priceText(m.high)}</span>
      <span class="y" style="top:${m.y(m.low).toFixed(2)}%">${m.high === m.low ? '' : priceText(m.low)}</span>
      <span class="now" style="top:${m.y(m.points.at(-1)[1]).toFixed(2)}%"></span>
      <span class="cross" data-chart-line hidden></span><span class="dot" data-chart-dot hidden></span><span class="tip" data-chart-tip role="status" hidden></span>
    </div>
    <div class="chart-x" aria-hidden="true">${[...marks, live ? 'Now' : shortWhen(m.to)].map((t) => `<span>${esc(t)}</span>`).join('')}</div>
  `;
}

/** `summary` is every basket's last day, `week` the chosen basket's seven days. */
export function homeBasketsView(vm, summary, week, { id, range, urls }) {
  if (vm.phase === 'loading') return `<div class="panel">${loading('<strong>Reading the baskets from the chain.</strong> The first read can take up to a minute.')}</div>`;
  if (vm.phase !== 'ready') {
    return `<div class="panel state" role="alert"><p><strong>The baskets could not be read.</strong> <span class="live-text">${why(vm)}</span> No figures are shown in their place.</p>${retry(urls[0])}</div>`;
  }
  const items = Array.isArray(vm.data.items) ? vm.data.items : [];
  if (items.length === 0) return '<div class="panel state"><p><strong>No baskets to show yet.</strong> They appear here once we track one.</p></div>';
  const item = items.find((i) => i.id === id) || items[0];
  const { hypeUsd } = vm.data;
  const lastDay = (i) => (recent(vm, summary) ? summary.data[i.id] : null);
  const dayChange = (i) => change(i.basket?.pool?.priceHype, lastDay(i)?.dayAgoHype);

  const tabs = items.map((i) => {
    const price = i.basket?.pool?.priceHype;
    const c = dayChange(i);
    return `
      <button role="tab" type="button" id="tab-${esc(i.id)}" aria-controls="basket-panel" aria-selected="${i === item}" tabindex="${i === item ? 0 : -1}" data-live-action="home-basket" data-focus="tab-${esc(i.id)}" data-id="${esc(i.id)}">
        <span class="p-name"><span class="live-text">${esc(i.basket?.symbol ?? String(i.id).toUpperCase())}</span><span class="p-logos">${i.basket ? insideOf(i.basket).rows.map((t) => tokenLogo(t)).join('') : ''}</span></span>
        <span class="p-price">${isNum(price) ? `${priceText(price)} HYPE` : i.pending ? 'Reading…' : 'No price'}</span>
        <span class="p-change ${c ? c.tone : ''}">${c ? `${c.text}<span class="sr"> in 24 hours</span>` : ''}</span>
      </button>`;
  }).join('');

  const frame = (body, cls = '') => `
    ${oldNotice(vm, urls[0], 'Prices')}
    <div class="picker" role="tablist" aria-label="Baskets">${tabs}</div>
    <div class="panel ${cls}" id="basket-panel" role="tabpanel" aria-labelledby="tab-${esc(item.id)}">${body}</div>
  `;
  const b = item.basket;
  if (!b) {
    return frame(item.pending
      ? loading('<strong>Still reading this basket from the chain.</strong>')
      : `<div class="state"><p><strong>No figures for this basket right now.</strong> <span class="live-text">${esc(item.error || 'It could not be read.')}</span></p>${retry(urls[0])}</div>`);
  }

  // Until the chosen basket's own week is here, its last day comes from the list of all baskets.
  const source = week.phase === 'ready' || range === 'week' ? week : summary;
  const data = source.phase === 'ready' ? (source === summary ? summary.data[b.id] : week.data) : null;
  const live = recent(vm, source) && !vm.old && !source.old;
  const price = b.pool?.priceHype;
  // An old list of trades is drawn up to its own time, without the price of now.
  const m = data ? chartModel(data, recent(vm, source) ? price : null, recent(vm, source) ? vm.read.time : source.read.time, range) : null;
  const c = range === 'day' ? dayChange(item) : recent(vm, source) && m && !m.late ? change(price, m.points[0][1]) : null;
  const tone = c?.tone === 'text-redMuted' ? 'down' : '';
  const span = RANGES[range].label;

  const history = data
    ? (m ? chartView(b, m, range, tone, live) : `<div class="chart-empty"><p>No pool trades found in the last ${span}.</p></div>`)
    : source.phase === 'loading'
      ? `<div class="chart-empty" role="status"><div class="skeleton" aria-hidden="true"><i></i><i></i><i></i></div><p>Reading the trades of the last 7 days.</p></div>`
      : `<div class="chart-empty" role="alert"><p><strong>Past prices could not be read.</strong> <span class="live-text">${why(source)}</span></p>${retry(source === summary ? urls[1] : urls[2])}</div>`;

  return frame(`
    <div class="ex-chart">
      <div class="ex-head">
        <div><p class="label">Price of one share in its pool${vm.old ? ` ${OLD}` : ''}</p>
          <p class="price">${isNum(price) ? `${priceText(price)} <small>HYPE</small>` : '<span class="no-figure">No pool price</span>'}</p>
          <p class="price-sub">${isNum(price) ? usd(price, hypeUsd) : esc(b.pool?.reason ?? 'This basket has no listed pool.')} ${c ? `<span class="${c.tone}">${c.text} in ${span}</span>` : ''}</p></div>
        <div class="switch" role="group" aria-label="Chart period">
          ${Object.entries(RANGES).map(([key, r]) => `<button type="button" data-live-action="range" data-focus="range-${key}" data-value="${key}" aria-pressed="${key === range}">${r.label}</button>`).join('')}
        </div>
      </div>
      ${history}
      ${data && source.old ? `<p class="warn">Old trades: read at ${esc(readAt(source.read))}.</p>` : ''}
      ${m?.late ? '<p class="foot-note">The line starts at the first trade found in this period.</p>' : ''}
    </div>
    <div class="ex-inside">${inside(b, hypeUsd)}
      <button type="button" class="btn-plain more" data-live-action="open-basket" data-focus="open-basket" data-id="${esc(b.id)}">All about ${esc(b.symbol)}</button></div>
  `, 'explorer');
}

// ------------------------------------------------------------------ activity

/** `known` holds the rows of the last drawing, so that only new ones slide in. Null the first time. */
export function homeActivityView(vm, history, { kind, paused, known, url }) {
  const filters = [['all', 'All'], ...Object.entries(KINDS).map(([k, [label]]) => [k, label])];
  const symbol = (id) => (vm.phase === 'ready' && vm.data.items.find((i) => i.id === id)?.basket?.symbol) || id.toUpperCase();
  const head = `
    <div class="feed-head">
      <div class="switch" role="group" aria-label="Show">${filters.map(([k, label]) => `<button type="button" data-live-action="home-kind" data-focus="kind-${k}" data-value="${k}" aria-pressed="${k === kind}">${label}</button>`).join('')}</div>
      <p>${history.phase === 'ready' && history.old ? OLD : ''}</p>
      ${history.phase === 'ready' ? `<button class="btn-plain" type="button" data-live-action="home-pause" data-focus="pause">${paused ? 'Resume' : 'Pause'}</button>` : ''}
    </div>`;
  const body = () => {
    if (history.phase === 'loading') return loading('<strong>Reading recent trades.</strong> The first read can take up to a minute.');
    if (history.phase !== 'ready') return `<div class="state" role="alert"><p><strong>Recent trades could not be read.</strong> <span class="live-text">${why(history)}</span> Basket prices above are read separately.</p>${retry(url)}</div>`;
    const rows = activityOf(history, kind);
    if (rows.length === 0) {
      return kind === 'all'
        ? '<div class="state"><p><strong>No trades in the last 7 days.</strong> New ones show up here by themselves.</p></div>'
        : `<div class="state"><p><strong>Nothing under “${KINDS[kind][0]}” right now.</strong> Choose All to see the rest.</p></div>`;
    }
    return `${oldNotice(history, url, 'These trades')}<ul class="rows">${rows.map((a) => `
      <li class="k-${a.kind}${known && !known.has(a.key) ? ' fresh' : ''}"><span class="a-kind">${KINDS[a.kind][0]}</span>
        <span class="a-what"><strong>${a.shares.toLocaleString('en-US', { maximumSignificantDigits: 5 })} ${esc(symbol(a.basket))}</strong> <span>${KINDS[a.kind][1]}</span></span>
        <span class="a-value">${isNum(a.hype) ? `${num(a.hype)} HYPE` : 'in tokens'}</span>
        <span class="a-time" title="${esc(shortWhen(a.time))}">${esc(history.old ? shortWhen(a.time) : ago(a.time, history.read.time) ?? 'Time not read')}</span></li>`).join('')}</ul>`;
  };
  return `${head}<div>${body()}</div>`;
}

// ------------------------------------------------------------------ addresses

const explorer = /^https:\/\/[^/]+$/.test(SITE.explorer) ? SITE.explorer : null;

export function homeCheckView(vm, { id }) {
  const b = vm.phase === 'ready' ? vm.data.items.find((i) => i.id === id)?.basket : null;
  const contracts = vm.phase === 'ready' ? vm.data.contracts : null;
  const waiting = vm.phase === 'loading' || vm.phase === 'ready' ? 'Not read yet' : 'Could not be read';
  const row = (title, text, label, value, valid) => `
    <div><dt>${title}</dt><dd>${text}</dd><dd class="addr">${valid
      ? `<code>${value}</code> <button type="button" class="copy" data-live-action="copy" data-focus="copy-${label}" data-value="${value}" data-label="${label} copied." aria-label="Copy: ${label}">Copy</button>${explorer && isAddress(value) && vm.network === 'elysium' ? ` <a class="copy" href="${explorer}/address/${value}" target="_blank" rel="noopener noreferrer" aria-label="${label} in the explorer">Explorer</a>` : ''}`
      : waiting}</dd></div>`;
  const name = esc(b?.symbol ?? String(id).toUpperCase());
  return `
    ${row(`${name} basket`, 'The contract that holds the tokens and makes the shares.', 'Basket address', b?.address, isAddress(b?.address))}
    ${b && !b.pool
      ? `<div><dt>${name} pool</dt><dd>This basket has no listed pool.</dd></div>`
      : row(`${name} pool`, 'Where shares are bought and sold. Our price comes from it. Pools have an id, not an address of their own.', 'Pool id', b?.poolId, /^0x[0-9a-f]{64}$/i.test(b?.poolId))}
    ${row('Pool contract', 'Uniswap’s contract that holds every pool, this one too.', 'Pool contract address', contracts?.poolManager, isAddress(contracts?.poolManager))}
    ${row('Montra’s registry', 'Says which contracts are really Montra’s.', 'Registry address', contracts?.registry, isAddress(contracts?.registry))}
  `;
}
