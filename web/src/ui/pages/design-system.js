// Design system page, for us only: /design-system (npm run dev).
import { KRATERS } from '../sample-data';
import { renderGapText, renderKraterCard, renderStateBadge, renderTokenEmblem, renderWarningChip, renderWeightBar } from '../shared/cards';
import { state } from '../shared/state';
import { renderVesselSVG } from '../shared/vessel';

export function renderDesignSystemView() {
  const swatches = [
    { name: 'Obsidian', hex: '#0C0F0E', role: 'Page background', textOn: '#F3ECE0', ratio: 'Base' },
    { name: 'Basalt', hex: '#1A201E', role: 'Cards & panels', textOn: '#F3ECE0', ratio: '14.1:1 text' },
    { name: 'Parchment', hex: '#F3ECE0', role: 'Main text', textOn: '#0C0F0E', ratio: '16.8:1 on Obsidian' },
    { name: 'Terracotta', hex: '#E0683C', role: 'Primary buttons & vessel', textOn: '#0C0F0E', ratio: '6.3:1 dark text' },
    { name: 'Elysian Mint', hex: '#6EF2C4', role: 'Gains, links, live states', textOn: '#0C0F0E', ratio: '14.2:1 on Obsidian' },
    { name: 'Ash', hex: '#8C9690', role: 'Borders & muted text', textOn: '#0C0F0E', ratio: '6.2:1 on Obsidian' },
    { name: 'Muted Amber', hex: '#E2A84B', role: 'Warnings & waiting state', textOn: '#0C0F0E', ratio: '9.5:1 on Obsidian' },
    { name: 'Muted Red', hex: '#DF6C62', role: 'Losses & negative gaps', textOn: '#0C0F0E', ratio: '5.7:1 on Obsidian' }
  ];

  const oliveSample = KRATERS[0];

  return `
      <div class="space-y-12">
        <!-- Round 1 Banner / Intro -->
        <section class="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div class="max-w-2xl space-y-3">
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-md border border-ash/30 text-xs font-medium text-mint bg-basalt">
              <span>Complete · All 4 Rounds</span>
              <span aria-hidden="true">·</span>
              <span>All 10 pages, 404 &amp; UI states live</span>
            </div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment leading-tight">Krater <em class="italic font-normal">Design System</em></h1>
            <p class="text-base text-ash leading-relaxed">
              Smoked obsidian crystal glass meets painted Greek pottery. Frosted translucent panels with crisp specular edges, warm parchment type, terracotta clay for primary actions and the vessel, and tabular numbers for every figure.
            </p>
          </div>
          <div class="flex flex-wrap gap-3 shrink-0">
            <button type="button" data-nav="home" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors">
              View Home page
            </button>
            <button type="button" data-nav="explore" class="px-5 h-11 rounded-lg bg-basalt border border-ash/30 hover:border-mint text-parchment hover:text-mint font-medium text-sm transition-colors">
              View Explore page
            </button>
          </div>
        </section>

        <!-- 1. Colors -->
        <section aria-labelledby="ds-colors-heading" class="space-y-4">
          <div class="flex items-baseline justify-between gap-4">
            <h2 id="ds-colors-heading" class="font-display text-xl sm:text-2xl font-normal">1. Color tokens</h2>
            <span class="text-xs text-ash">WCAG AA verified · Never rely on color alone</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            ${swatches.map(s => `
              <div class="card-surface overflow-hidden">
                <div class="h-20 p-3 flex items-end justify-between" style="background-color:${s.hex}; color:${s.textOn};">
                  <span class="tnum text-xs font-semibold">${s.hex}</span>
                  <span class="text-[11px] font-medium opacity-85">${s.ratio}</span>
                </div>
                <div class="p-3">
                  <div class="font-semibold text-sm text-parchment">${s.name}</div>
                  <div class="text-xs text-ash mt-0.5">${s.role}</div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>

        <!-- 2. Typography -->
        <section aria-labelledby="ds-type-heading" class="space-y-4">
          <h2 id="ds-type-heading" class="font-display text-xl sm:text-2xl font-normal">2. Typography &amp; tabular numbers</h2>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div class="card-surface p-6 space-y-5">
              <div class="text-xs uppercase tracking-wider text-ash">Headings — Newsreader (Editorial serif + italic)</div>
              <div>
                <div class="font-display text-4xl sm:text-5xl font-normal leading-tight">Launch a <em class="italic font-normal">token</em>.</div>
                <div class="text-xs text-ash mt-1">H1 · 40–60px · Editorial serif with italic emphasis (-0.02em)</div>
              </div>
              <div>
                <div class="font-display text-2xl font-normal">Closest to erupting</div>
                <div class="text-xs text-ash mt-1">H2 · 24–32px</div>
              </div>
              <div>
                <div class="font-display text-lg font-normal">Olive Cat (OLIVE)</div>
                <div class="text-xs text-ash mt-1">H3 · 18–20px</div>
              </div>
            </div>
            <div class="card-surface p-6 space-y-5">
              <div class="text-xs uppercase tracking-wider text-ash">Body &amp; Figures — Geist + Tabular Numbers</div>
              <p class="text-base text-parchment leading-relaxed">
                Every trade of the token pays a fee. After Montra's part, 60% goes to token holders and 40% fills the krater.
              </p>
              <div class="bg-obsidian rounded-lg p-4 border border-ash/20">
                <div class="text-xs text-ash mb-2">Aligned tabular figures (tabular-nums)</div>
                <div class="grid grid-cols-3 gap-2 tnum text-sm">
                  <span class="text-ash">Value / share</span><span class="text-right text-parchment">1.42 HYPE</span><span class="text-right text-mint">▲ +2.1%</span>
                  <span class="text-ash">Pool depth</span><span class="text-right text-parchment">134.00 HYPE</span><span class="text-right text-ash">Locked</span>
                  <span class="text-ash">Krater fill</span><span class="text-right text-parchment">6.40 / 10.00</span><span class="text-right text-amberMuted">Waiting</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div class="greek-key-divider" aria-hidden="true"></div>

        <!-- 3. The Vessel: All 4 states + All 3 sizes -->
        <section aria-labelledby="ds-vessel-heading" class="space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 id="ds-vessel-heading" class="font-display text-xl sm:text-2xl font-normal">3. The Vessel — 4 states &amp; 3 sizes</h2>
              <p class="text-sm text-ash mt-1">A real SVG gauge with three rising bands (terracotta, parchment, mint). Always paired with text beside it.</p>
            </div>
            <div class="flex flex-wrap items-center gap-4 bg-basalt border border-ash/25 rounded-lg px-4 py-2.5">
              <label for="ds-fill-slider" class="text-xs text-ash flex items-center gap-2">
                <span>Fill level:</span>
                <strong id="ds-fill-readout" class="tnum text-parchment w-9">${state.dsFillPct}%</strong>
              </label>
              <input id="ds-fill-slider" type="range" min="0" max="100" value="${state.dsFillPct}" class="krater-range w-28 sm:w-36" />
              <label class="inline-flex items-center gap-2 text-xs text-parchment cursor-pointer select-none">
                <input id="ds-motion-toggle" type="checkbox" ${state.dsReducedMotion ? 'checked' : ''} class="w-4 h-4 accent-[#6EF2C4]" />
                <span>Reduce motion</span>
              </label>
            </div>
          </div>

          <!-- Official Brand Mark (verbatim uploaded logo) vs Animated SVG Gauge -->
          <div class="card-surface p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div class="flex items-center gap-4">
              <img src="/brand/krater-logo.jpg" alt="Official Krater logo emblem" class="w-28 h-28 sm:w-32 sm:h-32 rounded-xl object-cover border border-parchment/20 shrink-0" />
              <div class="space-y-1">
                <div class="text-xs uppercase tracking-wider text-mint font-semibold">Official Logo</div>
                <h3 class="font-display text-base font-normal text-parchment">Verbatim brand mark</h3>
                <p class="text-xs text-ash leading-relaxed">Four stacked terracotta and mint bars inside curved volute handles with twin orbital rings.</p>
              </div>
            </div>
            <div class="flex items-center gap-4 bg-obsidian/70 rounded-xl p-4 border border-parchment/15">
              ${renderVesselSVG({ fillPct: state.dsFillPct, state: 'filling', size: 112 })}
              <div class="space-y-1">
                <div class="text-xs uppercase tracking-wider text-terracotta font-semibold">Live Animated SVG</div>
                <div class="tnum text-sm font-semibold text-parchment">${(state.dsFillPct / 10).toFixed(1)} of 10 HYPE</div>
                <p class="text-xs text-ash leading-relaxed">Driven directly by live fill level, erupting streams, and orbiting light node.</p>
              </div>
            </div>
          </div>

          <!-- 4 States -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" id="ds-vessel-states">
            <div class="card-surface p-5 flex items-center gap-4">
              ${renderVesselSVG({ fillPct: state.dsFillPct, state: 'filling', size: 96 })}
              <div class="min-w-0 space-y-1.5">
                ${renderStateBadge('filling')}
                <div class="tnum text-sm font-semibold text-parchment">${(state.dsFillPct / 10).toFixed(1)} of 10 HYPE</div>
                <div class="text-xs text-ash">Gentle slow wave</div>
              </div>
            </div>
            <div class="card-surface p-5 flex items-center gap-4">
              ${renderVesselSVG({ fillPct: 100, state: 'full', size: 96 })}
              <div class="min-w-0 space-y-1.5">
                ${renderStateBadge('full')}
                <div class="tnum text-sm font-semibold text-parchment">10.0 of 10 HYPE</div>
                <div class="text-xs text-ash">Bands reach the rim</div>
              </div>
            </div>
            <div class="card-surface p-5 flex items-center gap-4">
              ${renderVesselSVG({ fillPct: 100, state: 'erupting', size: 96, eruptHour: 14 })}
              <div class="min-w-0 space-y-1.5">
                ${renderStateBadge('erupting', 14)}
                <div class="tnum text-sm font-semibold text-parchment">5.8 of 10 HYPE paid</div>
                <div class="text-xs text-ash">Feed + Deepen streams, 24 marks</div>
              </div>
            </div>
            <div class="card-surface p-5 flex items-center gap-4">
              ${renderVesselSVG({ fillPct: 100, state: 'waiting', size: 96 })}
              <div class="min-w-0 space-y-1.5">
                ${renderStateBadge('waiting')}
                <div class="tnum text-sm font-semibold text-parchment">10.0 of 10 HYPE</div>
                <div class="text-xs text-amberMuted">Waiting for 4 of 6 price readings</div>
              </div>
            </div>
          </div>

          <!-- 3 Sizes: 24px, 96px, 420px -->
          <div class="card-surface p-6 space-y-6">
            <div class="text-xs uppercase tracking-wider text-ash">Three scale sizes: 24px (table), 96px (card), 420px (hero)</div>
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div class="lg:col-span-5 space-y-6">
                <div class="p-4 rounded-lg bg-obsidian border border-ash/20 flex items-center gap-3">
                  ${renderVesselSVG({ fillPct: state.dsFillPct, state: 'filling', size: 24 })}
                  <div>
                    <div class="tnum text-sm font-semibold text-parchment">${(state.dsFillPct / 10).toFixed(1)} of 10 HYPE</div>
                    <div class="text-xs text-ash">24px — Explore table row</div>
                  </div>
                </div>
                <div class="p-4 rounded-lg bg-obsidian border border-ash/20 flex items-center gap-4">
                  ${renderVesselSVG({ fillPct: state.dsFillPct, state: 'filling', size: 96 })}
                  <div>
                    <div class="tnum text-base font-semibold text-parchment">${(state.dsFillPct / 10).toFixed(1)} of 10 HYPE</div>
                    <div class="text-xs text-ash mt-1">96px — Krater card &amp; step panel</div>
                  </div>
                </div>
              </div>
              <div class="lg:col-span-7 flex flex-col sm:flex-row items-center justify-center gap-4 bg-obsidian rounded-lg p-4 border border-ash/20 overflow-hidden">
                <div class="w-full max-w-[340px] sm:max-w-[420px] flex justify-center">
                  <div class="w-full max-w-[420px] [&>svg]:w-full [&>svg]:h-auto">
                    ${renderVesselSVG({ fillPct: 100, state: 'erupting', size: 420, eruptHour: 14 })}
                  </div>
                </div>
                <div class="text-center sm:text-left space-y-1 shrink-0">
                  <div class="text-xs text-ash">420px — Hero &amp; Krater page</div>
                  <div class="tnum text-base font-semibold text-parchment">14 of 24h erupting</div>
                  <div class="text-xs text-mint">Feed (50%) · Deepen (50%)</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 4. Buttons & Chips -->
        <section aria-labelledby="ds-controls-heading" class="space-y-4">
          <h2 id="ds-controls-heading" class="font-display text-xl sm:text-2xl font-normal">4. Buttons &amp; chips</h2>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div class="card-surface p-6 space-y-4">
              <div class="text-xs uppercase tracking-wider text-ash">Buttons (44px min height, clear action labels)</div>
              <div class="flex flex-wrap items-center gap-3">
                <button type="button" data-nav="launch" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors">
                  Launch a token
                </button>
                <button type="button" data-nav="explore" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/35 hover:border-mint text-parchment hover:text-mint font-medium text-sm transition-colors">
                  Explore kraters
                </button>
                <button type="button" data-nav="risks" class="px-4 h-11 rounded-lg text-mint hover:underline font-medium text-sm">
                  Read all risks
                </button>
                <button type="button" disabled class="px-5 h-11 rounded-lg bg-obsidian border border-ash/15 text-ash/60 font-medium text-sm cursor-not-allowed">
                  Connect wallet first
                </button>
              </div>
            </div>
            <div class="card-surface p-6 space-y-4">
              <div class="text-xs uppercase tracking-wider text-ash">Status, warning &amp; fee chips</div>
              <div class="flex flex-wrap gap-2">
                ${renderStateBadge('filling')}
                ${renderStateBadge('full')}
                ${renderStateBadge('erupting', 14)}
                ${renderStateBadge('waiting')}
              </div>
              <div class="flex flex-wrap gap-2">
                ${renderWarningChip('Thin pool')}
                ${renderWarningChip('Creator holds 12% of shares')}
                ${renderWarningChip('Payouts waiting')}
                ${renderWarningChip('Few holders')}
              </div>
              <div class="flex flex-wrap gap-2">
                <span class="px-2.5 py-1 rounded-md text-xs border border-ash/25 text-ash bg-obsidian">60% holders · 40% krater</span>
                <span class="px-2.5 py-1 rounded-md text-xs border border-ash/25 text-ash bg-obsidian">Made by Montra · No krater attached</span>
              </div>
            </div>
          </div>
        </section>

        <!-- 5. Table Row & Card Specimens -->
        <section aria-labelledby="ds-patterns-heading" class="space-y-4">
          <h2 id="ds-patterns-heading" class="font-display text-xl sm:text-2xl font-normal">5. Table row &amp; card specimens</h2>
          <div class="card-surface overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr class="border-b border-ash/20 text-xs text-ash">
                  <th class="py-3 px-4 font-medium">Token &amp; Basket</th>
                  <th class="py-3 px-4 font-medium">Krater</th>
                  <th class="py-3 px-4 font-medium">Inside</th>
                  <th class="py-3 px-4 font-medium text-right">Value / share</th>
                  <th class="py-3 px-4 font-medium text-right">Pool vs value</th>
                  <th class="py-3 px-4 font-medium text-right">Pool depth</th>
                  <th class="py-3 px-4 font-medium text-right">24h volume</th>
                </tr>
              </thead>
              <tbody>
                <tr class="hover:bg-obsidian/50 transition-colors cursor-pointer" data-open-krater="olive">
                  <td class="py-3.5 px-4">
                    <div class="flex items-center gap-3">
                      ${renderTokenEmblem(oliveSample.symbol, oliveSample.category)}
                      <div>
                        <div class="font-semibold text-sm text-parchment">${oliveSample.name} <span class="text-ash font-normal text-xs">${oliveSample.symbol}</span></div>
                        <div class="text-xs text-ash">${oliveSample.basketName} · ${oliveSample.feeLabel}</div>
                      </div>
                    </div>
                  </td>
                  <td class="py-3.5 px-4">
                    <div class="flex items-center gap-2.5">
                      ${renderVesselSVG({ fillPct: 64, state: 'filling', size: 24 })}
                      <div class="tnum text-sm text-parchment">6.4 / 10 HYPE</div>
                    </div>
                  </td>
                  <td class="py-3.5 px-4 w-48">${renderWeightBar(oliveSample.weights, false)}</td>
                  <td class="py-3.5 px-4 text-right tnum text-sm">1.42 HYPE</td>
                  <td class="py-3.5 px-4 text-right">
                    <div class="tnum text-sm">1.45 HYPE</div>
                    <div>${renderGapText(oliveSample.gapPct)}</div>
                  </td>
                  <td class="py-3.5 px-4 text-right tnum text-sm">48.2 HYPE</td>
                  <td class="py-3.5 px-4 text-right tnum text-sm">112.4 HYPE</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="max-w-sm">
            ${renderKraterCard(oliveSample)}
          </div>
        </section>
      </div>
    `;
}

export function bindDesignSystem({ renderApp }) {
  // Design system controls
  const slider = document.getElementById('ds-fill-slider');
  if (slider) {
    slider.addEventListener('input', (e) => {
      state.dsFillPct = Number(e.target.value);
      renderApp();
      const refreshed = document.getElementById('ds-fill-slider');
      if (refreshed) refreshed.focus();
    });
  }
  const motionToggle = document.getElementById('ds-motion-toggle');
  if (motionToggle) {
    motionToggle.addEventListener('change', (e) => {
      state.dsReducedMotion = e.target.checked;
      renderApp();
    });
  }
}
