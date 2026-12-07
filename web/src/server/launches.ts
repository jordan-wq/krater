// Launches made by the configured launchers. The list of launches and their history comes from the shared event index;
// the figures of a launch are read from the chain at one pinned block and shared by every page that shows it, so no
// visitor can make the server read the same launch twice. A read that did not get through THROWS, so the cache keeps the
// last good answer. Only what the chain itself answered becomes a null with a reason.
import { isAddress, zeroAddress, type Abi, type Address } from 'viem';
import { compositeAbi, erc20Abi, stateViewAbi } from '../../../keeper/src/abis.js';
import { poolId, sortedKey } from '../../../keeper/src/pricing/poolmath.js';
import { isTransportError } from '../../../keeper/src/reader.js';
import { mapLimit } from '../../../keeper/src/util.js';
import type { CompositeInfo } from '../../../keeper/src/value.js';
import { launcherAbi, potAbi } from './abis';
import { pin, type Chain } from './chain';
import { THIN_POOL_HYPE, type Config, type LauncherRef } from './config';
import { defaultDeps, settings, type Deps } from './deps';
import { INCOME_SHOWN, isIncome, LogIndex, OTHER_SHOWN, StillReading, type IndexedEvent, type IndexedLaunch, type LaunchIndex } from './index-logs';
import { poolFigures } from './pool';
import { readText } from './text';
import type { Envelope, HistoryItem, LaunchDetail, LaunchEntry, LaunchList, LaunchState, LaunchSummary, PoolFigures } from './types';
import { describe, hype, type Valuation } from './valuation';

export const PAGE_MAX = 24;
/** The newest launches have reads set aside for them. Matches the first page of Explore. */
const NEWEST = 12;
/** How long a list waits for launches that were never read. The others are shown, and these say they are still coming. */
const LIST_WAIT_MS = 20_000;
const SHARE = 10n ** 18n;
/** The pot's MIN_SPEND: a smaller leftover can never be paid out, so it does not count as money set aside. */
const MIN_SPEND = 10n ** 15n;
/** Both contracts' HALF_RANGE. */
const HALF_RANGE = 230_400;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const keyOf = (c: Config) =>
  `${c.network}:${c.rpcUrl}:${c.launchers.map((l) => `${l.address}@${l.block}`).join(',')}:${c.dataDir}`;

/** A launch and the launcher that made it. */
export type OwnedLaunch = IndexedLaunch & { launcher: Address };
export type AllLaunches = Omit<LaunchIndex, 'launches'> & { launches: OwnedLaunch[] };

const logOf = (config: Config, ref: LauncherRef): LogIndex => {
  const key = `${config.network}:${config.rpcUrl}:${ref.address}:${ref.block}:${config.dataDir}`;
  let index = indexes.get(key);
  if (!index) {
    index = new LogIndex({ launcher: ref.address, launcherBlock: ref.block, network: config.network, dataDir: config.dataDir });
    indexes.set(key, index);
  }
  return index;
};

const byBlock = (a: { block: string; logIndex: number }, b: { block: string; logIndex: number }) =>
  Number(BigInt(a.block) - BigInt(b.block)) || a.logIndex - b.logIndex;

const indexes = ((globalThis as { __kraterIndexes?: Map<string, LogIndex> }).__kraterIndexes ??= new Map());

/** Refuses an address that holds no launcher built on Montra's registry. */
async function checkLauncher(c: Chain, launcher: Address, block: bigint): Promise<void> {
  const code = await c.reader.code(launcher, { blockNumber: block });
  if (!code || code === '0x') throw new Error('there is no contract at the configured launcher address');
  const registry = (await c.reader.read({
    address: launcher,
    abi: launcherAbi,
    functionName: 'registry',
    blockNumber: block,
  })) as Address;
  if (!same(registry, c.resolved.registry)) throw new Error("the configured launcher does not use Montra's registry");
}

/** The one event history every launch and recorder answer starts from: all configured launchers, merged. */
export function launchIndex(deps: Deps, config: Config): Promise<Envelope<AllLaunches>> {
  const load = async () => {
    const c = await deps.chain('index');
    const { block, read } = await pin(c);
    const data: AllLaunches = { launches: [], events: [], complete: true };
    for (const ref of config.launchers) {
      await checkLauncher(c, ref.address, block);
      const log = logOf(config, ref);
      const one = await log.read(c.logs, block).catch((e) => {
        if (!c.logsBackup || e instanceof StillReading) throw e;
        return log.read(c.logsBackup, block, true);
      });
      data.launches = data.launches.concat(one.launches.map((l) => ({ ...l, launcher: ref.address })));
      data.events = data.events.concat(one.events);
      data.complete &&= one.complete;
    }
    data.launches.sort(byBlock);
    data.events.sort(byBlock);
    return { read, data };
  };
  // Waits, so that a new launch or payout is seen by the very next request.
  return deps.cached(`launch-index:${keyOf(config)}`, config.cacheSeconds.index * 1000, config.network, load, { wait: true });
}

/** An old index makes the whole answer old, however fresh its other figures are. */
export const withIndex = <T>(index: Envelope<unknown>, e: Envelope<T>): Envelope<T> =>
  index.state === 'stale' && e.state === 'ok' ? { ...e, state: 'stale', error: index.error } : e;

// ---- the value of a position ----

const FIXED = 256n;

function isqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/** sqrt(1.0001^tick) as a Q64.96 number. */
export function sqrtAtTick(tick: number): bigint {
  let base = (10_001n << FIXED) / 10_000n;
  let ratio = 1n << FIXED;
  for (let n = Math.abs(tick); n > 0; n >>= 1) {
    if (n & 1) ratio = (ratio * base) >> FIXED;
    base = (base * base) >> FIXED;
  }
  if (tick < 0) ratio = (1n << (2n * FIXED)) / ratio;
  return isqrt(ratio >> (FIXED - 192n));
}

/** HYPE (currency0) and shares (currency1) behind liquidity L on [center - HALF_RANGE, center + HALF_RANGE]. */
export function positionAmounts(liquidity: bigint, center: number, sqrtP: bigint): { hype: bigint; shares: bigint } {
  if (liquidity === 0n) return { hype: 0n, shares: 0n };
  const a = sqrtAtTick(center - HALF_RANGE);
  const b = sqrtAtTick(center + HALF_RANGE);
  const p = sqrtP < a ? a : sqrtP > b ? b : sqrtP;
  return { hype: (((liquidity << 96n) * (b - p)) / b) / p, shares: (liquidity * (p - a)) >> 96n };
}

/** Both sides of the pool in HYPE, at the current price. */
export function positionValue(liquidity: bigint, center: number, sqrtP: bigint): bigint {
  const x = positionAmounts(liquidity, center, sqrtP);
  return x.hype + (x.shares << 192n) / (sqrtP * sqrtP);
}

// ---- one launch ----

/** What selling one share's tokens would bring now. */
async function valuation(c: Chain, basket: Address, name: string, symbol: string, block: bigint): Promise<Valuation> {
  const at = { blockNumber: block };
  const [assets, claimMask] = (await Promise.all([
    c.reader.read({ address: basket, abi: compositeAbi, functionName: 'assets', ...at }),
    c.reader.read({ address: basket, abi: compositeAbi, functionName: 'claimMask', ...at }),
  ])) as [Address[], bigint];
  let infos: CompositeInfo['assets'];
  try {
    infos = await mapLimit(assets, 4, async (address) => ({
      address,
      symbol: await readText(c.reader, address, 'symbol', block),
      decimals: Number(await c.reader.read({ address, abi: erc20Abi, functionName: 'decimals', ...at })),
    }));
  } catch (e) {
    if (isTransportError(e)) throw e;
    return { holdings: [], valueHype: null, warnings: ['A token in the basket does not answer, so no value is shown.'] };
  }
  const info: CompositeInfo = { index: 0, address: basket, name, symbol, claimMask, assets: infos };
  const health = await c.calc.inspect(info, block);
  return describe('a basket', health, await c.calc.redeemSide(info, health, SHARE));
}

type Detail = Omit<LaunchDetail, 'history' | 'historyComplete' | 'historyShortened' | 'launchedAt'>;

export async function readLaunch(c: Chain, launcher: Address, rec: IndexedLaunch, block: bigint): Promise<Detail> {
  const at = { blockNumber: block };
  const call = <T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) =>
    c.reader.read({ address, abi, functionName, args, ...at }) as Promise<T>;

  const [token, pot, center, liquidity] = await call<[Address, Address, number, bigint]>(
    launcher,
    launcherAbi,
    'launches',
    [rec.basket],
  );
  if (!same(pot, rec.pot) || !same(token, rec.token)) throw new Error("the launcher's record does not match its launch event");

  const p = <T>(fn: string, args: readonly unknown[] = []) => call<T>(rec.pot, potAbi, fn, args);
  type Side = [bigint, bigint, bigint, bigint, bigint];
  const [filling, threshold, feed, deepen, feedNow, deepenNow, refs, potCenter, potLiquidity] = await Promise.all([
    p<bigint>('filling'),
    p<bigint>('threshold'),
    p<Side>('sides', [0n]),
    p<Side>('sides', [1n]),
    p<bigint>('available', [0]),
    p<bigint>('available', [1]),
    p<[boolean, ...unknown[]]>('references'),
    p<number>('centerTick'),
    p<bigint>('positionLiquidity'),
  ]);

  const [tokenName, tokenSymbol, basketName, basketSymbol] = await Promise.all([
    readText(c.reader, rec.token, 'name', block),
    readText(c.reader, rec.token, 'symbol', block),
    readText(c.reader, rec.basket, 'name', block),
    readText(c.reader, rec.basket, 'symbol', block),
  ]);
  const value = await valuation(c, rec.basket, basketName, basketSymbol, block);
  const pool: PoolFigures = await poolFigures(c, rec.basket, block);

  const slot0 = await call<readonly [bigint, number, number, number]>(c.resolved.stateView, stateViewAbi as Abi, 'getSlot0', [
    poolId(sortedKey(zeroAddress, rec.basket, 3000, 60)),
  ]);
  const sqrtP = slot0[0];
  const locked =
    sqrtP === 0n ? null : positionValue(liquidity, center, sqrtP) + positionValue(potLiquidity, potCenter, sqrtP);

  const [supply, creator] = await Promise.all([
    call<bigint>(rec.basket, compositeAbi as Abi, 'totalSupply'),
    call<bigint>(rec.basket, compositeAbi as Abi, 'balanceOf', [rec.sender]),
  ]);
  const creatorSharePct = supply === 0n ? null : Number((creator * 1_000_000n) / supply) / 10_000;

  const ready = refs[0];
  const setAside = feed[0] >= MIN_SPEND || deepen[0] >= MIN_SPEND;
  const state: LaunchState = setAside ? (ready ? 'erupting' : 'waiting') : filling >= threshold ? 'full' : 'filling';
  const noReadings = 'price readings are missing (a payout needs them for 4 of the last 6 ten-minute periods)';
  const waitReason = state === 'waiting' ? `Payouts are waiting: ${noReadings}.` : null;

  const warnings = [...value.warnings];
  if (pool.priceHype === null) warnings.push(`Pool price is not shown: ${pool.reason}.`);
  else if (pool.depthHype === null) warnings.push(`Pool depth is not shown: ${pool.reason}.`);
  else if (pool.depthHype < THIN_POOL_HYPE)
    warnings.push(`Thin pool: buying about ${pool.depthHype.toPrecision(2)} HYPE of shares moves the price 2%.`);
  if (creatorSharePct !== null && creatorSharePct >= 0.1)
    warnings.push(`The wallet that launched this holds ${creatorSharePct.toFixed(1)}% of all basket shares.`);
  if (setAside && value.holdings.some((h) => h.reason?.startsWith('suspected frozen')))
    warnings.push('Payouts may be blocked while a token in the basket is frozen.');
  if (waitReason) warnings.push(waitReason);
  else if (!ready) warnings.push('Price readings are missing, so the pot could not pay out right now.');

  // The contract's own limit ignores both, but a payout reverts without readings or below the smallest amount.
  const spendable = (wei: bigint) => (ready && wei >= MIN_SPEND ? hype(wei) : 0);

  const price = pool.priceHype;
  return {
    basket: rec.basket,
    token: rec.token,
    pot: rec.pot,
    sender: rec.sender,
    tokenName,
    tokenSymbol,
    basketName,
    basketSymbol,
    state,
    waitReason,
    fillHype: hype(filling),
    sizeHype: hype(threshold),
    seedHype: hype(BigInt(rec.seed)),
    launchBlock: rec.block,
    valueHype: value.valueHype,
    pool,
    gapPct:
      value.valueHype !== null && value.valueHype > 0 && price !== null
        ? ((price - value.valueHype) / value.valueHype) * 100
        : null,
    warnings,
    feed: { reserveHype: hype(feed[0]), availableHype: spendable(feedNow) },
    deepen: { reserveHype: hype(deepen[0]), availableHype: spendable(deepenNow) },
    holdings: value.holdings,
    creatorSharePct,
    lockedPoolHype: locked === null ? null : hype(locked),
    lockedAtLaunch: { hype: hype(BigInt(rec.lockedHype)), shares: hype(BigInt(rec.lockedShares)) },
  };
}

const summary = (d: Detail, launchedAt: number | null): LaunchSummary => {
  const { feed, deepen, holdings, creatorSharePct, lockedPoolHype, lockedAtLaunch, ...rest } = d;
  return { ...rest, launchedAt };
};

// ---- history ----

const item = (e: IndexedEvent): HistoryItem => ({
  kind: e.kind,
  block: e.block,
  time: e.time,
  tx: e.tx,
  hype: hype(BigInt(e.hype)),
  ...(e.side ? { side: e.side } : {}),
  ...(e.toFeed === undefined ? {} : { toFeedHype: hype(BigInt(e.toFeed)) }),
  ...(e.toDeepen === undefined ? {} : { toDeepenHype: hype(BigInt(e.toDeepen)) }),
  ...(e.shares === undefined ? {} : { shares: hype(BigInt(e.shares)) }),
  ...(e.tip === undefined ? {} : { tipHype: hype(BigInt(e.tip)) }),
});

type History = Pick<LaunchDetail, 'history' | 'historyComplete' | 'historyShortened'>;

export function historyOf(rec: IndexedLaunch, index: LaunchIndex): History {
  const mine = index.events.filter((e) => same(e.basket, rec.basket)).reverse();
  const income = mine.filter(isIncome);
  const other = mine.filter((e) => !isIncome(e));
  const shown = new Set([...income.slice(0, INCOME_SHOWN), ...other.slice(0, OTHER_SHOWN)]);
  const launched: HistoryItem = { kind: 'launched', block: rec.block, time: rec.time, tx: rec.tx, hype: hype(BigInt(rec.seed)) };
  return {
    history: [...mine.filter((e) => shown.has(e)).map(item), launched],
    historyComplete: index.complete,
    historyShortened: shown.size < mine.length,
  };
}

// ---- the endpoints ----

/** The figures of one launch, shared by the list and its own page. `place` is its position, newest first. */
function figuresOf(
  deps: Deps,
  config: Config,
  index: AllLaunches,
  rec: OwnedLaunch,
  place: number,
  firstWaitMs?: number,
): Promise<Envelope<Detail>> {
  const last = index.events.findLast((e) => same(e.basket, rec.basket));
  const load = async () => {
    const c = await deps.chain(place < NEWEST ? 'launches' : 'rest');
    return c.queue(async () => {
      const { block, read } = await pin(c);
      return { read, data: await readLaunch(c, rec.launcher, rec, block) };
    });
  };
  return deps.cached(`launch:${keyOf(config)}:${rec.basket}`, config.cacheSeconds.launches * 1000, config.network, load, {
    version: last ? `${last.block}:${last.logIndex}` : '',
    ...(firstWaitMs === undefined ? {} : { firstWaitMs }),
  });
}

export async function listLaunches(offset: number, limit: number, deps: Deps = defaultDeps): Promise<Envelope<LaunchList>> {
  const s = settings(deps);
  if ('broken' in s) return s.broken;
  const { config } = s;
  if (config.launchers.length === 0) {
    return { state: 'not-deployed', network: config.network, read: null, error: null, data: { items: [], total: 0, offset, limit } };
  }
  const index = await launchIndex(deps, config);
  const all = index.data;
  if (!all) return { ...index, data: null };
  const newest = [...all.launches].reverse();
  // One launch that cannot be read leaves a gap in the list. It never takes the others down.
  const items = await Promise.all(
    newest.slice(offset, offset + limit).map(async (rec, i): Promise<LaunchEntry> => {
      const one = await figuresOf(deps, config, all, rec, offset + i, LIST_WAIT_MS);
      return {
        basket: rec.basket,
        launchedAt: rec.time,
        launchBlock: rec.block,
        read: one.read,
        old: one.state === 'stale',
        error: one.error,
        launch: one.data && summary(one.data, rec.time),
      };
    }),
  );
  return { ...index, data: { items, total: newest.length, offset, limit } };
}

export interface DetailAnswer {
  status: number;
  envelope: Envelope<LaunchDetail>;
}

export async function launchDetail(raw: string, deps: Deps = defaultDeps): Promise<DetailAnswer> {
  const s = settings(deps);
  if ('broken' in s) return { status: 503, envelope: s.broken };
  const { config } = s;
  const none = (state: Envelope<never>['state'], error: string | null): Envelope<LaunchDetail> => ({
    state,
    network: config.network,
    read: null,
    error,
    data: null,
  });
  if (!isAddress(raw, { strict: false })) return { status: 400, envelope: none('unavailable', 'that is not an address') };
  if (config.launchers.length === 0) return { status: 200, envelope: none('not-deployed', null) };

  const index = await launchIndex(deps, config);
  const all = index.data;
  if (!all) return { status: 503, envelope: { ...index, data: null } };
  const at = all.launches.findIndex((l) => same(l.basket, raw));
  const rec = all.launches[at];
  if (!rec) {
    // An old list cannot say that a launch does not exist: it may have been made since.
    if (index.state !== 'ok') return { status: 503, envelope: none('unavailable', `could not check the newest launches: ${index.error}`) };
    return { status: 404, envelope: { ...index, error: 'our launcher did not make this basket', data: null } };
  }
  const one = await figuresOf(deps, config, all, rec, all.launches.length - 1 - at);
  const envelope = withIndex(index, {
    ...one,
    data: one.data && { ...one.data, launchedAt: rec.time, ...historyOf(rec, all) },
  });
  return { status: envelope.state === 'unavailable' ? 503 : 200, envelope };
}
