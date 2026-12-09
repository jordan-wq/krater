// Saves the featured baskets' trades, mints and redeems into an event store (keeper/src/event-sync.ts), so pages can read a
// saved copy. It uses the same conversion as the live history (`swapItem`, `shareItem`), so the two cannot drift apart.
// Not used by the website yet: design in docs/superpowers/specs/2026-12-09-own-reader-design.md.
import type { Address, Hex, PublicClient } from 'viem';
import { syncEvents, type EventStore, type StoredEvent, type SyncResult, type SyncSource } from '../../../keeper/src/event-sync.js';
import { BASKET_IDS } from './baskets';
import type { Chain } from './chain';
import { readShares, readSwaps, shareItem, swapItem, targets, type Item } from './history';

export const SWAPS_JOB = 'baskets:swaps';
export const SHARES_JOB = 'baskets:shares';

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
  return [await syncEvents(swaps, store, opts), await syncEvents(shares, store, opts)];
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
