// The "nothing here" page.
import { renderVesselSVG } from '../shared/vessel';

export function render404View() {
  return `
      <div class="max-w-lg mx-auto py-12">
        <div class="card-surface p-8 sm:p-10 text-center space-y-6">
          <div class="flex justify-center">
            <div class="transform -rotate-[68deg] opacity-90" aria-hidden="true">
              ${renderVesselSVG({ fillPct: 0, state: 'waiting', size: 120 })}
            </div>
          </div>
          <div class="space-y-2">
            <div class="tnum text-xs uppercase tracking-wider text-ash">Error 404 · Empty vessel</div>
            <h1 class="font-display text-4xl font-normal text-parchment">Nothing in this <em class="italic">krater</em></h1>
            <p class="text-sm text-ash">The page or token address you looked for is not here.</p>
          </div>
          <div class="flex flex-wrap justify-center gap-3">
            <button type="button" data-nav="home" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">Back to Home</button>
            <button type="button" data-nav="explore" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">Explore kraters</button>
          </div>
        </div>
      </div>
    `;
}
