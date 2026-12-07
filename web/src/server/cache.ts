// One shared read per key, however many visitors ask. A failed read keeps the last good answer, marked `stale`,
// with its own block and time: old and new figures are never mixed.
import type { Envelope, Network, ReadPoint } from './types';

export interface Fresh<T> { read: ReadPoint; data: T }

export interface CacheOptions {
  /** Wait for the re-read when an answer is due for one, instead of serving the older answer at once. */
  wait?: boolean;
  /** Something newer is known to exist when this changes: re-read at once. */
  version?: string;
  /** Longest wait when there is no answer at all yet. */
  firstWaitMs?: number;
}

interface Entry {
  good?: { at: number; value: Fresh<unknown>; version: string | undefined };
  failed?: { at: number; message: string };
  running?: Promise<void>;
}

const RETRY_AFTER_MS = 15_000;
/** An answer this much past its lifetime is shown as old, even if nothing failed. */
const GRACE_MS = 60_000;
/** A node that hangs must not hold a visitor for longer than this when there is an older answer to show. */
const WAIT_MS = 15_000;
/** Less than the page's own limit (src/live/store.js). */
const FIRST_WAIT_MS = 80_000;

/** The first line of an error, for visitors. Node addresses can hold a key, so nothing that looks like one is kept. */
export const errorText = (e: unknown): string => {
  if ((e as Error)?.name === 'BudgetExceededError') return 'the server has used up its chain reads for now';
  return String((e as Error)?.message ?? e)
    .split('\n')[0]!
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, 'the node')
    .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b(?:[:/]\S*)?/gi, 'the node')
    .replace(/request budget of \d+ RPC calls used up/i, 'the server has used up its chain reads for now')
    .slice(0, 200);
};

async function within(p: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([p, new Promise<void>((r) => { timer = setTimeout(r, ms); })]);
  clearTimeout(timer);
}

export function makeCache(now: () => number = Date.now) {
  const entries = new Map<string, Entry>();
  return async function cached<T>(
    key: string,
    ttlMs: number,
    network: Network,
    load: () => Promise<Fresh<T>>,
    o: CacheOptions = {},
  ): Promise<Envelope<T>> {
    let e = entries.get(key);
    if (!e) entries.set(key, (e = {}));
    const entry = e;
    const outdated = () => o.version !== undefined && entry.good !== undefined && entry.good.version !== o.version;
    const due = !entry.good || outdated() || now() - entry.good.at >= ttlMs;
    const coolingDown = entry.failed !== undefined && now() - entry.failed.at < RETRY_AFTER_MS;
    if (due && !coolingDown && !entry.running) {
      entry.running = (async () => {
        try {
          const value = await load();
          entry.good = { at: now(), value, version: o.version };
          entry.failed = undefined;
        } catch (err) {
          entry.failed = { at: now(), message: errorText(err) };
        } finally {
          entry.running = undefined;
        }
      })();
    }
    // With an older answer in hand, serve it at once and let the refresh finish behind it, unless asked to wait.
    if (entry.running && !entry.good) await within(entry.running, o.firstWaitMs ?? FIRST_WAIT_MS);
    else if (entry.running && (outdated() || (o.wait && due))) await within(entry.running, WAIT_MS);

    const good = entry.good;
    if (!good) {
      const error = entry.failed?.message ?? 'still being read, try again shortly';
      return { state: 'unavailable', network, read: null, error, data: null };
    }
    const stale = entry.failed !== undefined || outdated() || now() - good.at >= ttlMs + GRACE_MS;
    return {
      state: stale ? 'stale' : 'ok',
      network,
      read: good.value.read,
      error: stale ? (entry.failed?.message ?? 'a new read is still running') : null,
      data: good.value.data as T,
    };
  };
}

/** The cache shared by all routes. Kept on globalThis so that dev reloads do not drop it. */
const shared = globalThis as { __kraterCache?: ReturnType<typeof makeCache> };
export const cached = (shared.__kraterCache ??= makeCache());
