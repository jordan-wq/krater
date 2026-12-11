// The only way the website reaches the chain. Read-only: the keeper's transport refuses anything that could send,
// and the log clients below can call nothing but eth_getLogs and eth_getBlockByNumber.
import { createPublicClient, custom, fallback, http, type PublicClient, type Transport } from 'viem';
import { elysiumMainnet } from '../../../keeper/src/chains.js';
import { CHAIN_ID } from '../../../keeper/src/pinned.js';
import { OnchainPriceSource } from '../../../keeper/src/pricing/onchain.js';
import { makeGuard, makeReader, readOnlyClient, readOnlyTransport, type Reader } from '../../../keeper/src/reader.js';
import { resolveRegistry, type Resolved } from '../../../keeper/src/registry.js';
import { parseSitePools, type SitePools } from '../../../keeper/src/sitepools.js';
import { ValueCalculator } from '../../../keeper/src/value.js';
import featured from '../featured.json';
import { readConfig, type Config } from './config';
import { hasMulticall3, sharingReader } from './sharing-reader';
import type { ReadPoint } from './types';
import { LISTED_HOOKS, withUsdcPools } from './usdc-pools';

/**
 * Each kind of work has its own part of the hourly request ceiling and its own queue, so that visitors opening many old
 * launches cannot use up the reads that the Home page, the baskets or the list of launches need.
 * `launches` is the newest launches (the first page), `rest` is older launches and price readings, `depth` is the
 * exit depth panel (very many quotes, so it must not be able to use up anyone else's).
 */
export type Lane = 'baskets' | 'index' | 'launches' | 'rest' | 'depth';
const SHARE: Record<Lane, number> = { baskets: 0.35, index: 0.1, launches: 0.3, rest: 0.1, depth: 0.15 };
/** The ceiling is handed out in pieces this long, so that using it up blocks reads for minutes, not for an hour. */
const WINDOW_MS = 15 * 60_000;

export interface Chain {
  config: Config;
  reader: Reader;
  /** eth_getLogs and eth_getBlockByNumber only. */
  logs: PublicClient;
  /** The same from the second node, if there is one. */
  logsBackup: PublicClient | null;
  resolved: Resolved;
  source: OnchainPriceSource;
  calc: ValueCalculator;
  sitePools: SitePools;
  /** Runs a heavy read when there is room for it. */
  queue: <T>(read: () => Promise<T>) => Promise<T>;
}

// A web read takes tens of seconds on the public RPC and Elysium makes about 8 blocks a second, so the keeper's
// own 50-block limit (made for trading) would fail every read. All figures still come from one pinned block.
const MAX_AGE_BLOCKS = 3000n;
const MAX_HEAD_AGE_SEC = 60;
const LOG_METHODS = new Set(['eth_getLogs', 'eth_getBlockByNumber']);

export function limiter(max: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(read: () => Promise<T>): Promise<T> => {
    if (running >= max) await new Promise<void>((go) => waiting.push(go));
    else running++;
    try {
      return await read();
    } finally {
      const next = waiting.shift();
      if (next) next(); // hands its place on
      else running--;
    }
  };
}

/** A second node on another chain would answer with the wrong figures: it is asked which chain it is on before use. */
function checkedFirst(url: string, inner: Transport): Transport {
  let checked: Promise<void> | undefined;
  const check = () =>
    (checked ??= (async () => {
      const id = await readOnlyClient(url, { retryCount: 0, timeout: 10_000 }).getChainId();
      if (id !== CHAIN_ID) throw new Error(`the fallback node is on chain ${id}, not ${CHAIN_ID}`);
    })().catch((e) => {
      checked = undefined;
      throw e;
    }));
  return ((args: Parameters<Transport>[0]) => {
    const t = inner(args);
    const request = async (r: never) => {
      await check();
      return t.request(r);
    };
    return { ...t, request: request as never };
  }) as Transport;
}

export async function connect(config: Config = readConfig()): Promise<Record<Lane, Chain>> {
  const fork = config.network === 'local-fork';
  const { rpcUrl, rpcFallbackUrl } = config;
  const viemChain = elysiumMainnet(rpcUrl);
  const timeout = fork ? 30_000 : 15_000;
  const node = (url: string) => readOnlyTransport(url, { retryCount: 0, timeout });
  const client = createPublicClient({
    chain: viemChain,
    ccipRead: false, // as in the keeper: a called contract must not be able to make us fetch a URL
    transport: rpcFallbackUrl
      ? fallback([node(rpcUrl), checkedFirst(rpcFallbackUrl, node(rpcFallbackUrl))], { retryCount: 0 })
      : node(rpcUrl),
  });

  const part = (lane: Lane) => ({ maxRequests: Math.max(50, Math.floor((config.requestsPerHour * SHARE[lane]) / 4)), windowMs: WINDOW_MS });
  const logGuard = makeGuard({ ...part('index'), retries: 0 });
  const logClient = (url: string, wrap: (t: Transport) => Transport = (t) => t): PublicClient => {
    const inner = http(url, { retryCount: 2, timeout: 20_000 })({ chain: viemChain });
    const transport = custom({
      async request(r: { method: string; params?: unknown }) {
        if (!LOG_METHODS.has(r.method)) throw new Error(`RPC method ${r.method} is not allowed here`);
        return logGuard.run(() => inner.request(r as never));
      },
    }, { retryCount: 0 });
    return createPublicClient({ chain: viemChain, ccipRead: false, transport: wrap(transport) });
  };
  const logs = logClient(rpcUrl);
  const logsBackup = rpcFallbackUrl ? logClient(rpcFallbackUrl, (t) => checkedFirst(rpcFallbackUrl, t)) : null;

  // Throws if the chain or any contract is not what we expect.
  const first = makeReader(client as never, { maxRequests: 1000, retries: 5 });
  const [resolved, canPack] = await Promise.all([
    resolveRegistry(first, { concurrency: 2 * config.parallel }),
    hasMulticall3(first),
  ]);
  const sitePools = parseSitePools(JSON.stringify({ compositePools: (featured as { composite: string; poolId: string | null }[]).filter((f) => f.poolId !== null) }));

  const lane = (name: Lane): Chain => {
    // The public RPC answers 429 to bursts: back off up to 4 s.
    const reader = sharingReader(makeReader(client as never, { ...part(name), retries: 5 }), 
      canPack ? { stateView: resolved.stateView, quoter: resolved.addresses.quoter, hooks: LISTED_HOOKS } : null);
    const source = new OnchainPriceSource(
      reader,
      { ...resolved.addresses, stateView: resolved.stateView, whype: resolved.whype, hooks: resolved.hooks },
      { maxAgeBlocks: MAX_AGE_BLOCKS, ...(fork ? {} : { maxHeadAgeSec: MAX_HEAD_AGE_SEC }) },
    );
    const calc = new ValueCalculator(
      reader,
      { stateView: resolved.stateView, quoter: resolved.addresses.quoter, lens: resolved.addresses.lens },
      // Launches cannot hold the tokens that need this, so only the featured baskets get it.
      name === 'baskets' || name === 'depth' ? withUsdcPools(source, reader, resolved) : source,
      config.parallel,
      sitePools,
    );
    const queue = limiter(name === 'rest' || name === 'depth' ? 1 : Math.max(1, Math.round(config.parallel / 2)));
    return { config, reader, logs, logsBackup, resolved, source, calc, sitePools, queue };
  };
  return { baskets: lane('baskets'), index: lane('index'), launches: lane('launches'), rest: lane('rest'), depth: lane('depth') };
}

const shared = globalThis as { __kraterChain?: ReturnType<typeof connect> };

/** One connection per server. A failed start is not kept, so the next request tries again. */
export async function chain(lane: Lane): Promise<Chain> {
  const all = await (shared.__kraterChain ??= connect().catch((e) => {
    shared.__kraterChain = undefined;
    throw e;
  }));
  return all[lane];
}

/** The block every figure of one answer is read at, and its time. Refuses a node that has stopped advancing. */
export async function pin(c: Chain): Promise<{ block: bigint; read: ReadPoint }> {
  const head = await c.reader.head();
  const age = Math.floor(Date.now() / 1000) - Number(head.timestamp);
  if (c.config.network === 'elysium' && age > MAX_HEAD_AGE_SEC) throw new Error(`the node's newest block is ${age} seconds old`);
  return { block: head.number, read: { block: head.number.toString(), time: Number(head.timestamp) } };
}
