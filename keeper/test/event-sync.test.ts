import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { MemoryEventStore, syncEvents, type RawLog, type SyncSource } from "../src/event-sync.js";

type Log = RawLog & { tag: string };

/** A fake chain: logs by block, and a hash per block that changes when the chain reorganises. */
class FakeChain {
  head = 0n;
  epoch = 0;
  logs: Log[] = [];
  /** Throws on a range longer than this, like a node with a block limit. */
  limit: bigint | null = null;
  failFrom: bigint | null = null;
  reads: Array<[bigint, bigint]> = [];

  hash = (b: bigint): Hex => `0x${this.epoch.toString(16).padStart(8, "0")}${b.toString(16).padStart(56, "0")}` as Hex;
  add(block: bigint, tag = `e${block}`, logIndex = 0) {
    this.logs.push({ blockNumber: block, logIndex, transactionHash: `0x${block.toString(16).padStart(64, "0")}` as Hex, blockHash: this.hash(block), blockTimestamp: 1_000n + block, tag });
  }
  /** Replace everything from `block` up with a different history. */
  reorg(block: bigint, tags: string[]) {
    this.epoch++;
    this.logs = this.logs.filter((l) => l.blockNumber < block).map((l) => ({ ...l, blockHash: this.hash(l.blockNumber) }));
    tags.forEach((t, i) => this.add(block + BigInt(i), t));
  }
  source(job = "swaps:test"): SyncSource<Log> {
    return {
      job,
      read: async (from, to) => {
        this.reads.push([from, to]);
        if (this.limit !== null && to - from + 1n > this.limit) throw new Error("range too large");
        if (this.failFrom !== null && to >= this.failFrom) throw new Error("node timeout");
        return this.logs.filter((l) => l.blockNumber >= from && l.blockNumber <= to);
      },
      toRow: (l) => ({ kind: "swap", address: "0xpool", data: { tag: l.tag } }),
    };
  }
  opts(over: object = {}) {
    return { head: this.head, hashOf: async (b: bigint) => (b <= this.head ? this.hash(b) : null), start: 0n, overlap: 10n, maxRange: 100n, maxCuts: 3, ...over };
  }
}

const tags = async (store: MemoryEventStore) => (await store.rows("swaps:test")).map((r) => r.data.tag);

describe("syncEvents", () => {
  it("saves every event once, with block, log index, tx hash, block hash and time", async () => {
    const c = new FakeChain();
    c.head = 250n;
    [5n, 120n, 250n].forEach((b) => c.add(b));
    const store = new MemoryEventStore();
    const r = await syncEvents(c.source(), store, c.opts());
    expect(r).toMatchObject({ status: "ok", written: 3, dropped: 0, reorg: false, to: 250n });
    const rows = await store.rows("swaps:test");
    expect(rows.map((x) => x.block)).toEqual([5n, 120n, 250n]);
    expect(rows[0]).toMatchObject({ logIndex: 0, time: 1005, kind: "swap", tx: expect.stringMatching(/^0x[0-9a-f]{64}$/), blockHash: c.hash(5n) });
    expect((await store.getCursor("swaps:test"))?.block).toBe(250n);
  });

  it("is idempotent: running again, with and without new events, adds no duplicates", async () => {
    const c = new FakeChain();
    c.head = 100n;
    c.add(50n);
    const store = new MemoryEventStore();
    await syncEvents(c.source(), store, c.opts());
    await syncEvents(c.source(), store, c.opts());
    expect(await tags(store)).toEqual(["e50"]);
    c.head = 130n;
    c.add(125n);
    await syncEvents(c.source(), store, c.opts());
    await syncEvents(c.source(), store, c.opts());
    expect(await tags(store)).toEqual(["e50", "e125"]);
  });

  it("reads from the cursor less the overlap, not from the start again", async () => {
    const c = new FakeChain();
    c.head = 300n;
    const store = new MemoryEventStore();
    await syncEvents(c.source(), store, c.opts());
    c.reads = [];
    c.head = 310n;
    await syncEvents(c.source(), store, c.opts());
    expect(c.reads[0]![0]).toBe(290n); // cursor 300, overlap 10
  });

  it("keeps two events in one block, in log order", async () => {
    const c = new FakeChain();
    c.head = 20n;
    c.add(10n, "b", 1);
    c.add(10n, "a", 0);
    const store = new MemoryEventStore();
    await syncEvents(c.source(), store, c.opts());
    expect(await tags(store)).toEqual(["a", "b"]);
  });

  it("cuts a refused range in half and still saves everything", async () => {
    const c = new FakeChain();
    c.head = 99n;
    c.limit = 30n;
    [1n, 40n, 70n, 99n].forEach((b) => c.add(b));
    const store = new MemoryEventStore();
    const r = await syncEvents(c.source(), store, c.opts({ maxRange: 100n, maxCuts: 4 }));
    expect(r.status).toBe("ok");
    expect(await tags(store)).toEqual(["e1", "e40", "e70", "e99"]);
  });

  it("reports a gap, saves nothing past it, and leaves the cursor where it was", async () => {
    const c = new FakeChain();
    c.head = 100n;
    c.add(50n);
    const store = new MemoryEventStore();
    await syncEvents(c.source(), store, c.opts());
    c.head = 400n;
    c.add(150n);
    c.add(350n);
    c.failFrom = 300n; // ranges that reach block 300 or more fail
    const r = await syncEvents(c.source(), store, c.opts({ maxCuts: 0 }));
    expect(r.status).toBe("partial");
    expect(r.gaps).toHaveLength(1);
    expect(r.gaps[0]).toMatchObject({ error: "node timeout" });
    expect((await store.getCursor("swaps:test"))?.block).toBeLessThan(300n);
    expect(await tags(store)).not.toContain("e350");
    // The node recovers: the next run fills the hole, with no duplicates.
    c.failFrom = null;
    const again = await syncEvents(c.source(), store, c.opts());
    expect(again.status).toBe("ok");
    expect(await tags(store)).toEqual(["e50", "e150", "e350"]);
  });

  it("detects a reorg from the saved hash and replaces the abandoned fork", async () => {
    const c = new FakeChain();
    c.head = 200n;
    c.add(100n, "old-100");
    c.add(195n, "old-195");
    c.add(200n, "old-200");
    const store = new MemoryEventStore();
    await syncEvents(c.source(), store, c.opts());
    // The chain reorganises from block 190: old-195 and old-200 never happened, and the chain is shorter.
    c.reorg(190n, ["new-190"]);
    c.head = 205n;
    const r = await syncEvents(c.source(), store, c.opts({ overlap: 5n }));
    expect(r.reorg).toBe(true);
    expect(await tags(store)).toEqual(["old-100", "new-190"]);
    expect((await store.getCursor("swaps:test"))?.hash).toBe(c.hash(205n));
  });

  it("does not wipe anything when the node is only a few blocks behind", async () => {
    const c = new FakeChain();
    c.head = 200n;
    c.add(150n);
    const store = new MemoryEventStore();
    await syncEvents(c.source(), store, c.opts());
    const r = await syncEvents(c.source(), store, c.opts({ head: 195n }));
    expect(r.status).toBe("behind");
    expect(await tags(store)).toEqual(["e150"]);
    expect((await store.getCursor("swaps:test"))?.block).toBe(200n);
  });

  it("starts again when a test chain was restarted far behind the cursor", async () => {
    const c = new FakeChain();
    c.head = 500n;
    c.add(400n, "before-restart");
    const store = new MemoryEventStore();
    await syncEvents(c.source(), store, c.opts());
    const fresh = new FakeChain();
    fresh.epoch = 7;
    fresh.head = 50n;
    fresh.add(20n, "after-restart");
    const r = await syncEvents(fresh.source(), store, fresh.opts());
    expect(r.status).toBe("reset");
    expect(await tags(store)).toEqual(["after-restart"]);
    expect((await store.getCursor("swaps:test"))?.block).toBe(50n);
  });

  it("never reads before `start`", async () => {
    const c = new FakeChain();
    c.head = 300n;
    c.add(10n, "too-old");
    c.add(260n);
    const store = new MemoryEventStore();
    await syncEvents(c.source(), store, c.opts({ start: 250n }));
    expect(c.reads.every(([a]) => a >= 250n)).toBe(true);
    expect(await tags(store)).toEqual(["e260"]);
  });

  it("leaves out rows past the flood limit, and says how many, newest kept", async () => {
    const c = new FakeChain();
    c.head = 99n;
    for (let i = 0; i < 10; i++) c.add(BigInt(i + 1));
    const store = new MemoryEventStore();
    const r = await syncEvents(c.source(), store, c.opts({ maxRowsPerRange: 4 }));
    expect(r.dropped).toBe(6);
    expect(await tags(store)).toEqual(["e7", "e8", "e9", "e10"]);
  });

  it("keeps streams apart: one job's cursor and rows do not touch another's", async () => {
    const c = new FakeChain();
    c.head = 50n;
    c.add(20n);
    const store = new MemoryEventStore();
    await syncEvents(c.source("swaps:a"), store, c.opts());
    expect(await store.getCursor("swaps:b")).toBeNull();
    expect(await store.rows("swaps:b")).toEqual([]);
  });

  it("stops with a gap if the node cannot give a block hash, instead of saving a cursor it cannot check", async () => {
    const c = new FakeChain();
    c.head = 50n;
    c.add(20n);
    const store = new MemoryEventStore();
    const r = await syncEvents(c.source(), store, c.opts({ hashOf: async () => null }));
    expect(r.status).toBe("partial");
    expect(await store.getCursor("swaps:test")).toBeNull();
    expect(await store.rows("swaps:test")).toEqual([]);
  });
});
