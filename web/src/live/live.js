// Joins the store to the page. engine.js draws empty `data-live` slots; only those slots (and the ticker and
// network badge) are redrawn when new data arrives, so the search box and the launch form are never touched.
import { SITE } from '../site';
import { blockNo, esc, when } from './html';
import { BASKET_IDS, isAddress } from './ids';
import { patch } from './patch';
import { RANGES, watchCharts } from './chart';
import { KINDS } from './home-data';
import { homeActivityView, homeBasketsView, homeCheckView, homeNumbersView } from './home-views';
import { BASKETS, createStore, HISTORY, HISTORY_ACTIVITY } from './store';
import { depthPanel } from './depth-panel';
import { basketsView, basketView, launchesView, launchView, networkName, recordersView, statsView, tickerView } from './views';

const HOME_LIMIT = SITE.launchesOnHome;
const PAGE_LIMIT = SITE.launchesPerPage;

/** `onPaint` runs after each redraw (Home starts its animations there). */
export function createLive({ mainEl, signal, vessel, canUseMix, actions, onPaint }) {
  const drawn = new WeakMap();
  const baskets = new Map();
  let offset = 0;
  let network = null;
  let range = 'day';
  // What is chosen on Home. `held` keeps the trades that were on screen when Pause was pressed.
  const home = { basket: BASKET_IDS[0], kind: 'all', held: null, known: null };
  const redrawReadout = watchCharts(mainEl, signal);

  const store = createStore((entry) => {
    if (entry.view.network) network = entry.view.network;
    paint();
  });

  const launchesUrl = (variant) =>
    variant === 'explore' ? `/api/launches?offset=${offset}&limit=${PAGE_LIMIT}` : `/api/launches?offset=0&limit=${HOME_LIMIT}`;

  function urlsFor(slot) {
    const { live, id, variant } = slot.dataset;
    if (live === 'stats') return [BASKETS, launchesUrl('home')];
    if (live === 'baskets') return [BASKETS, HISTORY];
    if (live === 'basket') return BASKET_IDS.includes(id) ? [BASKETS, `${HISTORY}/${id}`, `/api/depth/${id}`] : [];
    if (live === 'launches') return [launchesUrl(variant)];
    if (live === 'launch') return isAddress(id) ? [`/api/launches/${id}`] : [];
    if (live === 'recorders') return ['/api/recorders'];
    if (live === 'home-numbers' || live === 'home-activity') return [BASKETS, HISTORY_ACTIVITY];
    if (live === 'home-baskets') return [BASKETS, HISTORY_ACTIVITY, `${HISTORY}/${home.basket}`];
    if (live === 'home-check') return [BASKETS];
    return [];
  }

  function homeActivity(vm, history) {
    const shown = home.held ?? history;
    const html = homeActivityView(vm, shown, { kind: home.kind, paused: !!home.held, known: home.known, url: HISTORY_ACTIVITY });
    if (shown.phase === 'ready') home.known = new Set(Object.values(shown.data).flatMap((h) => h.activity ?? []).map((a) => `${a.tx}-${a.logIndex}`));
    return html;
  }

  function render({ live: type, variant, id }, views, url) {
    const [vm, second, third] = views;
    if (type === 'home-numbers') return homeNumbersView(vm, second);
    if (type === 'home-baskets') return homeBasketsView(vm, second, third, { id: home.basket, range, urls: urlsFor({ dataset: { live: type } }) });
    if (type === 'home-activity') return homeActivity(vm, second);
    if (type === 'home-check') return homeCheckView(vm, { id: home.basket });
    if (type === 'stats') return statsView(vm, second);
    if (type === 'baskets') return basketsView(vm, url, { quiet: variant === 'home', history: second });
    if (type === 'basket') {
      const b = vm.phase === 'ready' ? vm.data.items.find((i) => i.id === id)?.basket : null;
      if (b) baskets.set(id, b);
      return basketView(vm, url, { id, canUseMix, history: second, historyUrl: `${HISTORY}/${id}`, range, depth: third && depthPanel(third, `/api/depth/${id}`) });
    }
    if (type === 'launches') return launchesView(vm, url, { vessel, paged: variant === 'explore', quiet: variant === 'home' });
    if (type === 'launch') return launchView(vm, url, { vessel });
    return recordersView(vm, url);
  }

  // Redraw only when the data changed, and keep focus on the same control.
  function replace(el, signature, html) {
    if (drawn.get(el) === signature) return;
    drawn.set(el, signature);
    const key = el.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    patch(el, html());
    if (key && document.activeElement?.dataset.focus !== key) [...el.querySelectorAll('[data-focus]')].find((n) => n.dataset.focus === key)?.focus({ preventScroll: true });
  }

  // An answer with an unexpected shape must not take the rest of the page down.
  function safely(url, draw) {
    try {
      return draw();
    } catch (error) {
      console.error('Could not draw', url, error);
      return '<div class="card-surface p-5"><p class="text-sm text-ash">This section could not be shown. No figures are shown in its place.</p></div>';
    }
  }

  function paintChrome() {
    const vm = store.view(BASKETS);
    const track = document.getElementById('top-ticker-track');
    if (track) {
      replace(track, JSON.stringify(vm), () => safely(BASKETS, () => {
        const ticker = tickerView(vm);
        track.classList.toggle('is-still', ticker.still);
        return ticker.html;
      }));
    }
    const name = networkName(network);
    const label = document.getElementById('network-pill-label');
    if (label) label.textContent = name;
    document.getElementById('network-pill-btn')?.setAttribute('aria-label', `Network status: ${name}`);
    const dot = document.getElementById('network-pill-dot');
    if (dot) {
      const tone = vm.phase === 'ready' ? (vm.old ? 'bg-amberMuted' : 'bg-mint') : vm.phase === 'loading' ? 'bg-ash' : 'bg-redMuted';
      dot.className = `w-1.5 h-1.5 rounded-full shrink-0 ${tone}`;
    }
    const banner = document.getElementById('live-network-banner');
    if (banner) banner.hidden = network !== 'local-fork';
  }

  function paint() {
    for (const slot of mainEl.querySelectorAll('[data-live]')) {
      const urls = urlsFor(slot);
      if (urls.length === 0) continue;
      const views = urls.map((url) => store.view(url));
      replace(slot, JSON.stringify([slot.dataset.id, range, home.basket, home.kind, !!home.held, urls, views]), () => safely(urls[0], () => render(slot.dataset, views, urls[0])));
    }
    redrawReadout();
    onPaint?.();
    hideStandIns();
    paintChrome();
  }

  let sawLaunches = false;

  // Once real launches exist, the made-up ones standing in for them go away.
  function hideStandIns() {
    const urls = [...mainEl.querySelectorAll('[data-live="launches"]')].flatMap(urlsFor);
    const views = urls.map((url) => store.view(url));
    const ready = views.filter((vm) => vm.phase === 'ready');
    // While another page of launches loads, keep the made-up ones hidden. A ready answer with none clears it.
    if (ready.some((vm) => Number(vm.data.total) > 0)) sawLaunches = true;
    else if (ready.length > 0) sawLaunches = false;
    const real = SITE.hideSamplesOnceLaunchesExist && sawLaunches;
    for (const zone of mainEl.querySelectorAll('[data-stand-in]')) zone.hidden = real;
  }

  /** Call after each page draw. */
  function attach() {
    home.held = null;
    home.known = null;
    want();
  }

  function want() {
    store.want([BASKETS, ...[...mainEl.querySelectorAll('[data-live]')].flatMap(urlsFor)]);
    paint();
  }

  mainEl.addEventListener('click', (event) => {
    const el = event.target.closest('[data-live-action]');
    if (!el) return;
    const { liveAction, url, id, address, value, label, route } = el.dataset;
    if (liveAction === 'retry') store.retry(url);
    else if (liveAction === 'open-basket' && BASKET_IDS.includes(id)) actions.openBasket(id);
    else if (liveAction === 'open-launch' && isAddress(address)) actions.openLaunch(address);
    else if (liveAction === 'copy') actions.copy(value, label);
    else if (liveAction === 'nav') actions.navigate(route);
    else if (liveAction === 'start-mix' && baskets.has(id)) actions.startMix(baskets.get(id));
    else if (liveAction === 'range' && Object.hasOwn(RANGES, value)) {
      range = value;
      paint();
    } else if (liveAction === 'home-basket' && BASKET_IDS.includes(id)) {
      home.basket = id;
      want();
    } else if (liveAction === 'home-kind' && (value === 'all' || Object.hasOwn(KINDS, value))) {
      home.kind = value;
      home.known = null;
      paint();
    } else if (liveAction === 'home-pause') {
      const now = store.view(HISTORY_ACTIVITY);
      home.held = home.held || now.phase !== 'ready' ? null : now;
      paint();
    } else if (liveAction === 'page') {
      offset = Math.max(0, Number(el.dataset.offset) || 0);
      attach();
    }
  }, { signal });

  // Arrow keys move between the basket tabs on Home.
  mainEl.addEventListener('keydown', (event) => {
    const tab = event.target.closest?.('[data-live-action="home-basket"]');
    if (!tab) return;
    const at = BASKET_IDS.indexOf(tab.dataset.id);
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: BASKET_IDS.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    home.basket = BASKET_IDS.at(to % BASKET_IDS.length);
    want();
    mainEl.querySelector(`#tab-${home.basket}`)?.focus({ preventScroll: true });
  }, { signal });

  document.getElementById('top-ticker-bar')?.addEventListener('click', (event) => {
    const id = event.target.closest('[data-ticker-basket]')?.dataset.tickerBasket;
    if (BASKET_IDS.includes(id)) actions.openBasket(id);
  }, { signal });

  /** The dialog behind the network badge. */
  function networkSummary() {
    const vm = store.view(BASKETS);
    const status = vm.phase === 'ready'
      ? `${vm.old ? 'Old reading' : 'Last read worked'}: block ${blockNo(vm.read?.block)}, ${esc(when(vm.read?.time))}.`
      : vm.phase === 'loading' ? 'Reading the chain...' : `The chain could not be read. ${esc(vm.message || '')}`;
    return {
      title: networkName(network),
      body: `
        ${network === 'local-fork' ? '<p class="text-sm text-amberMuted font-semibold">This is a local test copy of Elysium, not the real network.</p>' : ''}
        <p class="text-sm text-parchment live-text">${status}</p>
      `,
    };
  }

  signal.addEventListener('abort', () => store.stop(), { once: true });

  return { attach, networkSummary };
}
