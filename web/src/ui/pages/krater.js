// One sample krater: /krater/<id>. Everything on this page is made up.
import { sampleZone } from '../../live/html';
import { SHOW_DEV_TOOLS } from '../dev-only';
import { KRATERS } from '../sample-data';
import { renderGapText, renderStateBadge, renderWeightBar } from '../shared/cards';
import { showToast } from '../shared/popups';
import { generateKraterChartData } from '../shared/price-series';
import { state } from '../shared/state';
import { nextUid, renderVesselSVG } from '../shared/vessel';

function getKraterDetails(k) {
  const hasStocks = k.weights.some(w => ['EQTSLA', 'EQSPCX', 'wNVDAx', 'wSPYx', 'wQQQx'].includes(w.sym));
  const originalSeed = k.fillTarget * 2; // a pot’s size is half the seed
  const lockedPct = k.id === 'olive' ? 62 : k.warnings.some(w => w.includes('12%')) ? 54 : 68;
  const creatorPct = k.warnings.some(w => w.includes('12%')) ? 12 : 4;
  const othersPct = 100 - lockedPct - creatorPct;
  const kraterFeeRate = (k.feePct / 100) * 0.8 * 0.4; // after Montra 20%, 40% to krater
  const remainingHype = Math.max(0, k.fillTarget - k.fillCurrent);
  const volumeNeeded = kraterFeeRate > 0 ? remainingHype / kraterFeeRate : 0;

  return {
    hasStocks,
    description: k.id === 'olive'
      ? 'Olive Cat is a community token paired with the Olive Grove basket. Every trade splits fees between OLIVE holders and the krater vessel.'
      : `${k.name} (${k.symbol}) is paired with the ${k.basketName} basket on Montra. Fees after Montra's part go 60% to token holders and 40% to the krater.`,
    creatorAddr: k.id === 'olive' ? '0x4b12...8e9A' : '0x91c4...3f2D',
    originalSeed,
    lockedPct,
    creatorPct,
    othersPct,
    remainingHype,
    volumeNeeded,
    contracts: [
      { label: `${k.symbol} Token`, addr: `0x71e4A9c8F201...${k.symbol}01` },
      { label: `${k.basketName} Basket`, addr: `0x38b2C1d9A440...${k.basketSymbol}02` },
      { label: 'Krater pot (no owner)', addr: '0x90aF0042E711...KRTR03' },
      { label: 'Locked Liquidity Pool', addr: '0x54d8B721C309...POOL04' }
    ],
    history: [
      { date: 'Dec 4, 2026', total: `${k.fillTarget.toFixed(2)} HYPE`, feed: `${(k.fillTarget / 2).toFixed(2)} HYPE`, deepen: `${(k.fillTarget / 2).toFixed(2)} HYPE`, duration: '24h 12m', tx: '0x8a3f...11c4' },
      { date: 'Dec 1, 2026', total: `${k.fillTarget.toFixed(2)} HYPE`, feed: `${(k.fillTarget / 2).toFixed(2)} HYPE`, deepen: `${(k.fillTarget / 2).toFixed(2)} HYPE`, duration: '25h 04m', tx: '0x4d21...90b2' },
      { date: 'Nov 29, 2026', total: `${k.fillTarget.toFixed(2)} HYPE`, feed: `${(k.fillTarget / 2).toFixed(2)} HYPE`, deepen: `${(k.fillTarget / 2).toFixed(2)} HYPE`, duration: '24h 08m', tx: '0x2c9e...5e71' }
      ].slice(0, k.lastEruption === 'Never' ? 0 : k.ageHours < 120 ? 1 : 3),
    feesIn: [
      { time: '12m ago', trade: '42.0 HYPE', toKrater: '+0.27 HYPE', running: `${k.fillCurrent.toFixed(2)} / ${k.fillTarget.toFixed(2)}` },
      { time: '38m ago', trade: '18.5 HYPE', toKrater: '+0.12 HYPE', running: `${Math.max(0, k.fillCurrent - 0.27).toFixed(2)} / ${k.fillTarget.toFixed(2)}` },
      { time: '1h ago', trade: '65.0 HYPE', toKrater: '+0.42 HYPE', running: `${Math.max(0, k.fillCurrent - 0.39).toFixed(2)} / ${k.fillTarget.toFixed(2)}` },
      { time: '3h ago', trade: '29.0 HYPE', toKrater: '+0.19 HYPE', running: `${Math.max(0, k.fillCurrent - 0.81).toFixed(2)} / ${k.fillTarget.toFixed(2)}` }
    ],
    holders: [
      { addr: '0x54d8...OL04', role: 'Locked pool', shares: '21.05', pct: `${lockedPct}%` },
      { addr: k.id === 'olive' ? '0x4b12...8e9A' : '0x91c4...3f2D', role: 'Creator', shares: '1.36', pct: `${creatorPct}%` },
      { addr: '0x88a1...4d2F', role: 'Holder', shares: '4.82', pct: '14%' },
      { addr: '0x19f0...7c11', role: 'Holder', shares: '3.15', pct: '9%' },
      { addr: 'Other 38 wallets', role: 'Holders', shares: '3.56', pct: `${Math.max(0, othersPct - 23)}%` }
    ]
  };
}

function renderKraterChartSection(k) {
  const range = state.kraterChartRange;
  const mode = state.kraterChartMode;
  const rows = generateKraterChartData(k, range);
  const first = rows[0];
  const last = rows[rows.length - 1];

  const activeVals = mode === 'basket' ? rows.flatMap(r => [r.pool, r.val]) : rows.map(r => r.tok);
  const minV = Math.min(...activeVals);
  const maxV = Math.max(...activeVals);
  const pad = Math.max((maxV - minV) * 0.16, 0.002);
  const yMin = Math.max(0, minV - pad);
  const yMax = maxV + pad;

  const changeStart = mode === 'basket' ? first.pool : first.tok;
  const changeEnd = mode === 'basket' ? last.pool : last.tok;
  const changePct = changeStart > 0 ? ((changeEnd - changeStart) / changeStart) * 100 : 0;
  const isUp = changePct >= 0;
  const highV = Math.max(...(mode === 'basket' ? rows.map(r => r.pool) : rows.map(r => r.tok)));
  const lowV = Math.min(...(mode === 'basket' ? rows.map(r => r.pool) : rows.map(r => r.tok)));

  // SVG geometry
  const W = 760;
  const H = 260;
  const padL = 56;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (i) => padL + (i / (rows.length - 1)) * plotW;
  const yOf = (v) => padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;

  const primaryPoints = rows.map((r, i) => `${xOf(i).toFixed(1)},${yOf(mode === 'basket' ? r.pool : r.tok).toFixed(1)}`).join(' ');
  const areaPath = `M ${xOf(0).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${rows.map((r, i) => `${xOf(i).toFixed(1)} ${yOf(mode === 'basket' ? r.pool : r.tok).toFixed(1)}`).join(' L ')} L ${xOf(rows.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
  const secondaryPoints = mode === 'basket'
    ? rows.map((r, i) => `${xOf(i).toFixed(1)},${yOf(r.val).toFixed(1)}`).join(' ')
    : '';

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map(f => {
    const v = yMin + f * (yMax - yMin);
    const y = yOf(v).toFixed(1);
    return { v, y };
  });

  const gradId = nextUid('chart-grad');
  const primaryStroke = mode === 'basket' ? '#6EF2C4' : '#E0683C';

  return `
      <section class="card-surface p-5 sm:p-6 space-y-5" aria-labelledby="krater-chart-heading">
        <!-- Top header & controls -->
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div class="space-y-1">
            <div class="flex flex-wrap items-baseline gap-3">
              <h2 id="krater-chart-heading" class="font-display text-lg sm:text-xl font-normal text-parchment">
                ${mode === 'basket' ? `${k.basketName} (${k.basketSymbol}) price chart` : `${k.name} (${k.symbol}) token chart`}
              </h2>
              <span class="kpi-figure text-2xl sm:text-3xl text-parchment">
                ${mode === 'basket' ? `${last.pool.toFixed(2)} HYPE` : `${last.tok.toFixed(4)} HYPE`}
              </span>
              <span class="tnum text-xs font-semibold px-2 py-0.5 rounded-md border ${isUp ? 'bg-mint/10 border-mint/40 text-mint' : 'bg-redMuted/10 border-redMuted/40 text-redMuted'}">
                ${isUp ? '▲ +' : '▼ '}${changePct.toFixed(1)}% (${range})
              </span>
            </div>
            <p class="text-xs text-ash">
              ${mode === 'basket'
              ? 'Hover or tap any point to compare pool price against real basket value.'
              : `Spot price of 1 ${k.symbol} in HYPE over the selected window.`}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <!-- Mode toggle -->
            <div class="inline-flex rounded-lg bg-obsidian/80 border border-ash/25 p-1" role="group" aria-label="Chart series">
              <button type="button" data-chart-mode="basket" class="px-3 h-8 rounded-lg text-xs font-medium transition-colors ${mode === 'basket' ? 'bg-terracotta text-obsidian font-semibold' : 'text-ash hover:text-parchment'}">Basket vs value</button>
              <button type="button" data-chart-mode="token" class="px-3 h-8 rounded-lg text-xs font-medium transition-colors ${mode === 'token' ? 'bg-terracotta text-obsidian font-semibold' : 'text-ash hover:text-parchment'}">${k.symbol} token</button>
            </div>

            <!-- Range tabs -->
            <div class="inline-flex rounded-lg bg-obsidian/80 border border-ash/25 p-1" role="group" aria-label="Chart timeframe">
              ${['24H', '7D', '30D'].map(r => `
                <button type="button" data-chart-range="${r}" class="px-2.5 h-8 rounded-lg text-xs font-semibold tnum transition-colors ${range === r ? 'bg-basalt text-mint border border-mint/40' : 'text-ash hover:text-parchment'}">${r}</button>
              `).join('')}
            </div>

            <!-- Table option -->
            <button type="button" id="toggle-krater-chart-table" class="px-3 h-10 rounded-lg bg-obsidian/80 border border-ash/25 hover:border-mint text-xs font-medium text-parchment">
              ${state.kraterChartAsTable ? 'View chart' : 'View table'}
            </button>
          </div>
        </div>

        <!-- Quick range summary strip -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div class="bg-obsidian/70 rounded-lg p-3 border border-ash/15">
            <span class="text-ash block">${range} High</span>
            <strong class="tnum text-sm text-parchment mt-0.5 block">${mode === 'basket' ? highV.toFixed(2) : highV.toFixed(4)} HYPE</strong>
          </div>
          <div class="bg-obsidian/70 rounded-lg p-3 border border-ash/15">
            <span class="text-ash block">${range} Low</span>
            <strong class="tnum text-sm text-parchment mt-0.5 block">${mode === 'basket' ? lowV.toFixed(2) : lowV.toFixed(4)} HYPE</strong>
          </div>
          <div class="bg-obsidian/70 rounded-lg p-3 border border-ash/15">
            <span class="text-ash block">24h Volume</span>
            <strong class="tnum text-sm text-parchment mt-0.5 block">${k.vol24hHype.toFixed(1)} HYPE</strong>
          </div>
          <div class="bg-obsidian/70 rounded-lg p-3 border border-ash/15">
            <span class="text-ash block">Locked Pool Depth</span>
            <strong class="tnum text-sm text-parchment mt-0.5 block">${k.poolDepthHype.toFixed(1)} HYPE</strong>
          </div>
        </div>

        ${state.kraterChartAsTable ? `
          <div class="overflow-x-auto bg-obsidian/60 rounded-lg border border-ash/20">
            <table class="w-full text-left border-collapse text-xs sm:text-sm tnum">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-2.5 px-4 font-medium">Time</th>
                  <th class="py-2.5 px-3 font-medium text-right">Pool price (HYPE)</th>
                  <th class="py-2.5 px-3 font-medium text-right">Real value (HYPE)</th>
                  <th class="py-2.5 px-3 font-medium text-right">Gap</th>
                  <th class="py-2.5 px-4 font-medium text-right">${k.symbol} price (HYPE)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15">
                ${rows.map(r => `
                  <tr>
                    <td class="py-2 px-4 text-ash">${r.label}</td>
                    <td class="py-2 px-3 text-right text-mint font-medium">${r.pool.toFixed(3)}</td>
                    <td class="py-2 px-3 text-right text-parchment">${r.val.toFixed(3)}</td>
                    <td class="py-2 px-3 text-right">${renderGapText(r.gap)}</td>
                    <td class="py-2 px-4 text-right text-terracotta">${r.tok.toFixed(4)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `
          <!-- Interactive SVG Chart -->
          <div class="relative bg-obsidian/70 rounded-xl border border-parchment/10 p-3 sm:p-4">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
              <div class="flex flex-wrap items-center gap-4">
                ${mode === 'basket' ? `
                  <span class="inline-flex items-center gap-1.5 text-mint"><span class="w-3 h-0.5 bg-mint inline-block"></span>Pool price</span>
                  <span class="inline-flex items-center gap-1.5 text-parchment/80"><span class="w-3 h-0.5 border-t border-dashed border-parchment inline-block"></span>Real basket value</span>
                ` : `
                  <span class="inline-flex items-center gap-1.5 text-terracotta"><span class="w-3 h-0.5 bg-terracotta inline-block"></span>${k.symbol} spot price</span>
                `}
              </div>
              <div id="krater-chart-readout" class="tnum text-xs text-parchment bg-basalt/90 px-2.5 py-1 rounded-md border border-ash/25">
                ${mode === 'basket'
                ? `${last.label}: Pool ${last.pool.toFixed(3)} · Value ${last.val.toFixed(3)} HYPE (${last.gap >= 0 ? '+' : ''}${last.gap}%)`
                : `${last.label}: ${last.tok.toFixed(4)} HYPE`
              }
              </div>
            </div>

            <div class="w-full overflow-hidden">
              <svg id="krater-price-svg" viewBox="0 0 ${W} ${H}" class="w-full h-auto max-h-[280px] select-none" role="img" aria-label="${k.name} price chart over ${range}">
                <defs>
                  <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="${primaryStroke}" stop-opacity="0.28"/>
                    <stop offset="100%" stop-color="${primaryStroke}" stop-opacity="0.0"/>
                  </linearGradient>
                </defs>

                <!-- Horizontal gridlines + Y labels -->
                ${yTicks.map(t => `
                  <line x1="${padL}" y1="${t.y}" x2="${W - padR}" y2="${t.y}" stroke="#8C9690" stroke-opacity="0.16" stroke-width="1"/>
                  <text x="${padL - 8}" y="${Number(t.y) + 4}" text-anchor="end" fill="#8C9690"  font-size="11">${mode === 'basket' ? t.v.toFixed(2) : t.v.toFixed(3)}</text>
                `).join('')}

                <!-- X axis labels -->
                ${rows.map((r, i) => (i === 0 || i === Math.floor(rows.length / 2) || i === rows.length - 1 || i % 3 === 0) ? `
                  <text x="${xOf(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#8C9690"  font-size="11">${r.label}</text>
                ` : '').join('')}

                <!-- Area fill -->
                <path d="${areaPath}" fill="url(#${gradId})"/>

                <!-- Secondary dashed line (Real basket value) -->
                ${mode === 'basket' ? `
                  <polyline points="${secondaryPoints}" fill="none" stroke="#F3ECE0" stroke-opacity="0.72" stroke-width="1.8" stroke-dasharray="5 4"/>
                ` : ''}

                <!-- Primary line -->
                <polyline points="${primaryPoints}" fill="none" stroke="${primaryStroke}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>

                <!-- Interactive hover points -->
                ${rows.map((r, i) => {
                const cx = xOf(i).toFixed(1);
                const cy = yOf(mode === 'basket' ? r.pool : r.tok).toFixed(1);
                const readout = mode === 'basket'
                  ? `${r.label}: Pool ${r.pool.toFixed(3)} · Value ${r.val.toFixed(3)} HYPE (${r.gap >= 0 ? '+' : ''}${r.gap}%)`
                  : `${r.label}: ${r.tok.toFixed(4)} HYPE`;
                return `
                    <g class="chart-hit-group cursor-pointer" data-chart-readout="${readout.replace(/"/g, '&quot;')}">
                      <line x1="${cx}" y1="${padT}" x2="${cx}" y2="${padT + plotH}" stroke="#6EF2C4" stroke-opacity="0" stroke-width="1" class="chart-hover-line"/>
                      <circle cx="${cx}" cy="${cy}" r="4.5" fill="${primaryStroke}" stroke="#0C0F0E" stroke-width="2" opacity="${i === rows.length - 1 ? '1' : '0.35'}" class="chart-hover-dot"/>
                      <rect x="${(Number(cx) - 18).toFixed(1)}" y="${padT}" width="36" height="${plotH}" fill="transparent"/>
                    </g>
                  `;
              }).join('')}
              </svg>
            </div>
          </div>
        `}
      </section>
    `;
}

function getKraterTradeFeed(k) {
  const feeRateToKrater = (k.feePct / 100) * 0.8 * 0.4;
  const basePrice = Math.max(0.012, Number((k.valuePerShare * 0.032).toFixed(4)));
  const defaults = [
    { side: 'buy', size: 18.4, price: (basePrice * 1.012).toFixed(4), wallet: '0x88a1...4d2F', time: '1m ago', target: k.symbol },
    { side: 'sell', size: 9.2, price: (basePrice * 1.004).toFixed(4), wallet: '0x3f9c...7b10', time: '4m ago', target: k.symbol },
    { side: 'buy', size: 32.0, price: (basePrice * 1.009).toFixed(4), wallet: '0x19f0...7c11', time: '9m ago', target: k.symbol },
    { side: 'buy', size: 12.5, price: (basePrice * 0.996).toFixed(4), wallet: '0x62d4...1a8E', time: '16m ago', target: k.basketSymbol },
    { side: 'sell', size: 24.8, price: (basePrice * 0.991).toFixed(4), wallet: '0xa4b0...9c32', time: '22m ago', target: k.symbol },
    { side: 'buy', size: 41.0, price: (basePrice * 1.002).toFixed(4), wallet: '0x5c17...e804', time: '31m ago', target: k.symbol },
    { side: 'sell', size: 6.4, price: (basePrice * 0.988).toFixed(4), wallet: '0x2d08...6f5A', time: '44m ago', target: k.basketSymbol },
    { side: 'buy', size: 15.0, price: (basePrice * 0.994).toFixed(4), wallet: '0x7e41...0b29', time: '58m ago', target: k.symbol }
  ].map(t => ({
    ...t,
    toKrater: t.target === k.symbol ? Number((t.size * feeRateToKrater).toFixed(3)) : 0
  }));
  const extra = state.simulatedTrades[k.id] || [];
  return [...extra, ...defaults];
}

function renderTradeFeedPanel(k) {
  const allTrades = getKraterTradeFeed(k);
  const trades = allTrades.filter(t => state.kraterTradeFilter === 'all' || t.side === state.kraterTradeFilter);
  return `
      <aside class="card-surface p-5 flex flex-col justify-between gap-4 h-full" aria-labelledby="krater-feed-heading">
        <div class="space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 id="krater-feed-heading" class="font-display text-base font-normal text-parchment">Sample trade feed</h2>
              <p class="text-[11px] text-ash">Montra trades · fee inflow to krater</p>
            </div>
            <span class="inline-flex items-center gap-1.5 text-[11px] text-mint">
              <span class="w-1.5 h-1.5 rounded-full bg-mint" aria-hidden="true"></span>
              Sample
            </span>
          </div>

          <!-- Filter pills -->
          <div class="inline-flex rounded-lg bg-obsidian/80 border border-ash/25 p-1 w-full" role="group" aria-label="Filter trade feed">
            ${[
            { id: 'all', label: 'All' },
            { id: 'buy', label: 'Buys' },
            { id: 'sell', label: 'Sells' }
          ].map(f => `
              <button type="button" data-trade-filter="${f.id}" class="flex-1 h-8 rounded-lg text-xs font-medium transition-colors ${state.kraterTradeFilter === f.id ? 'bg-basalt text-parchment border border-ash/30 font-semibold' : 'text-ash hover:text-parchment'}">${f.label}</button>
            `).join('')}
          </div>

          <!-- Feed list -->
          <div class="overflow-y-auto max-h-[300px] divide-y divide-ash/15 pr-1">
            ${trades.map(t => {
            const isBuy = t.side === 'buy';
            return `
                <div class="py-2.5 flex items-center justify-between gap-2 text-xs tnum">
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <span class="font-semibold ${isBuy ? 'text-mint' : 'text-redMuted'}">${isBuy ? '▲ Buy' : '▼ Sell'}</span>
                      <span class="text-parchment font-medium">${t.size.toFixed(1)} HYPE</span>
                      <span class="text-[10px] px-1.5 py-0.5 rounded bg-obsidian border border-ash/20 text-ash">${t.target}</span>
                    </div>
                    <div class="text-[11px] text-ash mt-0.5 flex items-center gap-2">
                      <span>${t.wallet}</span>
                      <span aria-hidden="true">·</span>
                      <span>${t.time}</span>
                    </div>
                  </div>
                  <div class="text-right shrink-0">
                    <div class="text-parchment">${t.price}</div>
                    <div class="text-[11px] ${t.toKrater > 0 ? 'text-terracotta font-medium' : 'text-ash'}">
                      ${t.toKrater > 0 ? `+${t.toKrater.toFixed(3)} to krater` : 'Basket trade'}
                    </div>
                  </div>
                </div>
              `;
          }).join('')}
          </div>
        </div>

        <!-- Interactive simulate trade button so user can see the krater fill tick up live -->
        <div class="pt-3 border-t border-ash/15 space-y-2">
          <button type="button" id="simulate-trade-btn" class="w-full h-11 rounded-lg bg-obsidian border border-ash/35 hover:border-mint text-parchment hover:text-mint text-xs font-semibold transition-colors">
            Simulate 25 HYPE buy (fills krater)
          </button>
          <p class="text-[11px] text-ash text-center">Sample feed preview · adds the krater’s fee share to the vessel below</p>
        </div>
      </aside>
    `;
}

function renderKraterPageView() {
  const k = KRATERS.find(item => item.id === state.activeKraterId) || KRATERS[0];
  const d = getKraterDetails(k);

  // Allow previewing the second state (Erupting) or Waiting right on the Krater page
  const effectiveState = state.kraterPreviewState === 'live' ? k.state : state.kraterPreviewState;
  const effectiveFillPct = effectiveState === 'erupting' || effectiveState === 'full' || effectiveState === 'waiting'
    ? 100
    : Math.round((k.fillCurrent / k.fillTarget) * 100);
  const effectiveEruptHour = effectiveState === 'erupting' ? (k.eruptHour || 14) : 0;

  const paidSoFar = (effectiveEruptHour / 24) * k.fillTarget;
  const leftToPay = Math.max(0, k.fillTarget - paidSoFar);
  const feedPaid = paidSoFar / 2;
  const deepenPaid = paidSoFar / 2;
  const eruptPct = Math.round((effectiveEruptHour / 24) * 100);

  const shareBreakdownRows = k.weights.map(w => {
    const hypeVal = (k.valuePerShare * w.pct) / 100;
    const unitPrice = w.sym === 'HYPE' ? 1 : w.sym === k.symbol ? 0.042 : w.sym === 'EQTSLA' ? 5.8 : w.sym === 'wQQQx' ? 8.4 : 4.2;
    const units = hypeVal / unitPrice;
    return { ...w, hypeVal, units };
  });

  return `
      <div class="space-y-8">
        <!-- Breadcrumb + State Preview Switcher -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-3 text-xs text-ash">
            <button type="button" id="krater-back-btn" class="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-basalt border border-ash/25 hover:border-mint text-parchment hover:text-mint font-medium transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span>Back to ${{ home: 'Home', 'launch-home': 'the launch page' }[state.kraterPrevRoute] || 'Explore'}</span>
            </button>
            <span class="hidden sm:inline text-parchment font-medium">${k.name} (${k.symbol})</span>
          </div>
          ${SHOW_DEV_TOOLS ? `
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-xs text-ash">Preview vessel state:</span>
            <div class="inline-flex rounded-lg bg-basalt border border-ash/25 p-1" role="group" aria-label="Preview krater state">
              ${[
              { id: 'live', label: `Default (${k.state === 'full' ? 'Full' : k.state})` },
              { id: 'erupting', label: 'Erupting' },
              { id: 'waiting', label: 'Waiting' }
            ].map(opt => `
                <button type="button" data-krater-preview="${opt.id}" class="px-3 h-8 rounded-lg text-xs font-medium capitalize transition-colors ${state.kraterPreviewState === opt.id ? 'bg-terracotta text-obsidian font-semibold' : 'text-ash hover:text-parchment'}">
                  ${opt.label}
                </button>
              `).join('')}
            </div>
          </div>
          ` : ''}
        </div>

        <!-- Top Header -->
        <section class="card-surface p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div class="flex items-start gap-4 min-w-0 max-w-2xl">
            <div class="w-14 h-14 rounded-xl bg-obsidian border border-ash/30 flex items-center justify-center shrink-0">
              <span class="font-display font-normal text-lg text-terracotta">${k.symbol.slice(0, 2)}</span>
            </div>
            <div class="min-w-0 space-y-2">
              <div class="flex flex-wrap items-center gap-2">
                <h1 class="font-display text-2xl sm:text-3xl font-normal text-parchment break-words">${k.name}</h1>
                <span class="px-2.5 py-0.5 rounded-md bg-obsidian border border-ash/25 text-xs font-semibold text-ash">${k.symbol}</span>
                <span class="px-2.5 py-0.5 rounded-md bg-obsidian border border-ash/25 text-xs text-parchment">Basket: ${k.basketName} (${k.basketSymbol})</span>
              </div>
              <p class="text-sm text-parchment/85 leading-relaxed">${d.description}</p>
              <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ash pt-1">
                <span>Age: <strong class="text-parchment font-medium tnum">${k.ageLabel}</strong></span>
                <span class="inline-flex items-center gap-1.5">
                  Creator: <span class="tnum text-parchment">${d.creatorAddr}</span>
                  <button type="button" data-copy="${d.creatorAddr}" data-copy-label="Creator address copied." class="text-mint hover:underline">Copy</button>
                </span>
                <button type="button" data-external="Token website" class="text-mint hover:underline">Website</button>
                <button type="button" data-external="Token X profile" class="text-mint hover:underline">X</button>
                <button type="button" data-external="Elysium explorer" class="text-mint hover:underline">Explorer</button>
              </div>
            </div>
          </div>

          <!-- Main Actions -->
          <div class="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0 lg:w-64">
            <button type="button" data-external="Montra token market" class="w-full h-11 px-4 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors">
              Trade token on Montra
            </button>
            <button type="button" data-external="Montra basket market" class="w-full h-11 px-4 rounded-lg bg-obsidian border border-ash/35 hover:border-mint text-parchment hover:text-mint font-medium text-sm transition-colors">
              Trade basket shares
            </button>
          </div>
        </section>

        <!-- Full-Screen Chart + Live Trade Feed Terminal Row -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div class="lg:col-span-8">
            ${renderKraterChartSection(k)}
          </div>
          <div class="lg:col-span-4">
            ${renderTradeFeedPanel(k)}
          </div>
        </div>

        <!-- Core Vessel + Eruption / Fill Panel -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <!-- Large Vessel Card -->
          <div class="lg:col-span-5 card-surface p-6 flex flex-col items-center justify-between gap-4">
            <div class="w-full flex items-center justify-between">
              <h2 class="font-display text-lg font-normal">The Krater</h2>
              ${renderStateBadge(effectiveState, effectiveEruptHour, k.waitReason || 'Waiting for 4 of 6 price readings')}
            </div>
            <div class="w-full max-w-[320px] sm:max-w-[380px] [&>svg]:w-full [&>svg]:h-auto">
              ${renderVesselSVG({ fillPct: effectiveFillPct, state: effectiveState, size: 420, eruptHour: effectiveEruptHour })}
            </div>
            <div class="w-full bg-obsidian rounded-lg p-4 border border-ash/20 space-y-1">
              <div class="tnum text-xl font-display font-normal text-parchment">
                ${effectiveState === 'erupting'
                ? `${paidSoFar.toFixed(2)} of ${k.fillTarget.toFixed(0)} HYPE paid`
                : `${((effectiveFillPct / 100) * k.fillTarget).toFixed(1)} of ${k.fillTarget.toFixed(0)} HYPE`
              }
              </div>
              <div class="text-xs text-ash leading-relaxed">
                ${effectiveState === 'filling'
                ? `Needs about <strong class="tnum text-parchment">${d.volumeNeeded.toFixed(0)} HYPE</strong> more in ${k.symbol} trading volume to reach ${k.fillTarget.toFixed(0)} HYPE. Fill time depends only on trading.`
                : effectiveState === 'full'
                  ? 'Full to the rim. The next qualifying transaction starts the 24-hour payout.'
                  : effectiveState === 'erupting'
                    ? `Hour ${effectiveEruptHour} of 24. Paying out slowly so trades do not move the pool sharply.`
                    : 'Payouts are paused until price readings catch up. The HYPE stays in the krater while it waits.'
              }
              </div>
            </div>
          </div>

          <!-- Right Column: Eruption Status Panel + Locked Liquidity + Fee Split -->
          <div class="lg:col-span-7 flex flex-col gap-5">
            <!-- Eruption / Waiting Status Panel -->
            <div class="card-surface p-6 space-y-4">
              <div class="flex items-center justify-between gap-3">
                <h2 class="font-display text-lg font-normal">
                  ${effectiveState === 'erupting' ? 'Eruption in progress' : effectiveState === 'waiting' ? 'Why payouts are waiting' : 'Next eruption plan'}
                </h2>
                <span class="tnum text-xs text-ash">${effectiveState === 'erupting' ? `${eruptPct}% complete` : 'Pays over 24h+'}</span>
              </div>

              ${effectiveState === 'waiting' ? `
                <div class="bg-amberMuted/10 border border-amberMuted/45 rounded-lg p-4 space-y-2">
                  <div class="text-sm font-semibold text-amberMuted">Waiting for 4 of 6 price readings</div>
                  <p class="text-sm text-parchment/90 leading-relaxed">
                    Only 3 of the last 6 ten-minute periods have a price reading. The contract waits until at least 4 do. This lowers the chance of buying at a bad price. It does not remove it.
                  </p>
                  <button type="button" data-nav="status" class="text-xs font-medium text-mint hover:underline pt-1">Check Network status</button>
                </div>
              ` : `
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                    <div class="text-xs text-ash">Paid so far</div>
                    <div class="tnum font-display text-lg font-normal text-mint mt-1">${effectiveState === 'erupting' ? paidSoFar.toFixed(2) : '0.00'} HYPE</div>
                  </div>
                  <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                    <div class="text-xs text-ash">Left to pay</div>
                    <div class="tnum font-display text-lg font-normal text-parchment mt-1">${effectiveState === 'erupting' ? leftToPay.toFixed(2) : k.fillTarget.toFixed(2)} HYPE</div>
                  </div>
                  <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                    <div class="text-xs text-ash">Next payout room</div>
                    <div class="tnum font-display text-lg font-normal text-parchment mt-1">${effectiveState === 'erupting' ? `${(k.fillTarget / 24).toFixed(2)} HYPE` : 'Waiting for rim'}</div>
                    <div class="text-[11px] text-ash mt-0.5">${effectiveState === 'erupting' ? 'Opens in 18 min' : `Triggers at ${k.fillTarget.toFixed(1)} HYPE`}</div>
                  </div>
                </div>

                <!-- Feed & Deepen Progress Bars -->
                <div class="space-y-3 pt-1">
                  <div>
                    <div class="flex justify-between text-xs mb-1">
                      <span class="text-mint font-medium">Feed (50%) — buys more tokens into ${k.basketName}</span>
                      <span class="tnum text-parchment">${effectiveState === 'erupting' ? `${feedPaid.toFixed(2)} / ${(k.fillTarget / 2).toFixed(2)} HYPE` : `0.00 / ${(k.fillTarget / 2).toFixed(2)} HYPE`}</span>
                    </div>
                    <div class="h-2.5 rounded-sm bg-obsidian border border-ash/20 overflow-hidden">
                      <div class="h-full bg-mint" style="width:${effectiveState === 'erupting' ? eruptPct : 0}%;"></div>
                    </div>
                  </div>
                  <div>
                    <div class="flex justify-between text-xs mb-1">
                      <span class="text-terracotta font-medium">Deepen (50%) — adds locked liquidity to pool</span>
                      <span class="tnum text-parchment">${effectiveState === 'erupting' ? `${deepenPaid.toFixed(2)} / ${(k.fillTarget / 2).toFixed(2)} HYPE` : `0.00 / ${(k.fillTarget / 2).toFixed(2)} HYPE`}</span>
                    </div>
                    <div class="h-2.5 rounded-sm bg-obsidian border border-ash/20 overflow-hidden">
                      <div class="h-full bg-terracotta" style="width:${effectiveState === 'erupting' ? eruptPct : 0}%;"></div>
                    </div>
                  </div>
                </div>
              `}
            </div>

            <!-- Locked Liquidity + Fee Split side-by-side -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-5 flex-1">
              <!-- Locked liquidity card: current value NOW as main number, original seed small secondary -->
              <div class="card-surface p-5 flex flex-col justify-between gap-3">
                <div>
                  <div class="text-xs text-ash uppercase tracking-wider">Locked liquidity</div>
                  <div class="kpi-figure text-3xl sm:text-4xl text-parchment mt-1">${k.poolDepthHype.toFixed(2)} HYPE</div>
                  <div class="text-xs text-ash mt-1">Current pool value held by the contract</div>
                </div>
                <div class="pt-3 border-t border-ash/15 text-xs text-ash space-y-1">
                  <div class="tnum">Original launch seed: ${d.originalSeed.toFixed(2)} HYPE (${(d.originalSeed / 2).toFixed(2)} to pool)</div>
                  <div>Contract cannot withdraw this liquidity.</div>
                </div>
              </div>

              <!-- Fee split bar -->
              <div class="card-surface p-5 flex flex-col justify-between gap-3">
                <div>
                  <div class="flex items-baseline justify-between gap-2">
                    <div class="text-xs text-ash uppercase tracking-wider">Fee split</div>
                    <span class="tnum text-xs text-parchment font-medium">${k.feePct}% trade fee</span>
                  </div>
                  <p class="text-xs text-ash mt-1">After Montra takes 20% of the fee, the rest splits:</p>
                </div>
                <div class="space-y-2">
                  <div class="w-full h-3 rounded-sm bg-obsidian flex overflow-hidden gap-px border border-ash/20" role="img" aria-label="60% holders, 20% feed, 20% deepen">
                    <div class="bg-mint h-full" style="width:60%;" title="60% Holders"></div>
                    <div class="bg-parchment h-full" style="width:20%;" title="20% Feed"></div>
                    <div class="bg-terracotta h-full" style="width:20%;" title="20% Deepen"></div>
                  </div>
                  <div class="flex justify-between text-xs tnum">
                    <span class="text-mint font-medium">60% holders</span>
                    <span class="text-parchment font-medium">20% feed</span>
                    <span class="text-terracotta font-medium">20% deepen</span>
                  </div>
                </div>
                <div class="text-[11px] text-ash">Creator fee: 0% · Krater fee: 0%</div>
              </div>
            </div>
          </div>
        </section>

        <!-- Basket Contents + Who Holds Shares -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <!-- Basket: What one share holds + Value vs Pool Price -->
          <div class="lg:col-span-7 card-surface p-6 space-y-5">
            <div class="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <div>
                <h2 class="font-display text-lg font-normal">What one ${k.basketSymbol} share holds</h2>
                <p class="text-xs text-ash mt-0.5">Compare real basket value against the pool price before buying.</p>
              </div>
            </div>

            <!-- Pool price vs real value -->
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                <div class="text-xs text-ash">Real value / share</div>
                <div class="tnum font-display text-lg font-normal text-parchment mt-1">${k.valuePerShare.toFixed(2)} HYPE</div>
              </div>
              <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                <div class="text-xs text-ash">Pool price</div>
                <div class="tnum font-display text-lg font-normal text-parchment mt-1">${k.poolPrice.toFixed(2)} HYPE</div>
              </div>
              <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                <div class="text-xs text-ash">Price gap</div>
                <div class="mt-1.5">${renderGapText(k.gapPct)}</div>
                <div class="text-[11px] text-ash mt-0.5">${k.gapPct >= 0 ? 'Pool trades above basket value' : 'Pool trades below basket value'}</div>
              </div>
            </div>

            ${renderWeightBar(k.weights, false)}

            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse text-sm">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-2 pr-3 font-medium">Asset</th>
                    <th class="py-2 px-3 font-medium text-right">Target weight</th>
                    <th class="py-2 px-3 font-medium text-right">Amount / share</th>
                    <th class="py-2 pl-3 font-medium text-right">Value (HYPE)</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 tnum">
                  ${shareBreakdownRows.map(r => `
                    <tr>
                      <td class="py-2.5 pr-3 font-medium text-parchment">
                        <span class="inline-flex items-center gap-2">
                          <span class="w-2.5 h-2.5 rounded-xs shrink-0" style="background-color:${r.color};"></span>
                          ${r.sym}
                        </span>
                      </td>
                      <td class="py-2.5 px-3 text-right">${r.pct}%</td>
                      <td class="py-2.5 px-3 text-right text-ash">${r.units.toFixed(3)} ${r.sym}</td>
                      <td class="py-2.5 pl-3 text-right font-medium">${r.hypeVal.toFixed(3)} HYPE</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Who holds shares + Token-specific Risks -->
          <div class="lg:col-span-5 flex flex-col gap-5">
            <div class="card-surface p-6 space-y-4">
              <h2 class="font-display text-lg font-normal">Who holds ${k.basketSymbol} shares</h2>
              <div class="w-full h-3.5 rounded-sm bg-obsidian flex overflow-hidden gap-px border border-ash/20" role="img" aria-label="Locked pool ${d.lockedPct}%, Creator ${d.creatorPct}%, Others ${d.othersPct}%">
                <div class="bg-terracotta h-full" style="width:${d.lockedPct}%;" title="Locked pool ${d.lockedPct}%"></div>
                <div class="bg-amberMuted h-full" style="width:${d.creatorPct}%;" title="Creator ${d.creatorPct}%"></div>
                <div class="bg-mint h-full" style="width:${d.othersPct}%;" title="Others ${d.othersPct}%"></div>
              </div>
              <div class="grid grid-cols-3 gap-2 text-xs tnum">
                <div>
                  <div class="text-terracotta font-semibold">${d.lockedPct}%</div>
                  <div class="text-ash">Locked pool</div>
                </div>
                <div>
                  <div class="text-amberMuted font-semibold">${d.creatorPct}%</div>
                  <div class="text-ash">Creator</div>
                </div>
                <div>
                  <div class="text-mint font-semibold">${d.othersPct}%</div>
                  <div class="text-ash">Others</div>
                </div>
              </div>
            </div>

            <!-- Token-specific risks panel -->
            <div class="card-surface p-6 border-amberMuted/45 space-y-3 flex-1">
              <div class="inline-flex items-center gap-2 text-xs font-semibold text-amberMuted uppercase tracking-wider">
                <svg class="w-4 h-4" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M10 2.5L18 16.5H2L10 2.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
                  <path d="M10 7.5V11.5M10 14.2H10.01" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                </svg>
                Risks for ${k.symbol} &amp; ${k.basketSymbol}
              </div>
              <ul class="space-y-2.5 text-sm text-parchment/90 list-disc pl-5">
                ${d.hasStocks ? `<li><strong class="text-parchment">Stock tokens are not the stocks.</strong> Their issuers can freeze or change them, which can hold up eruptions for weeks. If no token in the basket can be bought, the krater’s money is stuck for good.</li>` : ''}
                <li>If trading volume in ${k.symbol} stops, the krater stays at its current fill and never erupts.</li>
                <li>Buying basket shares when the pool trades above real value means paying a premium over the tokens inside.</li>
                <li>Krater contracts are not audited yet and have no owner who can reverse transactions.</li>
              </ul>
            </div>
          </div>
        </section>

        <!-- Bottom Tabs: Eruption history, Fees in, Holders, Contracts -->
        <section class="card-surface overflow-hidden">
          <div class="flex flex-wrap border-b border-ash/20 px-4 pt-3 gap-1" role="tablist" aria-label="Krater details">
            ${[
            { id: 'history', label: 'Eruption history' },
            { id: 'fees', label: 'Fees in' },
            { id: 'holders', label: 'Holders' },
            { id: 'contracts', label: 'Contracts' }
          ].map(t => `
              <button type="button" role="tab" aria-selected="${state.kraterTab === t.id}" data-krater-tab="${t.id}" class="px-4 h-11 text-sm font-medium border-b-2 transition-colors ${state.kraterTab === t.id ? 'border-terracotta text-parchment font-semibold' : 'border-transparent text-ash hover:text-parchment'}">
                ${t.label}
              </button>
            `).join('')}
          </div>

          <div class="p-4 sm:p-6 overflow-x-auto">
            ${state.kraterTab === 'history' ? `
              <table class="w-full text-left border-collapse text-sm min-w-[600px]">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-2.5 pr-4 font-medium">Date</th>
                    <th class="py-2.5 px-3 font-medium text-right">Total paid</th>
                    <th class="py-2.5 px-3 font-medium text-right">Feed (50%)</th>
                    <th class="py-2.5 px-3 font-medium text-right">Deepen (50%)</th>
                    <th class="py-2.5 px-3 font-medium">Duration</th>
                    <th class="py-2.5 pl-3 font-medium text-right">Transaction</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 tnum">
                  ${d.history.map(h => `
                    <tr>
                      <td class="py-3 pr-4 text-parchment">${h.date}</td>
                      <td class="py-3 px-3 text-right font-semibold">${h.total}</td>
                      <td class="py-3 px-3 text-right text-mint">${h.feed}</td>
                      <td class="py-3 px-3 text-right text-terracotta">${h.deepen}</td>
                      <td class="py-3 px-3 text-ash">${h.duration}</td>
                      <td class="py-3 pl-3 text-right">
                        <button type="button" data-copy="${h.tx}" data-copy-label="Transaction hash copied." class="text-mint hover:underline text-xs">${h.tx}</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : state.kraterTab === 'fees' ? `
              <table class="w-full text-left border-collapse text-sm min-w-[520px]">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-2.5 pr-4 font-medium">Time</th>
                    <th class="py-2.5 px-3 font-medium text-right">Trade size</th>
                    <th class="py-2.5 px-3 font-medium text-right">Added to krater</th>
                    <th class="py-2.5 pl-3 font-medium text-right">Vessel level</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 tnum">
                  ${d.feesIn.map(f => `
                    <tr>
                      <td class="py-3 pr-4 text-ash">${f.time}</td>
                      <td class="py-3 px-3 text-right text-parchment">${f.trade}</td>
                      <td class="py-3 px-3 text-right text-mint font-semibold">${f.toKrater}</td>
                      <td class="py-3 pl-3 text-right text-parchment">${f.running} HYPE</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : state.kraterTab === 'holders' ? `
              <table class="w-full text-left border-collapse text-sm min-w-[500px]">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-2.5 pr-4 font-medium">Wallet</th>
                    <th class="py-2.5 px-3 font-medium">Role</th>
                    <th class="py-2.5 px-3 font-medium text-right">Shares (${k.basketSymbol})</th>
                    <th class="py-2.5 pl-3 font-medium text-right">Share of supply</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 tnum">
                  ${d.holders.map(h => `
                    <tr>
                      <td class="py-3 pr-4 text-parchment">${h.addr}</td>
                      <td class="py-3 px-3"><span class="px-2 py-0.5 rounded text-xs border border-ash/25 bg-obsidian text-ash">${h.role}</span></td>
                      <td class="py-3 px-3 text-right text-parchment">${h.shares}</td>
                      <td class="py-3 pl-3 text-right font-semibold text-parchment">${h.pct}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : `
              <div class="divide-y divide-ash/15">
                ${d.contracts.map(c => `
                  <div class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div class="text-sm font-medium text-parchment">${c.label}</div>
                      <div class="tnum text-xs text-ash">${c.addr}</div>
                    </div>
                    <div class="flex items-center gap-2">
                      <button type="button" data-copy="${c.addr}" data-copy-label="${c.label} address copied." class="px-3 h-9 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium text-parchment">Copy address</button>
                      <button type="button" data-external="Explorer (${c.label})" class="px-3 h-9 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium text-mint">Explorer</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </section>
      </div>
    `;
}

export const renderKraterPage = () =>
  sampleZone('This krater does not exist. Every figure, address and event on this page is made up.', renderKraterPageView());

export function bindKrater({ mainEl, renderApp, navigate }) {
  const kraterBackBtn = document.getElementById('krater-back-btn');
  if (kraterBackBtn) {
    kraterBackBtn.addEventListener('click', () => {
      navigate(state.kraterPrevRoute || 'explore');
    });
  }

  // Interactive Krater price chart controls & hover readout
  mainEl.querySelectorAll('[data-chart-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.kraterChartMode = btn.dataset.chartMode;
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-chart-range]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.kraterChartRange = btn.dataset.chartRange;
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-trade-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.kraterTradeFilter = btn.dataset.tradeFilter;
      renderApp();
    });
  });
  const simTradeBtn = document.getElementById('simulate-trade-btn');
  if (simTradeBtn) {
    simTradeBtn.addEventListener('click', () => {
      const k = KRATERS.find(item => item.id === state.activeKraterId) || KRATERS[0];
      const feeToKrater = Number((25 * (k.feePct / 100) * 0.8 * 0.4).toFixed(3));
      const basePrice = Math.max(0.012, Number((k.valuePerShare * 0.032).toFixed(4)));
      if (!state.simulatedTrades[k.id]) state.simulatedTrades[k.id] = [];
      state.simulatedTrades[k.id].unshift({
        side: 'buy',
        size: 25.0,
        price: (basePrice * 1.015).toFixed(4),
        wallet: state.walletConnected ? state.walletAddress : '0x7a3F...91eC',
        time: 'Just now',
        target: k.symbol,
        toKrater: feeToKrater
      });
      k.vol24hHype = Number((k.vol24hHype + 25).toFixed(1));
      k.fillCurrent = Math.min(k.fillTarget, Number((k.fillCurrent + feeToKrater).toFixed(3)));
      if (k.fillCurrent >= k.fillTarget && k.state === 'filling') {
        k.state = 'full';
      }
      showToast(`Simulated 25 HYPE buy: +${feeToKrater.toFixed(3)} HYPE poured into the krater.`);
      renderApp();
    });
  }
  const toggleChartTableBtn = document.getElementById('toggle-krater-chart-table');
  if (toggleChartTableBtn) {
    toggleChartTableBtn.addEventListener('click', () => {
      state.kraterChartAsTable = !state.kraterChartAsTable;
      renderApp();
    });
  }
  const chartReadoutEl = document.getElementById('krater-chart-readout');
  if (chartReadoutEl) {
    mainEl.querySelectorAll('.chart-hit-group').forEach(g => {
      const showPoint = () => {
        chartReadoutEl.textContent = g.dataset.chartReadout;
        const line = g.querySelector('.chart-hover-line');
        const dot = g.querySelector('.chart-hover-dot');
        if (line) line.setAttribute('stroke-opacity', '0.5');
        if (dot) dot.setAttribute('opacity', '1');
      };
      const hidePoint = () => {
        const line = g.querySelector('.chart-hover-line');
        const dot = g.querySelector('.chart-hover-dot');
        if (line) line.setAttribute('stroke-opacity', '0');
        if (dot) dot.setAttribute('opacity', '0.35');
      };
      g.addEventListener('mouseenter', showPoint);
      g.addEventListener('mouseleave', hidePoint);
      g.addEventListener('click', showPoint);
    });
  }
  // Round 2: Krater page controls
  mainEl.querySelectorAll('[data-krater-preview]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.kraterPreviewState = btn.dataset.kraterPreview;
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-krater-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.kraterTab = btn.dataset.kraterTab;
      renderApp();
    });
  });
}
