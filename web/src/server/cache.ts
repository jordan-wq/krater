// One shared read per key, however many visitors ask. A failed read keeps the last good answer, marked `stale`,
// with its own block and time: old and new figures are never mixed.
import type { Envelope, Network, ReadPoint } from './types';
import { getCache, waitUntil } from '@vercel/functions';

export interface Fresh<T> { read: ReadPoint; data: T }

/** For hosting that runs several copies of the server and pauses or drops them (Vercel). Not needed for `next start`. */
export interface Host {
  /** The last good answer of any copy, for answers with `share`. */
  get: (key: string) => Promise<unknown>;
  set: (key: string, value: Good) => Promise<unknown>;
  /** Do not pause this copy before the read is done, even if the visitor already has an answer. */
  keepAlive: (p: Promise<void>) => void;
}

export interface CacheOptions {
  /** Wait for the re-read when an answer is due for one, instead of serving the older answer at once. */
  wait?: boolean;
  /** Something newer is known to exist when this changes: re-read at once. */
  version?: string;
  /** Longest wait when there is no answer at all yet. */
  firstWaitMs?: number;
  /** Share the answer with other copies of the server. Only for answers that are plain JSON. */
  share?: boolean;
}

interface Good { at: number; value: Fresh<unknown>; version?: string | undefined }

interface Entry {
  good?: Good;
  looking?: Promise<void>;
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
/** The shared copy only saves time: never wait long for it. */
const SHARED_WAIT_MS = 2_000;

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

export function makeCache(now: () => number = Date.now, host?: Host) {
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
    const old = () => !entry.good || now() - entry.good.at >= ttlMs;
    if (host && o.share && old() && !entry.running) {
      // Another copy of the server may have a newer answer. It keeps its own age, so an old one is still marked old.
      entry.looking ??= host.get(key).then((found) => {
        const theirs = found as Good | null | undefined;
        if (theirs && theirs.at > (entry.good?.at ?? -1)) {
          entry.good = theirs;
          if (entry.failed && theirs.at > entry.failed.at) entry.failed = undefined;
        }
      }).catch(() => {}).finally(() => { entry.looking = undefined; });
      await within(entry.looking, SHARED_WAIT_MS);
    }
    const outdated = () => o.version !== undefined && entry.good !== undefined && entry.good.version !== o.version;
    const due = old() || outdated();
    const coolingDown = entry.failed !== undefined && now() - entry.failed.at < RETRY_AFTER_MS;
    if (due && !coolingDown && !entry.running) {
      entry.running = (async () => {
        try {
          const value = await load();
          entry.good = { at: now(), value, version: o.version };
          entry.failed = undefined;
          if (host && o.share) await within(host.set(key, entry.good).then(() => {}, () => {}), SHARED_WAIT_MS);
        } catch (err) {
          entry.failed = { at: now(), message: errorText(err) };
        } finally {
          entry.running = undefined;
        }
      })();
      host?.keepAlive(entry.running);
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

/** A new deployment starts empty, so it never meets answers of another shape or made with other settings. */
const vercel = (): Host => {
  const store = () => getCache({ namespace: `krater-${process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_URL}` });
  return {
    get: async (key) => store().get(key),
    set: async (key, value) => store().set(key, value, { ttl: 24 * 3600 }),
    keepAlive: waitUntil,
  };
};

/** The cache shared by all routes. Kept on globalThis so that dev reloads do not drop it. */
const shared = globalThis as { __kraterCache?: ReturnType<typeof makeCache> };
export const cached = (shared.__kraterCache ??= makeCache(Date.now, process.env.VERCEL ? vercel() : undefined));
