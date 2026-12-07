import { describe, expect, it, vi } from 'vitest';
import { GET as getOne } from '../app/api/launches/[basket]/route';
import { GET as getList } from '../app/api/launches/route';
import { GET as getRecorders } from '../app/api/recorders/route';
import { launchDetail, listLaunches, positionAmounts, sqrtAtTick } from '../src/server/launches';
import { readConfig } from '../src/server/config';
import { launcherSlot, potSlot, recorders } from '../src/server/recorders';
import { addr, Down, E, fake, ids, LAUNCHER, launched, log, REGISTRY, Revert, START, word } from './launches-fake';

vi.mock('../src/server/pool', () => ({
  poolFigures: async () => ({ priceHype: 2.2, depthHype: 0.5, reason: null }),
}));

const basket = ids(1).basket;
const unknown = addr(0xdead);

describe('no launcher configured', () => {
  it('answers not-deployed with empty data and never connects', async () => {
    const f = fake({ launchers: [] });
    const list = await listLaunches(0, 24, f.deps);
    const one = await launchDetail(basket, f.deps);
    const rec = await recorders(f.deps);
    expect(list).toMatchObject({ state: 'not-deployed', data: { items: [], total: 0 } });
    expect(one).toMatchObject({ status: 200, envelope: { state: 'not-deployed', data: null } });
    expect(rec).toMatchObject({ state: 'not-deployed', data: { launcher: [], pots: [] } });
    expect(f.state.connects).toBe(0);
    expect(f.state.calls).toBe(0);
  });

  it('through the routes', async () => {
    vi.stubEnv('KRATER_LAUNCHERS', '');
    const list = await getList(new Request('http://x/api/launches?offset=3&limit=999'));
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ state: 'not-deployed', data: { offset: 3, limit: 24 } });
    const one = (b: string) => getOne(new Request('http://x'), { params: Promise.resolve({ basket: b }) });
    expect((await one('nonsense')).status).toBe(400);
    expect((await one(basket)).status).toBe(200);
    expect((await getRecorders()).status).toBe(200);
    vi.unstubAllEnvs();
  });

  it('settings that make no sense are unavailable', async () => {
    vi.stubEnv('KRATER_LAUNCHERS', 'not an address');
    const list = await getList(new Request('http://x/api/launches'));
    expect(list.status).toBe(503);
    expect(await list.json()).toMatchObject({ state: 'unavailable', data: null });
    vi.unstubAllEnvs();
  });
});

describe('settings', () => {
  const a = addr(0x1111);
  const b = addr(0x2222);

  it('have defaults, with nothing deployed', () => {
    expect(readConfig({})).toMatchObject({ network: 'elysium', rpcFallbackUrl: null, parallel: 3, launchers: [] });
    expect(readConfig({ KRATER_RPC_URL: 'http://127.0.0.1:8548' })).toMatchObject({ network: 'local-fork', parallel: 8 });
  });

  it('can be changed without touching code', () => {
    const c = readConfig({
      KRATER_RPC_URL: 'https://paid.example/key',
      KRATER_RPC_FALLBACK_URL: 'https://rpc.elysium.kinetiq.xyz',
      KRATER_RPC_PARALLEL: '12',
      KRATER_RPC_REQUESTS_PER_HOUR: '90000',
      KRATER_CACHE_BASKETS_SECONDS: '20',
      KRATER_LAUNCHERS: `${a}@5, ${b}@9`,
    });
    expect(c).toMatchObject({ rpcUrl: 'https://paid.example/key', parallel: 12, requestsPerHour: 90_000 });
    expect(c.cacheSeconds.baskets).toBe(20);
    expect(c.launchers).toEqual([{ address: a, block: 5n }, { address: b, block: 9n }]);
  });

  it('refuses values that make no sense', () => {
    expect(() => readConfig({ KRATER_LAUNCHERS: a })).toThrow('address@deploymentBlock');
    expect(() => readConfig({ KRATER_LAUNCHERS: `${a}@1,${a}@2` })).toThrow('twice');
    expect(() => readConfig({ KRATER_RPC_PARALLEL: '0' })).toThrow('KRATER_RPC_PARALLEL');
    expect(() => readConfig({ KRATER_RPC_FALLBACK_URL: 'http://127.0.0.1:8545' })).toThrow('local');
  });
});

describe('a second launcher', () => {
  it('adds its launches and keeps the old ones', async () => {
    const second = addr(0x1001);
    const f = fake({ launchers: [{ address: LAUNCHER, block: START }, { address: second, block: START + 100n }] });
    const two = ids(2);
    f.state.logs.push(launched(2, START + 200n, second));
    f.state.answers.set(`${second}.registry`, REGISTRY);
    f.state.answers.set(`${second}.launches`, [two.token, two.pot, 0, 2n * E]);
    f.state.answers.set(`${second}.listLength`, 0n);

    const list = await listLaunches(0, 24, f.deps);
    expect(list.data!.items.map((l) => l.basket)).toEqual([two.basket, basket]);
    expect((await launchDetail(basket, f.deps)).status).toBe(200);
    expect((await launchDetail(two.basket, f.deps)).status).toBe(200);
    // Token readings are those of the current (last) launcher; pots of both are listed.
    const rec = (await recorders(f.deps)).data!;
    expect(rec.launcher).toEqual([]);
    expect(rec.pots).toHaveLength(2);
  });
});

describe('a launch', () => {
  it('reads figures, state and history', async () => {
    const f = fake();
    f.state.logs.push(
      log(ids(1).pot, 'Collected', { amount: 0n }, START + 11n),
      log(ids(1).pot, 'Ignited', { toFeed: 2n * E, toDeepen: 3n * E }, START + 12n),
      log(ids(1).pot, 'Erupted', { side: 1, shares: E / 100n, spent: E / 10n, tip: E / 1000n }, START + 19_999n),
      log(LAUNCHER, 'FeesSent', { basket, pot: ids(1).pot, hype: E, shares: 0n }, START + 19_999n, 1),
    );
    const { status, envelope } = await launchDetail(basket, f.deps);
    expect(status).toBe(200);
    expect(envelope.state).toBe('ok');
    const d = envelope.data!;
    expect(d.state).toBe('filling');
    expect(d.valueHype).toBe(2);
    expect(d.gapPct).toBeCloseTo(10);
    expect(d.creatorSharePct).toBe(25);
    expect(d.warnings.join(' ')).toMatch(/Thin pool.*holds 25\.0%.*readings are missing/s);
    expect(d.history.map((h) => h.kind)).toEqual(['fees-sent', 'erupted', 'ignited', 'launched']);
    expect(d.history[1]).toMatchObject({ side: 'deepen', hype: 0.1, tipHype: 0.001, time: 1_000_000 + Number(START + 19_999n) });
    expect(d.history[2]).toMatchObject({ hype: 5, toFeedHype: 2, toDeepenHype: 3 });
    expect(d.historyComplete).toBe(true);
  });

  it.each([
    ['full', false, 0n, 5n * E],
    ['erupting', true, E, 0n],
    ['waiting', false, E, 0n],
    ['filling', true, 10n ** 14n, 0n], // a leftover too small to ever be spent is not money set aside
  ])('is %s', async (expected, ready, reserve, filling) => {
    const f = fake();
    const pot = ids(1).pot;
    f.state.answers.set(`${pot}.references`, [ready, [], [], 0n]);
    f.state.answers.set(`${pot}.sides`, [reserve, 0n, 0n, 0n, 0n]);
    f.state.answers.set(`${pot}.filling`, filling);
    f.state.answers.set(`${pot}.available`, E / 10n);
    const d = (await launchDetail(basket, f.deps)).envelope.data!;
    expect(d.state).toBe(expected);
    expect(d.waitReason === null).toBe(expected !== 'waiting');
    if (!ready) expect(d.feed.availableHype).toBe(0); // nothing can be paid out without readings
  });

  it('refuses a launcher with no code, another registry, or a record that differs from the event', async () => {
    for (const [key, value] of [
      ['code', '0x'],
      ['registry', addr(0x9999)],
      ['launches', [ids(1).token, addr(0x9999), 0, E]],
    ] as const) {
      const f = fake();
      if (key === 'code') f.state.code = value as `0x${string}`;
      else f.state.answers.set(`${LAUNCHER}.${key}`, value);
      const { status, envelope } = await launchDetail(basket, f.deps);
      expect(status).toBe(503);
      expect(envelope).toMatchObject({ state: 'unavailable', data: null });
    }
  });

  it('is 404 for a basket our launcher did not make, with no reads beyond the shared index', async () => {
    const f = fake();
    expect((await launchDetail(unknown, f.deps)).status).toBe(404);
    const calls = f.state.calls;
    for (let i = 1; i < 20; i++) expect((await launchDetail(addr(0xdead + i), f.deps)).status).toBe(404);
    expect(f.state.calls).toBe(calls);
    expect((await launchDetail('0x12', f.deps)).status).toBe(400);
  });

  it('pages newest first, and past the end costs nothing more', async () => {
    const f = fake();
    f.state.logs = [1, 2, 3].map((n) => launched(n, START + BigInt(n)));
    const page = await listLaunches(1, 1, f.deps);
    expect(page.data).toMatchObject({ total: 3, offset: 1, limit: 1 });
    expect(page.data!.items.map((l) => l.basket)).toEqual([ids(2).basket]);
    expect(page.data!.items[0]!.launch).not.toHaveProperty('holdings');
    const calls = f.state.calls;
    expect((await listLaunches(50, 24, f.deps)).data!.items).toEqual([]);
    expect(f.state.calls).toBe(calls);
  });
});

describe('a node that fails', () => {
  it('is unavailable at first, then keeps the last good answer as stale, and hides the address', async () => {
    const f = fake();
    f.state.down = true;
    const first = await listLaunches(0, 24, f.deps);
    expect(first).toMatchObject({ state: 'unavailable', data: null, read: null });
    expect(first.error).not.toMatch(/secret|key/);
    expect((await launchDetail(basket, f.deps)).status).toBe(503);

    f.state.down = false;
    f.state.now = 20_000;
    const good = await listLaunches(0, 24, f.deps);
    expect(good.state).toBe('ok');

    f.state.down = true;
    f.state.now = 60_000;
    await listLaunches(0, 24, f.deps); // starts the refresh that fails
    await new Promise((r) => setTimeout(r, 20));
    const after = await listLaunches(0, 24, f.deps);
    expect(after.state).toBe('stale');
    expect(after.read).toEqual(good.read);
    expect(after.data!.items[0]).toEqual({ ...good.data!.items[0], old: true, error: expect.any(String) });
    expect(JSON.stringify(after)).not.toMatch(/secret|key|example/);
    // The old list cannot know about newer launches.
    expect((await launchDetail(unknown, f.deps)).status).toBe(503);
  });

  it('does not turn a failed name read into a name', async () => {
    const f = fake();
    f.state.answers.set(`${ids(1).token}.name`, new Down('fetch failed'));
    const list = await listLaunches(0, 24, f.deps);
    expect(list.data!.items[0]).toMatchObject({ basket, launch: null, read: null, error: expect.any(String) });
  });

  it('leaves a gap for one launch that cannot be read, and shows the others', async () => {
    const f = fake();
    f.state.logs.push(launched(2, START + 20n));
    f.state.answers.set(`${ids(2).pot}.filling`, new Down('fetch failed'));
    const list = await listLaunches(0, 24, f.deps);
    expect(list.state).toBe('ok');
    expect(list.data!.items.map((i) => i.launch?.basket ?? null)).toEqual([null, basket]);
  });
});

describe('what a visitor can make the server do', () => {
  it('reads each launch once, whatever pages are asked for', async () => {
    const f = fake();
    f.state.logs = [1, 2, 3, 4].map((n) => launched(n, START + BigInt(n)));
    await listLaunches(0, 24, f.deps);
    const calls = f.state.calls;
    for (let offset = 0; offset < 4; offset++) await listLaunches(offset, 1 + offset, f.deps);
    expect((await launchDetail(ids(3).basket, f.deps)).status).toBe(200);
    expect(f.state.calls).toBe(calls);
  });

  it('keeps eruptions when someone floods the history, and says that it is shortened', async () => {
    const f = fake();
    const pot = ids(1).pot;
    f.state.logs.push(log(pot, 'Ignited', { toFeed: E, toDeepen: E }, START + 12n));
    for (let i = 0; i < 400; i++) f.state.logs.push(log(pot, 'Collected', { amount: i % 2 ? 1n : 0n }, START + 13n, i));
    const d = (await launchDetail(basket, f.deps)).envelope.data!;
    expect(d.history.filter((h) => h.kind === 'collected')).toHaveLength(50);
    expect(d.history.slice(-2).map((h) => h.kind)).toEqual(['ignited', 'launched']);
    expect(d).toMatchObject({ historyComplete: true, historyShortened: true });
  });
});

describe('names chosen by strangers', () => {
  it('are cleaned and capped, and a name() that reverts is unnamed', async () => {
    const f = fake();
    const { token, basket: b } = ids(1);
    f.state.answers.set(`${token}.name`, `<script>alert(1)</script>${'A'.repeat(5000)}`);
    f.state.answers.set(`${token}.symbol`, '‮EPYH​\u0007');
    f.state.answers.set(`${b}.name`, new Revert('execution reverted'));
    f.state.answers.set(`${b}.symbol`, '⁦⁩‏');
    const item = (await listLaunches(0, 24, f.deps)).data!.items[0]!.launch!;
    expect([...item.tokenName].length).toBe(40);
    expect(item.tokenName.startsWith('<script>')).toBe(true); // not escaped here: pages use esc()
    expect(item.tokenSymbol).toBe('EPYH');
    expect(item.basketName).toBe('unnamed');
    expect(item.basketSymbol).toBe('unnamed');
  });
});

describe('reading periods', () => {
  it('decodes the stored buckets of the launcher and the pots', async () => {
    const f = fake({ network: 'local-fork' }); // a fork may have an old head
    f.state.time = Math.floor(f.state.time / 600) * 600 + 30;
    const now = BigInt(f.state.time) / 600n;
    const put = (a: string, slot: string, bucket: bigint) =>
      f.state.storage.set(`${a}:${BigInt(slot)}`, word((123n << 64n) | bucket));
    for (const back of [6n, 4n, 3n, 1n]) put(LAUNCHER, launcherSlot(0n, (now - back) % 8n), now - back);
    for (const back of [2n, 0n]) put(ids(1).pot, potSlot((now - back) % 8n), now - back);
    put(ids(1).pot, potSlot((now - 5n) % 8n), now - 13n); // an old reading left in the ring
    const data = (await recorders(f.deps)).data!;
    expect(data.needed).toBe(4);
    expect(data.launcher[0]).toMatchObject({ periods: [true, false, true, true, false, true], current: false, ready: true });
    expect(data.pots[0]).toMatchObject({ periods: [false, false, false, false, true, false], current: true, ready: false });
  });
});

describe('the value of a position', () => {
  it('matches ordinary arithmetic', () => {
    for (const tick of [-246_480, -16_080, 0, 60, 230_400]) {
      expect(Number(sqrtAtTick(tick)) / 2 ** 96 / 1.0001 ** (tick / 2)).toBeCloseTo(1, 9);
    }
    const x = positionAmounts(10n ** 18n, 0, 1n << 96n);
    const edge = 1.0001 ** (-230_400 / 2);
    expect(Number(x.hype) / 1e18).toBeCloseTo(1 - edge, 9);
    expect(Number(x.shares) / 1e18).toBeCloseTo(1 - edge, 9);
    // Below the range it is all HYPE, above it all shares.
    expect(positionAmounts(10n ** 18n, 0, sqrtAtTick(-300_000)).shares).toBe(0n);
    expect(positionAmounts(10n ** 18n, 0, sqrtAtTick(300_000)).hype).toBe(0n);
  });
});

describe('the site keeps up', () => {
  it('shows a new launch and a new payout on the first request after the cache time', async () => {
    const f = fake();
    expect((await listLaunches(0, 24, f.deps)).data!.total).toBe(1);
    const two = ids(2);
    expect((await launchDetail(two.basket, f.deps)).status).toBe(404);

    f.state.logs.push(launched(2, f.state.head + 1n));
    f.state.head += 2n;
    f.state.now += 31_000;
    const list = await listLaunches(0, 24, f.deps);
    expect(list.data!.items.map((l) => l.basket)).toEqual([two.basket, basket]);
    expect((await launchDetail(two.basket, f.deps)).status).toBe(200);

    f.state.logs.push(log(two.pot, 'Ignited', { toFeed: E, toDeepen: E }, f.state.head + 1n));
    f.state.head += 2n;
    f.state.now += 31_000;
    expect((await launchDetail(two.basket, f.deps)).envelope.data!.history[0]!.kind).toBe('ignited');
  });
});
