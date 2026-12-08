import fc from "fast-check";
import { getAddress, type Address } from "viem";
import { describe, expect, it } from "vitest";
import { TransferStore, blockAt, parseListArgs, readTransfers } from "../src/holders-cli.js";
import { leafOf, minimumWeight, proves, tree, weigh, type Transfer } from "../src/holders.js";

const who = (n: number): Address => getAddress(`0x${n.toString(16).padStart(40, "0")}`);
const ZERO = who(0);
const [A, B, C] = [who(0xa1), who(0xb2), who(0xc3)];
const t = (from: Address, to: Address, value: bigint, time: bigint): Transfer => ({ from, to, value, time });
const none = new Set<string>();
const weightOf = (r: ReturnType<typeof weigh>, a: Address) => r.holdings.find((h) => h.address === a)?.weight ?? 0n;

describe("weigh", () => {
  it("counts how much and how long", () => {
    const r = weigh([t(ZERO, A, 100n, 10n), t(A, B, 40n, 150n)], 100n, 200n, none);
    expect(weightOf(r, A)).toBe(100n * 50n + 60n * 50n);
    expect(weightOf(r, B)).toBe(40n * 50n);
    expect(r.total).toBe(100n * 100n);
  });
  it("gives nothing for tokens held for no time, before the period or after it", () => {
    const r = weigh([t(ZERO, A, 100n, 1n), t(A, B, 100n, 50n), t(B, C, 100n, 150n), t(C, B, 100n, 150n), t(B, A, 100n, 200n), t(A, C, 100n, 201n)], 100n, 200n, none);
    expect(r.holdings).toEqual([{ address: B, weight: 100n * 100n }]);
  });
  it("leaves excluded addresses out of the total", () => {
    const r = weigh([t(ZERO, A, 75n, 1n), t(ZERO, B, 25n, 1n)], 0n, 10n, new Set([A.toLowerCase()]));
    expect(r.holdings.map((h) => h.address)).toEqual([B]);
    expect(r.total).toBe(25n * 9n);
  });
  it("pays from the minimum holding up, and leaves dust out however many wallets it is in", () => {
    const [supply, least] = [10n ** 27n, 10_000n * 10n ** 18n];
    const dust = Array.from({ length: 5000 }, (_, i) => t(A, who(0x100000 + i), 1n, 2n));
    const r = weigh([t(ZERO, A, supply, 1n), t(A, B, least, 1n), t(A, C, least - 1n, 1n), ...dust], 10n, 110n, none, minimumWeight(least, 10n, 110n));
    expect(r.holdings.map((h) => h.address)).toEqual([A, B]);
    expect(r.total).toBe(r.holdings[0]!.weight + r.holdings[1]!.weight);
  });
  it("looks at the average over the period, not at one moment", () => {
    const least = 100n;
    // B holds twice the minimum for half the time; C holds ten times it for a twentieth.
    const r = weigh([t(ZERO, A, 10_000n, 1n), t(A, B, 200n, 50n), t(A, C, 1000n, 95n)], 0n, 100n, none, minimumWeight(least, 0n, 100n));
    expect(r.holdings.map((h) => h.address)).toEqual([A, B]);
  });
  it("handles sending to yourself", () => {
    expect(weigh([t(ZERO, A, 10n, 1n), t(A, A, 10n, 5n)], 1n, 11n, none).total).toBe(100n);
  });
  it("refuses gaps, wrong order, empty periods and totals the contract cannot hold", () => {
    expect(() => weigh([t(A, B, 1n, 1n)], 0n, 10n, none)).toThrow(/missing/);
    expect(() => weigh([t(ZERO, A, 1n, 5n), t(ZERO, A, 1n, 4n)], 0n, 10n, none)).toThrow(/order/);
    expect(() => weigh([], 10n, 10n, none)).toThrow(/empty/);
    expect(() => weigh([t(ZERO, A, 2n ** 128n, 0n)], 0n, 10n, none)).toThrow(/fit/);
  });
  it("matches counting second by second, and splitting tokens over wallets gains nothing", () => {
    fc.assert(
      fc.property(fc.array(fc.record({ from: fc.integer({ min: 0, max: 3 }), to: fc.integer({ min: 0, max: 3 }), value: fc.integer({ min: 0, max: 50 }), gap: fc.integer({ min: 0, max: 7 }) }), { maxLength: 30 }), fc.integer({ min: 0, max: 40 }), fc.integer({ min: 1, max: 60 }), (moves, start, length) => {
        const end = start + length;
        const bal = [0, 0, 0, 0];
        const list: Transfer[] = [];
        let time = 0;
        for (const m of moves) {
          time += m.gap;
          const value = m.from === 0 ? m.value : Math.min(m.value, bal[m.from]!);
          if (m.from !== 0) bal[m.from]! -= value;
          bal[m.to]! += value;
          list.push(t(who(m.from), who(m.to), BigInt(value), BigInt(time)));
        }
        const slow = [0, 0, 0, 0];
        for (let s = start; s < end; s++) {
          const b = [0, 0, 0, 0];
          for (const x of list) if (x.time <= BigInt(s)) { b[Number(x.from)]! -= Number(x.value); b[Number(x.to)]! += Number(x.value); }
          for (const i of [1, 2, 3]) slow[i]! += b[i]!;
        }
        const r = weigh(list, BigInt(start), BigInt(end), none);
        for (const i of [1, 2, 3]) expect(weightOf(r, who(i))).toBe(BigInt(slow[i]!));
      }),
    );
  });
});

describe("tree", () => {
  it("proves every leaf at every size, and no other weight", () => {
    for (let n = 1; n <= 33; n++) {
      const hs = Array.from({ length: n }, (_, i) => ({ address: who(i + 1), weight: BigInt(i + 1) }));
      const leaves = hs.map((h) => leafOf(99901, A, 7n, h));
      const { root, proofs } = tree(leaves);
      hs.forEach((h, i) => {
        expect(proves(root, leaves[i]!, proofs[i]!)).toBe(true);
        expect(proves(root, leafOf(99901, A, 7n, { ...h, weight: h.weight + 1n }), proofs[i]!)).toBe(false);
        expect(proves(root, leafOf(99901, A, 8n, h), proofs[i]!)).toBe(false);
      });
      expect(tree([...leaves].reverse()).root).toBe(root);
    }
    expect(() => tree([])).toThrow(/nobody/);
  });
});

describe("reading", () => {
  it("finds the last block at or before a time, also when blocks share one", async () => {
    const times = [10n, 10n, 12n, 12n, 12n, 15n];
    const client = { getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: times[Number(blockNumber)]! }) } as never;
    expect(await blockAt(client, 12n, 0n, 5n)).toBe(4n);
    expect(await blockAt(client, 14n, 0n, 5n)).toBe(4n);
    expect(await blockAt(client, 99n, 0n, 5n)).toBe(5n);
    await expect(blockAt(client, 9n, 0n, 5n)).rejects.toThrow(/from-block/);
  });
  it("asks for less when a node refuses, and misses nothing", async () => {
    let asked = 0;
    const node = (longest: bigint) => ({
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        asked++;
        if (toBlock - fromBlock + 1n > longest) throw new Error("range too long");
        const blocks = Array.from({ length: Number(toBlock - fromBlock + 1n) }, (_, i) => fromBlock + BigInt(i));
        return blocks.map((n) => ({ blockNumber: n, logIndex: 0, args: { from: A, to: B, value: n }, blockTimestamp: n % 2n ? n * 10n : undefined }));
      },
    }) as never;
    const { logs, times } = await readTransfers(node(70n), A, 5n, 1004n, 500n);
    expect(logs.map((l) => l.block)).toEqual(Array.from({ length: 1000 }, (_, i) => BigInt(i + 5)));
    expect(times.get(7n)).toBe(70n);
    expect(times.has(8n)).toBe(false);
    asked = 0;
    await expect(readTransfers(node(0n), A, 5n, 1004n, 500n)).rejects.toThrow(/too long/);
    expect(asked).toBeLessThan(10);
  });
  it("gets through a burst of transfers on a node that limits events per answer", async () => {
    const inBlock = (n: bigint) => (n >= 100n && n < 120n ? 1200 : 1);
    const node = {
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        const out = [];
        for (let n = fromBlock; n <= toBlock; n++) for (let i = 0; i < inBlock(n); i++) out.push({ blockNumber: n, logIndex: i, args: { from: A, to: A, value: 0n } });
        if (out.length > 2000) throw new Error("too many events");
        return out;
      },
    } as never;
    const { logs } = await readTransfers(node, A, 0n, 999n, 1000n);
    expect(logs.length).toBe(980 + 20 * 1200);
  });
  it("keeps transfers between runs and reads only new ones", async () => {
    const asked: [bigint, bigint][] = [];
    const node = {
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        asked.push([fromBlock, toBlock]);
        return Array.from({ length: Number(toBlock - fromBlock + 1n) }, (_, i) => ({ blockNumber: fromBlock + BigInt(i), logIndex: 0, args: { from: A, to: B, value: 1n }, blockTimestamp: 7n }));
      },
    } as never;
    const blocks = (r: { block: bigint }[]) => r.map((l) => Number(l.block));
    const one = new TransferStore(C, 5n);
    expect(blocks(await one.upTo(node, 9n, 100n))).toEqual([5, 6, 7, 8, 9]);
    expect(blocks(await one.upTo(node, 7n, 100n))).toEqual([5, 6, 7]); // an older list, nothing new to read
    const two = new TransferStore(C, 5n, one.save(8n)); // the last block is read again
    const r = await two.upTo(node, 10n, 100n);
    expect(blocks(r)).toEqual([5, 6, 7, 8, 9, 10]);
    expect(asked).toEqual([[5n, 9n], [9n, 10n]]);
    // Not ours, damaged or empty: start over.
    for (const s of [new TransferStore(A, 5n, one.save(8n)), new TransferStore(C, 4n, one.save(8n)), new TransferStore(C, 5n, "{"), new TransferStore(C, 5n, one.save(1n))]) {
      asked.length = 0;
      await s.upTo(node, 6n, 100n);
      expect(asked).toEqual([[s.first, 6n]]);
    }
    const empty = { getLogs: async () => [{ blockNumber: 5n, logIndex: 0, args: { from: A, to: B, value: 0n } }, { blockNumber: 5n, logIndex: 1, args: { from: A, to: A, value: 9n } }] } as never;
    expect(await new TransferStore(C, 5n).upTo(empty, 5n, 1n)).toEqual([]);
  });
  it("is strict about its arguments", () => {
    const ok = ["--target", "fork", "--pour", A, "--from-block", "5"];
    expect(parseListArgs(ok, {})).toMatchObject({ pour: A, fromBlock: 5n, step: 10000n, exclude: [] });
    expect(() => parseListArgs(ok.slice(2), {})).toThrow(/no target/);
    expect(() => parseListArgs([...ok, "--round", "x"], {})).toThrow(/whole number/);
    expect(() => parseListArgs([...ok, "--exclude", "0x12"], {})).toThrow(/bad address/);
    expect(() => parseListArgs([...ok, "--step", "0"], {})).toThrow(/above 0/);
    expect(() => parseListArgs([...ok, "--post", "1"], {})).toThrow(/unknown argument/);
    expect(() => parseListArgs(ok, { ELYSIUM_FORK_URL: "https://example.org" })).toThrow(/local/);
  });
});
