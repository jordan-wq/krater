// The launch page: address /launch-home. It was Home until 2026-12-07 and is kept for when launches open.
import { sampleTag, sampleZone } from '../../live/html';
import { KRATERS } from '../sample-data';
import { renderKraterCard } from '../shared/cards';
import { renderLaunchesTableSection } from '../shared/kraters-table';
import { generateKraterChartData } from '../shared/price-series';
import { state } from '../shared/state';
import { nextUid, renderVesselSVG } from '../shared/vessel';

function renderTrendingArtwork(k, rank) {
  // Distinct square 1:1 editorial monogram / geometric pottery art tile per token
  const styles = [
    { bg: 'linear-gradient(145deg, #3A4035 0%, #1B2019 100%)', fg: '#F3ECE0', mono: ['O', 'c'] },
    { bg: 'linear-gradient(145deg, #101413 0%, #1F2926 100%)', fg: '#F3ECE0', mono: ['M', 'p'] },
    { bg: 'linear-gradient(145deg, #4B3D42 0%, #241F24 100%)', fg: '#F3ECE0', mono: ['A', 'g'] },
    { bg: 'linear-gradient(145deg, #163631 0%, #0C1C1A 100%)', fg: '#6EF2C4', mono: ['A', 'm'] },
    { bg: 'linear-gradient(145deg, #4A281B 0%, #1D120E 100%)', fg: '#E0683C', mono: ['F', 'r'] },
    { bg: 'linear-gradient(145deg, #27323A 0%, #13181D 100%)', fg: '#F3ECE0', mono: ['S', 'd'] },
    { bg: 'linear-gradient(145deg, #3C3222 0%, #1A1711 100%)', fg: '#E2A84B', mono: ['K', 'd'] },
    { bg: 'linear-gradient(145deg, #262E2B 0%, #101413 100%)', fg: '#6EF2C4', mono: ['P', 'b'] }
  ];
  const own = ['olive', 'marble', 'agora', 'amphora', 'frog', 'dial', 'kiln', 'pebble'].indexOf(k.id);
  const st = styles[own >= 0 ? own : (rank - 1) % styles.length];
  const mono = own >= 0 ? st.mono : [k.symbol.slice(0, 1), k.symbol.slice(1, 2).toLowerCase()];
  const fillPct = Math.round((k.fillCurrent / k.fillTarget) * 100);
  const badgeText = k.state === 'erupting' ? `${k.eruptHour}/24h` : `${k.fillCurrent.toFixed(1)}/${k.fillTarget.toFixed(0)}`;

  return `
      <div class="relative w-full aspect-square rounded-xl overflow-hidden border border-parchment/15 flex items-center justify-center" style="background:${st.bg};">
        <div class="absolute inset-0 bg-gradient-to-tr from-black/25 via-transparent to-white/10 pointer-events-none"></div>
        <div class="font-display text-6xl tracking-tight select-none leading-none" style="color:${st.fg};">
          <span class="font-medium">${mono[0]}</span><em class="italic font-normal">${mono[1]}</em>
        </div>
        <div class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-obsidian/75 backdrop-blur-md border border-parchment/15 text-[10px] tnum font-medium ${k.state === 'erupting' ? 'text-terracotta' : k.state === 'full' ? 'text-mint' : 'text-parchment/90'}">
          ${badgeText}
        </div>
        <div class="absolute bottom-0 inset-x-0 h-1 bg-obsidian/60">
          <div class="h-full ${k.state === 'waiting' ? 'bg-amberMuted' : 'bg-mint'}" style="width:${fillPct}%;"></div>
        </div>
      </div>
    `;
}

function renderMiniSparkline(k) {
  const rows = generateKraterChartData(k, '24H');
  const vals = rows.map(r => r.pool);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const W = 200;
  const H = 32;
  const pts = vals.map((v, i) => {
    const x = ((i / (vals.length - 1)) * W).toFixed(1);
    const y = (H - 4 - ((v - minV) / (maxV - minV || 1)) * (H - 8)).toFixed(1);
    return `${x},${y}`;
  });
  const isPos = k.gapPct >= 0;
  const stroke = isPos ? '#6EF2C4' : '#DF6C62';
  const gid = nextUid('sp');
  const area = `M 0 ${H} L ${pts.join(' L ')} L ${W} ${H} Z`;
  return `
      <svg viewBox="0 0 ${W} ${H}" class="w-full h-8 overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${stroke}" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="${stroke}" stop-opacity="0.0"/>
          </linearGradient>
        </defs>
        <path d="${area}" fill="url(#${gid})"/>
        <polyline points="${pts.join(' ')}" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `;
}

function renderTrendingBand() {
  const ranked = [...KRATERS].sort((a, b) => b.vol24hHype - a.vol24hHype).slice(0, 7);
  const renderCard = (k, idx, isClone) => {
    const rank = idx + 1;
    const isPos = k.gapPct >= 0;
    const sign = isPos ? '+' : '';
    return `
        <button type="button" data-open-krater="${k.id}" ${isClone ? 'tabindex="-1" aria-hidden="true"' : ''} class="trending-card group focus-visible:outline-none">
          ${renderTrendingArtwork(k, rank)}
          <div class="pt-3 space-y-1">
            <div>${sampleTag()}</div>
            <div class="flex items-baseline gap-1.5 min-w-0">
              <span class="font-display italic text-sm text-ash shrink-0">${rank}</span>
              <span class="text-sm font-semibold text-parchment truncate group-hover:text-mint transition-colors">${k.name}</span>
              <span class="text-xs text-ash uppercase shrink-0">${k.symbol}</span>
            </div>
            <div class="flex items-baseline gap-2 tnum">
              <span class="font-display text-lg font-normal text-parchment">${k.vol24hHype.toFixed(1)} HYPE</span>
              <span class="text-xs font-medium ${isPos ? 'text-mint' : 'text-redMuted'}">${isPos ? '▲' : '▼'} ${sign}${k.gapPct.toFixed(1)}% vs value</span>
            </div>
            <div class="pt-1">
              ${renderMiniSparkline(k)}
            </div>
          </div>
        </button>
      `;
  };

  return `
      <section aria-labelledby="home-trending-heading" class="space-y-4">
        <div class="flex items-center justify-between gap-4">
          <div class="flex items-baseline gap-3">
            <h2 id="home-trending-heading" class="font-display text-2xl sm:text-3xl font-normal text-parchment">Trending</h2>
            <span class="text-xs text-ash hidden sm:inline">24h volume · hover to pause · click any token for chart</span>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" id="trending-pause-btn" class="px-3 h-9 rounded-lg bg-basalt border border-ash/25 hover:border-mint text-xs font-medium text-parchment" aria-pressed="${state.trendingPaused}">
              ${state.trendingPaused ? 'Resume band' : 'Pause band'}
            </button>
          </div>
        </div>

        <div class="trending-band-viewport py-1">
          <div class="trending-band-track ${state.trendingPaused ? 'is-paused' : ''}">
            ${ranked.map((k, idx) => renderCard(k, idx, false)).join('')}
            ${ranked.map((k, idx) => renderCard(k, idx, true)).join('')}
          </div>
        </div>
      </section>
    `;
}

export function renderLaunchHomeView() {
  const feePct = state.homeFeeTier;
  const totalFee = (100 * feePct) / 100;
  const montraFee = totalFee * 0.2;
  const afterMontra = totalFee - montraFee;
  const holdersFee = afterMontra * 0.6;
  const feedFee = afterMontra * 0.2;
  const deepenFee = afterMontra * 0.2;

  const closestKraters = [
    KRATERS.find(k => k.id === 'marble'),
    KRATERS.find(k => k.id === 'agora'),
    KRATERS.find(k => k.id === 'amphora')
  ];

  const heroStateMap = {
    filling: { fillPct: 64, text: '6.4 of 10 HYPE', sub: 'Olive Cat (OLIVE) · Filling from trades' },
    full: { fillPct: 100, text: '10.0 of 10 HYPE', sub: 'Marble Protocol (MRBL) · Ready to erupt' },
    erupting: { fillPct: 100, text: '14 of 24 hours paid', sub: 'Terracotta Frog (FROG) · Feeding & deepening' }
  };
  const heroMeta = heroStateMap[state.homeHeroState];

  return `
      <div class="space-y-14">
        <!-- Full-width architectural Hero (bespoke obsidian-crystal backdrop, no hero logo card) -->
        <section class="relative overflow-hidden rounded-xl border border-parchment/15 px-6 sm:px-10 lg:px-12 py-12 sm:py-16 lg:py-20">
          <img src="/brand/hero-obsidian.jpg" alt="" aria-hidden="true" class="absolute inset-0 w-full h-full object-cover object-center opacity-85 pointer-events-none select-none" />
          <div class="absolute inset-0 bg-gradient-to-r from-obsidian/80 via-obsidian/45 to-obsidian/25 pointer-events-none" aria-hidden="true"></div>
          <div class="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-obsidian/85 to-transparent pointer-events-none" aria-hidden="true"></div>

          <div class="relative z-10 max-w-4xl space-y-6">
            <h1 class="font-display text-4xl sm:text-6xl lg:text-[64px] font-normal text-parchment leading-[1.03] tracking-[-0.03em]">
              Launch a token. Fill the <em class="italic font-normal">krater</em>.
            </h1>
            <p class="text-[15px] sm:text-lg text-parchment/85 max-w-[54ch] leading-[1.55]">
              Launch a token with a basket behind it. Part of every trading fee fills the krater. When it is full, it feeds the basket and deepens its pool.
            </p>
            <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pt-2">
              <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
                <button type="button" data-nav="launch" class="px-6 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors">
                  Launch a token
                </button>
                <button type="button" data-nav="explore" class="editorial-link">
                  Explore kraters
                </button>
                <button type="button" data-nav="how-it-works" class="editorial-link">
                  How Krater works
                </button>
              </div>
              <p class="text-xs text-parchment/70 max-w-[38ch] leading-relaxed">
                Being built on Montra, on Elysium. No Krater fee, no creator fee, and no owner key in Krater’s contracts.
              </p>
            </div>
          </div>
        </section>

        <!-- Crisp 4-column editorial stats strip, read from the chain -->
        <section aria-label="Live figures" data-live="stats" class="grid grid-cols-2 sm:grid-cols-3 gap-y-6 gap-x-8 py-2 border-b border-ash/20 pb-8"></section>

        <!-- Continuous Spinning Trending Band -->
        ${sampleZone('Made-up kraters that show the design. None of them exist.', renderTrendingBand(), { standIn: true })}

        <div class="greek-key-divider" aria-hidden="true"></div>

        <!-- Where 100 HYPE of trades goes -->
        <section aria-labelledby="home-flow-heading" class="space-y-5">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 id="home-flow-heading" class="font-display text-3xl sm:text-4xl font-normal">Where 100 HYPE of <em class="italic">trades</em> goes</h2>
              <p class="text-sm text-ash mt-1">Exact split for a <span class="tnum text-parchment font-medium">${feePct}%</span> fee token. Krater and the creator take 0 HYPE.</p>
            </div>
            <div class="flex flex-wrap items-center gap-3">
              <div class="inline-flex items-center gap-1 bg-basalt border border-ash/25 rounded-lg p-1" role="group" aria-label="Select fee tier">
                ${[1, 2, 3, 5].map(tier => `
                  <button type="button" data-fee-tier="${tier}" class="px-3 h-9 rounded-lg text-xs font-semibold tnum transition-colors ${feePct === tier ? 'bg-terracotta text-obsidian' : 'text-ash hover:text-parchment'}">${tier}%</button>
                `).join('')}
              </div>
              <button type="button" id="toggle-flow-view" class="px-3.5 h-11 rounded-lg bg-basalt border border-ash/25 hover:border-mint text-xs font-medium text-parchment">
                ${state.homeFlowAsTable ? 'View as diagram' : 'View as table'}
              </button>
            </div>
          </div>

          ${state.homeFlowAsTable ? `
            <div class="card-surface overflow-x-auto">
              <table class="w-full text-left border-collapse">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-3 px-4 font-medium">Destination</th>
                    <th class="py-3 px-4 font-medium">Share of fee</th>
                    <th class="py-3 px-4 font-medium text-right">Amount per 100 HYPE traded</th>
                    <th class="py-3 px-4 font-medium">What it does</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 text-sm">
                  <tr>
                    <td class="py-3.5 px-4 font-medium text-parchment">Montra</td>
                    <td class="py-3.5 px-4 tnum text-ash">20% of total fee</td>
                    <td class="py-3.5 px-4 text-right tnum font-semibold">${montraFee.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-4 text-ash">Underlying market fee</td>
                  </tr>
                  <tr>
                    <td class="py-3.5 px-4 font-medium text-mint">Token holders</td>
                    <td class="py-3.5 px-4 tnum text-ash">60% after Montra</td>
                    <td class="py-3.5 px-4 text-right tnum font-semibold text-mint">${holdersFee.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-4 text-ash">Claimable by holders of the token</td>
                  </tr>
                  <tr>
                    <td class="py-3.5 px-4 font-medium text-parchment">Krater — Feed</td>
                    <td class="py-3.5 px-4 tnum text-ash">20% after Montra</td>
                    <td class="py-3.5 px-4 text-right tnum font-semibold">${feedFee.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-4 text-ash">Buys more tokens into the basket</td>
                  </tr>
                  <tr>
                    <td class="py-3.5 px-4 font-medium text-terracotta">Krater — Deepen</td>
                    <td class="py-3.5 px-4 tnum text-ash">20% after Montra</td>
                    <td class="py-3.5 px-4 text-right tnum font-semibold text-terracotta">${deepenFee.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-4 text-ash">Adds locked liquidity to the basket's pool</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ` : `
            <div class="card-surface p-5 sm:p-7">
              <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                <!-- Input -->
                <div class="lg:col-span-3 bg-obsidian border border-ash/25 rounded-lg p-4 space-y-1">
                  <div class="text-xs text-ash">Trading volume</div>
                  <div class="font-display text-2xl font-normal tnum text-parchment">100 HYPE</div>
                  <div class="text-xs text-ash">Creates <span class="tnum text-parchment font-medium">${totalFee.toFixed(2)} HYPE</span> in fees (${feePct}%)</div>
                </div>

                <!-- Arrow -->
                <div class="lg:col-span-1 flex justify-center text-ash" aria-hidden="true">
                  <svg class="w-6 h-6 rotate-90 lg:rotate-0" viewBox="0 0 24 24" fill="none"><path d="M5 12H19M19 12L13 6M19 12L13 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </div>

                <!-- 4 Output Buckets -->
                <div class="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div class="bg-obsidian border border-ash/20 rounded-lg p-4 flex items-center justify-between gap-3">
                    <div>
                      <div class="text-xs text-ash">Montra (20% of fee)</div>
                      <div class="text-sm font-medium text-parchment mt-0.5">Market protocol</div>
                    </div>
                    <div class="tnum font-display text-lg font-normal text-ash">${montraFee.toFixed(2)} <span class="text-xs font-sans font-normal">HYPE</span></div>
                  </div>
                  <div class="bg-obsidian border border-mint/35 rounded-lg p-4 flex items-center justify-between gap-3">
                    <div>
                      <div class="text-xs text-mint">Token holders (60% of rest)</div>
                      <div class="text-sm font-medium text-parchment mt-0.5">Paid to holders</div>
                    </div>
                    <div class="tnum font-display text-lg font-normal text-mint">${holdersFee.toFixed(2)} <span class="text-xs font-sans font-normal">HYPE</span></div>
                  </div>
                  <div class="bg-obsidian border border-parchment/30 rounded-lg p-4 flex items-center justify-between gap-3">
                    <div>
                      <div class="text-xs text-parchment">Feed (20% of rest)</div>
                      <div class="text-sm font-medium text-ash mt-0.5">Buys more tokens into basket</div>
                    </div>
                    <div class="tnum font-display text-lg font-normal text-parchment">${feedFee.toFixed(2)} <span class="text-xs font-sans font-normal">HYPE</span></div>
                  </div>
                  <div class="bg-obsidian border border-terracotta/45 rounded-lg p-4 flex items-center justify-between gap-3">
                    <div>
                      <div class="text-xs text-terracotta">Deepen (20% of rest)</div>
                      <div class="text-sm font-medium text-ash mt-0.5">Adds locked pool liquidity</div>
                    </div>
                    <div class="tnum font-display text-lg font-normal text-terracotta">${deepenFee.toFixed(2)} <span class="text-xs font-sans font-normal">HYPE</span></div>
                  </div>
                </div>
              </div>
            </div>
          `}
        </section>

        <!-- Three Steps: Launch, Fill, Erupt -->
        <section aria-labelledby="home-steps-heading" class="space-y-5">
          <div class="flex items-baseline justify-between gap-4">
            <h2 id="home-steps-heading" class="font-display text-3xl sm:text-4xl font-normal">How a <em class="italic">krater</em> works</h2>
            <button type="button" data-nav="how-it-works" class="editorial-link text-xs">Full walkthrough</button>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div class="card-surface p-6 flex flex-col gap-4">
              <div class="flex items-center gap-4">
                ${renderVesselSVG({ fillPct: 12, state: 'filling', size: 96 })}
                <div>
                  <div class="text-xs font-semibold text-terracotta uppercase tracking-wider">Step 1</div>
                  <h3 class="font-display text-xl font-normal mt-0.5">Launch</h3>
                  <div class="tnum text-xs text-ash mt-1">Seed: 4+ HYPE</div>
                </div>
              </div>
              <p class="text-sm text-parchment/85 leading-relaxed">
                Put in at least 4 HYPE in one transaction. Half fills the new basket. Half goes beside it in the basket's trading pool as liquidity the contract cannot remove.
              </p>
            </div>

            <div class="card-surface p-6 flex flex-col gap-4">
              <div class="flex items-center gap-4">
                ${renderVesselSVG({ fillPct: 72, state: 'filling', size: 96 })}
                <div>
                  <div class="text-xs font-semibold text-mint uppercase tracking-wider">Step 2</div>
                  <h3 class="font-display text-xl font-normal mt-0.5">Fill</h3>
                  <div class="tnum text-xs text-ash mt-1">Example: 7.2 of 10 HYPE</div>
                </div>
              </div>
              <p class="text-sm text-parchment/85 leading-relaxed">
                Every trade of the token pays a fee. After Montra's part, 60% goes to token holders and 40% pours into the krater until it reaches its rim.
              </p>
            </div>

            <div class="card-surface p-6 flex flex-col gap-4">
              <div class="flex items-center gap-4">
                ${renderVesselSVG({ fillPct: 100, state: 'erupting', size: 96, eruptHour: 14 })}
                <div>
                  <div class="text-xs font-semibold text-parchment uppercase tracking-wider">Step 3</div>
                  <h3 class="font-display text-xl font-normal mt-0.5">Erupt</h3>
                  <div class="tnum text-xs text-ash mt-1">24+ hour payout</div>
                </div>
              </div>
              <p class="text-sm text-parchment/85 leading-relaxed">
                When full, the krater pays out slowly, over about a day or longer. Half buys more tokens into the basket (Feed). Half adds locked liquidity to its pool (Deepen).
              </p>
            </div>
          </div>
        </section>

        <!-- Real launches -->
        <section aria-labelledby="home-launches-heading" class="space-y-4">
          <div>
            <h2 id="home-launches-heading" class="font-display text-3xl sm:text-4xl font-normal">Launches through <em class="italic">Krater</em></h2>
            <p class="text-sm text-ash mt-1">Read from the chain, newest first.</p>
          </div>
          <div data-live="launches" data-variant="home"></div>
        </section>

        <!-- Featured baskets row -->
        <section aria-labelledby="home-featured-heading" class="space-y-4">
          <div>
            <h2 id="home-featured-heading" class="font-display text-3xl sm:text-4xl font-normal">Featured <em class="italic">baskets</em></h2>
            <p class="text-xs sm:text-sm text-ash mt-1">Montra baskets read from the chain. Not Krater launches, and not advice.</p>
          </div>
          <div data-live="baskets" data-variant="home"></div>
        </section>

        <!-- Closest to erupting (design example) -->
        ${sampleZone('Everything in this box is made up to show how launches will look.', `
        <div class="space-y-10">
          <section aria-labelledby="home-closest-heading" class="space-y-5">
            <div class="flex items-baseline justify-between gap-4">
              <div>
                <h2 id="home-closest-heading" class="font-display text-3xl sm:text-4xl font-normal">Closest to <em class="italic">erupting</em></h2>
                <p class="text-sm text-ash mt-1">Sample kraters nearest to their rim. Sorted by fill level.</p>
              </div>
              <button type="button" data-nav="explore" class="editorial-link text-xs shrink-0">See all</button>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
              ${closestKraters.map(renderKraterCard).join('')}
            </div>
          </section>
          ${renderLaunchesTableSection({ showViewToggle: true, compactHeader: false })}
        </div>
        `, { standIn: true })}

        <!-- For one person or a whole community -->
        <section aria-labelledby="home-audience-heading" class="space-y-5">
          <h2 id="home-audience-heading" class="font-display text-2xl sm:text-3xl font-normal">For one person or a whole community</h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="card-surface p-6 space-y-3">
              <div class="inline-flex items-center gap-2 text-xs font-semibold text-terracotta uppercase tracking-wider">
                <svg class="w-4 h-4" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="6.5" r="3" stroke="currentColor" stroke-width="1.6"/><path d="M4.5 16.5C5.2 13.5 7.3 12 10 12C12.7 12 14.8 13.5 15.5 16.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
                For one person
              </div>
              <h3 class="font-display text-xl font-normal">Launch a meme or side project in one transaction</h3>
              <p class="text-sm text-parchment/85 leading-relaxed">
                Start with 4 HYPE, pick a starter basket mix, and part of every trading fee goes to the krater. You write no contracts, and nobody holds a key to the locked liquidity.
              </p>
            </div>
            <div class="card-surface p-6 space-y-3">
              <div class="inline-flex items-center gap-2 text-xs font-semibold text-mint uppercase tracking-wider">
                <svg class="w-4 h-4" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="2.5" stroke="currentColor" stroke-width="1.6"/><circle cx="13.5" cy="7.5" r="2" stroke="currentColor" stroke-width="1.6"/><path d="M2.5 16C3.2 13.5 5 12.2 7.2 12.2C9.4 12.2 11.2 13.5 11.8 16M12 12.5C14 12.5 16 13.7 16.8 16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
                For a whole community
              </div>
              <h3 class="font-display text-xl font-normal">Pair a project token with a public basket</h3>
              <p class="text-sm text-parchment/85 leading-relaxed">
                Combine your token with HYPE and stock tokens. It is not a treasury: the community cannot withdraw the seed or the krater. Anyone can inspect what each share holds, see locked pool depth, and verify every eruption on-chain.
              </p>
            </div>
          </div>
        </section>

        <!-- What can go wrong (proper section, not fine print) -->
        <section aria-labelledby="home-risks-heading" class="card-surface p-6 sm:p-8 border-amberMuted/45">
          <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
            <div class="space-y-4 max-w-3xl">
              <div class="inline-flex items-center gap-2 text-xs font-semibold text-amberMuted uppercase tracking-wider">
                <svg class="w-4 h-4" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M10 2.5L18 16.5H2L10 2.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
                  <path d="M10 7.5V11.5M10 14.2H10.01" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                </svg>
                Read before using
              </div>
              <h2 id="home-risks-heading" class="font-display text-3xl sm:text-4xl font-normal text-parchment">What can go <em class="italic">wrong</em></h2>
              <ul class="space-y-3 text-sm sm:text-base text-parchment/90 list-disc pl-5">
                <li>You can lose all the money you put into a token, a basket, or a launch seed.</li>
                <li>If nobody trades the token, the krater never fills and never erupts.</li>
                <li>Stock tokens are not the real stocks; their issuers can freeze them and hold up payouts for weeks.</li>
                <li>The contracts are not audited yet and have no owner who can undo a mistake.</li>
              </ul>
            </div>
            <div class="shrink-0">
              <button type="button" data-nav="risks" class="px-5 h-11 rounded-lg bg-obsidian border border-amberMuted/50 hover:border-amberMuted text-amberMuted font-semibold text-sm transition-colors">
                Read all risks
              </button>
            </div>
          </div>
        </section>
      </div>
    `;
}

export function bindLaunchHome({ mainEl, renderApp }) {
  mainEl.querySelectorAll('[data-hero-state]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.homeHeroState = btn.dataset.heroState;
      renderApp();
    });
  });
  mainEl.querySelectorAll('[data-fee-tier]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.homeFeeTier = Number(btn.dataset.feeTier);
      renderApp();
    });
  });
  const trendingPauseBtn = document.getElementById('trending-pause-btn');
  if (trendingPauseBtn) {
    trendingPauseBtn.addEventListener('click', () => {
      state.trendingPaused = !state.trendingPaused;
      renderApp();
    });
  }
  const flowToggle = document.getElementById('toggle-flow-view');
  if (flowToggle) {
    flowToggle.addEventListener('click', () => {
      state.homeFlowAsTable = !state.homeFlowAsTable;
      renderApp();
    });
  }
}
