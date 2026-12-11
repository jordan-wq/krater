// The saved events in one SQLite file, using Node's own `node:sqlite` (no package to install).
// Same contract as MemoryEventStore: a commit deletes, inserts and moves the cursor in ONE transaction, so a crash leaves
// either the old state or the new one. Blocks are INTEGER (64-bit is far more than any chain height).
import { DatabaseSync } from "node:sqlite";
import type { Hex } from "viem";
import type { Cursor, EventStore, StoredEvent } from "./event-sync.js";

export class SqliteEventStore implements EventStore {
  private readonly db: DatabaseSync;

  /** `path` is a file, or ":memory:" in tests. */
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    try {
      this.setup();
    } catch (e) {
      this.db.close(); // a file that is not a database must not stay open
      throw e;
    }
  }

  private setup(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS events (
        job TEXT NOT NULL, block INTEGER NOT NULL, log_index INTEGER NOT NULL,
        tx TEXT NOT NULL, block_hash TEXT, time INTEGER, kind TEXT NOT NULL, address TEXT NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY (job, block, log_index)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS cursors (job TEXT PRIMARY KEY, block INTEGER NOT NULL, hash TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  async getCursor(job: string): Promise<Cursor | null> {
    const s = this.db.prepare("SELECT block, hash FROM cursors WHERE job = ?");
    s.setReadBigInts(true);
    const r = s.get(job) as { block: bigint; hash: string } | undefined;
    return r ? { block: r.block, hash: r.hash as Hex } : null;
  }

  async commit(job: string, step: { deleteFrom?: bigint; rows: StoredEvent[]; cursor: Cursor }): Promise<void> {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (step.deleteFrom !== undefined) this.db.prepare("DELETE FROM events WHERE job = ? AND block >= ?").run(job, step.deleteFrom);
      const put = this.db.prepare("INSERT OR REPLACE INTO events (job, block, log_index, tx, block_hash, time, kind, address, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
      for (const e of step.rows) put.run(job, e.block, e.logIndex, e.tx, e.blockHash, e.time, e.kind, e.address, JSON.stringify(e.data));
      this.db.prepare("INSERT OR REPLACE INTO cursors (job, block, hash) VALUES (?, ?, ?)").run(job, step.cursor.block, step.cursor.hash);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  async rows(job: string): Promise<StoredEvent[]> {
    const s = this.db.prepare("SELECT block, log_index, tx, block_hash, time, kind, address, data FROM events WHERE job = ? ORDER BY block, log_index");
    s.setReadBigInts(true);
    return (s.all(job) as Array<Record<string, unknown>>).map((r) => ({
      job, block: r.block as bigint, logIndex: Number(r.log_index), tx: r.tx as Hex, blockHash: (r.block_hash as Hex | null) ?? null,
      time: r.time === null ? null : Number(r.time), kind: r.kind as string, address: r.address as string, data: JSON.parse(r.data as string),
    }));
  }

  /** Small facts about the file, e.g. the oldest block it was asked to cover. */
  async getMeta(key: string): Promise<string | null> {
    const r = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
    return r?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(key, value);
  }

  close(): void {
    this.db.close();
  }
}
