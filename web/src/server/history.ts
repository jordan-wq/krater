// What happened in the featured baskets: pool trades, mints and redeems of the last 7 days, read from the chain's events.
// A trade event holds the pool price after the trade, so the chart and the 24-hour figures need no other reads.
// Kept in memory: a server that has just started reads it all once, then only the newest part.
import { getAbiItem, parseAbi, zeroAddress, type Address, type Hex, type PublicClient } from 'viem';
import { midOut, poolId, sortedKey } from '../../../keeper/src/pricing/poolmath.js';
import { BASKET_IDS, BASKET_INFOS } from './baskets';
import { pin, type Chain } from './chain';
import { defaultDeps, settings, type Deps } from './deps';
import type { Activity, BasketHistory, Envelope, HistorySummary } from './types';
import { readSaved } from './basket-events';
import { hype } from './valuation';

// Swap: Uniswap v4 PoolManager. Minted and Redeemed: Montra publishes the names; the parameters were worked out from
// real events of the ELON basket (2026-12-07), whose event ids they match.
export const historyAbi = parseAbi([
  'event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)',
  'event Minted(address indexed sender, address indexed to, uint256 shares, uint256[] amounts, uint256[] balances)',
  'event Redeemed(address indexed sender, address indexed to, uint256 shares, uint256 skipMask, uint256[] amounts, uint256[] balances)',
]);
const swapEvent = getAbiItem({ abi: historyAbi, name: 'Swap' });
const shareEvents = [getAbiItem({ abi: historyAbi, name: 'Minted' }), getAbiItem({ abi: historyAbi, name: 'Redeemed' })] as const;

const DAY = 24 * 3600;
const WEEK = 7 * DAY;
/** More than 7 days at the fastest pace in the Elysium brief (a block every 100 ms). */
export const WINDOW_BLOCKS = 6_100_000n;
/** About 15 minutes: read again every time, for a node that was behind and for blocks that changed. */
const OVERLAP = 8_000n;
/** A refused range is cut in half this often before giving up. */
const MAX_CUTS = 5;
/** Anyone can make events for the price of the gas, so memory needs a limit. */
export const KEEP = 20_000;
/** For the last day, and for the days before it. */
const POINTS = 240;
const SUMMARY_POINTS = 48;
const ACTIVITY = 40;
const SHARE = 10n ** 18n;

export type Item = Activity & { /** Pool price after a trade. */ price: number | null };
interface State { to: bigint; items: Map<string, Item[]>; useBackup: boolean }
const states = new WeakMap<Chain['logs'], State>();

async function inParts<T>(from: bigint, to: bigint, read: (from: bigint, to: bigint) => Promise<T[]>, cuts = MAX_CUTS): Promise<T[]> {
  try {
    return await read(from, to);
  } catch (e) {
    if (cuts === 0 || to - from < 1000n) throw e;
    const mid = (from + to) / 2n;
    const first = await inParts(from, mid, read, cuts - 1);
    return first.concat(await inParts(mid + 1n, to, read, cuts - 1));
  }
}

interface Where { blockNumber: bigint; logIndex: number; transactionHash: Hex }

export interface Targets { baskets: Map<string, string>; pools: Map<string, string> }

/** Which basket each share-token address and each pool id belongs to (featured baskets whose pool is the one on Montra's site). */
export function targets(c: Chain): Targets {
  const baskets = new Map<string, string>();
  const pools = new Map<string, string>();
  BASKET_INFOS.forEach((info, i) => {
    const id = BASKET_IDS[i]!;
    baskets.set(info.address.toLowerCase(), id);
    const pool = poolId(sortedKey(zeroAddress, info.address, 3000, 60));
    if (c.sitePools.get(info.address.toLowerCase()) === pool) pools.set(pool, id);
  });
  return { baskets, pools };
}

type Stamped = Where & { blockTimestamp?: bigint | Hex | null };
const time = (l: Stamped): number => {
  const t = l.blockTimestamp;
  if (t === undefined || t === null) throw new Error('the node does not say when events happened');
  return Number(t);
};
const base = (l: Stamped) => ({ block: l.blockNumber.toString(), logIndex: l.logIndex, time: time(l), tx: l.transactionHash });
const abs = (x: bigint) => (x < 0n ? -x : x);

/** A pool trade as an activity item, or null if it is not one of ours (or the pool has no price yet). */
export function swapItem(
  l: Stamped & { args: { id: Hex; amount0: bigint; amount1: bigint; sqrtPriceX96: bigint } }, t: Targets,
): { basket: string; item: Item } | null {
  const { id, amount0, amount1, sqrtPriceX96 } = l.args;
  const basket = t.pools.get(id.toLowerCase());
  if (!basket || sqrtPriceX96 === 0n) return null;
  // Amounts are the trader's: HYPE (currency0) paid means shares bought.
  return { basket, item: { ...base(l), kind: amount0 < 0n ? 'buy' : 'sell', shares: hype(abs(amount1)), hype: hype(abs(amount0)), price: hype(midOut(sqrtPriceX96, false, SHARE)) } };
}

/** A mint or redeem as an activity item, or null if the basket is not one of ours. */
export function shareItem(l: Stamped & { address: Address; eventName: string; args: { shares: bigint } }, t: Targets): { basket: string; item: Item } | null {
  const basket = t.baskets.get(l.address.toLowerCase());
  if (!basket) return null;
  return { basket, item: { ...base(l), kind: l.eventName === 'Minted' ? 'mint' : 'redeem', shares: hype(l.args.shares), hype: null, price: null } };
}

export const readSwaps = (c: Chain, client: PublicClient, t: Targets, fromBlock: bigint, toBlock: bigint) =>
  client.getLogs({ address: c.resolved.addresses.poolManager, event: swapEvent, args: { id: [...t.pools.keys()] as Hex[] }, strict: true, fromBlock, toBlock });
export const readShares = (client: PublicClient, t: Targets, fromBlock: bigint, toBlock: bigint) =>
  client.getLogs({ address: [...t.baskets.keys()] as Address[], events: shareEvents, strict: true, fromBlock, toBlock });

export async function scan(c: Chain, client: PublicClient, from: bigint, to: bigint): Promise<Map<string, Item[]>> {
  const t = targets(c);
  const out = new Map<string, Item[]>(BASKET_IDS.map((id) => [id, []]));
  const [swaps, shares] = await Promise.all([
    inParts(from, to, (a, b) => readSwaps(c, client, t, a, b)),
    inParts(from, to, (a, b) => readShares(client, t, a, b)),
  ]);
  for (const l of swaps) {
    const x = swapItem(l, t);
    if (x) out.get(x.basket)?.push(x.item);
  }
  for (const l of shares) {
    const x = shareItem(l, t);
    if (x) out.get(x.basket)?.push(x.item);
  }
  return out;
}

const order = (a: Item, b: Item) => Number(BigInt(a.block) - BigInt(b.block)) || a.logIndex - b.logIndex;

async function refresh(c: Chain, block: bigint): Promise<State> {
  const last = states.get(c.logs);
  // A local test chain can be restarted at an earlier block: start again.
  const known = last && last.to <= block ? last : undefined;
  const start = block > WINDOW_BLOCKS ? block - WINDOW_BLOCKS : 0n;
  const from = known && known.to - OVERLAP > start ? known.to - OVERLAP : start;
  // Some plans allow only a few blocks per request (Alchemy's free one: 10). Once that is known, go to the second node at once.
  let useBackup = (last?.useBackup ?? false) && c.logsBackup !== null;
  let found: Map<string, Item[]>;
  try {
    found = await scan(c, useBackup ? c.logsBackup! : c.logs, from, block);
  } catch (e) {
    const other = useBackup ? c.logs : c.logsBackup;
    if (!other) throw e;
    found = await scan(c, other, from, block);
    useBackup = !useBackup;
  }
  const items = new Map([...found].map(([id, fresh]) => {
    const old = known?.items.get(id)?.filter((x) => BigInt(x.block) < from && BigInt(x.block) >= start) ?? [];
    return [id, [...old, ...fresh.sort(order)].slice(-KEEP)] as const;
  }));
  const state: State = { to: block, items, useBackup };
  states.set(c.logs, state);
  return state;
}

/** At most `max` points: the last trade of each equal piece of time, so the newest price is always there. */
export function thin(points: [number, number][], max: number): [number, number][] {
  if (points.length <= max) return points;
  const first = points[0]![0];
  const step = (points.at(-1)![0] - first + 1) / (max - 1);
  const kept = new Map<number, [number, number]>([[-1, points[0]!]]);
  for (const p of points) kept.set(Math.floor((p[0] - first) / step), p);
  return [...kept.values()];
}

export function summarize(items: readonly Item[], now: number): BasketHistory {
  const trades = items.filter((x) => x.price !== null);
  const before = trades.findLast((x) => x.time <= now - DAY);
  const day = trades.filter((x) => x.time > now - DAY);
  const points = (from: Item[]) => thin(from.map((x) => [x.time, x.price!]), POINTS);
  return {
    dayAgoHype: before?.price ?? null,
    volume24hHype: day.reduce((sum, x) => sum + x.hype!, 0),
    trades24h: day.length,
    points: [...points(trades.filter((x) => x.time > now - WEEK && x.time <= now - DAY)), ...points(day)],
    activity: items.filter((x) => x.shares > 0).slice(-ACTIVITY).reverse().map(({ price: _, ...x }) => x),
  };
}

function all(deps: Deps): Promise<Envelope<Record<string, BasketHistory>>> | Envelope<never> {
  const s = settings(deps);
  if ('broken' in s) return s.broken;
  const { config } = s;
  return deps.cached('history', config.cacheSeconds.history * 1000, config.network, async () => {
    const c = await deps.chain('index');
    const { block, read } = await pin(c);
    // A fresh saved copy (npm run sync-events) saves the chain reads. Anything less than fresh and complete: read the chain.
    const start = block > WINDOW_BLOCKS ? block - WINDOW_BLOCKS : 0n;
    const saved = config.eventsDb ? await readSaved(config.eventsDb, block, start) : null;
    const items = saved ? new Map([...saved].map(([id, list]) => [id, list.slice(-KEEP)] as const)) : (await refresh(c, block)).items;
    return { read, data: Object.fromEntries([...items].map(([id, list]) => [id, summarize(list, read.time)])) };
  }, { wait: true, fromStart: true });
}

/** Every basket with the last day's points only. The lists of trades come along only when asked for: Home shows them, the cards do not. */
export async function historyAnswer(deps: Deps = defaultDeps, withActivity = false): Promise<Envelope<Record<string, HistorySummary & { activity?: Activity[] }>>> {
  const e = await all(deps);
  const data = e.data && Object.fromEntries(Object.entries(e.data as Record<string, BasketHistory>).map(([id, { activity, ...h }]) =>
    [id, { ...h, ...(withActivity && { activity }), points: thin(h.points.filter(([time]) => time > e.read!.time - DAY), SUMMARY_POINTS) }]));
  return { ...e, data };
}

export async function basketHistoryAnswer(id: string, deps: Deps = defaultDeps): Promise<Envelope<BasketHistory>> {
  const e = await all(deps);
  return { ...e, data: (e.data as Record<string, BasketHistory> | null)?.[id] ?? null };
}
