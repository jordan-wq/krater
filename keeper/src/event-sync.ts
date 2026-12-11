// Saves chain events once, so pages can read a saved copy. A cache that can always be rebuilt from raw logs, never a source
// of truth: every row keeps its block number, log index, block hash and transaction hash.
// Design: docs/superpowers/specs/2026-12-09-own-reader-design.md. Only reads (getLogs and block hashes) are used.
import type { Hex } from "viem";

export interface StoredEvent {
  job: string;
  block: bigint;
  logIndex: number;
  tx: Hex;
  blockHash: Hex | null;
  /** Block time in seconds, as the node reports it in the event. Null if the node does not say. */
  time: number | null;
  kind: string;
  address: string;
  data: Record<string, string | number | boolean | null>;
}

export interface Cursor {
  /** The last block whose events are saved. */
  block: bigint;
  /** That block's hash when it was saved. A different hash later means the chain reorganised. */
  hash: Hex;
}

export interface Gap {
  from: bigint;
  to: bigint;
  error: string;
}

/**
 * Where events are saved. A commit is one atomic step: delete this job's rows from `deleteFrom` upwards (if given),
 * insert the rows, move the cursor. A real database must do the same in one transaction.
 */
export interface EventStore {
  getCursor(job: string): Promise<Cursor | null>;
  commit(job: string, step: { deleteFrom?: bigint; rows: StoredEvent[]; cursor: Cursor }): Promise<void>;
  rows(job: string): Promise<StoredEvent[]>;
}

export class MemoryEventStore implements EventStore {
  private readonly cursors = new Map<string, Cursor>();
  private readonly events = new Map<string, Map<string, StoredEvent>>();

  async getCursor(job: string) {
    return this.cursors.get(job) ?? null;
  }

  async commit(job: string, step: { deleteFrom?: bigint; rows: StoredEvent[]; cursor: Cursor }) {
    const mine = this.events.get(job) ?? new Map<string, StoredEvent>();
    // Work on a copy so a failure part-way leaves nothing changed.
    const next = new Map(mine);
    if (step.deleteFrom !== undefined) for (const [k, e] of next) if (e.block >= step.deleteFrom) next.delete(k);
    for (const e of step.rows) next.set(`${e.block}:${e.logIndex}`, e); // the key makes a repeat write the same row
    this.events.set(job, next);
    this.cursors.set(job, step.cursor);
  }

  async rows(job: string) {
    return [...(this.events.get(job)?.values() ?? [])].sort((a, b) => Number(a.block - b.block) || a.logIndex - b.logIndex);
  }
}

export interface RawLog {
  blockNumber: bigint;
  logIndex: number;
  transactionHash: Hex;
  blockHash?: Hex | null;
  blockTimestamp?: bigint | Hex | number | null;
}

export interface SyncSource<L extends RawLog> {
  /** One name per saved stream, e.g. "swaps:elon". Also the key of its cursor. */
  job: string;
  /** Logs between two blocks, both included. May throw if the node refuses the range. */
  read(from: bigint, to: bigint): Promise<L[]>;
  /** Turn a log into a row's own fields, or null to skip it (not ours). */
  toRow(log: L): { kind: string; address: string; data: StoredEvent["data"] } | null;
}

export interface SyncOptions {
  /** Newest block to save, and the hash of any block at or below it (null if the node does not know it). */
  head: bigint;
  hashOf(block: bigint): Promise<Hex | null>;
  /** Oldest block ever saved. Nothing before it is read. */
  start: bigint;
  /** Read this far back from the cursor every time (about 15 minutes at the Elysium pace). */
  overlap?: bigint;
  /** Most blocks per request. */
  maxRange?: bigint;
  /** A refused range is cut in half this many times before giving up. */
  maxCuts?: number;
  /** Anyone can make events for the price of the gas: keep at most this many rows (the newest) per request range. */
  maxRowsPerRange?: number;
}

export type SyncStatus = "ok" | "partial" | "behind" | "reset";

export interface SyncResult {
  status: SyncStatus;
  /** First block read this time. */
  from: bigint | null;
  /** Last block saved (the cursor now). */
  to: bigint | null;
  written: number;
  /** Rows left out because a range held more than `maxRowsPerRange`. Never silent. */
  dropped: number;
  /** The saved hash no longer matched the chain, so a longer stretch was read again. */
  reorg: boolean;
  gaps: Gap[];
}

export const DEFAULTS = { overlap: 8_000n, maxRange: 10_000n, maxCuts: 5, maxRowsPerRange: 20_000 } as const;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

async function inParts<T>(from: bigint, to: bigint, read: (from: bigint, to: bigint) => Promise<T[]>, cuts: number): Promise<T[]> {
  try {
    return await read(from, to);
  } catch (e) {
    if (cuts === 0 || to - from < 1n) throw e;
    const mid = (from + to) / 2n;
    const first = await inParts(from, mid, read, cuts - 1);
    return first.concat(await inParts(mid + 1n, to, read, cuts - 1));
  }
}

function seconds(t: RawLog["blockTimestamp"]): number | null {
  if (t === undefined || t === null) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Read from the cursor (less the overlap) up to `head` and save it. Safe to run again at any time: a repeat writes the same rows.
 * - Cursor only moves forward after a range is saved, so a failure leaves no hole: the next run starts again from the cursor.
 * - A saved hash that differs from the chain's means a reorg: read further back, and delete every row from there up.
 * - A cursor ahead of the chain by more than `overlap` means a restarted test chain: start again. By less, the node is just
 *   behind: change nothing.
 */
export async function syncEvents<L extends RawLog>(source: SyncSource<L>, store: EventStore, o: SyncOptions): Promise<SyncResult> {
  const overlap = o.overlap ?? DEFAULTS.overlap;
  const maxRange = o.maxRange ?? DEFAULTS.maxRange;
  const maxCuts = o.maxCuts ?? DEFAULTS.maxCuts;
  const maxRows = o.maxRowsPerRange ?? DEFAULTS.maxRowsPerRange;
  const result: SyncResult = { status: "ok", from: null, to: null, written: 0, dropped: 0, reorg: false, gaps: [] };
  const floor = (b: bigint) => (b > o.start ? b : o.start);

  const cursor = await store.getCursor(source.job);
  let from = o.start;
  if (cursor) {
    result.to = cursor.block;
    if (cursor.block > o.head) {
      if (cursor.block - o.head <= overlap) return { ...result, status: "behind" };
      result.status = "reset";
      result.to = null;
    } else {
      const now = await o.hashOf(cursor.block);
      if (now !== null && now.toLowerCase() !== cursor.hash.toLowerCase()) {
        result.reorg = true;
        from = floor(cursor.block - overlap * 4n);
      } else {
        from = floor(cursor.block - overlap);
      }
    }
  }
  if (from > o.head) return { ...result, status: result.status === "reset" ? "reset" : "ok" };
  result.from = from;

  let deleteFrom: bigint | undefined = from; // the first saved range clears everything above it, the old fork included
  for (let lo = from; lo <= o.head; ) {
    const hi = lo + maxRange - 1n < o.head ? lo + maxRange - 1n : o.head;
    let logs: L[];
    try {
      logs = await inParts(lo, hi, (a, b) => source.read(a, b), maxCuts);
    } catch (e) {
      result.gaps.push({ from: lo, to: hi, error: message(e) });
      result.status = result.status === "reset" ? "reset" : "partial";
      return result;
    }
    const hash = await o.hashOf(hi);
    if (hash === null) {
      result.gaps.push({ from: lo, to: hi, error: "the node does not know this block's hash" });
      result.status = result.status === "reset" ? "reset" : "partial";
      return result;
    }
    let rows: StoredEvent[] = [];
    for (const l of logs) {
      const r = source.toRow(l);
      if (!r) continue;
      rows.push({
        job: source.job, block: l.blockNumber, logIndex: l.logIndex, tx: l.transactionHash, blockHash: l.blockHash ?? null,
        time: seconds(l.blockTimestamp), kind: r.kind, address: r.address, data: r.data,
      });
    }
    rows.sort((a, b) => Number(a.block - b.block) || a.logIndex - b.logIndex);
    if (rows.length > maxRows) {
      result.dropped += rows.length - maxRows;
      rows = rows.slice(-maxRows);
    }
    await store.commit(source.job, { ...(deleteFrom !== undefined && { deleteFrom }), rows, cursor: { block: hi, hash } });
    deleteFrom = undefined;
    result.written += rows.length;
    result.to = hi;
    lo = hi + 1n;
  }
  return result;
}
