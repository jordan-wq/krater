// The pool price of one basket over time: one line, in HYPE, with a readout under the pointer or the arrow keys.
// The price holds between trades, so the line is drawn in steps.
import { esc, isNum, num, shortWhen } from './html';

export const RANGES = { day: { label: '24 hours', seconds: 86_400 }, week: { label: '7 days', seconds: 7 * 86_400 } };

/** What is on screen now, by basket, for the readout. */
const shown = new Map();
export const remember = (id, model) => shown.set(id, model);

/** Points from the first known price in the range up to now. `price` is the live pool price. */
export function chartModel(history, price, now, range) {
  const start = now - RANGES[range].seconds;
  const all = history.points.filter((p) => Array.isArray(p) && isNum(p[0]) && isNum(p[1]) && p[0] <= now);
  const before = all.findLast(([t]) => t <= start)?.[1] ?? (range === 'day' ? history.dayAgoHype : null);
  const points = all.filter(([t]) => t > start);
  if (isNum(before)) points.unshift([start, before]);
  if (isNum(price) && points.length > 0) points.push([now, price]);
  if (points.length < 2 || points.at(-1)[0] <= points[0][0]) return null;

  const values = points.map((p) => p[1]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  // Round steps for the scale, and some room when the price never moved.
  const span = high - low || high * 0.02;
  const size = 10 ** Math.floor(Math.log10(span / 3));
  const step = [1, 2, 5, 10].map((m) => m * size).find((s) => span / s <= 4);
  const bottom = Math.floor((high === low ? low - span / 2 : low) / step);
  const top = Math.ceil((high === low ? high + span / 2 : high) / step);
  const ticks = Array.from({ length: top - bottom + 1 }, (_, i) => (bottom + i) * step);
  return {
    points, low, high, ticks, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)),
    from: points[0][0], to: points.at(-1)[0], late: !isNum(before),
    x: (t) => ((t - points[0][0]) / (points.at(-1)[0] - points[0][0])) * 100,
    y: (v) => (1 - (v - ticks[0]) / (ticks.at(-1) - ticks[0])) * 100,
  };
}

export const linePath = (m) => m.points.map(([t, v], i) => (i === 0 ? `M${m.x(t).toFixed(2)} ${m.y(v).toFixed(2)}` : `H${m.x(t).toFixed(2)}V${m.y(v).toFixed(2)}`)).join('');

const svg = (m, color) => `
  <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="absolute inset-0 w-full h-full overflow-visible" aria-hidden="true">
    <path d="${linePath(m)}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"></path>
  </svg>
`;

const LINE = '#6EF2C4';

/** The small line on a card. The figures beside it say the same in words. */
export const sparkline = (m) => `<div class="relative h-9 w-full py-1" aria-hidden="true">${svg(m, LINE)}</div>`;

export function chart(id, m, range) {
  remember(id, m);
  const words = `Pool price over ${RANGES[range].label}, in HYPE. Lowest ${num(m.low)}, highest ${num(m.high)}, latest ${num(m.points.at(-1)[1])}. Use the left and right arrow keys to read single points.`;
  return `
    <div class="flex gap-2 text-[11px] text-ash tnum">
      <div class="relative flex-1 min-w-0 h-56 rounded-sm cursor-crosshair" data-chart="${esc(id)}" data-focus="chart" tabindex="0" role="img" aria-label="${esc(words)}">
        ${m.ticks.map((v) => `<div class="absolute inset-x-0 border-t border-ash/15" style="top:${m.y(v)}%"></div>`).join('')}
        ${svg(m, LINE)}
        <div data-chart-line class="absolute inset-y-0 w-px bg-ash/60 pointer-events-none" hidden></div>
        <div data-chart-dot class="absolute w-2.5 h-2.5 -ml-[5px] -mt-[5px] rounded-full border-2 border-basalt pointer-events-none" style="background-color:${LINE}" hidden></div>
        <div data-chart-tip class="absolute top-0 z-10 px-2.5 py-1.5 rounded-md bg-obsidian border border-ash/30 whitespace-nowrap pointer-events-none" role="status" hidden></div>
      </div>
      <div class="relative w-14 shrink-0" aria-hidden="true">
        ${m.ticks.map((v) => `<span class="absolute left-0 -translate-y-1/2" style="top:${m.y(v)}%">${v.toFixed(m.digits)}</span>`).join('')}
      </div>
    </div>
    <div class="flex justify-between gap-2 pr-16 text-[11px] text-ash tnum" aria-hidden="true">
      <span>${esc(shortWhen(m.from))}</span><span>${esc(shortWhen(m.to))}</span>
    </div>
  `;
}

/** Adds the readout to every chart inside `root`. Returns a function to call after each redraw, which clears it. */
export function watchCharts(root, signal) {
  // Where the readout is: a share of the width under the pointer, or a point picked with the keys.
  let at = null;

  function draw() {
    const el = at && root.querySelector(`[data-chart="${CSS.escape(at.id)}"]`);
    const m = at && shown.get(at.id);
    if (!el || !m) return;
    const time = at.index === undefined ? m.from + at.part * (m.to - m.from) : m.points[Math.min(at.index, m.points.length - 1)][0];
    const value = m.points.findLast((p) => p[0] <= time)?.[1] ?? m.points[0][1];
    const [line, dot, tip] = ['line', 'dot', 'tip'].map((n) => el.querySelector(`[data-chart-${n}]`));
    const x = m.x(time);
    line.style.left = `${x}%`;
    dot.style.left = `${x}%`;
    dot.style.top = `${m.y(value)}%`;
    tip.innerHTML = `<div class="text-sm font-semibold text-parchment">${num(value)} HYPE</div><div>${esc(shortWhen(time))}</div>`;
    tip.style.left = x < 50 ? `calc(${x}% + 12px)` : 'auto';
    tip.style.right = x < 50 ? 'auto' : `calc(${100 - x}% + 12px)`;
    for (const n of [line, dot, tip]) n.hidden = false;
  }

  function clear() {
    at = null;
    for (const n of root.querySelectorAll('[data-chart-line], [data-chart-dot], [data-chart-tip]')) n.hidden = true;
  }

  const move = (event) => {
    const el = event.target.closest?.('[data-chart]');
    if (!el) {
      if (at && at.index === undefined) clear();
      return;
    }
    const box = el.getBoundingClientRect();
    at = { id: el.dataset.chart, part: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) };
    draw();
  };
  root.addEventListener('pointermove', move, { signal });
  root.addEventListener('pointerdown', move, { signal });
  root.addEventListener('pointerleave', () => { if (at?.index === undefined) clear(); }, { signal });
  root.addEventListener('focusout', (event) => { if (event.target.closest?.('[data-chart]')) clear(); }, { signal });
  root.addEventListener('keydown', (event) => {
    const id = event.target.dataset?.chart;
    const m = shown.get(id);
    if (!m || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const last = m.points.length - 1;
    const now = at?.id === id && at.index !== undefined ? at.index : last + (event.key === 'ArrowLeft' ? 1 : 0);
    at = { id, index: Math.max(0, Math.min(last, now + (event.key === 'ArrowLeft' ? -1 : 1))) };
    draw();
  }, { signal });

  return draw;
}
