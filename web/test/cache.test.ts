import { describe, expect, it } from 'vitest';
import { makeCache, type Host } from '../src/server/cache';

const TTL = 60_000;

/** Several copies of the server with one shared store, as on Vercel. */
function servers() {
  const kept = new Map<string, string>();
  const state = { now: 0, reads: 0, fail: false, storeDown: false, alive: [] as Promise<void>[] };
  const host: Omit<Host, 'release'> = {
    get: async (k) => {
      if (state.storeDown) throw new Error('store down');
      return kept.has(k) ? JSON.parse(kept.get(k)!) : null;
    },
    set: async (k, v) => {
      if (state.storeDown) throw new Error('store down');
      kept.set(k, JSON.stringify(v));
    },
    keepAlive: (p) => void state.alive.push(p),
  };
  const copy = (release = 'v1') => {
    const cache = makeCache(() => state.now, { ...host, release });
    return (share = true) =>
      cache('k', TTL, 'elysium', async () => {
        if (state.fail) throw new Error('node down');
        state.reads++;
        return { read: { block: String(state.reads), time: state.now }, data: state.reads };
      }, { share });
  };
  return { state, copy, settle: () => Promise.all(state.alive) };
}

describe('cache with several copies of the server', () => {
  it('a new copy uses the answer another copy has read', async () => {
    const { state, copy } = servers();
    await copy()();
    expect(await copy()()).toMatchObject({ state: 'ok', data: 1, read: { block: '1' } });
    expect(state.reads).toBe(1);
  });

  it('shows a shared answer that is too old at once, marked old, and reads a new one behind it', async () => {
    const { state, copy, settle } = servers();
    await copy()();
    state.now += 3_600_000;
    const get = copy();
    expect(await get()).toMatchObject({ state: 'stale', data: 1 });
    expect(state.alive).toHaveLength(2); // the host is told to wait for the second read
    await settle();
    expect(await get()).toMatchObject({ state: 'ok', data: 2 });
  });

  it('a copy whose own read failed takes a newer answer from another copy', async () => {
    const { state, copy, settle } = servers();
    const [a, b] = [copy(), copy()];
    await a();
    state.now += TTL;
    state.fail = true;
    await a();
    await settle();
    expect((await a()).state).toBe('stale');
    state.fail = false;
    state.now += 1;
    await b();
    await settle();
    expect(await a()).toMatchObject({ state: 'ok', data: 2, error: null });
  });

  it('a new version of the site shows the last answer of the one before, marked old, and reads its own', async () => {
    const { state, copy, settle } = servers();
    await copy('v1')();
    state.now += 1_000;
    const get = copy('v2');
    expect(await get()).toMatchObject({ state: 'stale', data: 1, read: { block: '1', time: 0 } });
    await settle();
    expect(await get()).toMatchObject({ state: 'ok', data: 2 });
    // and an answer from the other version never replaces its own
    state.now += TTL;
    await copy('v1')();
    await settle();
    state.fail = true;
    expect((await get()).data).toBe(2);
  });

  it('still works when the shared store does not', async () => {
    const { state, copy } = servers();
    state.storeDown = true;
    expect(await copy()()).toMatchObject({ state: 'ok', data: 1 });
  });

  it('keeps answers to itself unless asked to share', async () => {
    const { state, copy } = servers();
    await copy()(false);
    await copy()(false);
    expect(state.reads).toBe(2);
  });
});
