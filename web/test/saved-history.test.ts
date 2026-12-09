import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zeroAddress } from 'viem';
import { afterAll, describe, expect, it } from 'vitest';
import { SqliteEventStore } from '../../keeper/src/event-store-sqlite.js';
import { poolId, sortedKey } from '../../keeper/src/pricing/poolmath.js';
import { BASKET_INFOS } from '../src/server/baskets';
import { closeSaved, FRESH_BLOCKS, START_META, syncBaskets } from '../src/server/basket-events';
import { makeCache } from '../src/server/cache';
import type { Chain } from '../src/server/chain';
import type { Deps } from '../src/server/deps';
import { historyAnswer } from '../src/server/history';
import { sqrtAtTick } from '../src/server/pool';

const E18 = 10n ** 18n;
const elon = BASKET_INFOS[0]!;
const POOL = poolId(sortedKey(zeroAddress, elon.address, 3000, 60));
const sitePools = new Map(BASKET_INFOS.map((i) => [i.address.toLowerCase(), poolId(sortedKey(zeroAddress, i.address, 3000, 60))]));
const NOW = 10 * 86_400;
const HEAD = 1_000_000n;
const dir = mkdtempSync(join(tmpdir(), 'krater-saved-'));
afterAll(() => {
  closeSaved();
  rmSync(dir, { recursive: true, force: true });
});

const at = (block: number, time: number, logIndex = 0) => ({ blockNumber: BigInt(block), logIndex, transactionHash: `0x${block.toString(16).padStart(64, '0')}`, blockTimestamp: BigInt(time) });
const logs = {
  swaps: [
    { ...at(100, NOW - 2 * 86_400), args: { id: POOL, amount0: -2n * E18, amount1: 5n * E18, sqrtPriceX96: sqrtAtTick(18_000) } },
    { ...at(300, NOW - 60), args: { id: POOL, amount0: 4n * E18, amount1: -9n * E18, sqrtPriceX96: sqrtAtTick(18_100) } },
  ],
  shares: [{ ...at(200, NOW - 86_400, 9), address: elon.address, eventName: 'Minted', args: { shares: 3n * E18 } }],
};

/** A node that serves `logs`, counts the reads, and can be told to refuse every one. */
function node(refuse = false) {
  const state = { reads: 0 };
  return {
    state,
    getLogs: async (r: { event?: unknown; fromBlock: bigint; toBlock: bigint }) => {
      state.reads++;
      if (refuse) throw new Error('the chain must not be read');
      return ((r.event ? logs.swaps : logs.shares) as { blockNumber: bigint }[]).filter((l) => l.blockNumber >= r.fromBlock && l.blockNumber <= r.toBlock);
    },
    getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({ hash: `0x${blockNumber.toString(16).padStart(64, '0')}` }),
  };
}

function setup(n: ReturnType<typeof node>, eventsDb: string | null, head = HEAD) {
  const c = {
    config: { network: 'local-fork' }, logs: n, logsBackup: null, sitePools, resolved: { addresses: { poolManager: '0x1' } },
    reader: { head: async () => ({ number: head, timestamp: BigInt(NOW) }) },
  } as unknown as Chain;
  const config = { network: 'local-fork', cacheSeconds: { history: 15 }, eventsDb };
  return { c, deps: { config: () => config, chain: async () => c, cached: makeCache(() => 0) } as unknown as Deps };
}

/** Fill a file from the node, the way `npm run sync-events` does. */
async function fill(name: string, head = HEAD, start = 0n) {
  const file = join(dir, name);
  const store = new SqliteEventStore(file);
  const { c } = setup(node(), null, head);
  const r = await syncBaskets(c, c.logs, store, head, start);
  store.close();
  return { file, r };
}

describe('history from the saved events', () => {
  it('gives the same answer as reading the chain, without reading the chain', async () => {
    const live = await historyAnswer(setup(node(), null).deps, true);
    const { file, r } = await fill('fresh.db');
    expect(r.every((x) => x.status === 'ok')).toBe(true);
    const refusing = node(true);
    const saved = await historyAnswer(setup(refusing, file).deps, true);
    expect(refusing.state.reads).toBe(0);
    expect(saved.state).toBe('ok');
    expect(saved.data).toEqual(live.data);
    expect(saved.data!.elon!.activity!.map((a) => a.kind)).toEqual(['sell', 'mint', 'buy']);
  });

  it('reads the chain when the saved events are behind the head by more than the fresh limit', async () => {
    const { file } = await fill('stale.db', HEAD - FRESH_BLOCKS - 10n);
    const n = node();
    const a = await historyAnswer(setup(n, file).deps, true);
    expect(n.state.reads).toBeGreaterThan(0);
    expect(a.data!.elon!.activity!).toHaveLength(3);
  });

  it('reads the chain when the file does not reach back over the whole week', async () => {
    const { file } = await fill('short.db', HEAD, 500_000n); // starts at 500000, the week starts at 0
    const n = node();
    await historyAnswer(setup(n, file).deps, true);
    expect(n.state.reads).toBeGreaterThan(0);
  });

  it('reads the chain when the job never finished (no start recorded)', async () => {
    const { file } = await fill('nometa.db');
    const s = new SqliteEventStore(file);
    (s as unknown as { db: { exec: (q: string) => void } }).db.exec(`DELETE FROM meta WHERE key = '${START_META}'`);
    s.close();
    closeSaved();
    const n = node();
    await historyAnswer(setup(n, file).deps, true);
    expect(n.state.reads).toBeGreaterThan(0);
  });

  it('reads the chain when the file is missing, empty or not a database, instead of failing', async () => {
    for (const file of [join(dir, 'missing', 'x.db'), join(dir, 'garbage.db')]) {
      if (file.endsWith('garbage.db')) writeFileSync(file, 'this is not a database');
      const n = node();
      const a = await historyAnswer(setup(n, file).deps, true);
      expect(n.state.reads, file).toBeGreaterThan(0);
      expect(a.state).toBe('ok');
    }
  });
});
