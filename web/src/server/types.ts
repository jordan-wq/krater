// Shapes of the /api answers, shared by server and pages. No imports: the browser bundle may use this file.
// Rules: a figure that could not be read is null (never 0 or a guess). HYPE figures are numbers for display only.
// Text from the chain is already cleaned, but is NOT HTML-escaped: pages must pass it through esc().

export type ReadState = 'ok' | 'stale' | 'not-deployed' | 'unavailable';
export type Network = 'elysium' | 'local-fork';

/** Block number (decimal string) and that block's timestamp (seconds). */
export interface ReadPoint { block: string; time: number }

export interface Envelope<T> {
  state: ReadState;
  network: Network;
  read: ReadPoint | null;
  /** Plain words, no URLs. Set for `stale` and `unavailable`. */
  error: string | null;
  data: T | null;
}

export interface Holding {
  address: string;
  symbol: string;
  /** Tokens behind ONE share, as a decimal string. */
  amount: string;
  /** What selling that amount would bring now, after fees. */
  valueHype: number | null;
  /** Part of the share's value. Null unless every holding has a value. */
  weightPct: number | null;
  /** Why there is no value, in plain words. */
  reason: string | null;
}

export interface PoolFigures {
  /** HYPE per share at the pool's current price, no fees. */
  priceHype: number | null;
  /** HYPE that moves the price up 2%. */
  depthHype: number | null;
  reason: string | null;
}

export interface DepthPart {
  symbol: string;
  /** HYPE itself: no pool is needed to get out of it. */
  isHype: boolean;
  /** HYPE from the largest sale that gets under 5% less than the pool's price, fees included. Null when not measured. */
  takesHype: number | null;
}

export interface ExitDepth {
  parts: DepthPart[];
  /** The part that limits the basket. Null unless every part was measured. */
  thinnest: string | null;
  /** Two or more parts sell through one pool, so each was measured as if alone. */
  sharedPool: boolean;
  /** How many shares (and HYPE of shares) the thinnest part allows. Null when `thinnest` is, or with a shared pool. */
  shares: number | null;
  sharesHype: number | null;
}

export interface BasketEntry {
  id: string;
  /** Null when it could not be read, or is still being read for the first time (`pending`). */
  basket: Basket | null;
  pending: boolean;
  /** Why there are no figures, in plain words. */
  error: string | null;
}

/** Every price in one list is from the block of the envelope. */
export interface BasketList {
  items: BasketEntry[];
  /** USDC for one HYPE at the same block, from one pool. Null when it was not read or that pool is too small. */
  hypeUsd: number | null;
  /** Montra's registry and the contract that holds every pool, both checked when the server started reading. Null until then. */
  contracts: { registry: string; poolManager: string } | null;
}

export interface Activity {
  /** Pool trades are `buy` and `sell` (of basket shares). `mint` and `redeem` swap the tokens themselves for shares. */
  kind: 'buy' | 'sell' | 'mint' | 'redeem';
  block: string;
  logIndex: number;
  time: number;
  tx: string;
  shares: number;
  /** For pool trades. */
  hype: number | null;
}

export interface HistorySummary {
  /** Pool price 24 hours before `read`. Null when the pool had no trade before that. */
  dayAgoHype: number | null;
  /** HYPE that went through the basket's pool in the last 24 hours, and in how many trades. */
  volume24hHype: number;
  trades24h: number;
  /** Time (seconds) and pool price after a trade, oldest first. The price holds until the next one.
   *  7 days for one basket, 24 hours in the list of all. */
  points: [number, number][];
}

export interface BasketHistory extends HistorySummary {
  /** Newest first. */
  activity: Activity[];
}

export interface Basket {
  /** The symbol in small letters, as in ../featured.json */
  id: string;
  symbol: string;
  name: string;
  address: string;
  holdings: Holding[];
  /** What one share's tokens would sell for now. Null if any holding has no value. */
  valueHype: number | null;
  /** Null when the basket has no listed pool. */
  pool: PoolFigures | null;
  /** The pool the price comes from. Pools share one contract, so a pool has an id and no address. */
  poolId: string | null;
  /** (pool price - value) / value, in percent. */
  gapPct: number | null;
  warnings: string[];
  /** When the slow part was read: amounts per share, pool depth and warnings. Prices are newer. */
  checked: ReadPoint;
  /** The slow part is older than it should be. */
  checkedOld: boolean;
}

export type LaunchState = 'filling' | 'full' | 'erupting' | 'waiting';

export interface LaunchSummary {
  basket: string;
  token: string;
  pot: string;
  /** The wallet that sent the launch. */
  sender: string;
  tokenName: string;
  tokenSymbol: string;
  basketName: string;
  basketSymbol: string;
  state: LaunchState | null;
  waitReason: string | null;
  /** HYPE counting towards the next eruption. */
  fillHype: number | null;
  /** HYPE the pot needs to ignite. */
  sizeHype: number | null;
  seedHype: number;
  launchedAt: number | null;
  launchBlock: string;
  valueHype: number | null;
  pool: PoolFigures | null;
  gapPct: number | null;
  warnings: string[];
}

export interface SideReserve {
  /** HYPE set aside and not yet spent. */
  reserveHype: number | null;
  /** HYPE a payout could spend now. 0 while price readings are missing or the amount is too small to pay out. */
  availableHype: number | null;
}

export type HistoryKind = 'launched' | 'collected' | 'ignited' | 'erupted' | 'redirected' | 'fees-sent';

export interface HistoryItem {
  kind: HistoryKind;
  block: string;
  time: number | null;
  tx: string;
  /** For `erupted`. */
  side?: 'feed' | 'deepen';
  /** HYPE collected, set aside, spent (tip included), moved or sent. */
  hype?: number;
  /** For `ignited`. */
  toFeedHype?: number;
  toDeepenHype?: number;
  /** `erupted`: how many shares' worth of tokens were bought. `fees-sent`: shares sent. */
  shares?: number;
  tipHype?: number;
}

export interface LaunchDetail extends LaunchSummary {
  feed: SideReserve;
  deepen: SideReserve;
  holdings: Holding[];
  /** Part of all basket shares held by the sending wallet. Other wallets they own cannot be seen. */
  creatorSharePct: number | null;
  /** Value now of the pool liquidity held by the launcher and the pot, in HYPE (both sides of the pool). */
  lockedPoolHype: number | null;
  /** HYPE and shares locked at launch, from the launch event. */
  lockedAtLaunch: { hype: number; shares: number };
  /** Newest first. */
  history: HistoryItem[];
  /** False when part of the history could not be read. */
  historyComplete: boolean;
  /** True when there are older events than the ones listed. */
  historyShortened: boolean;
}

/** A launch in the list. Launches are read one by one, so each has its own block and time. */
export interface LaunchEntry {
  basket: string;
  launchedAt: number | null;
  launchBlock: string;
  read: ReadPoint | null;
  /** The figures are older than they should be. */
  old: boolean;
  /** Why the figures are old or missing, in plain words. */
  error: string | null;
  /** Null when this launch could not be read, or is still being read for the first time. */
  launch: LaunchSummary | null;
}

export interface LaunchList {
  items: LaunchEntry[];
  total: number;
  offset: number;
  limit: number;
}

/** The last 6 full ten-minute periods, oldest first. A payout or launch needs `needed` of them. */
export interface ReadingRow {
  /** Token symbol (launcher rows) or basket symbol (pot rows). */
  symbol: string;
  address: string;
  /** Null when the readings could not be read. */
  periods: boolean[] | null;
  /** The period now running already has a reading. */
  current: boolean;
  ready: boolean;
}

export interface Recorders {
  needed: number;
  /** One per token on the launcher's list. */
  launcher: ReadingRow[];
  /** The newest launch pots (address is the basket). */
  pots: ReadingRow[];
  /** How many pots there are in all. */
  potsTotal: number;
}
