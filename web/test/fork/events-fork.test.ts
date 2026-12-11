// The saved events against the live history reader, on a local fork. Skipped unless pointed at one:
//   KRATER_RPC_URL=http://127.0.0.1:8546 KRATER_EVENTS_FORK=1 npx vitest run test/fork/events-fork.test.ts
import { describe, expect, it } from 'vitest';
import { SqliteEventStore } from '../../../keeper/src/event-store-sqlite.js';
import { isLocalUrl } from '../../../keeper/src/util.js';
import { itemsFromRows, SHARES_JOB, SWAPS_JOB, syncBaskets } from '../../src/server/basket-events';
import { connect, pin } from '../../src/server/chain';
import { readConfig } from '../../src/server/config';
import { scan } from '../../src/server/history';

const on = process.env.KRATER_EVENTS_FORK === '1' && isLocalUrl(process.env.KRATER_RPC_URL ?? '');

describe.skipIf(!on)('saved events equal the live history on the fork', () => {
  it('saves the same items as the live reader, and a repeat run changes nothing', async () => {
    const c = (await connect(readConfig())).index;
    const { block } = await pin(c);
    const start = block - 400_000n;
    const direct = await scan(c, c.logs, start, block);
    const total = [...direct.values()].reduce((n, l) => n + l.length, 0);

    const store = new SqliteEventStore(':memory:');
    const first = await syncBaskets(c, c.logs, store, block, start);
    expect(first.every((r) => r.status === 'ok' && r.gaps.length === 0), JSON.stringify(first, (_, v) => (typeof v === 'bigint' ? v.toString() : v))).toBe(true);
    const saved = itemsFromRows([...(await store.rows(SWAPS_JOB)), ...(await store.rows(SHARES_JOB))]);
    for (const [id, list] of direct) expect(saved.get(id), id).toEqual([...list].sort((a, b) => Number(BigInt(a.block) - BigInt(b.block)) || a.logIndex - b.logIndex));
    process.stdout.write(`events: ${total} items over ${(block - start).toString()} blocks, same in the saved copy\n`);

    // Running again changes nothing (and reads only from the cursor less the overlap).
    await syncBaskets(c, c.logs, store, block, start);
    const again = itemsFromRows([...(await store.rows(SWAPS_JOB)), ...(await store.rows(SHARES_JOB))]);
    expect(again).toEqual(saved);
    expect((await store.getCursor(SWAPS_JOB))?.block).toBe(block);
    expect((await store.getCursor(SHARES_JOB))?.block).toBe(block);
    expect(total).toBeGreaterThan(0);
  }, 300_000);
});
