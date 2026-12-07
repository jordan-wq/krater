import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FINAL_DEPTH, LogIndex } from '../src/server/index-logs';
import { addr, E, fake, ids, LAUNCHER, launched, log, START } from './launches-fake';

const setup = (over = {}) => {
  const f = fake();
  const options = { launcher: LAUNCHER, launcherBlock: START, network: f.config.network, dataDir: f.config.dataDir, ...over };
  return { ...f, options, index: new LogIndex(options) };
};
const final = (head: bigint) => head - FINAL_DEPTH;

describe('the event index', () => {
  it("ignores another launcher's events and the events of pots we did not make", async () => {
    const { state, index, client } = setup();
    const stranger = addr(0xbad);
    state.ignoreFilter = true; // even a node that ignores the filter
    state.logs.push(
      launched(7, START + 20n, stranger),
      log(ids(7).pot, 'Collected', { amount: E }, START + 21n),
      log(stranger, 'Ignited', { toFeed: E, toDeepen: E }, START + 22n),
      log(ids(1).pot, 'Collected', { amount: E }, START + 23n),
    );
    const read = await index.read(client, state.head);
    expect(read.launches.map((l) => l.basket)).toEqual([ids(1).basket]);
    expect(read.events).toHaveLength(1);
    expect(read.events[0]).toMatchObject({ kind: 'collected', basket: ids(1).basket });
    const asked = state.spans.flatMap((s) => [s.address].flat());
    expect(new Set(asked)).toEqual(new Set([LAUNCHER, ids(1).pot]));
  });

  it('halves the range until the node accepts it, without losing or doubling events', async () => {
    const { state, index, client } = setup();
    state.maxSpan = 1000n;
    state.logs.push(log(ids(1).pot, 'Collected', { amount: E }, state.head - 3n));
    const read = await index.read(client, state.head);
    expect(read.launches).toHaveLength(1);
    expect(read.events).toHaveLength(1);
    expect(read.complete).toBe(true);
  });

  it('gives up when the node refuses everything, rather than answering with nothing', async () => {
    const { state, index, client } = setup();
    state.maxSpan = 0n;
    await expect(index.read(client, state.head)).rejects.toThrow('block range too wide');
    expect(state.spans.length).toBeLessThan(20);
  });

  it('saves a long first scan as it goes and carries on next time', async () => {
    const { state, index, client } = setup();
    state.head = START + 400_000n;
    state.maxSpan = 1000n;
    await expect(index.read(client, state.head)).rejects.toThrow('still being read');
    const read = await index.read(client, state.head);
    expect(read.launches).toHaveLength(1);
  });

  it('marks the history incomplete when pot events cannot be read, and reads them later', async () => {
    const { state, index, client } = setup();
    state.logs.push(log(ids(1).pot, 'Collected', { amount: E }, START + 50n));
    const real = client.getLogs;
    const broken = {
      ...client,
      getLogs: ((a: { address: unknown }) =>
        Array.isArray(a.address) ? Promise.reject(new Error('refused')) : real(a as never)) as typeof real,
    };
    expect(await index.read(broken, state.head)).toMatchObject({ complete: false, events: [] });
    expect((await index.read(client, state.head)).events).toHaveLength(1);
  });

  it('starts again from the saved file, re-reading only the newest blocks', async () => {
    const { state, index, client, options } = setup();
    const recent = state.head - 10n;
    state.logs.push(log(ids(1).pot, 'Collected', { amount: E }, recent));
    await index.read(client, state.head);
    const saved = JSON.parse(readFileSync(index.file, 'utf8'));
    expect(saved.launcherTo).toBe(final(state.head).toString());
    expect(saved.launches).toHaveLength(1);
    expect(saved.events).toHaveLength(0); // the newest blocks are never saved

    state.spans.length = 0;
    state.logs.push(log(ids(1).pot, 'Collected', { amount: 2n * E }, recent + 1n));
    const again = await new LogIndex(options).read(client, state.head);
    expect(again.launches).toHaveLength(1);
    expect(again.events).toHaveLength(2);
    expect(state.spans.every((s) => s.from > final(state.head))).toBe(true);
  });

  it('reads everything again when the file is damaged or belongs to another chain history', async () => {
    for (const spoil of ['{', JSON.stringify({ anchor: '0x00' })]) {
      const { state, index, client, options } = setup();
      await index.read(client, state.head);
      if (spoil === '{') writeFileSync(index.file, spoil);
      else {
        const saved = JSON.parse(readFileSync(index.file, 'utf8'));
        writeFileSync(index.file, JSON.stringify({ ...saved, anchor: '0x00', launches: [] }));
      }
      state.spans.length = 0;
      expect((await new LogIndex(options).read(client, state.head)).launches).toHaveLength(1);
      expect(state.spans.some((s) => s.from === START)).toBe(true);
    }
  });

  it('starts again when the chain was restarted under a running server', async () => {
    const { state, index, client, options } = setup();
    expect((await index.read(client, state.head)).launches.map((l) => l.basket)).toEqual([ids(1).basket]);
    state.otherChain = 7n;
    state.logs = [launched(2, START + 30n)];
    state.head += 20_000n;
    expect((await index.read(client, state.head)).launches.map((l) => l.basket)).toEqual([ids(2).basket]);
    expect((await new LogIndex(options).read(client, state.head)).launches.map((l) => l.basket)).toEqual([ids(2).basket]);
  });

  it('keeps nothing of what a second node said', async () => {
    const { state, index, client } = setup();
    await index.read(client, state.head);
    const saved = readFileSync(index.file, 'utf8');
    state.head += 20_000n;
    state.logs.push(launched(9, state.head - 15_000n));
    expect((await index.read(client, state.head, true)).launches).toHaveLength(2);
    expect(readFileSync(index.file, 'utf8')).toBe(saved);
    state.logs.pop(); // the second node made it up
    expect((await index.read(client, state.head)).launches).toHaveLength(1);
  });

  it('keeps a file per network and launcher', async () => {
    const a = setup();
    const b = new LogIndex({ ...a.options, launcher: addr(0x1001) });
    const c = new LogIndex({ ...a.options, network: 'local-fork' });
    expect(new Set([a.index.file, b.file, c.file]).size).toBe(3);
    await a.index.read(a.client, a.state.head);
    expect(existsSync(a.index.file)).toBe(true);
    expect((await b.read(a.client, a.state.head)).launches).toHaveLength(0);
  });
});
