// Reads /api/* and keeps the last good answer for each address. Polls only what the current page shows,
// stops while the tab is hidden, and cancels requests the page no longer needs.
import { SITE } from '../site';

const POLL_MS = Math.max(10, SITE.refreshSeconds) * 1000;
/** Basket prices. Every basket figure on every page comes from this one address. */
export const BASKETS = '/api/baskets';
/** Trades, charts and 24-hour figures: every basket here, one basket under its id. */
export const HISTORY = '/api/history';
/** Every basket with its newest trades too. */
export const HISTORY_ACTIVITY = `${HISTORY}?activity=1`;
const PRICE_MS = Math.max(1, SITE.priceSeconds) * 1000;
const TICK_MS = 1_000;
// The server answers with its last read while a new one runs, so ask again sooner after an old answer, and after
// "not a Krater launch", which a launch made seconds ago also gets.
const SOON_MS = 15_000;
// The server's first read after a start can take tens of seconds.
const TIMEOUT_MS = 90_000;
// A good answer older than this, with no newer one, is shown as old (a hidden tab, a stalled request).
const AGED_MS = Math.max(POLL_MS, PRICE_MS) * 3;
const STATES = ['ok', 'stale', 'not-deployed', 'unavailable'];

/** A list in which some launches are still being read. */
const unread = (view) => Array.isArray(view.data?.items) && view.data.items.some((i) => !i.launch);

function waitMs({ url, view }) {
  if (url === BASKETS) return view.phase === 'ready' ? PRICE_MS : SOON_MS;
  if (url.startsWith(HISTORY)) return SOON_MS;
  return view.old || view.phase === 'missing' || unread(view) ? SOON_MS : POLL_MS;
}

/** The site can run in several copies, and one may be a few blocks behind another. Never go back in time. */
const isEarlier = (a, b) => /^\d+$/.test(a?.block) && /^\d+$/.test(b?.block) && BigInt(a.block) < BigInt(b.block);

export function createStore(onChange) {
  const entries = new Map();
  let wanted = [];
  let timer = null;

  function entry(url) {
    let e = entries.get(url);
    if (!e) {
      e = { url, view: { phase: 'loading' }, at: 0, controller: null };
      entries.set(url, e);
    }
    return e;
  }

  // Keep showing the last good answer, marked old with its own block and time.
  function failed(view, message, network) {
    if (view.phase === 'ready') return { ...view, old: true, note: message };
    return { phase: 'failed', message, network: network ?? view.network };
  }

  function next(view, status, body) {
    const isObject = body !== null && typeof body === 'object';
    if ((status === 404 || status === 400) && isObject) {
      return { phase: status === 404 ? 'missing' : 'bad', message: body.error, network: body.network };
    }
    if (!isObject || !STATES.includes(body.state)) return failed(view, `The server answered with an error (${status}).`);
    if (body.state === 'not-deployed') return { phase: 'not-deployed', network: body.network, read: body.read };
    if (body.state === 'unavailable' || body.data === null || body.data === undefined) {
      return failed(view, body.error || 'The chain could not be read.', body.network);
    }
    const old = body.state === 'stale';
    const receivedAt = Date.now();
    if (view.phase === 'ready' && view.network === body.network && isEarlier(body.read, view.read)) return { ...view, old, receivedAt, note: old ? body.error : null };
    return { phase: 'ready', data: body.data, read: body.read, network: body.network, old, receivedAt, note: old ? body.error : null };
  }

  async function load(e) {
    if (e.controller) return;
    const controller = new AbortController();
    e.controller = controller;
    e.at = Date.now();
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, TIMEOUT_MS);
    let status = 0;
    let body = null;
    let reached = false;
    try {
      const res = await fetch(e.url, { signal: controller.signal, cache: 'no-store', headers: { accept: 'application/json' } });
      status = res.status;
      reached = true;
      body = await res.json();
    } catch {
      // Handled below: no answer, or an answer that was not JSON.
    }
    clearTimeout(timeout);
    // Cancelled because the page changed or the tab was hidden.
    if (e.controller !== controller) return;
    e.controller = null;
    if (e.url !== BASKETS) e.at = Date.now();
    if (timedOut) e.view = failed(e.view, 'The server took too long to answer.');
    else if (!reached) e.view = failed(e.view, 'Could not reach the server.');
    else e.view = next(e.view, status, body);
    onChange(e);
  }

  function cancel(e) {
    const { controller } = e;
    e.controller = null;
    controller?.abort();
  }

  function tick() {
    if (document.hidden) return;
    for (const url of wanted) {
      const e = entry(url);
      if (Date.now() - e.at >= waitMs(e)) load(e);
    }
  }

  function start() {
    if (!timer && !document.hidden) timer = setInterval(tick, TICK_MS);
    tick();
  }

  function pause() {
    clearInterval(timer);
    timer = null;
    entries.forEach(cancel);
  }

  // Coming back to a tab, redraw at once so figures that aged while it was hidden are marked old before the new answer.
  const onVisibility = () => {
    if (document.hidden) return pause();
    entries.forEach((e) => e.view.phase === 'ready' && onChange(e));
    start();
  };
  document.addEventListener('visibilitychange', onVisibility);

  return {
    view(url) {
      const { view } = entry(url);
      if (view.phase !== 'ready' || view.old || Date.now() - (view.receivedAt ?? Date.now()) < AGED_MS) return view;
      return { ...view, old: true, note: view.note || 'Showing an earlier reading while a new one loads.' };
    },
    want(urls) {
      wanted = [...new Set(urls)];
      for (const e of entries.values()) if (!wanted.includes(e.url)) cancel(e);
      start();
    },
    retry(url) {
      const e = entry(url);
      if (e.view.phase !== 'ready') e.view = { phase: 'loading' };
      e.at = 0;
      onChange(e);
      load(e);
    },
    stop() {
      wanted = [];
      pause();
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
