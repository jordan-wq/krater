// Every setting of the website's server, in one place. All can be changed without touching code, through the
// environment (web/.env.local, git-ignored; web/README.md lists them). Never import this from the browser.
import { isAddress, type Address } from 'viem';
import { DEFAULT_RPC } from '../../../keeper/src/chains.js';
import { isLocalUrl } from '../../../keeper/src/util.js';
import type { Network } from './types';

export interface LauncherRef {
  address: Address;
  /** Block it was deployed in; the event scan starts here. */
  block: bigint;
}

export interface Config {
  rpcUrl: string;
  /** A second node, used when the first does not answer. */
  rpcFallbackUrl: string | null;
  /** What pages call the chain. A node on this computer counts as a test copy unless KRATER_NETWORK says otherwise. */
  network: Network;
  /** Most RPC requests this server makes in an hour. */
  requestsPerHour: number;
  /** Calls in flight at once while reading. Raise it for a faster (paid) node. */
  parallel: number;
  /**
   * How long one answer is shared before it is read again. `prices` is every basket price, at one block; `history` is
   * basket trades, the chart and the 24-hour figures; `baskets` is
   * the slow part (what a basket holds, its checks and its pool depth). `index` is the list of launches and pot events, which is
   * cheap; `launches` is the figures of one launch, which are not, and which are also re-read as soon as the index shows
   * something new for that launch.
   */
  cacheSeconds: { prices: number; history: number; baskets: number; index: number; launches: number; recorders: number };
  /**
   * Every KraterLauncher whose launches are shown, oldest first. The LAST one is the current one. A new token list
   * means a new launcher: add it here and keep the old ones, or their launches disappear from the site.
   * Empty until one is deployed: endpoints then answer `not-deployed`.
   */
  launchers: readonly LauncherRef[];
  /** Where the event index is saved. */
  dataDir: string;
  /**
   * A SQLite file filled by `npm run sync-events`. When set, and its saved events are fresh and cover the whole week,
   * the history answers come from it instead of reading the chain. Empty: always read the chain.
   */
  eventsDb: string | null;
}

/** USDC on Elysium, 6 decimals. From Kinetiq's contract-addresses page (docs/ELYSIUM_BRIEF.md). */
export const USDC: Address = '0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65';

/** PLACEHOLDER: below this many HYPE for a 2% price move, a pool is called thin. */
export const THIN_POOL_HYPE = 25;

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>;

function whole(env: Env, name: string, fallback: number, min: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min) throw new ConfigError(`${name} must be a whole number of at least ${min}`);
  return Number(raw);
}

/** "0xAbc...@12345,0xDef...@67890" */
function launcherList(raw: string): LauncherRef[] {
  const list = raw.split(',').map((x) => x.trim()).filter(Boolean).map((entry) => {
    const [address = '', block = ''] = entry.split('@');
    if (!isAddress(address) || !/^\d+$/.test(block)) {
      throw new ConfigError('KRATER_LAUNCHERS must be a list of address@deploymentBlock');
    }
    return { address, block: BigInt(block) };
  });
  if (new Set(list.map((l) => l.address.toLowerCase())).size !== list.length) {
    throw new ConfigError('KRATER_LAUNCHERS lists the same launcher twice');
  }
  return list;
}

export function readConfig(env: Env = process.env): Config {
  const rpcUrl = env.KRATER_RPC_URL?.trim() || DEFAULT_RPC;
  const rpcFallbackUrl = env.KRATER_RPC_FALLBACK_URL?.trim() || null;
  const fork = isLocalUrl(rpcUrl);
  if (rpcFallbackUrl && isLocalUrl(rpcFallbackUrl) !== fork) {
    throw new ConfigError('KRATER_RPC_FALLBACK_URL must be local if KRATER_RPC_URL is, and public if it is');
  }
  const network = env.KRATER_NETWORK?.trim() || (fork ? 'local-fork' : 'elysium');
  if (network !== 'elysium' && network !== 'local-fork') throw new ConfigError('KRATER_NETWORK must be elysium or local-fork');
  return {
    rpcUrl,
    rpcFallbackUrl,
    network,
    requestsPerHour: whole(env, 'KRATER_RPC_REQUESTS_PER_HOUR', 20_000, 100),
    parallel: whole(env, 'KRATER_RPC_PARALLEL', fork ? 8 : 3, 1),
    cacheSeconds: {
      // The defaults fit the hourly ceiling above with six launches on the Home page. Lower them with a paid node.
      prices: whole(env, 'KRATER_CACHE_PRICES_SECONDS', 3, 1),
      history: whole(env, 'KRATER_CACHE_HISTORY_SECONDS', 15, 5),
      baskets: whole(env, 'KRATER_CACHE_BASKETS_SECONDS', 600, 5),
      index: whole(env, 'KRATER_CACHE_INDEX_SECONDS', 30, 5),
      launches: whole(env, 'KRATER_CACHE_LAUNCHES_SECONDS', 240, 5),
      recorders: whole(env, 'KRATER_CACHE_RECORDERS_SECONDS', 300, 5),
    },
    launchers: launcherList(env.KRATER_LAUNCHERS ?? ''),
    dataDir: env.KRATER_DATA_DIR?.trim() || '.data',
    eventsDb: env.KRATER_EVENTS_DB?.trim() || null,
  };
}
