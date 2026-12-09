import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { SqliteEventStore } from "../src/event-store-sqlite.js";
import { MemoryEventStore, syncEvents, type EventStore, type StoredEvent } from "../src/event-sync.js";

const H = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
const ev = (block: bigint, logIndex = 0, tag = "x", job = "j"): StoredEvent => ({
  job, block, logIndex, tx: H(Number(block)), blockHash: H(Number(block) + 1000), time: 1000 + Number(block), kind: "swap", address: "0xpool", data: { tag, n: 7, ok: true, none: null },
});
const dir = mkdtempSync(join(tmpdir(), "krater-sqlite-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const stores: Array<[string, () => EventStore]> = [
  ["memory", () => new MemoryEventStore()],
  ["sqlite", () => new SqliteEventStore(":memory:")],
];

describe.each(stores)("%s store contract", (_name, make) => {
  it("round-trips a row exactly, with large block numbers", async () => {
    const s = make();
    const row = ev(2n ** 40n + 5n, 3, "big");
    await s.commit("j", { rows: [row], cursor: { block: row.block, hash: H(1) } });
    expect(await s.rows("j")).toEqual([row]);
    expect(await s.getCursor("j")).toEqual({ block: row.block, hash: H(1) });
  });

  it("returns rows in block, then log, order and a repeat write does not duplicate", async () => {
    const s = make();
    const rows = [ev(10n, 1, "b"), ev(10n, 0, "a"), ev(5n, 0, "first")];
    await s.commit("j", { rows, cursor: { block: 10n, hash: H(1) } });
    await s.commit("j", { rows, cursor: { block: 10n, hash: H(1) } });
    expect((await s.rows("j")).map((r) => r.data.tag)).toEqual(["first", "a", "b"]);
  });

  it("deleteFrom removes this job's rows from that block up, and no other job's", async () => {
    const s = make();
    await s.commit("j", { rows: [ev(1n), ev(5n), ev(9n)], cursor: { block: 9n, hash: H(1) } });
    await s.commit("other", { rows: [ev(9n, 0, "x", "other")], cursor: { block: 9n, hash: H(2) } });
    await s.commit("j", { deleteFrom: 5n, rows: [ev(6n, 0, "new")], cursor: { block: 6n, hash: H(3) } });
    expect((await s.rows("j")).map((r) => r.block)).toEqual([1n, 6n]);
    expect((await s.rows("other")).length).toBe(1);
  });

  it("returns null for an unknown cursor and no rows", async () => {
    const s = make();
    expect(await s.getCursor("none")).toBeNull();
    expect(await s.rows("none")).toEqual([]);
  });
});

describe("sqlite store only", () => {
  it("keeps its rows and cursor after the file is closed and opened again", async () => {
    const file = join(dir, "a.db");
    const a = new SqliteEventStore(file);
    await a.commit("j", { rows: [ev(3n)], cursor: { block: 3n, hash: H(9) } });
    a.close();
    const b = new SqliteEventStore(file);
    expect((await b.rows("j")).map((r) => r.block)).toEqual([3n]);
    expect(await b.getCursor("j")).toEqual({ block: 3n, hash: H(9) });
    b.close();
  });

  it("rolls the whole commit back if one step fails: no rows, no deletes, cursor unchanged", async () => {
    const s = new SqliteEventStore(":memory:");
    await s.commit("j", { rows: [ev(1n), ev(2n)], cursor: { block: 2n, hash: H(1) } });
    const bad = { ...ev(3n), data: { v: 1n as unknown as number } }; // JSON cannot hold a bigint: the insert step throws
    await expect(s.commit("j", { deleteFrom: 1n, rows: [ev(4n), bad], cursor: { block: 4n, hash: H(2) } })).rejects.toThrow();
    expect((await s.rows("j")).map((r) => r.block)).toEqual([1n, 2n]);
    expect(await s.getCursor("j")).toEqual({ block: 2n, hash: H(1) });
  });

  it("works with syncEvents end to end", async () => {
    const s = new SqliteEventStore(":memory:");
    const logs = [{ blockNumber: 5n, logIndex: 0, transactionHash: H(5), blockHash: H(55), blockTimestamp: 1005n }];
    const r = await syncEvents({ job: "j", read: async (a, b) => logs.filter((l) => l.blockNumber >= a && l.blockNumber <= b), toRow: () => ({ kind: "k", address: "0xa", data: { v: 1 } }) },
      s, { head: 50n, start: 0n, hashOf: async (b) => H(Number(b)) });
    expect(r.written).toBe(1);
    expect((await s.rows("j"))[0]).toMatchObject({ block: 5n, time: 1005, tx: H(5) });
  });
});
