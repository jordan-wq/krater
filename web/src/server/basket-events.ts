// Saves the featured baskets' trades, mints and redeems into an event store (keeper/src/event-sync.ts), so pages can read a
// saved copy. It uses the same conversion as the live history (`swapItem`, `shareItem`), so the two cannot drift apart.
// Not used by the website yet: design in docs/superpowers/specs/2026-12-09-own-reader-design.md.
import type { Address, Hex, PublicClient } from 'viem';
import { SqliteEventStore } from '../../../keeper/src/event-store-sqlite.js';
import { syncEvents, type EventStore, type StoredEvent, type SyncResult, type SyncSource } from '../../../keeper/src/event-sync.js';
import { BASKET_IDS } from './baskets';
import type { Chain } from './chain';
import { readShares, readSwaps, shareItem, swapItem, targets, type Item } from './history';

export const SWAPS_JOB = 'baskets:swaps';
export const SHARES_JOB = 'baskets:shares';
/** The oldest block the file was asked to cover (a meta fact of the SQLite file). */
export const START_META = 'baskets:start';
/** The saved copy is used only if both streams are saved to within this many blocks of the chain's head (about 3 minutes). */
export const FRESH_BLOCKS = 1500n;

type Data = StoredEvent['data'];
const data = (basket: string, i: Item): Data => ({ basket, shares: i.shares, hype: i.hype, price: i.price });

export function basketSources(c: Chain, client: PublicClient): [SyncSource<Awaited<ReturnType<typeof readSwaps>>[number]>, SyncSource<Awaited<ReturnType<typeof readShares>>[number]>] {
  const t = targets(c);
  const pool = c.resolved.addresses.poolManager as Address;
  return [
    {
      job: SWAPS_JOB,
      read: (a, b) => readSwaps(c, client, t, a, b),
      toRow(l) {
        const x = swapItem(l, t);
        return x && { kind: x.item.kind, address: pool, data: data(x.basket, x.item) };
      },
    },
    {
      job: SHARES_JOB,
      read: (a, b) => readShares(client, t, a, b),
      toRow(l) {
        const x = shareItem(l, t);
        return x && { kind: x.item.kind, address: l.address, data: data(x.basket, x.item) };
      },
    },
  ];
}

/** Save everything up to `head` for both streams. `start` is the oldest block to keep. */
export async function syncBaskets(c: Chain, client: PublicClient, store: EventStore, head: bigint, start: bigint): Promise<SyncResult[]> {
  const hashOf = async (blockNumber: bigint): Promise<Hex | null> => (await client.getBlock({ blockNumber })).hash ?? null;
  const [swaps, shares] = basketSources(c, client);
  const opts = { head, start, hashOf };
  const out = [await syncEvents(swaps, store, opts), await syncEvents(shares, store, opts)];
  // Say how far back the file reaches, but only once both streams are saved from there. The earliest start ever kept wins.
  if (store instanceof SqliteEventStore && out.every((r) => r.status === 'ok' || r.status === 'behind')) {
    const old = await store.getMeta(START_META);
    if (old === null || BigInt(old) > start || out.some((r) => r.status === 'reset')) await store.setMeta(START_META, start.toString());
  }
  return out;
}

const open = new Map<string, SqliteEventStore>();

/** Close the files `readSaved` opened (tests, and a clean shutdown). */
export function closeSaved(): void {
  for (const s of open.values()) s.close();
  open.clear();
}

/**
 * The saved items per basket if the file is fresh at `head` and reaches back to `windowStart`; otherwise null, and the
 * caller reads the chain. Never a guess: a missing file, a stale cursor, a short reach or an unreadable file all mean null.
 */
export async function readSaved(path: string, head: bigint, windowStart: bigint): Promise<Map<string, Item[]> | null> {
  try {
    let store = open.get(path);
    if (!store) open.set(path, (store = new SqliteEventStore(path)));
    const [a, b, start] = await Promise.all([store.getCursor(SWAPS_JOB), store.getCursor(SHARES_JOB), store.getMeta(START_META)]);
    if (!a || !b || start === null) return null;
    const lowest = a.block < b.block ? a.block : b.block;
    if (lowest + FRESH_BLOCKS < head) return null; // the job is behind or stopped
    if (BigInt(start) > windowStart) return null; // the file does not cover the whole week
    const rows = [...(await store.rows(SWAPS_JOB)), ...(await store.rows(SHARES_JOB))].filter((r) => r.block >= windowStart);
    return itemsFromRows(rows);
  } catch {
    open.delete(path);
    return null;
  }
}

const order = (a: Item, b: Item) => Number(BigInt(a.block) - BigInt(b.block)) || a.logIndex - b.logIndex;

/** The saved rows as the same activity items the live history makes, per basket. */
export function itemsFromRows(rows: readonly StoredEvent[]): Map<string, Item[]> {
  const out = new Map<string, Item[]>(BASKET_IDS.map((id) => [id, []]));
  for (const r of rows) {
    const d = r.data as { basket: string; shares: number; hype: number | null; price: number | null };
    if (r.time === null) throw new Error('a saved event has no time');
    out.get(d.basket)?.push({ block: r.block.toString(), logIndex: r.logIndex, time: r.time, tx: r.tx, kind: r.kind as Item['kind'], shares: d.shares, hype: d.hype, price: d.price });
  }
  for (const list of out.values()) list.sort(order);
  return out;
}
