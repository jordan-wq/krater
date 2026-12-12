#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeFunctionData, getAddress, keccak256, parseAbi, parseAbiItem, parseEther, parseGwei, stringToHex, zeroAddress, type Abi, type Address, type Hex, type PublicClient } from "viem";
import { forkUrl, rpcUrl } from "./chains.js";
import { CODEHASH_PINS } from "./codehashes.js";
import { POUR, TransferStore, addressOf, blockAt, flags, makeList, readLogs, wholeNumber, type HolderList } from "./holders-cli.js";
import { CHAIN_ID, PINNED, REGISTRY } from "./pinned.js";
import { TIERS } from "./pricing/onchain.js";
import { eqAddr, isNative, poolId, sortedKey, type PoolKey } from "./pricing/poolmath.js";
import { classifyError, readOnlyClient, scrubUrls } from "./reader.js";
import { RPC_MAX_HEAD_AGE_SEC, assertDryRun, parseTarget } from "./runtime.js";
import { loadSitePools, type SitePools } from "./sitepools.js";
import { fmtHype, isLocalUrl } from "./util.js";

// The KRATER bot, practice mode only: it reads the chain, works out what should be sent next, tries it with eth_call and
// prints it. Between runs it keeps at most KRATER's
// past transfers. This package cannot sign or send, so a live mode is separate work.

const BOT = parseAbi([
  "struct Sale { uint64 start; uint64 end; uint128 left; uint128 startPrice; uint128 endPrice; }",
  "struct Bought { uint128 shares; uint128 spent; uint64 since; }",
  "function operator() view returns (address)",
  "function basket() view returns (address)",
  "function minBudget() view returns (uint256)",
  "function listWait() view returns (uint256)",
  "function lastFilled() view returns (uint256)",
  "function sales() view returns (uint256)",
  "function sale() view returns (Sale)",
  "function bought() view returns (Bought)",
  "function switchDue() view returns (bool)",
  "function nextBasket() view returns (address)",
  "function nextBasketAt() view returns (uint256)",
  "function priceOf(uint256 id) view returns (uint256)",
  "function waiting() view returns (uint256)",
  "function collect() returns (uint256)",
  "function startSale() returns (uint256 id)",
  "function open(uint256 id, uint64 periodStart, uint64 periodEnd, bytes32 root, uint128 totalWeight, uint128 minHolding, string list)",
]);
/** KraterBurn: buys KRATER with its tenth of the fees and burns it. KraterGas: pays sending back from its hundredth. */
const PARTS = parseAbi([
  "function collect() returns (uint256)",
  "function lastBuy() view returns (uint256)",
  "function INTERVAL() view returns (uint256)",
  "function buyAndBurn() returns (uint256 spent, uint256 burned)",
  "function send(uint256 id, address[] holders, uint256[] weights, bytes32[][] proofs) returns (uint256 paid, uint256 back)",
]);
const MONTRA = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct Buy { address composite; uint256 shares; PoolKey[][] routes; uint256[] maxSpend; address to; uint256 deadline; }",
  "struct QuoteSingle { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function get(bytes32) view returns (address)",
  "function isKnownHook(address) view returns (bool)",
  "function zapIn(Buy b) payable returns (uint256[] spent)",
  "function quoteExactOutputSingle(QuoteSingle p) returns (uint256 amountIn, uint256 gasEstimate)",
  "function assets() view returns (address[])",
  "function previewMint(uint256 shares) view returns (uint256[])",
  "function poolId() view returns (bytes32)",
  "function hook() view returns (address)",
  "function poolKey(bytes32) view returns (PoolKey)",
]);
/** PourFiller: makes shares and sells them to the sale in one transaction, or does nothing. */
const FILLER = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "function pour() view returns (address)",
  "function fill(uint256 id, uint256 shares, PoolKey[][] routes, uint256[] maxSpend, uint256 minGain, uint256 deadline) payable returns (uint256 gain)",
]);
const OPENED = parseAbiItem("event Opened(uint256 indexed id, address indexed basket, uint256 shares, bytes32 root, uint256 totalWeight, uint256 periodStart, uint256 periodEnd, string list)");
const FILLED = parseAbiItem("event Filled(uint256 indexed id, address indexed caller, uint256 shares, uint256 spent, uint256 paid)");
const SENT = parseAbiItem("event Sent(uint256 indexed id, address indexed holder, uint256 shares)");

const ONE = 10n ** 18n;
const DAY = 86_400n;
/** Gas to send one new holder their shares (60,000 on a fork), rounded up. */
const GAS_PER_SEND = 80_000n;
/** Lists are made about once a day. Sending one may cost this much of what its shares cost. After `PATIENCE`, the larger part. After
 *  `LAST_CALL`, anything: buying stops when shares have waited 3 days for a list (KraterPour.LIST_OVERDUE), and otherwise
 *  someone with many wallets could bring that about. */
const COST_BPS = 500n;
const COST_BPS_LATE = 5_000n;
const PATIENCE = 36n * 3600n;
const LAST_CALL = 54n * 3600n;
/** KraterPour.PROPOSAL_EXPIRY */
const PROPOSAL_EXPIRY = 7n * DAY;
/** The last blocks are read again next time, in case the node changes its mind about them. */
const UNSURE_BLOCKS = 10_000n;
/** Warn this long after the last day on which most HYPE bought shares: at 14 days anyone can give the HYPE away. */
const IDLE_WARNING = 10n * DAY;
/** From here on it is worth the gas to buy and burn, and to bring in KraterGas's fees. */
const MIN_BURN = parseEther("0.02");
const MIN_GAS_MONEY = parseEther("0.005");
/** How much more than quoted a purchase may cost. */
const SLIPPAGE_BPS = 50n;
const BATCH = 50;
/** Rounds whose holders are still looked after. Older ones can be finished by hand: nothing expires. */
const LOOK_BACK = 10n;
/** Seconds after the end of a sale in which a new one is started. */
const NEXT_SALE_DELAY = 2n;
/** Gas for one swap in the basket's own pool. An estimate, not measured on a fork yet: a plain v4 swap uses far less. */
const POOL_SWAP_GAS = 250_000n;
/** Gas for selling to the sale, as in the mint quote. */
const SALE_GAS = 400_000n;
/** Only trials see this balance, so no wallet is needed to practise. */
const PLAY_MONEY = 10n ** 24n;

export interface BotConfig {
  pour: Address;
  /** At or before the block KRATER was launched in. */
  fromBlock: bigint;
  /** Addresses left out of lists: team wallets, lockers. */
  exclude: Address[];
  step: bigint;
  /** The bot's wallet. Default: the contract's operator. */
  bot?: Address;
  /** The PourFiller contract. Without it the bot sells nothing. */
  filler?: Address;
  /** Most HYPE for one purchase of shares, and for all in 24 hours. */
  maxBuy: bigint;
  maxDay: bigint;
  /** Above this gas price (wei) it only watches. */
  maxGasPrice: bigint;
  /** Rounds whose list was made with other `exclude` addresses, and is right all the same. Someone must have checked it. */
  trust?: { id: bigint; root: Hex }[];
  /** Refuse a node whose last block is older than this (seconds). */
  maxHeadAge?: number;
  /** Montra's site pool list: a basket's own pool is only priced when its id is on it. Default: the file in deployments/. */
  sitePools?: SitePools;
  /** Where transfers are kept between runs. */
  cache?: { read(): string | undefined; write(s: string): void };
}

export interface Step {
  name: string;
  detail: string;
  to: Address;
  data: Hex;
  value: bigint;
}

export interface Plan {
  steps: Step[];
  /** Someone should look. */
  alerts: string[];
  notes: string[];
  /** A wrong list that can still be cancelled. */
  urgent?: boolean;
  /** Plan again at this time (seconds): the sale then pays what shares cost. */
  waitUntil?: bigint;
}

interface Round {
  root: Hex;
  basket: Address;
  readyAt: bigint;
  cancelled: boolean;
  totalWeight: bigint;
  sentWeight: bigint;
  shares: bigint;
  spent: bigint;
}
interface Sale {
  start: bigint;
  end: bigint;
  left: bigint;
  startPrice: bigint;
  endPrice: bigint;
}

/** Posted with each list. With it and the chain, anyone can make the list again: no file has to be kept anywhere. */
export function writeNote(fromBlock: bigint, exclude: readonly Address[]): string {
  return `krater-list-1 from=${fromBlock} exclude=${[...new Set(exclude.map((a) => getAddress(a)))].sort().join(",")}`;
}
export function readNote(note: string): { fromBlock: bigint; exclude: Address[] } {
  const m = /^krater-list-1 from=(\d+) exclude=([0-9a-fA-Fx,]*)$/.exec(note);
  if (!m) throw new Error("the round's note is not one of ours");
  return { fromBlock: BigInt(m[1]!), exclude: m[2] ? m[2].split(",").map(addressOf) : [] };
}

/** When the sale's price reaches `price`, rounded up to a second. Undefined: not before it ends. */
export function priceTime(s: Omit<Sale, "left">, price: bigint): bigint | undefined {
  if (price <= s.startPrice) return s.start;
  if (price >= s.endPrice) return undefined;
  const [rise, time] = [s.endPrice - s.startPrice, s.end - s.start];
  const t = s.start + ((price - s.startPrice) * time + rise - 1n) / rise;
  return t < s.end ? t : undefined;
}

/** One way to get shares for the sale: HYPE at most (`worst`) and gas, both before the sale pays. */
export interface Way {
  shares: bigint;
  worst: bigint;
  gas: bigint;
}
/** HYPE one share costs this way, gas included, rounded up. */
export const unitCost = (w: Way, gasPrice: bigint): bigint => ((w.worst + w.gas * gasPrice) * ONE) / w.shares + 1n;
/** Cheaper-way buying (docs/KRATER.md, v2 module 1): mint, or buy from the basket's own pool, whichever costs less a share.
 *  If minting is closed, for example by a broken or frozen part, the pool; with neither, the HYPE waits. `gapBps`: how much
 *  less a pool share costs than a minted one, positive when the pool is cheaper. */
export function cheaperWay(gasPrice: bigint, mint?: Way, pool?: Way): { way: "mint" | "pool" | "none"; gapBps?: number } {
  if (!mint) return { way: pool ? "pool" : "none" };
  if (!pool) return { way: "mint" };
  const [m, p] = [unitCost(mint, gasPrice), unitCost(pool, gasPrice)];
  return { way: p < m ? "pool" : "mint", gapBps: Number(((m - p) * 10_000n) / m) };
}

/** Is sending shares that cost `budget` to `holders` wallets cheap enough to post their list now? `sinceLast`: how long they waited. */
export function worthOpening(budget: bigint, holders: number, gasPrice: bigint, sinceLast: bigint): boolean {
  if (sinceLast >= LAST_CALL) return true;
  return BigInt(holders) * GAS_PER_SEND * gasPrice * 10_000n <= budget * (sinceLast >= PATIENCE ? COST_BPS_LATE : COST_BPS);
}

const firstLine = (e: unknown) => scrubUrls(String((e as Error).message).split("\n").slice(0, 2).join(" ")).slice(0, 300);

/** The sale sends HYPE through Montra's zap, so its code must still be the code we saved (Montra's build guide). */
export async function assertZapCode(client: PublicClient, zap: Address, pin: Hex = CODEHASH_PINS.compositeZap!): Promise<void> {
  const code = await client.getCode({ address: zap });
  if (!code || code === "0x") throw new Error(`the zap ${zap} has no code`);
  if (keccak256(code) !== pin) throw new Error(`the zap ${zap} runs other code than we saved (a new zap or the wrong chain): review it, then update codehashes.ts`);
}

export async function plan(client: PublicClient, c: BotConfig): Promise<Plan> {
  const out: Plan = { steps: [], alerts: [], notes: [] };
  const read = <T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) => client.readContract({ address, abi, functionName, args } as never) as Promise<T>;
  const pour = <T>(functionName: string, args: readonly unknown[] = []) => read<T>(c.pour, [...POUR, ...BOT] as Abi, functionName, args);
  const montra = <T>(address: Address, functionName: string, args: readonly unknown[] = []) => read<T>(address, MONTRA as Abi, functionName, args);
  const registered = (key: string) => montra<Address>(REGISTRY, "get", [stringToHex(key, { size: 32 })]);
  const encode = (abi: Abi, functionName: string, args: readonly unknown[]): Hex => encodeFunctionData({ abi, functionName, args } as never);
  const step = (s: Omit<Step, "value"> & { value?: bigint }) => void out.steps.push({ value: 0n, ...s });
  /** One part failing must not stop the others: holders of an old round still get their shares. */
  const part = async (name: string, f: () => Promise<void>) => {
    try {
      await f();
    } catch (e) {
      out.alerts.push(`${name}: ${firstLine(e)}`);
    }
  };

  if ((await client.getChainId()) !== CHAIN_ID) throw new Error("wrong chain");
  if (!eqAddr(await pour<Address>("registry"), REGISTRY)) throw new Error("this is not a KraterPour with Montra's registry");
  const krater = await pour<Address>("krater");
  if (isNative(krater)) {
    out.notes.push("not connected to KRATER yet");
    return out;
  }
  const gasPrice = await client.getGasPrice();
  const head = await client.getBlock();
  const now = head.timestamp;
  if (c.maxHeadAge !== undefined && Date.now() / 1000 - Number(now) > c.maxHeadAge) throw new Error("the node is behind: its last block is too old");
  if (!eqAddr(await pour<Address>("factory"), await registered("compositeFactory"))) out.notes.push("Montra has a new basket factory: KraterPour only accepts baskets of the old one");
  const operator = await pour<Address>("operator");
  const bot = c.bot ?? operator;
  const count = await pour<bigint>("rounds");
  const store = new TransferStore(krater, c.fromBlock, c.cache?.read());
  const list = (round: bigint | undefined, fromBlock: bigint, exclude: Address[]) => makeList(client, { pour: c.pour, fromBlock, exclude, step: c.step, store, ...(round === undefined ? {} : { round }) });
  /** A posted round's list, if it is the one we would have made. With our own settings, not the note's: a false list could
   *  bring a note that leaves real holders out. Nothing is bought for, or sent to, a list that fails this. */
  const checkedList = async (id: bigint, r: Round): Promise<HolderList | undefined> => {
    const l = c.trust?.some((t) => t.id === id && t.root.toLowerCase() === r.root) ? await postedList(id, r) : await list(id, c.fromBlock, c.exclude);
    if (l.matchesChain) return l;
    const still = r.readyAt - now;
    const say = (what: string) => `WRONG LIST in round ${id}: ${what}. If only the addresses to leave out were changed and someone checked the list, use --trust ${id}:${r.root}`;
    // Red only while something can be done. A mail every hour about an old round would hide a new one.
    if (still > 0n) {
      out.urgent = true;
      out.alerts.push(say(`THE ADMIN MUST CANCEL IT within ${still} s. Remove the operator if its key was stolen`));
    } else out.notes.push(say("too late to cancel, the bot sends nothing for it"));
    return undefined;
  };
  const tryStep = async (s: Step): Promise<void> => {
    await client.call({ account: bot, to: s.to, data: s.data, value: s.value, stateOverride: [{ address: bot, balance: PLAY_MONEY }] });
  };
  /** Fees a contract could bring in now. Its own calls go on without them when Montra refuses, so the plan does too. */
  const feesOf = async (address: Address): Promise<bigint> => {
    try {
      return (await client.simulateContract({ address, abi: PARTS, functionName: "collect", account: bot })).result;
    } catch (e) {
      if (classifyError(e) !== "revert") throw e;
      out.notes.push(`${address} cannot bring its fees in now: ${firstLine(e)}`);
      return 0n;
    }
  };
  const finish = async (): Promise<Plan> => {
    if (gasPrice > c.maxGasPrice && out.steps.length) {
      out.alerts.push(`gas price ${gasPrice} wei is above the limit: not sending ${out.steps.length} transactions`);
      out.steps = [];
    }
    for (const s of out.steps) {
      await part(`"${s.name}" would fail (${s.detail})`, () => tryStep(s));
    }
    await part("keeping the transfers", async () => c.cache?.write(store.save(head.number - UNSURE_BLOCKS)));
    return out;
  };

  // ---------------------------------------------------------------- buying
  // Starting a sale also switches to the next basket when its time has come.
  await part("next basket", async () => {
    if (isNative(await pour<Address>("nextBasket"))) return;
    if (now > (await pour<bigint>("nextBasketAt")) + PROPOSAL_EXPIRY) out.notes.push("the proposed basket has expired: the admin has to propose it again or drop it");
  });
  const due = await pour<boolean>("switchDue");
  const bought = await pour<{ shares: bigint; spent: bigint; since: bigint }>("bought");
  const last = count === 0n ? undefined : await pour<Round>("round", [count - 1n]);
  const listWaits = !!last && !last.cancelled && now < last.readyAt;
  // A wrong list first: nothing below may hide it.
  if (listWaits) {
    await part("CHECK THE LIST BY HAND", async () => {
      const l = await checkedList(count - 1n, last);
      if (l) out.notes.push(`round ${count - 1n}: the posted list is right (${l.holders.length} holders), sending starts in ${last.readyAt - now} s`);
    });
  }
  const current = await pour<Sale>("sale");
  if (now < current.end) {
    if (current.left > 0n) await part("selling shares", () => sell());
    // Quotes get old quickly. The rest has time: it is in the next plan. But a purchase that cannot work must not hold it up.
    if (out.steps.length) {
      const before = out.alerts.length;
      if (gasPrice <= c.maxGasPrice) await part("selling shares would fail", () => tryStep(out.steps[0]!));
      if (gasPrice > c.maxGasPrice) out.notes.push("gas is too dear to sell shares now");
      else if (out.alerts.length === before) return finish();
      out.steps = [];
    }
    out.waitUntil ??= current.end + NEXT_SALE_DELAY;
  } else await part("starting a sale", start);
  const idle = now - (await pour<bigint>("lastFilled"));
  if (idle > IDLE_WARNING) out.alerts.push(`hardly any shares bought for ${idle / DAY} days: after 14, anyone can give the waiting HYPE to holders`);

  async function start(): Promise<void> {
    if (isNative(await pour<Address>("basket"))) return void out.notes.push("no basket chosen yet");
    if (due && (bought.shares > 0n || listWaits)) return void out.notes.push("a new season waits until the old shares are on a list that is final: no buying until then");
    // `collect` is only tried here. `startSale` does it for real.
    const fees = await feesOf(c.pour);
    const budget = (await pour<bigint>("waiting")) + fees;
    const least = await pour<bigint>("minBudget");
    if (budget < least) return void out.notes.push(`${fmtHype(budget)} HYPE waiting, a sale needs ${fmtHype(least)}`);
    step({ name: "start sale", detail: `${fmtHype(budget)} HYPE for basket shares`, to: c.pour, data: encode(BOT, "startSale", []) });
  }

  async function sell(): Promise<void> {
    const id = (await pour<bigint>("sales")) - 1n;
    const price = await pour<bigint>("priceOf", [id]);
    if (price === 0n) return;
    const want = (current.left * ONE + price - 1n) / price;
    if (!c.filler) return void out.alerts.push("a sale is running, but no filler contract is set (--filler)");
    if (!eqAddr(await read<Address>(c.filler, FILLER, "pour"), c.pour)) throw new Error("the filler contract belongs to another KraterPour");
    const dayAgo = now - DAY;
    const since = (await client.getBlock({ blockNumber: c.fromBlock })).timestamp > dayAgo ? c.fromBlock : await blockAt(client, dayAgo, c.fromBlock, head.number);
    const today = (await readLogs(client, { address: c.filler, event: FILLED, args: { caller: bot } }, since, head.number, c.step)).reduce((s, l) => s + (l.args.spent as bigint), 0n);
    const cap = c.maxBuy < c.maxDay - today ? c.maxBuy : c.maxDay - today;
    if (cap <= 0n) return void out.alerts.push(`the daily limit of ${fmtHype(c.maxDay)} HYPE is used up, the sale still has ${fmtHype(current.left)}`);

    const basket = await pour<Address>("basket");
    const zap = await registered("compositeZap");
    await assertZapCode(client, zap);
    const assets = await montra<Address[]>(basket, "assets");
    const trial = { account: bot, value: PLAY_MONEY / 2n, stateOverride: [{ address: bot, balance: PLAY_MONEY }] };
    const quote = async (shares: bigint) => {
      const deadline = (await client.getBlock()).timestamp + 120n;
      const amounts = await montra<bigint[]>(basket, "previewMint", [shares]);
      const routes: PoolKey[][] = [];
      for (const [i, a] of assets.entries()) routes.push(await route(a, amounts[i]!));
      const buy = (maxSpend: bigint[]) => ({ composite: basket, shares, routes, maxSpend, to: bot, deadline });
      const { result: spent } = await client.simulateContract({ address: zap, abi: MONTRA, functionName: "zapIn", args: [buy(assets.map(() => 2n ** 256n - 1n))], ...trial });
      const maxSpend = spent.map((x) => (x * (10_000n + SLIPPAGE_BPS)) / 10_000n + 1n);
      const worst = maxSpend.reduce((s, x) => s + x, 0n);
      const gas = (await client.estimateGas({ to: zap, data: encode(MONTRA, "zapIn", [buy(maxSpend)]), ...trial })) + 400_000n; // and the sale
      const minGain = gas * gasPrice;
      return { shares, worst, gas, data: encode(FILLER, "fill", [id, shares, routes, maxSpend, minGain, deadline]), unit: ((worst + minGain) * ONE) / shares + 1n };
    };
    // Too much for the limit or the pools: try less. The rest is for the next run or for other sellers.
    let q: Awaited<ReturnType<typeof quote>> | undefined;
    let why = "";
    for (let n = want, i = 0; i < 8 && n > 0n && !q; n /= 2n, i++) {
      try {
        const x = await quote(n);
        if (x.worst <= cap) q = x;
      } catch (e) {
        if (classifyError(e) !== "revert") throw e;
        why = `: ${firstLine(e)}`;
      }
    }
    // The same shares from the basket's own pool. The filler cannot buy there yet, so for now this is only measured and said.
    const poolWay = await poolQuote(basket, q?.shares ?? want, cap);
    const pick = cheaperWay(gasPrice, q && { shares: q.shares, worst: q.worst, gas: q.gas }, poolWay);
    const poolSays = poolWay && `the basket's own pool sells ${fmtHype(poolWay.shares)} shares for at most ${fmtHype(poolWay.worst)} HYPE`;
    if (!q) {
      throw new Error(`no way to make shares of ${basket} within the limit${why}` + (poolSays ? `. ${poolSays}, but the filler cannot buy from the pool yet, so the HYPE waits` : ""));
    }
    if (pick.way === "pool") out.notes.push(`${poolSays}: ${pick.gapBps} bps less a share than minting, gas included. The filler cannot buy from the pool yet, so the bot mints`);
    else if (pick.gapBps !== undefined) out.notes.push(`minting costs ${-pick.gapBps} bps less a share than the basket's own pool, gas included`);
    if (price < q.unit) {
      const t = priceTime(current, q.unit);
      if (t === undefined) return void out.notes.push(`shares cost ${fmtHype(q.unit)} HYPE each, more than this sale will pay (${fmtHype(current.endPrice)}). What is left is offered again`);
      out.waitUntil = t;
      return void out.notes.push(`the sale pays ${fmtHype(price)} HYPE a share, they cost ${fmtHype(q.unit)}: sell in about ${t - now} s`);
    }
    const has = await client.getBalance({ address: bot }).catch(() => undefined);
    if (has !== undefined && has < q.worst) out.notes.push(`the bot's wallet would need ${fmtHype(q.worst)} HYPE, it has ${fmtHype(has)}`);
    step({ name: "fill", detail: `make ${fmtHype(q.shares)} shares for at most ${fmtHype(q.worst)} HYPE and sell them at ${fmtHype(price)} or more, or do nothing`, to: c.filler, data: q.data, value: q.worst });
  }

  // ---------------------------------------------------------------- the list
  if (!listWaits && bought.shares > 0n) await part("posting a list", open);

  async function open(): Promise<void> {
    if (due && now < current.end) return void out.notes.push("a new season is due: the last list of the old one comes when this sale is over");
    const waited = now - bought.since;
    if (waited > LAST_CALL) out.alerts.push(`bought shares have waited ${waited / 3600n} hours for a list: buying stops after 72`);
    if (!due && now - (await pour<bigint>("paidUntil")) < DAY) return void out.notes.push(`${fmtHype(bought.shares)} shares bought, the next list comes a day after the last`);
    if (!eqAddr(bot, operator)) return void out.alerts.push("the bot's wallet is not the contract's operator, so it cannot post lists");
    const least = await pour<bigint>("minBudget");
    if (!due && bought.spent < least) return void out.notes.push(`shares for ${fmtHype(bought.spent)} HYPE bought, a list needs ${fmtHype(least)}`);
    const l = await list(undefined, c.fromBlock, c.exclude);
    if (!due && !worthOpening(bought.spent, l.holders.length, gasPrice, waited)) {
      return void out.notes.push(`shares for ${fmtHype(bought.spent)} HYPE bought: sending them to ${l.holders.length} holders would cost too much of it, so wait for more`);
    }
    step({
      name: "open",
      detail: `round ${l.round}: ${fmtHype(bought.shares)} shares for ${l.holders.length} holders`,
      to: c.pour,
      data: encode(BOT, "open", [BigInt(l.round), BigInt(l.periodStart), BigInt(l.periodEnd), l.root, BigInt(l.totalWeight), BigInt(l.minHolding), writeNote(c.fromBlock, c.exclude)]),
    });
  }

  /** `shares` (or fewer, down to what fits `cap`) from the basket's own hookless HYPE pool, by the Quoter's exact-output buy.
   *  Only a pool on Montra's site list counts. Undefined, with a note, when there is none or it sells too little. */
  async function poolQuote(basket: Address, shares: bigint, cap: bigint): Promise<Way | undefined> {
    const poolKey = sortedKey(zeroAddress, basket, 3000, 60);
    const listed = (c.sitePools ?? loadSitePools()).get(basket.toLowerCase());
    if (listed !== poolId(poolKey).toLowerCase()) return void out.notes.push(`no pool of ${basket} on Montra's site list with HYPE at 0.30%: only minting is priced`);
    const quoter = await registered("quoter");
    let why = "";
    for (let n = shares, i = 0; i < 8 && n > 0n; n /= 2n, i++) {
      try {
        const { result } = await client.simulateContract({ address: quoter, abi: MONTRA, functionName: "quoteExactOutputSingle", args: [{ poolKey, zeroForOne: true, exactAmount: n, hookData: "0x" }] });
        if (result[0] <= 0n) return void out.notes.push("the basket's own pool quoted zero: ignored");
        const worst = (result[0] * (10_000n + SLIPPAGE_BPS)) / 10_000n + 1n;
        if (worst <= cap) return { shares: n, worst, gas: POOL_SWAP_GAS + SALE_GAS };
      } catch (e) {
        if (classifyError(e) !== "revert") throw e;
        why = `: ${firstLine(e)}`;
      }
    }
    out.notes.push(`the basket's own pool sells no shares within the limit${why}`);
    return undefined;
  }

  /** The way from HYPE to one asset: a Montra launch's own pool, or the cheapest plain HYPE pool. */
  async function route(asset: Address, amount: bigint): Promise<PoolKey[]> {
    if (eqAddr(asset, PINNED.whype)) return []; // the zap wraps it
    let launch: [Address, Hex] | undefined;
    try {
      launch = [await montra<Address>(asset, "hook"), await montra<Hex>(asset, "poolId")];
    } catch (e) {
      if (classifyError(e) !== "revert") throw e;
    }
    if (launch && (await montra<boolean>(REGISTRY, "isKnownHook", [launch[0]]))) {
      const k = await montra<PoolKey>(launch[0], "poolKey", [launch[1]]);
      if (!isNative(k.currency0) || !eqAddr(k.currency1, asset)) throw new Error(`${asset} is not sold for HYPE`);
      return [k];
    }
    const quoter = await registered("quoter");
    let best: { key: PoolKey; cost: bigint } | undefined;
    for (const [fee, spacing] of TIERS) {
      const poolKey = sortedKey(zeroAddress, asset, fee, spacing);
      try {
        const { result } = await client.simulateContract({ address: quoter, abi: MONTRA, functionName: "quoteExactOutputSingle", args: [{ poolKey, zeroForOne: true, exactAmount: amount, hookData: "0x" }] });
        if (!best || result[0] < best.cost) best = { key: poolKey, cost: result[0] };
      } catch (e) {
        if (classifyError(e) !== "revert") throw e;
      }
    }
    if (!best) throw new Error(`execution reverted: no plain HYPE pool sells enough of ${asset}`);
    return [best.key];
  }

  // ---------------------------------------------------------------- shares for holders, gas paid by KraterGas
  const [burner, gasTank] = [await pour<Address>("burner"), await pour<Address>("gasTank")];
  for (let id = count - 1n; id >= 0n && id >= count - LOOK_BACK; id--) {
    await part(`sending round ${id}`, async () => {
      const r = id === count - 1n ? last! : await pour<Round>("round", [id]);
      if (r.cancelled || now < r.readyAt || r.sentWeight >= r.totalWeight) return;
      const l = await checkedList(id, r);
      if (!l) return;
      const from = await blockAt(client, r.readyAt - 1n, c.fromBlock, head.number);
      const done = new Set((await readLogs(client, { address: c.pour, event: SENT, args: { id } }, from, head.number, c.step)).map((x) => String(x.args.holder).toLowerCase()));
      let todo = l.holders.filter((h) => !done.has(h.address.toLowerCase())).sort((a, b) => (BigInt(a.weight) > BigInt(b.weight) ? -1 : 1));
      if (!worthOpening(r.spent, l.holders.length, gasPrice, PATIENCE)) {
        // Only after `LAST_CALL`, or when gas got dear: someone may have split KRATER over very many wallets.
        const all = todo.length;
        todo = todo.filter((h) => (r.spent * BigInt(h.weight)) / r.totalWeight >= GAS_PER_SEND * gasPrice);
        if (todo.length < all) out.notes.push(`round ${id}: ${all - todo.length} parts are worth less than the gas to send them. Anyone can still send them`);
      }
      for (let i = 0; i < todo.length; i += BATCH) {
        const some = todo.slice(i, i + BATCH);
        step({
          name: "send shares",
          detail: `round ${id}: ${some.length} holders`,
          to: gasTank,
          data: encode(PARTS, "send", [id, some.map((h) => h.address), some.map((h) => BigInt(h.weight)), some.map((h) => h.proof)]),
        });
      }
    });
  }

  /** The list as it was posted, made again from its own note. */
  async function postedList(id: bigint, r: Round): Promise<HolderList> {
    const at = r.readyAt - (await pour<bigint>("listWait"));
    const [first, end] = [await blockAt(client, at - 1n, c.fromBlock, head.number), await blockAt(client, at, c.fromBlock, head.number)];
    const event = (await readLogs(client, { address: c.pour, event: OPENED, args: { id } }, first, end, c.step))[0];
    if (!event) throw new Error("its Opened event is missing");
    const note = readNote(String(event.args.list));
    const l = await list(id, note.fromBlock, note.exclude);
    if (!l.matchesChain) throw new Error("its list cannot be made again, so nothing can be proven to the contract");
    return l;
  }

  // ---------------------------------------------------------------- the tenth that is burned, and the hundredth for gas
  await part("buying back and burning", async () => {
    const fees = await feesOf(gasTank);
    if (fees >= MIN_GAS_MONEY) step({ name: "collect gas money", detail: `${fmtHype(fees)} HYPE`, to: gasTank, data: encode(PARTS, "collect", []) });
    if (now < (await read<bigint>(burner, PARTS as Abi, "lastBuy")) + (await read<bigint>(burner, PARTS as Abi, "INTERVAL"))) return;
    const hype = (await client.getBalance({ address: burner })) + (await feesOf(burner));
    if (hype < MIN_BURN) return void out.notes.push(`${fmtHype(hype)} HYPE waiting to buy and burn KRATER, not worth the gas yet`);
    step({ name: "burn", detail: `buy KRATER with part of ${fmtHype(hype)} HYPE and burn it`, to: burner, data: encode(PARTS, "buyAndBurn", []) });
  });

  return finish();
}

const USAGE = "usage: pour-bot.ts --target fork|rpc --pour 0x... --from-block N [--exclude 0x..,0x..] [--filler 0x..] [--bot 0x..] [--max-buy 5] [--max-day 10] [--max-gas-gwei 5] [--step 10000] [--trust round:root,..] [--cache file] [--wait minutes]";

function trusted(v: string): { id: bigint; root: Hex } {
  const m = /^(\d+):(0x[0-9a-fA-F]{64})$/.exec(v.trim());
  if (!m) throw new Error("--trust needs round:root");
  return { id: BigInt(m[1]!), root: m[2] as Hex };
}

export function parseBotArgs(argv: readonly string[], env: NodeJS.ProcessEnv): BotConfig & { url: string; wait: bigint } {
  const f = flags(argv, ["target", "pour", "from-block", "exclude", "filler", "bot", "max-buy", "max-day", "max-gas-gwei", "step", "trust", "cache", "wait"]);
  const amount = (k: string, otherwise: string, unit: (v: string) => bigint) => {
    const v = f[k] ?? otherwise;
    if (!/^\d+(\.\d+)?$/.test(v)) throw new Error(`--${k} needs a number`);
    return unit(v);
  };
  const target = parseTarget(f.target ?? env.KEEPER_TARGET?.trim());
  const url = target === "fork" ? forkUrl(env) : rpcUrl(env);
  if (target === "fork" && !isLocalUrl(url)) throw new Error("--target fork needs a local URL");
  const step = wholeNumber("step", f.step ?? "10000");
  if (step === 0n) throw new Error("--step must be above 0");
  const file = f.cache;
  return {
    url,
    step,
    pour: addressOf(f.pour),
    fromBlock: wholeNumber("from-block", f["from-block"]),
    exclude: f.exclude ? f.exclude.split(",").map((x) => addressOf(x.trim())) : [],
    ...(f.filler === undefined ? {} : { filler: addressOf(f.filler) }),
    ...(f.bot === undefined ? {} : { bot: addressOf(f.bot) }),
    ...(f.trust === undefined ? {} : { trust: f.trust.split(",").map(trusted) }),
    ...(target === "rpc" ? { maxHeadAge: RPC_MAX_HEAD_AGE_SEC } : {}),
    ...(file === undefined ? {} : { cache: { read: () => (existsSync(file) ? readFileSync(file, "utf8") : undefined), write: (s: string) => writeFileSync(file, s) } }),
    maxBuy: amount("max-buy", "5", parseEther),
    maxDay: amount("max-day", "10", parseEther),
    maxGasPrice: amount("max-gas-gwei", "5", parseGwei),
    wait: wholeNumber("wait", f.wait ?? "0") * 60n,
  };
}

/** 0: fine. 3: a wrong list that the admin can still cancel. 2: someone should look. 1: it could not run. The timer's failure mail is the alarm. */
export async function main(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  if (argv.length === 0) {
    console.log(USAGE);
    return 0;
  }
  try {
    assertDryRun(env);
    const c = parseBotArgs(argv, env);
    const client = readOnlyClient(c.url, { retryCount: 4, timeout: 30_000 }) as PublicClient;
    const stop = BigInt(Math.floor(Date.now() / 1000)) + c.wait;
    let code = 0;
    for (;;) {
      const began = Date.now();
      const p = await plan(client, c);
      const took = Date.now() - began;
      console.log(`--- ${new Date().toISOString()} PRACTICE, nothing is sent`);
      for (const n of p.notes) console.log(`note: ${n}`);
      p.steps.forEach((s, i) => console.log(`would send ${i + 1}. ${s.name}: ${s.detail} (to ${s.to}, ${fmtHype(s.value)} HYPE)`));
      for (const a of p.alerts) console.log(`ALERT: ${a}`);
      if (!p.steps.length && !p.alerts.length) console.log("nothing to send");
      code = Math.max(code, p.urgent ? 3 : p.alerts.length ? 2 : 0);
      // A sale lasts 25 minutes and its price rises all the time, so selling late gives holders fewer shares: wait for the right second.
      // A wrong list must be reported at once.
      if (p.urgent || p.waitUntil === undefined || p.waitUntil > stop) return code;
      // Checking the list comes first and takes about as long as this time, so start that much earlier.
      const ms = Number(p.waitUntil) * 1000 - Date.now() - took;
      await new Promise((r) => setTimeout(r, Math.max(ms, 5_000)));
    }
  } catch (e) {
    console.error(`REFUSED/FAILED: ${firstLine(e)}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  process.exitCode = await main(process.argv.slice(2));
}
