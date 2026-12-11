// The exit depth panel on a basket's page. Every string from the API goes through esc().
import { esc, isNum, readAt } from './html';

/** Two figures, rounded down: a depth is a rough thing and must not be overstated. */
function rough(n) {
  if (!(n > 0)) return '0';
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  return (Math.floor(n / step + 1e-9) * step).toLocaleString('en-US', { maximumSignificantDigits: 2 });
}

const frame = (body) => `
  <section class="card-surface p-4 sm:p-6 space-y-3 min-w-0">
    <h2 class="font-display text-xl font-normal text-parchment">Exit <em class="italic">depth</em></h2>
    <p class="text-sm text-parchment/80">For each token in the basket: how much could be sold at once before you would get 5% less than the current pool price, fees included.</p>
    ${body}
  </section>
`;

const takes = (p) => {
  if (p.isHype) return 'Already HYPE';
  if (!isNum(p.takesHype)) return 'not measured';
  return p.takesHype > 0 ? `${rough(p.takesHype)} HYPE` : 'less than one share holds';
};

export function depthPanel(vm, url) {
  if (vm.phase === 'loading' || /still being read/.test(vm.message || '')) return frame('<p class="text-xs text-ash">Measuring. This can take a minute.</p>');
  if (vm.phase !== 'ready') return frame(`<p class="text-xs text-amberMuted live-text">The pools could not be measured${vm.message ? `: ${esc(vm.message)}` : ''}. No figures are shown in their place.</p>`);
  const d = vm.data;
  const limit = d.thinnest === null
    ? 'Not every part could be measured, so no limit is shown.'
    : d.sharedPool || !isNum(d.shares)
      ? `The thinnest part is ${esc(d.thinnest)}. Several parts sell through the same pool, so selling them together gets less than these figures, and no figure for the whole basket is shown.`
      : `The thinnest part is ${esc(d.thinnest)}: for it, that is about ${rough(d.shares)} shares (about ${rough(d.sharesHype)} HYPE of this basket).`;
  return frame(`
    <ul class="text-sm text-parchment/90 divide-y divide-ash/20">
      ${d.parts.map((p) => `<li class="flex justify-between gap-4 py-1.5"><span class="live-text">${esc(p.symbol)}</span><span class="tnum">${takes(p)}</span></li>`).join('')}
    </ul>
    <p class="text-sm text-parchment live-text">${limit}</p>
    <p class="text-[11px] text-ash">This is a quote, not a test sale, and no promise that you can sell: a paused or frozen token cannot be sold, and some pools run extra code by others that we have not reviewed. Shares must first be redeemed into their tokens. Measured over a few minutes from the block below, usually refreshed hourly, and it can change in a moment. Krater offers no lending. You can lose money. This is not financial advice.</p>
    <p class="text-[11px] tnum ${vm.old ? 'text-amberMuted' : 'text-ash'}">${vm.old ? 'Old read' : 'Read'}: ${esc(readAt(vm.read))}</p>
  `);
}
