// One real Montra basket: /basket/<id>. Its figures are drawn by ../../live/views.js.
import { BASKET_IDS } from '../../live/ids';
import { state } from '../shared/state';

export function renderFeaturedBasketView() {
  const id = state.activeBasketId;
  return `
      <div class="space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button type="button" data-nav="explore" class="self-start inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-basalt border border-ash/25 hover:border-mint text-xs text-parchment hover:text-mint font-medium">
            <svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>Back to Explore</span>
          </button>
          <div class="flex flex-wrap gap-1.5" role="group" aria-label="Switch featured basket">
            ${BASKET_IDS.map(item => `
              <button type="button" data-open-basket="${item}" class="px-3 h-8 rounded-lg text-xs font-medium transition-colors ${item === id ? 'bg-terracotta text-obsidian font-semibold' : 'bg-basalt border border-ash/25 text-ash hover:text-parchment'}">${item.toUpperCase()}</button>
            `).join('')}
          </div>
        </div>
        <div data-live="basket" data-id="${id}"></div>
      </div>
    `;
}

export function bindBasket({ mainEl, navigate }) {
  mainEl.querySelectorAll('[data-open-basket]').forEach(el => {
    el.addEventListener('click', () => {
      state.activeBasketId = el.dataset.openBasket;
      navigate('basket');
    });
  });
}
