import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BASKETS, createStore } from '../src/live/store.js';

const body = (block: string, state = 'ok') => ({ state, network: 'elysium', read: { block, time: 1 }, data: { n: block }, error: state === 'stale' ? 'old' : undefined });
let handlers: Record<string, () => void>;
let doc: { hidden: boolean; addEventListener: (t: string, f: () => void) => void; removeEventListener: () => void };

beforeEach(() => {
  vi.useFakeTimers();
  handlers = {};
  doc = { hidden: false, addEventListener: (t, f) => { handlers[t] = f; }, removeEventListener: () => {} };
  vi.stubGlobal('document', doc);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const answer = (b: unknown, status = 200) => vi.fn(async () => ({ status, json: async () => b }));

describe('live store: old figures are marked old', () => {
  it('shows a fresh answer as current, then as old once it has aged with no newer answer', async () => {
    vi.stubGlobal('fetch', answer(body('10')));
    const changes: string[] = [];
    const store = createStore((e: { url: string }) => changes.push(e.url));
    store.want([BASKETS]);
    await vi.advanceTimersByTimeAsync(10);
    expect(store.view(BASKETS)).toMatchObject({ phase: 'ready', old: false });
    // The tab is hidden: no polling, no new answer.
    doc.hidden = true;
    handlers.visibilitychange();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const aged = store.view(BASKETS);
    expect(aged).toMatchObject({ phase: 'ready', old: true });
    expect(aged.note).toMatch(/earlier reading/);
    store.stop();
  });

  it('redraws at once when the tab comes back, before the next answer', async () => {
    vi.stubGlobal('fetch', answer(body('10')));
    const changes: string[] = [];
    const store = createStore((e: { url: string }) => changes.push(e.url));
    store.want([BASKETS]);
    await vi.advanceTimersByTimeAsync(10);
    doc.hidden = true;
    handlers.visibilitychange();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    // The next answer never comes while we look.
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const before = changes.length;
    doc.hidden = false;
    handlers.visibilitychange();
    expect(changes.length).toBeGreaterThan(before);
    expect(store.view(BASKETS).old).toBe(true);
    store.stop();
  });

  it('keeps the last good answer, marked old, when a refresh fails, and never goes back in time', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce({ status: 200, json: async () => body('20') })
      .mockResolvedValueOnce({ status: 200, json: async () => body('15') })
      .mockRejectedValue(new Error('network'));
    vi.stubGlobal('fetch', f);
    const store = createStore(() => {});
    store.want([BASKETS]);
    await vi.advanceTimersByTimeAsync(10);
    expect(store.view(BASKETS).read.block).toBe('20');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.view(BASKETS).read.block).toBe('20'); // block 15 is earlier: ignored
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.view(BASKETS)).toMatchObject({ phase: 'ready', old: true });
    store.stop();
  });

  it('says nothing is current while still loading or after a bad answer', async () => {
    vi.stubGlobal('fetch', answer({ error: 'nope' }, 500));
    const store = createStore(() => {});
    expect(store.view(BASKETS).phase).toBe('loading');
    store.want([BASKETS]);
    await vi.advanceTimersByTimeAsync(10);
    expect(store.view(BASKETS).phase).toBe('failed');
    store.stop();
  });
});
