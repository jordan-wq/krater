// Starts the site: header and footer buttons, and which page to show. Each page is a file in ./pages,
// pieces used by several pages are in ./shared. Pages are HTML strings drawn into #app-main.
// Anything a person can type must go through esc() before it reaches a template.
// Figures read from the chain are drawn by ../live into `data-live` slots. Everything else here that looks
// like a figure is made up and must be marked Sample.
import { BASKET_IDS, isAddress } from '../live/ids';
import { createLive } from '../live/live';
import { SITE } from '../site';
import { SHOW_DEV_TOOLS } from './dev-only';
import { bindBasket, renderFeaturedBasketView } from './pages/basket';
import { bindDesignSystem, renderDesignSystemView } from './pages/design-system';
import { bindDocs, renderDocsView } from './pages/docs';
import { renderExploreView } from './pages/explore';
import { mountHome, renderHomeBottom, renderHomeTop, renderHomeView } from './pages/home';
import { bindHowItWorks, renderHowItWorksView } from './pages/how-it-works';
import { bindKrater, renderKraterPage } from './pages/krater';
import { bindLaunchHome, renderLaunchHomeView } from './pages/launch-home';
import { bindLaunch, mixTokens, renderLaunchView, startMix } from './pages/launch-form';
import { render404View } from './pages/not-found';
import { renderLaunchPageView } from './pages/launch-detail';
import { bindPortfolio, renderPortfolioPage } from './pages/portfolio';
import { renderRisksView } from './pages/risks';
import { renderNetworkStatusView } from './pages/status';
// next.config.ts replaces these three with planned/off.js when they are switched off in src/site.js.
import krater from './planned/krater';
import launches from './planned/launches';
import roadmap from './planned/roadmap';
import { KRATERS } from './sample-data';
import { bindKratersTable } from './shared/kraters-table';
import { bindCopyAndExternal, bindKraterLinks, bindPageLinks } from './shared/links';
import { closeModal, copyText, openModal, showToast, startPopups } from './shared/popups';
import { resetState, state } from './shared/state';
import { renderVesselSVG } from './shared/vessel';

export function mountPreview() {
  const listeners = new AbortController();
  const { signal } = listeners;
  const listen = (target, type, fn) => target.addEventListener(type, fn, { signal });
  resetState();
  const stopPopups = startPopups(listen);

  const mainEl = document.getElementById('app-main');
  const homeTop = document.getElementById('home-top');
  const homeBottom = document.getElementById('home-bottom');
  const homeParts = { krater, roadmap, launches };
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Home while it is on screen. It has its own top bar, scenes and timers.
  let home = null;
  let drawnPath = '';
  const walletBtn = document.getElementById('wallet-btn');
  const networkPillBtn = document.getElementById('network-pill-btn');

  document.getElementById('header-logo-vessel').innerHTML = renderVesselSVG({ fillPct: 64, state: 'filling', size: 28 });

  function updateNavHighlights() {
    document.querySelectorAll('.nav-link').forEach(btn => {
      const active = btn.dataset.nav === state.route;
      btn.classList.toggle('text-parchment', active);
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('text-ash', !active);
    });
    document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
      const active = btn.dataset.nav === state.route;
      btn.classList.toggle('text-mint', active);
      btn.classList.toggle('text-ash', !active);
    });
    walletBtn.textContent = state.walletConnected ? state.walletAddress : 'Connect wallet';
  }

  function renderApp() {
    home?.stop();
    home = null;
    drawnPath = window.location.pathname;
    document.body.classList.toggle('force-reduced-motion', state.dsReducedMotion);
    if (SHOW_DEV_TOOLS && state.route === 'design-system') {
      mainEl.innerHTML = renderDesignSystemView();
    } else if (state.route === 'home') {
      homeTop.innerHTML = renderHomeTop(homeParts);
      mainEl.innerHTML = renderHomeView(homeParts);
      homeBottom.innerHTML = renderHomeBottom(homeParts);
      home = mountHome({ top: homeTop, main: mainEl, bottom: homeBottom, parts: homeParts, moving: SITE.homeMotion && !calm.matches && !state.dsReducedMotion, navigate });
    } else if (state.route === 'launch-home') {
      mainEl.innerHTML = renderLaunchHomeView();
    } else if (state.route === 'explore') {
      mainEl.innerHTML = renderExploreView();
    } else if (state.route === 'krater') {
      mainEl.innerHTML = renderKraterPage();
    } else if (state.route === 'launches') {
      mainEl.innerHTML = renderLaunchPageView();
    } else if (state.route === 'launch') {
      mainEl.innerHTML = renderLaunchView();
    } else if (state.route === 'basket') {
      mainEl.innerHTML = renderFeaturedBasketView();
    } else if (state.route === 'portfolio') {
      mainEl.innerHTML = renderPortfolioPage();
    } else if (state.route === 'how-it-works') {
      mainEl.innerHTML = renderHowItWorksView();
    } else if (state.route === 'risks') {
      mainEl.innerHTML = renderRisksView();
    } else if (state.route === 'status') {
      mainEl.innerHTML = renderNetworkStatusView();
    } else if (state.route === 'docs') {
      mainEl.innerHTML = renderDocsView();
    } else if (state.route === 'terms') {
      state.docsSection = 'terms';
      mainEl.innerHTML = renderDocsView();
    } else if (state.route === 'privacy') {
      state.docsSection = 'privacy';
      mainEl.innerHTML = renderDocsView();
    } else {
      mainEl.innerHTML = render404View();
    }
    updateNavHighlights();
    bindViewEvents();
    live.attach();
  }

  const pathFor = (route) => route === 'home' ? '/'
    : route === 'krater' ? `/krater/${state.activeKraterId}`
    : route === 'basket' ? `/basket/${state.activeBasketId}`
    : route === 'launches' ? `/launches/${state.activeLaunch}`
    : `/${route}`;

  function readPath() {
    const [page = 'home', id, extra] = window.location.pathname.split('/').filter(Boolean);
    state.route = page;
    if (extra || (id && !['krater', 'basket', 'launches'].includes(page))) {
      state.route = '404';
      return;
    }
    if (page === 'krater') {
      if (KRATERS.some(k => k.id === id)) state.activeKraterId = id;
      else state.route = '404';
    }
    if (page === 'basket') {
      if (BASKET_IDS.includes(id)) state.activeBasketId = id;
      else state.route = '404';
    }
    if (page === 'launches') {
      if (isAddress(id)) state.activeLaunch = id;
      else state.route = '404';
    }
  }

  function navigate(route) {
    state.route = route;
    if (window.location.pathname !== pathFor(route)) window.history.pushState(null, '', pathFor(route));
    if (route === 'docs') state.docsSection = 'overview';
    renderApp();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // Wire the buttons on the page just drawn. Each line does nothing if its buttons are not on screen.
  function bindViewEvents() {
    const app = { mainEl, renderApp, navigate, updateNavHighlights };
    bindDesignSystem(app);
    bindLaunchHome(app);
    bindKratersTable(app);
    bindKraterLinks(app);
    bindKrater(app);
    bindCopyAndExternal(app);
    bindLaunch(app);
    bindBasket(app);
    bindPortfolio(app);
    bindHowItWorks(app);
    bindDocs(app);
    bindPageLinks(app);
  }

  // Global persistent listeners
  document.querySelectorAll('header [data-nav], footer [data-nav], nav [data-nav]').forEach(el => {
    listen(el, 'click', () => navigate(el.dataset.nav));
  });

  document.querySelectorAll('[data-external]').forEach(el => {
    listen(el, 'click', () => {
      const url = SITE.links[el.dataset.external];
      if (url?.startsWith('https://')) window.open(url, '_blank', 'noopener,noreferrer');
      else showToast(`${el.dataset.external} link is disabled in this design preview.`);
    });
  });

  listen(networkPillBtn, 'click', () => {
    const summary = live.networkSummary();
    openModal(summary.title, `
      ${summary.body}
      <button type="button" id="modal-go-status" class="w-full h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">
        Open Network status
      </button>
    `);
    const btn = document.getElementById('modal-go-status');
    if (btn) btn.addEventListener('click', () => { closeModal(); navigate('status'); });
  });

  listen(walletBtn, 'click', () => {
    if (state.walletConnected) {
      openModal('Sample wallet connected', `
        <div class="bg-obsidian p-3 rounded-lg border border-ash/20 tnum text-sm text-parchment">${state.walletAddress}</div>
        <p class="text-xs text-ash">Design preview mode. No real wallet or funds are connected.</p>
        <button type="button" id="modal-disconnect-btn" class="w-full h-11 rounded-lg border border-redMuted/50 text-redMuted font-semibold text-sm">
          Disconnect sample wallet
        </button>
      `);
      const btn = document.getElementById('modal-disconnect-btn');
      if (btn) btn.addEventListener('click', () => {
        state.walletConnected = false;
        state.portfolioPreview = 'disconnected';
        closeModal();
        renderApp();
        showToast('Sample wallet disconnected.');
      });
    } else {
      openModal('Connect a wallet', `
        <p class="text-xs text-ash">Choose a sample wallet to preview connected states. Standard EOA wallets only; smart wallets are not supported in v1.</p>
        <button type="button" id="modal-connect-eoa" class="w-full h-11 px-4 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">
          Connect sample EOA wallet (0x7a3F...91eC)
        </button>
      `);
      const btn = document.getElementById('modal-connect-eoa');
      if (btn) btn.addEventListener('click', () => {
        state.walletConnected = true;
        state.portfolioPreview = 'filled';
        closeModal();
        renderApp();
        showToast('Connected sample wallet 0x7a3F...91eC.');
      });
    }
  });

  // Moving between the sections of one page also lands here, and must not draw the page again.
  window.addEventListener('popstate', () => {
    if (window.location.pathname === drawnPath) return;
    readPath();
    renderApp();
  }, { signal });
  listen(calm, 'change', () => { if (home) renderApp(); });

  const live = createLive({
    mainEl,
    signal,
    vessel: renderVesselSVG,
    canUseMix: (basket) => mixTokens(basket).length > 0,
    actions: {
      openBasket: (id) => { state.activeBasketId = id; navigate('basket'); },
      openLaunch: (address) => { state.activeLaunch = address; navigate('launches'); },
      startMix: (basket) => startMix(basket, navigate),
      copy: copyText,
      navigate,
    },
    onPaint: () => home?.painted(),
  });

  // Initial render
  readPath();
  renderApp();
  // The page is drawn after the browser looked for the section in the address.
  if (home && window.location.hash.length > 1) document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ behavior: 'instant' });

  return () => {
    home?.stop();
    stopPopups();
    listeners.abort();
  };
}
