// The server code against launches on a local fork. Skipped unless pointed at one:
//   KRATER_RPC_URL=http://127.0.0.1:8548 KRATER_LAUNCHERS=0x..@block npx vitest run test/fork
// KRATER_DUMP=1 prints the answers.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { isLocalUrl } from '../../../keeper/src/util.js';
import { launcherAbi, potAbi } from '../../src/server/abis';
import { makeCache } from '../../src/server/cache';
import { connect, pin } from '../../src/server/chain';
import { readConfig } from '../../src/server/config';
import type { Deps } from '../../src/server/deps';
import { launchDetail, listLaunches } from '../../src/server/launches';
import { recorders } from '../../src/server/recorders';

const on = Boolean(process.env.KRATER_LAUNCHERS) && isLocalUrl(process.env.KRATER_RPC_URL ?? '');
const dataDir = mkdtempSync(join(tmpdir(), 'krater-fork-'));

describe.skipIf(!on)('against the local fork', () => {
  let connected: ReturnType<typeof connect> | undefined;
  const config = () => ({ ...readConfig(), dataDir });
  const deps: Deps = { config, chain: async (lane) => (await (connected ??= connect(config())))[lane], cached: makeCache() };
  afterAll(() => rmSync(dataDir, { recursive: true, force: true }));
  const dump = (x: unknown) => process.env.KRATER_DUMP && process.stdout.write(`${JSON.stringify(x, null, 1)}\n`);

  it('lists the launches and shows each one', async () => {
    const list = await listLaunches(0, 24, deps);
    dump(list);
    expect(list.state).toBe('ok');
    expect(list.network).toBe('local-fork');
    expect(list.data!.total).toBeGreaterThan(0);
    for (const item of list.data!.items) {
      const one = await launchDetail(item.basket, deps);
      dump(one);
      expect(one.status).toBe(200);
      expect(one.envelope.data!.history.at(-1)!.kind).toBe('launched');
      expect(one.envelope.data!.historyComplete).toBe(true);
    }
    expect((await launchDetail('0x000000000000000000000000000000000000dEaD', deps)).status).toBe(404);
    // Anything older than 8000 blocks is in the file.
    const files = readdirSync(dataDir);
    expect(files).toHaveLength(1);
    dump(JSON.parse(readFileSync(join(dataDir, files[0]!), 'utf8')));
  }, 300_000);

  it('decodes the reading periods as the contracts see them', async () => {
    const answer = await recorders(deps);
    dump(answer);
    const data = answer.data!;
    const c = await deps.chain('rest');
    const block = BigInt(answer.read!.block);
    for (const [i, row] of data.launcher.entries()) {
      const cheapest = (await c.reader.read({
        address: config().launchers.at(-1)!.address,
        abi: launcherAbi,
        functionName: 'cheapest',
        args: [BigInt(i)],
        blockNumber: block,
      })) as bigint;
      expect(cheapest > 0n, row.symbol).toBe(row.ready);
    }
    const list = await listLaunches(0, 24, deps);
    for (const row of data.pots) {
      const pot = list.data!.items.find((l) => l.basket === row.address)!.launch!.pot as `0x${string}`;
      const [ready] = (await c.reader.read({ address: pot, abi: potAbi, functionName: 'references', blockNumber: block })) as [boolean];
      expect(ready, row.symbol).toBe(row.ready);
    }
    expect((await pin(c)).block).toBeGreaterThanOrEqual(block);
  }, 300_000);
});
