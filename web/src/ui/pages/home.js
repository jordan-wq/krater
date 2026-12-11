// Home page: address / . The founder's page of 2026-12-07.
// Its parts about KRATER, the roadmap and open launches are files in ../planned and are switched on and off in src/site.js.
// Live figures are drawn by src/live/home-views.js into the data-live slots. Styles: app/home.css, only inside .home.
import { SITE } from '../../site';
import { MARK } from '../shared/mark';
import { mountScenes } from '../shared/scene';

const PICTURE = '/brand/hero-water.jpg';
const scene = (name, lazy = '') => `<div class="scene" data-scene="${name}" aria-hidden="true"><img src="${PICTURE}" alt="" ${lazy}/><canvas></canvas></div>`;
const lines = (all) => all.map((l) => `<span class="line"><span>${l}</span></span>`).join(' ');

/** Menu entries for the sections that are on the page. */
export const homeLinks = ({ krater, roadmap, launches }) => [
  ['baskets', 'Baskets'],
  ...(krater ? krater.nav : []),
  ...(launches ? [launches.nav] : []),
  ...(roadmap ? [roadmap.nav] : []),
  ['build', 'How it is built'],
  ['activity', 'Activity'],
  ['check', 'Check it'],
];
const anchors = (parts) => homeLinks(parts).map(([id, label]) => `<a href="#${id}">${label}</a>`).join('');

export const renderHomeTop = (parts) => `
  <a class="skip" href="#app-main">Skip to content</a>
  <p class="notice"><span><strong>${SITE.banner.strong}</strong> ${SITE.banner.text}</span></p>
  <header class="bar">
    <a class="brand" href="#hero" aria-label="${SITE.name}, to the top">${MARK}<span>${SITE.name}</span></a>
    <nav id="home-menu" aria-label="Sections">${anchors(parts)}</nav>
    <a class="btn btn-small" href="#baskets">Explore baskets</a>
    <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="home-menu"><span class="sr">Menu</span><i></i><i></i></button>
  </header>
`;

const hero = (krater, launches) => `
  <section id="hero" class="hero" aria-labelledby="hero-title">
    ${scene('hero')}
    <h1 id="hero-title">${lines(krater ? krater.title : ['See what', 'is <em>inside</em>.'])}</h1>
    <div class="hero-copy">
      ${krater ? krater.heroTag : launches ? launches.heroTag : ''}
      <p>${krater ? krater.heroText : 'A basket share holds several tokens at once. Krater shows what each Montra basket holds, its price and its history.'}</p>
      <div class="btn-row">
        <a class="btn" href="#baskets">Explore baskets</a>
        ${krater ? '<a class="btn btn-quiet" href="#hold">How holding works</a>' : ''}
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

// What runs today, what is built, what comes next, and what it all stands on. Sources: docs/KRATER.md and
// docs/REFERENCE.md (Montra, Elysium, "Speed"). Every line must stay true; say "not live" until it is.
const build = (krater) => `
  <section id="build" class="wrap section build" aria-labelledby="build-title">
    <div class="head"><h2 id="build-title">How it is&nbsp;built.</h2>
      <p>Krater runs on Elysium and builds on Montra’s baskets and their Uniswap v4 pools. It does not copy them or open pools of its own. Here is what runs today, what comes next, and the parts underneath.</p></div>
    <div class="build-grid">
      <article class="panel build-card">
        <p class="when"><span class="tag tag-live">Live on this site</span></p>
        <h3>Basket figures</h3>
        <ul>
          <li>What one share of each basket holds, asked from the basket itself with Montra’s <code>previewRedeem</code>.</li>
          <li>Each token is priced by what selling it would bring now, from a pool quote. Never from the basket’s own pool.</li>
          <li>All prices are read together at one block, about every 3 seconds, so every figure is from the same moment.</li>
          <li>Before showing anything, the site checks each Montra contract’s code against the known version.</li>
          <li>If any token has no usable price, there is no total. Old readings are marked old.</li>
          <li>Trades, mints and redeems come straight from the chain’s event logs.</li>
        </ul>
      </article>
      ${krater ? krater.build.card : ''}
      <article class="panel build-card">
        <p class="when"><span class="tag tag-soon">Planned</span></p>
        <h3>What comes next, in order</h3>
        <ol>
          <li><b>Cheaper buying.</b> Compare a basket’s pool with minting new shares through Montra’s <code>zapIn</code>, take whichever gives more shares per HYPE, and show the gap.</li>
          <li><b>Value and exit depth.</b> Our CompositeValuer prices a share from what it redeems for, and gives no value if any token has no price. Built and tested, not deployed. A panel showing how much could really be sold is built, not live.</li>
          <li><b>A smoother exit.</b> Collect waiting rewards, leave through <code>zapOut</code> or <code>redeem</code>, turn WHYPE back into HYPE, and skip a frozen token, saying first that its slice is lost.</li>
          <li><b>Vaults and borrowing against baskets.</b> Later. Each needs its own go-ahead first.</li>
        </ol>
        <p class="build-note">No dates. Each step starts when the one before it works, and plans can change.</p>
      </article>
    </div>
    <h3 class="build-sub">The parts underneath</h3>
    <dl class="build-parts">
      <div><dt>Elysium</dt><dd>The chain Krater runs on (chain 99901), connected to Hyperliquid. New blocks every 100 to 200 ms, fees paid in HYPE.</dd></div>
      <div><dt>Montra baskets</dt><dd>One share holds a fixed set of tokens. Anyone can mint or redeem. Recipes never change, and there is no owner, fee or pause.</dd></div>
      <div><dt>Montra’s zap</dt><dd>Buys or sells a whole basket for HYPE in one step (<code>zapIn</code>, <code>zapOut</code>).</dd></div>
      <div><dt>Uniswap v4</dt><dd>The pools where baskets and Montra tokens trade.</dd></div>
      <div><dt>WHYPE</dt><dd>Wrapped HYPE. Redeeming a basket pays WHYPE, which turns back into HYPE one for one.</dd></div>
      <div><dt>Multicall3</dt><dd>Reads many figures in one call at one block. The site uses it only if its code matches the published version.</dd></div>
      ${krater ? krater.build.parts : ''}
      <div><dt>HyperCore</dt><dd>Hyperliquid’s order books. Not open to Elysium contracts yet. If it opens, prices from it would go in a separate part that stops when its data is old. On hold.</dd></div>
    </dl>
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
    ${hero(krater, launches)}${numbers}${baskets}${krater ? krater.render() : ''}${launches ? launches.render() : ''}${roadmap ? roadmap.render(krater) : ''}${build(krater)}${activity}${check(krater)}${closing}
  </div>
`;

/** The other pages of the site, once each, without Home itself. */
function pageLinks() {
  const seen = new Set(['home']);
  return [...SITE.nav, ...SITE.footerLinks]
    .filter(({ page }) => page && (SITE.showWallet || page !== 'portfolio') && !seen.has(page) && seen.add(page))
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

  // KRATER part and scenes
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
