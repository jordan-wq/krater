// Explore page: /explore. The list itself is in ../shared/kraters-table.js.
import { sampleZone } from '../../live/html';
import { renderLaunchesTableSection } from '../shared/kraters-table';

export function renderExploreView() {
  return `
      <div class="space-y-8">
        <!-- Header -->
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Explore <em class="italic font-normal">kraters</em></h1>
            <p class="text-sm text-ash mt-1">Launches and baskets read from the chain, then made-up examples marked Sample.</p>
          </div>
          <button type="button" data-nav="launch" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors self-start sm:self-auto">
            Launch a token
          </button>
        </div>

        <section aria-labelledby="explore-launches-heading" class="space-y-3">
          <h2 id="explore-launches-heading" class="font-display text-2xl sm:text-3xl font-normal text-parchment">Launches through Krater</h2>
          <div data-live="launches" data-variant="explore"></div>
        </section>

        <!-- Featured baskets -->
        <section aria-labelledby="explore-featured-heading" class="space-y-3">
          <div>
            <h2 id="explore-featured-heading" class="font-display text-2xl sm:text-3xl font-normal text-parchment">Featured baskets</h2>
            <p class="text-xs text-ash mt-1">Montra baskets read from the chain. Not Krater launches, and not advice. Price history and volume are not available yet.</p>
          </div>
          <div data-live="baskets"></div>
        </section>

        ${sampleZone('Everything in this box is made up. The filters and search only look through these examples.', `
          <div class="space-y-4">
            <h2 class="font-display text-2xl sm:text-3xl font-normal text-parchment">Sample kraters</h2>
            ${renderLaunchesTableSection({ heading: 'Sample kraters', showViewToggle: true, compactHeader: true })}
          </div>
        `, { standIn: true })}
      </div>
    `;
}
