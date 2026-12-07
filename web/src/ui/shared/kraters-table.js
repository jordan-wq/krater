// The list of sample kraters with its tabs, search and sorting. Shown on Home and Explore.
import { sampleTag } from '../../live/html';
import { KRATERS } from '../sample-data';
import { renderGapText, renderKraterCard, renderTokenEmblem, renderWarningChip, renderWeightBar } from './cards';
import { state } from './state';
import { renderVesselSVG } from './vessel';

function getFilteredKraters() {
  const q = state.exploreSearch.trim().toLowerCase();
  let list = KRATERS.filter(k => {
    if (state.exploreTab === 'filling' && k.state !== 'filling' && k.state !== 'full') return false;
    if (state.exploreTab === 'erupting' && k.state !== 'erupting') return false;
    if (state.exploreTab === 'waiting' && k.state !== 'waiting') return false;
    if (state.exploreTab === 'new' && !k.isNew) return false;
    if (q) {
      const hay = `${k.name} ${k.symbol} ${k.basketName} ${k.basketSymbol} ${k.weights.map(w => w.sym).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list = [...list].sort((a, b) => {
    if (state.exploreSort === 'fill') {
      return (b.fillCurrent / b.fillTarget) - (a.fillCurrent / a.fillTarget) || b.vol24hHype - a.vol24hHype;
    }
    if (state.exploreSort === 'depth') return b.poolDepthHype - a.poolDepthHype;
    if (state.exploreSort === 'volume') return b.vol24hHype - a.vol24hHype;
    if (state.exploreSort === 'age') return a.ageHours - b.ageHours;
    return 0;
  });

  return list;
}

export function renderLaunchesTableSection({ heading = 'Sample kraters', subtitle = 'Made-up tokens and baskets, showing fill level, pool depth, and fee split.', showViewToggle = true, compactHeader = false } = {}) {
  const filtered = getFilteredKraters();
  const counts = {
    all: KRATERS.length,
    filling: KRATERS.filter(k => k.state === 'filling' || k.state === 'full').length,
    erupting: KRATERS.filter(k => k.state === 'erupting').length,
    waiting: KRATERS.filter(k => k.state === 'waiting').length,
    new: KRATERS.filter(k => k.isNew).length
  };

  const tabs = [
    { id: 'all', label: 'All' },
    { id: 'filling', label: 'Filling' },
    { id: 'erupting', label: 'Erupting' },
    { id: 'waiting', label: 'Waiting' },
    { id: 'new', label: 'New' }
  ];

  const headerHtml = compactHeader ? '' : `
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 class="font-display text-2xl sm:text-3xl font-normal text-parchment">${heading}</h2>
          <p class="text-sm text-ash mt-1">${subtitle}</p>
        </div>
        <button type="button" data-nav="explore" class="editorial-link text-xs shrink-0 self-start sm:self-auto">Open full Explore view</button>
      </div>
    `;

  return `
      <section aria-label="${heading}" class="space-y-4">
        ${headerHtml}
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <!-- Tabs -->
          <div class="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by state">
            ${tabs.map(t => `
              <button type="button" role="tab" aria-selected="${state.exploreTab === t.id}" data-explore-tab="${t.id}" class="px-3.5 h-11 rounded-lg text-sm font-medium transition-colors inline-flex items-center gap-1.5 ${state.exploreTab === t.id ? 'bg-terracotta text-obsidian font-semibold' : 'bg-basalt border border-ash/25 text-parchment hover:border-ash/50'}">
                <span>${t.label}</span>
                <span class="tnum text-xs opacity-75">${counts[t.id]}</span>
              </button>
            `).join('')}
          </div>

          <!-- Search + Sort + View Toggle -->
          <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div class="relative flex-1 sm:w-60">
              <label for="explore-search-input" class="sr-only">Search sample kraters by token, basket, or asset</label>
              <input id="explore-search-input" type="search" value="${state.exploreSearch.replace(/"/g, '&quot;')}" placeholder="Search samples..." class="w-full h-11 pl-3.5 pr-9 rounded-lg bg-basalt border border-ash/30 text-sm text-parchment placeholder:text-ash focus:border-mint" />
              <svg class="w-4 h-4 text-ash absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <circle cx="9" cy="9" r="5.5" stroke="currentColor" stroke-width="1.6"/>
                <path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              </svg>
            </div>

            <div class="flex items-center gap-2">
              <label for="explore-sort-select" class="text-xs text-ash whitespace-nowrap">Sort by</label>
              <select id="explore-sort-select" class="h-11 px-3 rounded-lg bg-basalt border border-ash/30 text-sm text-parchment focus:border-mint">
                <option value="fill" ${state.exploreSort === 'fill' ? 'selected' : ''}>Krater fill</option>
                <option value="depth" ${state.exploreSort === 'depth' ? 'selected' : ''}>Pool depth</option>
                <option value="volume" ${state.exploreSort === 'volume' ? 'selected' : ''}>24h volume</option>
                <option value="age" ${state.exploreSort === 'age' ? 'selected' : ''}>Newest first</option>
              </select>
            </div>

            ${showViewToggle ? `
            <!-- Desktop Table / Cards toggle -->
            <div class="hidden lg:inline-flex rounded-lg bg-basalt border border-ash/25 p-1" role="group" aria-label="Switch layout">
              <button type="button" data-explore-view="table" class="px-3 h-9 rounded-lg text-xs font-medium transition-colors ${state.exploreView === 'table' ? 'bg-obsidian text-mint' : 'text-ash hover:text-parchment'}">Table</button>
              <button type="button" data-explore-view="cards" class="px-3 h-9 rounded-lg text-xs font-medium transition-colors ${state.exploreView === 'cards' ? 'bg-obsidian text-mint' : 'text-ash hover:text-parchment'}">Cards</button>
            </div>
            ` : ''}
          </div>
        </div>

        <!-- Results -->
        ${filtered.length === 0 ? `
          <div class="card-surface p-10 text-center space-y-4">
            <div class="flex justify-center">${renderVesselSVG({ fillPct: 0, state: 'waiting', size: 96 })}</div>
            <div class="space-y-1">
              <h3 class="font-display text-lg font-normal text-parchment">No kraters match your filters</h3>
              <p class="text-sm text-ash">Try a different search term or reset your active tab.</p>
            </div>
            <button type="button" id="explore-reset-btn" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">
              Reset filters
            </button>
          </div>
        ` : `
          <!-- Desktop Table View -->
          <div class="${state.exploreView === 'table' ? 'hidden lg:block' : 'hidden'} card-surface overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="border-b border-ash/20 text-xs text-ash">
                  <th class="py-3.5 px-4 font-medium">Token &amp; basket</th>
                  <th class="py-3.5 px-3 font-medium">Krater</th>
                  <th class="py-3.5 px-3 font-medium">Inside</th>
                  <th class="py-3.5 px-3 font-medium text-right">Value / share</th>
                  <th class="py-3.5 px-3 font-medium text-right">Pool vs value</th>
                  <th class="py-3.5 px-3 font-medium text-right">Pool depth</th>
                  <th class="py-3.5 px-3 font-medium text-right">24h vol</th>
                  <th class="py-3.5 px-3 font-medium">Last eruption</th>
                  <th class="py-3.5 px-4 font-medium">Warnings</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15 text-sm">
                ${filtered.map(k => {
                const fillPct = Math.round((k.fillCurrent / k.fillTarget) * 100);
                const fillLabel = k.state === 'erupting' ? `${k.eruptHour}/24h` : `${k.fillCurrent.toFixed(1)} / ${k.fillTarget.toFixed(0)} HYPE`;
                return `
                    <tr class="hover:bg-obsidian/55 transition-colors cursor-pointer" data-open-krater="${k.id}">
                      <td class="py-3.5 px-4 max-w-[230px]">
                        <div class="flex items-start gap-2.5">
                          ${renderTokenEmblem(k.symbol, k.category)}
                          <div class="min-w-0">
                            <div class="font-semibold text-parchment leading-snug break-words">${k.name} <span class="text-ash font-normal text-xs">${k.symbol}</span> ${sampleTag()}</div>
                            <div class="text-xs text-ash truncate">${k.basketName} · ${k.feeLabel}</div>
                          </div>
                        </div>
                      </td>
                      <td class="py-3.5 px-3 whitespace-nowrap">
                        <div class="flex items-center gap-2">
                          ${renderVesselSVG({ fillPct, state: k.state, size: 24, eruptHour: k.eruptHour })}
                          <div>
                            <div class="tnum text-sm font-medium text-parchment">${fillLabel}</div>
                            <div class="text-[11px] ${k.state === 'waiting' ? 'text-amberMuted' : k.state === 'full' ? 'text-mint' : 'text-ash'} capitalize">${k.state === 'full' ? 'Ready to erupt' : k.state}</div>
                          </div>
                        </div>
                      </td>
                      <td class="py-3.5 px-3 w-40">
                        ${renderWeightBar(k.weights, false)}
                        <div class="text-[11px] text-ash mt-1 truncate" title="${k.weights.map(w => w.sym + ' ' + w.pct + '%').join(', ')}">
                          ${k.weights.map(w => `${w.sym} ${w.pct}%`).join(' · ')}
                        </div>
                      </td>
                      <td class="py-3.5 px-3 text-right tnum whitespace-nowrap font-medium">${k.valuePerShare.toFixed(2)} HYPE</td>
                      <td class="py-3.5 px-3 text-right whitespace-nowrap">
                        <div class="tnum font-medium">${k.poolPrice.toFixed(2)} HYPE</div>
                        <div>${renderGapText(k.gapPct)}</div>
                      </td>
                      <td class="py-3.5 px-3 text-right tnum whitespace-nowrap">${k.poolDepthHype.toFixed(1)} HYPE</td>
                      <td class="py-3.5 px-3 text-right tnum whitespace-nowrap">${k.vol24hHype.toFixed(1)} HYPE</td>
                      <td class="py-3.5 px-3 whitespace-nowrap text-xs tnum text-ash">${k.lastEruption}</td>
                      <td class="py-3.5 px-4">
                        ${k.warnings.length > 0
                        ? `<div class="flex flex-col gap-1 items-start">${k.warnings.map(renderWarningChip).join('')}</div>`
                        : `<span class="text-xs text-ash">None</span>`
                      }
                      </td>
                    </tr>
                  `;
              }).join('')}
              </tbody>
            </table>
          </div>

          <!-- Card Grid (always on mobile/tablet; on desktop when card view selected) -->
          <div class="${state.exploreView === 'cards' ? 'grid' : 'grid lg:hidden'} grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${filtered.map(renderKraterCard).join('')}
          </div>
        `}
      </section>
    `;
}

export function bindKratersTable({ mainEl, renderApp }) {
  mainEl.querySelectorAll('[data-explore-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.exploreTab = btn.dataset.exploreTab;
      renderApp();
    });
  });
  const searchInput = document.getElementById('explore-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      state.exploreSearch = e.target.value;
      renderApp();
      const nextInput = document.getElementById('explore-search-input');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(pos, pos);
      }
    });
  }
  const sortSelect = document.getElementById('explore-sort-select');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      state.exploreSort = e.target.value;
      renderApp();
    });
  }
  mainEl.querySelectorAll('[data-explore-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.exploreView = btn.dataset.exploreView;
      renderApp();
    });
  });
  const resetBtn = document.getElementById('explore-reset-btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      state.exploreTab = 'all';
      state.exploreSearch = '';
      renderApp();
    });
  }
}
