// Home page: address / . The founder's page of 2026-12-07.
// Its planned parts (KRATER, roadmap, launches) are files in ../planned and are switched on and off in src/site.js.
// Live figures are drawn by src/live/home-views.js into the data-live slots. Styles: app/home.css, only inside .home.
import { SITE } from '../../site';
import { mountScenes } from '../shared/scene';

// The seal appears once, at the top.
const MARK = `<svg class="mark" viewBox="0 0 240 224" fill="none" aria-hidden="true">
  <circle cx="120" cy="112" r="98" stroke="#F3ECE0" stroke-width="6"/>
  <path d="M68 88C68 74 42 74 42 92c0 11 10 18 20 28l24 26M172 88c0-14 26-14 26 4 0 11-10 18-20 28l-24 26" stroke="#F3ECE0" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
  <polygon points="69,76 171,76 165,90 75,90" fill="#F3ECE0"/><polygon points="77,96 163,96 157,110 83,110" fill="#F3ECE0"/>
  <polygon points="85,116 155,116 149,130 91,130" fill="#F3ECE0"/><polygon points="94,136 146,136 139,149 101,149" fill="#F3ECE0"/>
  <path d="M107 156h26l4 10 20 9c3 1.5 2 5-2 5H85c-4 0-5-3.5-2-5l20-9z" fill="#F3ECE0"/>
</svg>`;

const PICTURE = '/brand/hero-water.jpg';
const scene = (name, lazy = '') => `<div class="scene" data-scene="${name}" aria-hidden="true"><img src="${PICTURE}" alt="" ${lazy}/><canvas></canvas></div>`;
const lines = (all) => all.map((l) => `<span class="line"><span>${l}</span></span>`).join(' ');

/** Menu entries for the sections that are on the page. */
export const homeLinks = ({ krater, roadmap, launches }) => [
  ['baskets', 'Baskets'],
  ...(krater ? krater.nav : []),
  ...(roadmap ? [roadmap.nav] : []),
  ...(launches ? [launches.nav] : []),
  ['activity', 'Activity'],
  ['check', 'Check it'],
];
const anchors = (parts) => homeLinks(parts).map(([id, label]) => `<a href="#${id}">${label}</a>`).join('');

export const renderHomeTop = (parts) => `
  <a class="skip" href="#app-main">Skip to content</a>
  <p class="notice"><span><strong>${SITE.banner.strong}</strong> Not audited. No wallet or transactions yet.${parts.krater ? ` ${parts.krater.notice}` : ''}</span></p>
  <header class="bar">
    <a class="brand" href="#hero" aria-label="${SITE.name}, to the top">${MARK}<span>${SITE.name}</span></a>
    <nav id="home-menu" aria-label="Sections">${anchors(parts)}</nav>
    <a class="btn btn-small" href="#baskets">Explore baskets</a>
    <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="home-menu"><span class="sr">Menu</span><i></i><i></i></button>
  </header>
`;

const hero = (krater) => `
  <section id="hero" class="hero" aria-labelledby="hero-title">
    ${scene('hero')}
    <h1 id="hero-title">${lines(krater ? krater.title : ['See what', 'is <em>inside</em>.'])}</h1>
    <div class="hero-copy">
      ${krater ? krater.heroTag : ''}
      <p>${krater ? krater.heroText : 'A basket share holds several tokens at once. Krater shows what each Montra basket holds, its price and its history.'}</p>
      <div class="btn-row">
        <a class="btn" href="#baskets">Explore baskets</a>
        ${krater ? '<a class="btn btn-quiet" href="#hold">How holding would work</a>' : ''}
      </div>
    </div>
    ${krater ? `<p class="hero-risk">${krater.risk}</p>` : ''}
  </section>
`;

const numbers = `
  <section id="numbers" class="numbers" aria-label="Live figures"><dl class="wrap" data-live="home-numbers"></dl></section>
`;

const baskets = `
  <section id="baskets" class="wrap section" aria-labelledby="baskets-title">
    <div class="head"><h2 id="baskets-title">One share, a whole&nbsp;basket.</h2>
      <p>Baskets are made on Montra. Each share holds a set of tokens, and its price tends to move with them. Pick one and look inside.</p></div>
    <div data-live="home-baskets"></div>
    <p class="foot-note">Read from the chain. Changes and charts are in HYPE. Dollar figures are about right, not exact: they use the price of HYPE in one HYPE/USDC pool. The value inside is what selling the tokens would bring now, after fees, and the pool price can be above or below it. Past prices say nothing about future ones.</p>
    <p class="foot-note">Stock tokens are not the stocks, and their issuers can freeze them. Krater does not represent the companies whose names and logos are shown, and none of them endorses Montra or Krater.</p>
  </section>
`;

const activity = `
  <section id="activity" class="wrap section" aria-labelledby="activity-title">
    <div class="head"><h2 id="activity-title">What just&nbsp;happened.</h2><p>Trades of the baskets above, and shares being made or turned back into tokens.</p></div>
    <div class="panel feed" data-live="home-activity"></div>
    <p class="foot-note">From the newest 40 events of each basket in the last 7 days. One transaction can make shares and sell them, so it can appear twice. Trades by bots count too.</p>
  </section>
`;

const check = (krater) => `
  <section id="check" class="wrap section check" aria-labelledby="check-title">
    <div class="check-text"><h2 id="check-title">Check it&nbsp;yourself.</h2>
      <p>Every live figure we show should be one you can look up on the chain. Compare the addresses here with what you see in the explorer. They are for the basket chosen above.</p>
      ${krater ? krater.trust : ''}</div>
    <dl class="addresses"><div class="live-rows" data-live="home-check"></div>${krater ? krater.checkRow : ''}</dl>
  </section>
`;

const closing = `
  <section id="closing" class="closing" aria-labelledby="closing-title">
    ${scene('water', 'loading="lazy" ')}
    <h2 id="closing-title">Look inside&nbsp;first.</h2>
    <a class="btn" href="#baskets">Explore baskets</a>
  </section>
`;

export const renderHomeView = ({ krater, roadmap, launches }) => `
  <div class="home">
    ${hero(krater)}${numbers}${baskets}${krater ? krater.render() : ''}${roadmap ? roadmap.render(krater) : ''}${launches ? launches.render() : ''}${activity}${check(krater)}${closing}
  </div>
`;

/** The other pages of the site, once each, without Home itself. */
function pageLinks() {
  const seen = new Set(['home']);
  return [...SITE.nav, ...SITE.footerLinks]
    .filter(({ page }) => page && !seen.has(page) && seen.add(page))
    .map(({ page, label }) => `<button type="button" data-nav="${page}">${label}</button>`).join('');
}

export const renderHomeBottom = (parts) => `
  <footer class="wrap footer">
    <div>
      <a class="brand-foot" href="#hero" aria-label="${SITE.name}, to the top">${SITE.name}</a>
      <p>${SITE.footerNote}</p>
      <p>Not audited. Nothing here is advice to buy or sell.</p>
      <p>${SITE.copyright}</p>
    </div>
    <div class="footer-links">
      <nav aria-label="Sections of this page">${anchors(parts)}</nav>
      <nav aria-label="Other pages">${pageLinks()}</nav>
    </div>
  </footer>
`;

// ------------------------------------------------------------------ behaviour

function countUp(el, digits, delay) {
  const end = Number(el.dataset.count);
  const text = (n) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const start = performance.now() + delay;
  let written = el.textContent = text(0);
  const run = (now) => {
    // A new reading was drawn meanwhile: leave it alone.
    if (!el.isConnected || el.textContent !== written) return;
    const t = Math.min(1, Math.max(0, (now - start) / 1150));
    written = el.textContent = text(end * (1 - (1 - t) ** 4));
    if (t < 1) requestAnimationFrame(run);
  };
  requestAnimationFrame(run);
}

/**
 * Starts Home: menu, scenes and animations. `top`, `main` and `bottom` hold the three pieces drawn above.
 * Returns `painted`, to call after live figures were drawn, and `stop`, to call before another page is shown.
 */
export function mountHome({ top, main, bottom, parts, moving, navigate }) {
  const leaving = new AbortController();
  const { signal } = leaving;
  const observers = [];
  const listen = (target, type, fn, options) => target.addEventListener(type, fn, { ...options, signal });
  const whenSeen = (el, rootMargin, fn) => {
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      fn();
    }, { rootMargin });
    io.observe(el);
    observers.push(io);
  };
  document.body.classList.add('on-home');
  document.body.classList.toggle('home-motion', moving);

  // Menu
  const bar = top.querySelector('.bar');
  const toggle = top.querySelector('.menu-toggle');
  const open = (on) => { bar.classList.toggle('open', on); toggle.setAttribute('aria-expanded', on); };
  listen(toggle, 'click', () => open(!bar.classList.contains('open')));
  listen(top, 'click', (e) => { if (e.target.closest('nav a')) open(false); });
  listen(document, 'keydown', (e) => {
    if (e.key !== 'Escape' || !bar.classList.contains('open')) return;
    open(false);
    toggle.focus();
  });
  listen(document, 'pointerdown', (e) => { if (!e.target.closest('.bar')) open(false); });
  const onScroll = () => bar.classList.toggle('solid', scrollY > innerHeight * 0.55);
  listen(window, 'scroll', onScroll, { passive: true });
  onScroll();
  listen(bottom, 'click', (e) => {
    const page = e.target.closest('[data-nav]')?.dataset.nav;
    if (page) navigate(page);
  });

  const links = new Map([...top.querySelectorAll('nav a')].map((a) => [a.hash.slice(1), a]));
  const current = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) links.get(e.target.id)?.removeAttribute('aria-current');
      else links.get(e.target.id)?.setAttribute('aria-current', 'true');
    }
  }, { rootMargin: '-45% 0px -54% 0px' });
  main.querySelectorAll('section[id]').forEach((s) => current.observe(s));
  observers.push(current);

  // Planned parts and scenes
  const stopPlan = parts.krater?.bind(main, moving);
  const stopScenes = mountScenes(main, !moving);
  const road = main.querySelector('#roadmap ol');
  if (road && moving) {
    road.classList.add('wait');
    whenSeen(road, '0px 0px -18% 0px', () => road.classList.remove('wait'));
  }

  // Live figures arrive later, so their animations wait for both the figures and the visitor.
  const explorer = main.querySelector('[data-live="home-baskets"]');
  const figures = main.querySelector('[data-live="home-numbers"]');
  const feed = main.querySelector('[data-live="home-activity"]');
  const counted = new Set();
  let explorerSeen = !moving;
  let figuresSeen = false;
  let drawn = '';
  let newest = '';

  function painted() {
    if (!moving) return;
    if (figuresSeen) {
      [...figures.children].forEach((box, i) => {
        const el = box.querySelector('[data-count]');
        if (!el || counted.has(i)) return;
        counted.add(i);
        countUp(el, Number(el.dataset.digits), i * 90);
      });
    }
    // The line and the weights draw themselves once for each basket and period.
    // A basket without trades has no line, but its weights must still appear.
    const shown = explorer.querySelector('.chart, .chart-empty:not([role=status])') && explorer.querySelector('[role=tab][aria-selected=true]');
    const now = shown ? `${shown.dataset.id} ${explorer.querySelector('[data-value][aria-pressed=true]')?.dataset.value}` : '';
    if (explorerSeen && now && now !== drawn) {
      drawn = now;
      explorer.classList.remove('wait', 'draw');
      void explorer.offsetWidth;
      explorer.classList.add('draw');
    }
    // Rows are reused when new ones arrive, so the animation has to be started again.
    const key = feed.querySelector('.fresh') ? feed.querySelector('.rows').textContent : '';
    if (key && key !== newest) {
      feed.querySelectorAll('.fresh').forEach((row) => {
        row.style.animation = 'none';
        void row.offsetWidth;
        row.style.animation = '';
      });
    }
    newest = key;
  }
  if (moving) {
    explorer.classList.add('wait');
    whenSeen(explorer, '0px 0px -30% 0px', () => { explorerSeen = true; painted(); });
    whenSeen(figures, '0px', () => { figuresSeen = true; painted(); });
  }

  return {
    painted,
    stop() {
      leaving.abort();
      observers.forEach((o) => o.disconnect());
      stopPlan?.();
      stopScenes();
      document.body.classList.remove('on-home', 'home-motion');
      top.innerHTML = '';
      bottom.innerHTML = '';
    },
  };
}
