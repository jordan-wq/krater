// Small pieces used on several pages: badges, warning chips, the basket mix bar and the krater card.
import { sampleTag } from '../../live/html';
import { renderVesselSVG } from './vessel';

export function renderStateBadge(vState, eruptHour, waitReason) {
  if (vState === 'filling') {
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-obsidian border border-ash/30 text-mint">
        <span class="w-1.5 h-1.5 rounded-full bg-mint" aria-hidden="true"></span>
        Filling
      </span>`;
  }
  if (vState === 'full') {
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-mint/15 border border-mint/50 text-mint">
        <svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8.5L6.5 12L13 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        Ready to erupt
      </span>`;
  }
  if (vState === 'erupting') {
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-terracotta/20 border border-terracotta/50 text-parchment">
        <svg class="w-3.5 h-3.5 text-terracotta" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 13V3M8 3L4.5 6.5M8 3L11.5 6.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        Erupting · ${eruptHour || 14}/24h
      </span>`;
  }
  return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-amberMuted/15 border border-amberMuted/45 text-amberMuted" title="${waitReason || 'Payouts paused'}">
      <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5"/><path d="M8 5V8.5L10.5 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      Waiting
    </span>`;
}

export function renderWarningChip(label) {
  return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium bg-amberMuted/10 border border-amberMuted/40 text-amberMuted whitespace-nowrap">
      <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 2L14.5 13.5H1.5L8 2Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M8 6.2V9.3M8 11.4H8.01" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      </svg>
      <span>${label}</span>
    </span>`;
}

export function renderWeightBar(weights, showLegend = true) {
  const bar = weights.map(w => `<div style="width:${w.pct}%;background-color:${w.color};" class="h-full first:rounded-l-sm last:rounded-r-sm" title="${w.sym} ${w.pct}%"></div>`).join('');
  const legend = showLegend
    ? `<div class="flex flex-wrap gap-x-2.5 gap-y-0.5 mt-1.5 text-[11px] text-ash tnum">
          ${weights.map(w => `<span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-xs shrink-0" style="background-color:${w.color};"></span>${w.sym} ${w.pct}%</span>`).join('')}
        </div>`
    : '';
  return `
      <div class="w-full">
        <div class="w-full h-2 rounded-sm bg-obsidian flex overflow-hidden gap-px border border-ash/15" role="img" aria-label="Basket mix: ${weights.map(w => w.sym + ' ' + w.pct + '%').join(', ')}">
          ${bar}
        </div>
        ${legend}
      </div>
    `;
}

export function renderGapText(gapPct) {
  const isPos = gapPct > 0;
  const isNeg = gapPct < 0;
  const sign = isPos ? '+' : '';
  const arrow = isPos ? '▲' : isNeg ? '▼' : '•';
  const colorCls = Math.abs(gapPct) >= 5
    ? 'text-amberMuted'
    : isPos
      ? 'text-mint'
      : isNeg
        ? 'text-redMuted'
        : 'text-ash';
  return `<span class="tnum text-xs font-medium ${colorCls}">${arrow} ${sign}${gapPct.toFixed(1)}% vs value</span>`;
}

export function renderTokenEmblem(symbol, category) {
  const accent = category === 'meme' ? '#E0683C' : '#6EF2C4';
  const initials = symbol.slice(0, 2);
  return `
      <div class="w-9 h-9 rounded-lg bg-obsidian border border-ash/30 flex items-center justify-center shrink-0 relative" aria-hidden="true">
        <span class="font-display font-normal text-xs" style="color:${accent};">${initials}</span>
      </div>
    `;
}

export function renderKraterCard(k) {
  const fillPct = Math.round((k.fillCurrent / k.fillTarget) * 100);
  const vesselText = k.state === 'erupting'
    ? `${k.eruptHour} of 24h paid`
    : `${k.fillCurrent.toFixed(1)} of ${k.fillTarget.toFixed(0)} HYPE`;
  return `
      <article class="card-surface-interactive sample-card p-5 flex flex-col gap-4">
        <div>${sampleTag('Sample · made up')}</div>
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-start gap-3 min-w-0">
            ${renderTokenEmblem(k.symbol, k.category)}
            <div class="min-w-0">
              <h3 class="font-display font-normal text-base text-parchment leading-snug break-words">${k.name} <span class="text-ash font-sans font-medium text-xs">${k.symbol}</span></h3>
              <p class="text-xs text-ash truncate">Basket: ${k.basketName} (${k.basketSymbol})</p>
            </div>
          </div>
          <span class="shrink-0 text-[11px] px-2 py-0.5 rounded border border-ash/25 text-ash tnum">${k.feePct}% fee</span>
        </div>

        <!-- Vessel + numeric text beside it -->
        <div class="flex items-center gap-4 bg-obsidian/70 rounded-lg p-3 border border-ash/15">
          ${renderVesselSVG({ fillPct, state: k.state, size: 96, eruptHour: k.eruptHour })}
          <div class="min-w-0 flex-1 space-y-1.5">
            <div>${renderStateBadge(k.state, k.eruptHour, k.waitReason)}</div>
            <div class="tnum text-base font-semibold text-parchment">${vesselText}</div>
            <div class="text-xs text-ash">
              ${k.state === 'waiting' ? k.waitReason : k.state === 'full' ? 'Next transaction can start eruption' : k.state === 'erupting' ? 'Feeding basket & deepening pool' : `${(k.fillTarget - k.fillCurrent).toFixed(1)} HYPE left to fill`}
            </div>
          </div>
        </div>

        <!-- Basket mix -->
        <div>
          <div class="text-xs text-ash mb-1.5">Inside ${k.basketName}</div>
          ${renderWeightBar(k.weights, true)}
        </div>

        <!-- Metrics row -->
        <div class="grid grid-cols-3 gap-2 pt-3 border-t border-ash/15 text-xs">
          <div>
            <div class="text-ash">Value / share</div>
            <div class="tnum font-semibold text-parchment mt-0.5">${k.valuePerShare.toFixed(2)} HYPE</div>
          </div>
          <div>
            <div class="text-ash">Pool price</div>
            <div class="tnum font-semibold text-parchment mt-0.5">${k.poolPrice.toFixed(2)} HYPE</div>
            <div>${renderGapText(k.gapPct)}</div>
          </div>
          <div>
            <div class="text-ash">Pool depth</div>
            <div class="tnum font-semibold text-parchment mt-0.5">${k.poolDepthHype.toFixed(1)} HYPE</div>
            <div class="text-[11px] text-ash tnum">24h: ${k.vol24hHype.toFixed(0)}</div>
          </div>
        </div>

        ${k.warnings.length > 0 ? `<div class="flex flex-wrap gap-1.5">${k.warnings.map(renderWarningChip).join('')}</div>` : ''}

        <button type="button" data-open-krater="${k.id}" class="mt-auto w-full h-11 rounded-lg border border-ash/30 hover:border-mint text-parchment hover:text-mint text-sm font-medium transition-colors">
          Open ${k.symbol} krater
        </button>
      </article>
    `;
}
