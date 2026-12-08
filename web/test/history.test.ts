import { zeroAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { poolId, sortedKey } from '../../keeper/src/pricing/poolmath.js';
import { BASKET_INFOS } from '../src/server/baskets';
import { makeCache } from '../src/server/cache';
import type { Chain } from '../src/server/chain';
import type { Deps } from '../src/server/deps';
import { basketHistoryAnswer, historyAnswer, summarize, thin } from '../src/server/history';
import { sqrtAtTick } from '../src/server/pool';
import { loadPrices } from '../src/server/prices';

const E18 = 10n ** 18n;
const elon = BASKET_INFOS[0]!;
const idOf = (token: `0x${string}`) => poolId(sortedKey(zeroAddress, token, 3000, 60));
const POOL = idOf(elon.address);
const sitePools = new Map(BASKET_INFOS.map((i) => [i.address.toLowerCase(), idOf(i.address)]));
const DAY = 86_400;
const NOW = 10 * DAY;

const at = (block: number, time: number, logIndex = 0) => ({ blockNumber: BigInt(block), logIndex, transactionHash: `0x${block.toString(16)}`, blockTimestamp: BigInt(time) });
const swap = (block: number, time: number, hype: bigint, shares: bigint, tick = 18_000, logIndex = 0) =>
  ({ ...at(block, time, logIndex), args: { id: POOL, amount0: hype, amount1: shares, sqrtPriceX96: sqrtAtTick(tick) } });
const mint = (block: number, time: number, eventName = 'Minted') => ({ ...at(block, time, 9), address: elon.address, eventName, args: { shares: 3n * E18 } });

type Range = { event?: unknown; fromBlock: bigint; toBlock: bigint };
/** A node that holds these events and refuses ranges above `max` blocks. */
function node(events: { swaps: unknown[]; shares?: unknown[] }, max = Infinity) {
  const asked: Range[] = [];
  return {
    asked,
    getLogs: async (r: Range) => {
      asked.push(r);
      if (Number(r.toBlock - r.fromBlock) > max) throw new Error('range too wide');
      return ((r.event ? events.swaps : events.shares ?? []) as { blockNumber: bigint }[]).filter((l) => l.blockNumber >= r.fromBlock && l.blockNumber <= r.toBlock);
    },
  };
}

function setup(logs: ReturnType<typeof node>, logsBackup: ReturnType<typeof node> | null = null) {
  const clock = { now: 0, block: 1_000_000n };
  const c = {
    config: { network: 'local-fork' }, logs, logsBackup, sitePools, resolved: { addresses: { poolManager: '0x1' } },
    reader: { head: async () => ({ number: clock.block, timestamp: BigInt(NOW) }) },
  } as unknown as Chain;
  const config = { network: 'local-fork', cacheSeconds: { history: 15 } };
  return { clock, deps: { config: () => config, chain: async () => c, cached: makeCache(() => clock.now) } as unknown as Deps };
}

describe('basket history', () => {
  it('tells buys from sells, and lists mints and redeems, newest first', async () => {
    const { deps } = setup(node({
      swaps: [swap(100, NOW - 2 * DAY, -2n * E18, 5n * E18), swap(300, NOW - 60, 4n * E18, -9n * E18)],
      shares: [mint(200, NOW - DAY), mint(400, NOW - 5, 'Redeemed')],
    }));
    const { data, state, error } = await basketHistoryAnswer('elon', deps);
    expect([state, error]).toEqual(['ok', null]);
    expect(data!.activity.map((a) => [a.kind, a.shares, a.hype])).toEqual([['redeem', 3, null], ['sell', 9, 4], ['mint', 3, null], ['buy', 5, 2]]);
    expect(data).toMatchObject({ trades24h: 1, volume24hHype: 4 });
    expect(data!.dayAgoHype).toBeCloseTo(1.0001 ** -18_000, 6);
    const all = await historyAnswer(deps);
    expect(all.data!.elon).not.toHaveProperty('activity');
    expect((await historyAnswer(deps, true)).data!.elon!.activity).toEqual(data!.activity);
    expect(all.data!.megacap).toEqual({ dayAgoHype: null, volume24hHype: 0, trades24h: 0, points: [] });
  });

  it('then reads only the newest part, and takes a changed block from the new read', async () => {
    const swaps = [swap(100, NOW - 100, -E18, E18), swap(995_000, NOW - 50, -E18, E18)];
    const n = node({ swaps });
    const { deps, clock } = setup(n);
    await historyAnswer(deps);
    swaps[1] = swap(995_001, NOW - 49, -7n * E18, E18);
    clock.now = 20_000;
    clock.block += 100n;
    await historyAnswer(deps);
    await new Promise((r) => setTimeout(r, 0));
    const { data } = await basketHistoryAnswer('elon', deps);
    expect(data!.activity.map((a) => [a.block, a.hype])).toEqual([['995001', 7], ['100', 1]]);
    expect(n.asked.at(-1)!.fromBlock).toBe(992_000n);
  });

  it('cuts a refused range, and uses the second node when the first allows too little', async () => {
    const events = { swaps: [swap(100, NOW - 100, -E18, E18)] };
    const halves = node(events, 600_000);
    expect((await historyAnswer(setup(halves).deps)).data!.elon!.trades24h).toBe(1);
    const tight = node(events, 10);
    const wide = node(events);
    const { deps, clock } = setup(tight, wide);
    expect((await historyAnswer(deps)).data!.elon!.trades24h).toBe(1);
    const before = tight.asked.length;
    clock.now = 20_000;
    await historyAnswer(deps);
    await new Promise((r) => setTimeout(r, 0));
    expect(wide.asked).toHaveLength(4);
    expect(tight.asked).toHaveLength(before);
    expect((await historyAnswer(setup(node(events, 10)).deps))).toMatchObject({ state: 'unavailable', data: null });
  });

  it('has no 24-hour change for a pool younger than a day', () => {
    expect(summarize([{ kind: 'buy', block: '1', logIndex: 0, time: NOW - 10, tx: '0x', shares: 1, hype: 1, price: 2 }], NOW).dayAgoHype).toBeNull();
  });

  it('thins points but keeps the first and the newest', () => {
    const points = Array.from({ length: 1000 }, (_, i): [number, number] => [i * 10, i]);
    const few = thin(points, 48);
    expect(few.length).toBeLessThanOrEqual(48);
    expect([few[0], few.at(-1)]).toEqual([points[0], points.at(-1)]);
    expect(few.every((p, i) => i === 0 || p[0] > few[i - 1]![0])).toBe(true);
    const burst = points.map(([, v]): [number, number] => [5, v]);
    expect(thin(burst, 48).at(-1)).toEqual([5, 999]);
  });
});

describe('dollars', () => {
  const usd = async (sqrt: bigint, liquidity: bigint) => (await loadPrices({
    config: { network: 'local-fork' }, resolved: { registry: '0x3', stateView: '0x1', addresses: { poolManager: '0x4' } },
    reader: { head: async () => ({ number: 1n, timestamp: 1n }), read: async ({ functionName }: { functionName: string }) => (functionName === 'getSlot0' ? [sqrt] : liquidity) },
  } as unknown as Chain, new Map())).data.hypeUsd;
  // 58 USDC (6 decimals) for one HYPE (18 decimals).
  const SQRT = BigInt(Math.round(Math.sqrt(58e-12) * 2 ** 48)) << 48n;

  it('comes from the HYPE/USDC pool, or is missing when that pool is small or absent', async () => {
    const reserve = (hype: bigint) => (hype * E18 * SQRT) >> 96n;
    expect(await usd(SQRT, reserve(14_500n))).toBeCloseTo(58, 3);
    expect(await usd(SQRT, reserve(900n))).toBeNull();
    expect(await usd(0n, 0n)).toBeNull();
  });
});
