import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getOne } from '../app/api/baskets/[id]/route';
import { BASKET_IDS, BASKET_INFOS, basketsAnswer, loadDetail, type Detail } from '../src/server/baskets';
import { makeCache } from '../src/server/cache';
import { chain, type Chain } from '../src/server/chain';
import type { Deps } from '../src/server/deps';
import { loadPrices } from '../src/server/prices';
import { poolFigures, sqrtAtTick, twoPercentBuy } from '../src/server/pool';

vi.mock('../src/server/chain', async (original) => ({
  ...(await original<typeof import('../src/server/chain')>()),
  chain: vi.fn(),
}));

const E18 = 10n ** 18n;
const down = () => Object.assign(new Error('fetch failed'), { name: 'HttpRequestError' });
const SQRT = sqrtAtTick(18_000);
const LIQUIDITY = 600n * E18;
const FEE = 3000n;

interface Opts {
  fail?: boolean;
  legs?: (symbol: string, i: number) => Record<string, unknown>;
  flags?: { code: string; detail: string }[];
  /** getSlot0 sqrtPrice; 0 means no pool. */
  sqrt?: bigint;
  quote?: (expected: bigint) => bigint;
}

/** A chain that answers like a healthy one unless told otherwise. */
function fake(o: Opts = {}): Chain {
  const answer = <T>(v: T) => (o.fail ? Promise.reject(down()) : Promise.resolve(v));
  return {
    config: { network: 'local-fork', parallel: 3 },
    queue: <T>(read: () => Promise<T>) => read(),
    resolved: { registry: '0x3', stateView: '0x1', addresses: { poolManager: '0x4', quoter: '0x2', compositeFactory: '0x8263E6DA770ee872c48A57E934Fc633f519205ab' } },
    sitePools: new Map(),
    reader: {
      head: () => answer({ number: 100n, timestamp: 5n }),
      read: ({ functionName }: { functionName: string }) =>
        answer(
          functionName === 'isComposite' ? true
          : functionName === 'getSlot0' ? [o.sqrt ?? SQRT, 18_000, 0, 3000]
          : functionName === 'getLiquidity' ? LIQUIDITY
          : functionName === 'getTickBitmap' ? 0n
          : undefined,
        ),
      simulate: () => {
        const { sharesOut } = twoPercentBuy(SQRT, LIQUIDITY, FEE, [])!;
        return answer([o.quote ? o.quote(sharesOut) : sharesOut, 0n]);
      },
    },
    calc: {
      inspect: async () => ({ flags: o.flags ?? [] }),
      redeemSide: async (info: (typeof BASKET_INFOS)[number]) => {
        const legs = info.assets.map((a, i) => ({
          index: i, asset: a.address, symbol: a.symbol, decimals: a.decimals, amount: 10n ** BigInt(a.decimals),
          status: 'priced', quote: { amountHype: E18, hops: [] }, ...o.legs?.(a.symbol, i),
        }));
        const complete = legs.every((l) => l.status === 'priced');
        return {
          amounts: legs.map((l) => l.amount), legs, reasons: [], confidence: 'medium',
          totalHype: complete ? E18 * BigInt(legs.length) : null,
        };
      },
    },
  } as unknown as Chain;
}

/** The fake with every featured basket's pool listed. */
async function listed(o: Opts = {}): Promise<Chain> {
  const { poolId, sortedKey } = await import('../../keeper/src/pricing/poolmath.js');
  const zero = '0x0000000000000000000000000000000000000000';
  return { ...fake(o), sitePools: new Map(BASKET_INFOS.map((i) => [i.address.toLowerCase(), poolId(sortedKey(zero, i.address, 3000, 60))])) };
}

/** The slow part of every featured basket. */
const loadBaskets = async (c: Chain, infos: readonly (typeof BASKET_INFOS)[number][] = BASKET_INFOS) => {
  const all = await Promise.all(infos.map((info) => loadDetail(c, info)));
  return { read: all[0]!.read, data: all.map((d) => d.data.basket) };
};

describe('baskets', () => {
  it('shapes every basket at one block', async () => {
    const { read, data } = await loadBaskets(await listed());
    expect(read).toEqual({ block: '100', time: 5 });
    expect(data.map((b) => b.id)).toEqual(['elon', 'megacap', 'compute', 'bedrock', 'aib']);
    const elon = data[0]!;
    expect(elon.valueHype).toBe(2);
    expect(elon.holdings.map((h) => [h.amount, h.weightPct])).toEqual([['1', 50], ['1', 50]]);
    expect(elon.gapPct).toBeCloseTo((elon.pool!.priceHype! / 2 - 1) * 100, 9);
    expect(elon.pool!.depthHype).toBeGreaterThan(0);
  });

  it('gives no total when one token has no price, and keeps what did read', async () => {
    const legs = (_: string, i: number) => (i === 1 ? { status: 'unpriceable', quote: undefined, reason: 'no pool route found' } : {});
    const elon = (await loadBaskets(fake({ legs }))).data[0]!;
    expect(elon.valueHype).toBeNull();
    expect(elon.gapPct).toBeNull();
    expect(elon.holdings[0]).toMatchObject({ valueHype: 1, weightPct: null });
    expect(elon.holdings[1]).toMatchObject({ amount: '1', valueHype: null, weightPct: null });
    expect(elon.warnings).toContain('No price for EQSPCX, so there is no total value.');
    expect(elon.pool).toBeNull();
  });

  it('warns about a suspected frozen token', async () => {
    const legs = (_: string, i: number) => (i === 0 ? { status: 'skipped-frozen', quote: undefined } : {});
    const elon = (await loadBaskets(fake({ legs }))).data[0]!;
    expect(elon.valueHype).toBeNull();
    expect(elon.warnings).toContain('EQTSLA is suspected frozen, so there is no total value.');
  });

  it('throws rather than publish a figure the node did not answer', async () => {
    const legs = (_: string, i: number) =>
      i === 0 ? { status: 'unpriceable', quote: undefined, reason: 'transport error, price unknown: fetch failed' } : {};
    await expect(loadBaskets(fake({ legs }))).rejects.toThrow('could not be read');
    await expect(loadBaskets(fake({ flags: [{ code: 'rpc-error', detail: 'balanceOf could not be read' }] }))).rejects.toThrow();
  });

  it('is unavailable, then keeps the last good answer as stale', async () => {
    let now = 0;
    const cache = makeCache(() => now);
    const get = (fail: boolean) => cache('b', 60_000, 'local-fork', () => loadBaskets(fake({ fail })));
    expect(await get(true)).toMatchObject({ state: 'unavailable', data: null, read: null });
    now += 20_000;
    expect((await get(false)).state).toBe('ok');
    now += 61_000;
    await get(true); // serves the old answer while the refresh fails behind it
    await new Promise((r) => setTimeout(r, 0));
    const after = await get(true);
    expect(after.state).toBe('stale');
    expect(after.data![0]!.valueHype).toBe(2);
  });

  it('cleans hostile symbols and names', async () => {
    const bad = 'A‮​B\u0000' + 'x'.repeat(200);
    const info = { ...BASKET_INFOS[0]!, name: bad, symbol: bad, assets: BASKET_INFOS[0]!.assets.map((a) => ({ ...a, symbol: bad })) };
    const [b] = (await loadBaskets(fake(), [info])).data;
    for (const text of [b!.name, b!.symbol, b!.holdings[0]!.symbol]) {
      expect(text).toMatch(/^ABx+…$/);
      expect([...text].length).toBeLessThanOrEqual(40);
    }
  });
});

describe('one price feed', () => {
  const checked = { block: '50', time: 1 };
  const KEY = { currency0: '0x0000000000000000000000000000000000000000', currency1: '0x0000000000000000000000000000000000000009', fee: 3000, tickSpacing: 60, hooks: '0x0000000000000000000000000000000000000000' } as const;
  async function details(): Promise<Map<string, Detail & { checked: typeof checked }>> {
    const out = new Map();
    for (const info of BASKET_INFOS) {
      const { basket } = (await loadDetail(await listed(), info)).data;
      out.set(basket.id, { basket, checked, recipe: info.assets.map(() => ({ amount: '5', hops: [{ key: KEY, zeroForOne: false, montra: false }] })) });
    }
    return out;
  }
  const priced = async (simulate: () => Promise<unknown>) => {
    const c = await listed();
    return loadPrices({ ...c, reader: { ...c.reader, simulate } } as unknown as Chain, await details());
  };

  it('adds up new sale prices and takes depth from the slow part', async () => {
    const { read, data } = await priced(async () => [3n * E18, 0n]);
    expect(read.block).toBe('100');
    const { basket } = data.baskets.elon!;
    expect(basket.valueHype).toBe(6);
    expect(basket.holdings.map((h) => h.weightPct)).toEqual([50, 50]);
    expect(basket.gapPct).toBeCloseTo((basket.pool!.priceHype! / 6 - 1) * 100, 9);
    expect(basket.pool!.depthHype).toBeGreaterThan(0);
    expect(data.baskets.elon!.checked).toEqual(checked);
  });

  it('shows no total when a sale no longer fills, and throws when the node does not answer', async () => {
    const { basket } = (await priced(async () => { throw Object.assign(new Error('execution reverted'), { code: 3 }); })).data.baskets.elon!;
    expect(basket).toMatchObject({ valueHype: null, gapPct: null });
    expect(basket.holdings[0]).toMatchObject({ valueHype: null, weightPct: null });
    expect(basket.holdings[0]!.reason).toMatch('could not fill');
    await expect(priced(() => Promise.reject(down()))).rejects.toThrow();
  });

  const config = { network: 'local-fork', parallel: 3, launchers: [], cacheSeconds: { prices: 3, history: 15, baskets: 600 } };
  const deps = (c: Chain, now: () => number = Date.now) => ({ config: () => config, chain: async () => c, cached: makeCache(now) }) as unknown as Deps;

  it('shows the baskets that are ready and does not wait for a slow or broken one', async () => {
    const c = await listed();
    const { redeemSide } = c.calc;
    const [, slow, broken] = BASKET_INFOS;
    const calc = {
      ...c.calc,
      redeemSide: (info: typeof slow, ...rest: unknown[]) => {
        if (info === slow) return new Promise(() => {});
        if (info === broken) return Promise.reject(down());
        return (redeemSide as (...a: unknown[]) => unknown)(info, ...rest);
      },
    };
    const a = await basketsAnswer(deps({ ...c, calc } as unknown as Chain));
    expect(a.state).toBe('ok');
    expect(a.data!.items.map((i) => [i.id, i.basket !== null, i.pending])).toEqual([
      ['elon', true, false], ['megacap', false, true], ['compute', false, false], ['bedrock', true, false], ['aib', true, false],
    ]);
    expect(a.data!.items[2]!.error).toMatch('fetch failed');
    expect(a.data!.contracts).toEqual({ registry: '0x3', poolManager: '0x4' });
    expect(a.data!.items[0]!.basket!.poolId).toBe(c.sitePools.get(BASKET_INFOS[0]!.address.toLowerCase()));
  });

  it('shows the last saved reading, marked old, while a new server has no prices yet', async () => {
    const saved = new Map<string, unknown>();
    const host = {
      release: 'a', keepAlive: () => {}, get: async (k: string) => saved.get(k), set: async (k: string, v: unknown) => saved.set(k, JSON.parse(JSON.stringify(v))),
    };
    const c = await listed();
    await basketsAnswer({ ...deps(c), cached: makeCache(Date.now, host) } as Deps);
    expect(saved.size).toBe(BASKET_IDS.length);
    const stuck = { ...deps(c), chain: () => new Promise(() => {}), cached: makeCache(Date.now, host) } as unknown as Deps;
    const a = await basketsAnswer(stuck);
    expect(a).toMatchObject({ state: 'stale', read: { block: '100' } });
    expect(a.error).toMatch('still being read');
    expect(a.data!.items.every((i) => i.basket?.valueHype)).toBe(true);
  });

  it('reads prices once for everyone, every 3 seconds, and the slow part far less often', async () => {
    let now = 0;
    let heads = 0;
    let slow = 0;
    const c = await listed();
    const head = async () => { heads++; return { number: 100n + BigInt(heads), timestamp: 5n }; };
    const inspect = async () => { slow++; return { flags: [] }; };
    const d = deps({ ...c, reader: { ...c.reader, head }, calc: { ...c.calc, inspect } } as unknown as Chain, () => now);
    const [a, b] = await Promise.all([basketsAnswer(d), basketsAnswer(d)]);
    expect(a).toEqual(b);
    expect([heads, slow]).toEqual([2, BASKET_IDS.length]);
    now = 2_400;
    expect((await basketsAnswer(d)).read).toEqual(a.read);
    now = 2_950; // a page that asks a moment early
    expect(Number((await basketsAnswer(d)).read!.block)).toBeGreaterThan(Number(a.read!.block));
    expect([heads, slow]).toEqual([3, BASKET_IDS.length]);
  });
});

describe('basket route', () => {
  beforeEach(() => vi.mocked(chain).mockReset());
  const call = (id: string) => getOne(new Request('http://x'), { params: Promise.resolve({ id }) });

  it('answers 404 for an unknown id without touching the chain', async () => {
    const res = await call('../elon');
    expect(res.status).toBe(404);
    expect((await res.json()).data).toBeNull();
    expect(chain).not.toHaveBeenCalled();
  });

  it('answers unavailable, not a crash, when a setting makes no sense', async () => {
    vi.stubEnv('KRATER_LAUNCHERS', 'oops');
    const res = await call('elon');
    vi.unstubAllEnvs();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ state: 'unavailable', data: null });
  });

  it('answers 503 with no data when nothing can be read', async () => {
    vi.mocked(chain).mockResolvedValue(fake({ fail: true }));
    const res = await call('elon');
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ state: 'unavailable', data: null });
  });
});

describe('pool figures', () => {
  const token = BASKET_INFOS[0]!.address;

  it('is null, never zero, without a pool', async () => {
    expect(await poolFigures(fake({ sqrt: 0n }), token, 1n)).toMatchObject({ priceHype: null, depthHype: null });
  });

  it('drops the depth when the quote disagrees', async () => {
    const p = await poolFigures(fake({ quote: (x) => (x * 99n) / 100n }), token, 1n);
    expect(p.priceHype).toBeGreaterThan(0);
    expect(p.depthHype).toBeNull();
    expect(p.reason).toMatch('not confirmed');
  });

  it('throws when the node does not answer', async () => {
    await expect(poolFigures(fake({ fail: true }), token, 1n)).rejects.toThrow();
  });

  it('counts liquidity added or ending on the way', () => {
    const flat = twoPercentBuy(SQRT, LIQUIDITY, FEE, [])!.hypeIn;
    expect(twoPercentBuy(SQRT, LIQUIDITY, FEE, [{ tick: 17_940, net: -LIQUIDITY }])!.hypeIn).toBeGreaterThan(flat);
    expect(twoPercentBuy(SQRT, LIQUIDITY, FEE, [{ tick: 17_940, net: LIQUIDITY }])).toBeNull();
  });
});
