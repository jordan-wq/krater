#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, isAddress, parseAbi, parseAbiItem, zeroAddress, type AbiEvent, type Address, type Hex, type PublicClient } from "viem";
import { forkUrl, rpcUrl } from "./chains.js";
import { leafOf, minimumWeight, tree, weigh, type Transfer } from "./holders.js";
import { readOnlyClient, scrubUrls } from "./reader.js";
import { assertDryRun, parseTarget } from "./runtime.js";
import { isLocalUrl, mapLimit } from "./util.js";

// Makes the holder list for KraterPour's next round, or makes an old one again and compares it with the chain.
// Read-only: posting the list is a separate step that this package cannot do.

const USAGE = "usage: holders-cli.ts --target fork|rpc --pour 0x... --from-block N [--round N] [--exclude 0x..,0x..] [--step 10000] [--out file]";
const TRANSFER = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
export const POUR = parseAbi([
  "struct Round { address basket; uint64 periodStart; uint64 periodEnd; uint64 readyAt; bool cancelled; bytes32 root; uint128 totalWeight; uint128 sentWeight; uint128 shares; uint128 spent; uint128 minHolding; }",
  "function krater() view returns (address)",
  "function hook() view returns (address)",
  "function burner() view returns (address)",
  "function gasTank() view returns (address)",
  "function factory() view returns (address)",
  "function registry() view returns (address)",
  "function paidUntil() view returns (uint64)",
  "function minHolding() view returns (uint128)",
  "function rounds() view returns (uint256)",
  "function round(uint256) view returns (Round)",
]);
const OTHER = parseAbi([
  "function get(bytes32) view returns (address)",
  "function isComposite(address) view returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
]);
const POOL_MANAGER_KEY = "0x706f6f6c4d616e61676572000000000000000000000000000000000000000000"; // "poolManager"
/** A new list ends this long ago, so no block of its last second is still to come and it can be made again exactly. */
const SETTLE_SECONDS = 30n;
const DEAD = getAddress("0x000000000000000000000000000000000000dEaD");

export interface ListArgs {
  pour: Address;
  fromBlock: bigint;
  /** Undefined: the next round. */
  round?: bigint;
  exclude: Address[];
  step: bigint;
  /** Transfers read before. Used only if it starts at the same block. */
  store?: TransferStore;
}

export interface HolderList {
  chainId: number;
  pour: Address;
  krater: Address;
  round: string;
  periodStart: string;
  periodEnd: string;
  endBlock: string;
  rule: string;
  /** Average KRATER (wei) an address must hold over the period. */
  minHolding: string;
  excluded: { address: Address; why: string }[];
  totalWeight: string;
  root: Hex;
  holders: { address: Address; weight: string; proof: Hex[] }[];
  /** Only when an old round was made again. */
  matchesChain?: boolean;
}

/** The last block whose time is at or before `time`. */
export async function blockAt(client: Pick<PublicClient, "getBlock">, time: bigint, low: bigint, high: bigint): Promise<bigint> {
  if ((await client.getBlock({ blockNumber: low })).timestamp > time) throw new Error("--from-block is after the start of the period");
  while (low < high) {
    const mid = (low + high + 1n) / 2n;
    if ((await client.getBlock({ blockNumber: mid })).timestamp <= time) low = mid;
    else high = mid - 1n;
  }
  return low;
}

type Log = { args: Record<string, unknown>; blockNumber: bigint; logIndex: number; blockTimestamp?: bigint | null };

/** All logs of one event, in chain order. */
export async function readLogs(client: Pick<PublicClient, "getLogs">, what: { address: Address; event: AbiEvent; args?: Record<string, unknown> }, first: bigint, last: bigint, most: bigint): Promise<Log[]> {
  const out: Log[] = [];
  for (let from = first, step = most; from <= last; ) {
    const to = from + step - 1n < last ? from + step - 1n : last;
    let part;
    try {
      part = (await client.getLogs({ ...what, strict: true, fromBlock: from, toBlock: to } as never)) as unknown as Log[];
    } catch (e) {
      // Nodes refuse long ranges or too many events in one answer, each in its own words: ask for less,
      // down to one block, or a cheap burst of transfers could stop every later list.
      if (to === from) throw e;
      step /= 2n;
      continue;
    }
    from = to + 1n;
    if (step < most) step = step * 2n < most ? step * 2n : most;
    part.sort((x, y) => Number(x.blockNumber - y.blockNumber) || x.logIndex - y.logIndex);
    for (const l of part) out.push(l);
  }
  return out;
}

/** All transfers, in order, and the times of the blocks whose events carry one. */
export async function readTransfers(client: Pick<PublicClient, "getLogs">, token: Address, first: bigint, last: bigint, most: bigint) {
  const times = new Map<bigint, bigint>();
  const logs = (await readLogs(client, { address: token, event: TRANSFER }, first, last, most)).map((l) => {
    // Elysium's nodes put the block's time in each event, which saves a request per block.
    if (l.blockTimestamp) times.set(l.blockNumber, BigInt(l.blockTimestamp));
    const { from, to, value } = l.args as { from: Address; to: Address; value: bigint };
    return { from, to, value, block: l.blockNumber };
  });
  return { logs, times };
}

type Move = { from: Address; to: Address; value: bigint; block: bigint };

/** Transfers already read, so a run does not read them all again. Only for what came before a list's period: what happened in
 *  the period is always read fresh, and the balances it starts with are compared with the chain. */
export class TransferStore {
  private logs: Move[] = [];
  private next: bigint;

  constructor(readonly token: Address, readonly first: bigint, saved?: string) {
    this.next = first;
    if (saved === undefined) return;
    try {
      const s = JSON.parse(saved) as { token: string; first: string; next: string; logs: [Address, Address, string, string][] };
      if (s.token !== token || s.first !== String(first) || BigInt(s.next) < first) return;
      this.logs = s.logs.map(([from, to, value, block]) => ({ from: addressOf(from), to: addressOf(to), value: BigInt(value), block: BigInt(block) }));
      this.next = BigInt(s.next);
    } catch {
      this.reset(); // unreadable: start over
    }
  }
  reset(): void {
    [this.logs, this.next] = [[], this.first];
  }
  async upTo(client: Pick<PublicClient, "getLogs">, last: bigint, most: bigint): Promise<Move[]> {
    if (last >= this.next) {
      const { logs } = await readTransfers(client, this.token, this.next, last, most);
      // Empty ones change nothing, and anyone could fill the store with them.
      for (const l of logs) if (l.value !== 0n && l.from !== l.to) this.logs.push(l);
      this.next = last + 1n;
    }
    return this.logs.filter((l) => l.block <= last);
  }
  /** Everything up to `last`. */
  save(last: bigint): string {
    const end = this.next - 1n < last ? this.next - 1n : last;
    const logs = this.logs.filter((l) => l.block <= end).map((l) => [l.from, l.to, String(l.value), String(l.block)]);
    return JSON.stringify({ token: this.token, first: String(this.first), next: String(end + 1n < this.first ? this.first : end + 1n), logs });
  }
}

/** A saved store that does not fit the chain is thrown away once, so it cannot stop every later list. */
export async function makeList(client: PublicClient, a: ListArgs): Promise<HolderList> {
  if (!a.store || a.store.first !== a.fromBlock) return makeListOnce(client, a);
  try {
    return await makeListOnce(client, a);
  } catch (e) {
    if (!(e instanceof WrongTransfers)) throw e;
    a.store.reset();
    return makeListOnce(client, a);
  }
}
class WrongTransfers extends Error {}

async function makeListOnce(client: PublicClient, a: ListArgs): Promise<HolderList> {
  const chainId = await client.getChainId();
  const head = await client.getBlock();
  const read = <T>(functionName: string, args: readonly unknown[] = []) =>
    client.readContract({ address: a.pour, abi: POUR, functionName, args, blockNumber: head.number } as never) as Promise<T>;
  const krater = await read<Address>("krater");
  if (krater === zeroAddress) throw new Error("the contract is not wired to a token yet");
  const count = await read<bigint>("rounds");
  const round = a.round ?? count;
  let posted: { root: Hex; totalWeight: bigint; periodStart: bigint; periodEnd: bigint; minHolding: bigint } | undefined;
  if (round < count) posted = await read("round", [round]);
  else if (round > count) throw new Error(`there is no round ${round}`);
  const start = posted?.periodStart ?? (await read<bigint>("paidUntil"));
  const minHolding = posted?.minHolding ?? (await read<bigint>("minHolding"));
  const end = posted?.periodEnd ?? head.timestamp - SETTLE_SECONDS;
  if (end <= start) throw new Error("too soon for a new list");

  const startBlock = await blockAt(client, start, a.fromBlock, head.number);
  const endBlock = await blockAt(client, end, startBlock, head.number);
  const store = a.store?.first === a.fromBlock && a.store.token === krater ? a.store : new TransferStore(krater, a.fromBlock);
  const earlier = await store.upTo(client, startBlock, a.step);
  const { logs, times } = await readTransfers(client, krater, startBlock + 1n, endBlock, a.step);
  // Times matter only inside the period.
  const blocks = [...new Set(logs.map((l) => l.block).filter((n) => !times.has(n)))];
  await mapLimit(blocks, 4, async (n) => times.set(n, (await client.getBlock({ blockNumber: n })).timestamp));
  const transfers: Transfer[] = [...earlier.map((l) => ({ ...l, time: start })), ...logs.map((l) => ({ ...l, time: times.get(l.block)! }))];
  const before = new Map<Address, bigint>();
  for (const l of earlier) {
    before.set(getAddress(l.from), (before.get(getAddress(l.from)) ?? 0n) - l.value);
    before.set(getAddress(l.to), (before.get(getAddress(l.to)) ?? 0n) + l.value);
  }

  const why = new Map<Address, string>([
    [DEAD, "burn address"],
    [krater, "the token itself"],
    [a.pour, "this contract"],
    [await read<Address>("burner"), "KraterBurn"],
    [await read<Address>("gasTank"), "KraterGas"],
    [await read<Address>("hook"), "Montra's hook"],
    // As it was at the end of the period, so an old list stays the same if Montra changes its registry.
    [await client.readContract({ address: await read<Address>("registry"), abi: OTHER, functionName: "get", args: [POOL_MANAGER_KEY], blockNumber: endBlock }), "tokens in pools"],
  ]);
  for (const x of a.exclude) if (!why.has(x)) why.set(x, "named with --exclude");

  // The events must explain the chain's own numbers, or the list would be wrong without anyone noticing.
  const supply = (await client.readContract({ address: krater, abi: OTHER, functionName: "totalSupply", blockNumber: endBlock })) as bigint;
  const minimum = minimumWeight(minHolding, start, end);
  const named = new Set([...why.keys()].map((x) => x.toLowerCase()));
  const everyone = (() => {
    try {
      return weigh(transfers, start, end, named, minimum);
    } catch (e) {
      throw new WrongTransfers((e as Error).message);
    }
  })();
  const sum = [...everyone.balances.values()].reduce((s, b) => s + b, 0n);
  if (sum !== supply) throw new WrongTransfers(`balances add up to ${sum}, the token says ${supply}: is --from-block before the launch?`);
  const atStart = async (address: Address) => {
    const balance = await client.readContract({ address: krater, abi: OTHER, functionName: "balanceOf", args: [address], blockNumber: startBlock });
    if (balance !== (before.get(getAddress(address)) ?? 0n)) throw new WrongTransfers(`balance of ${address} at the start differs from its transfers`);
  };
  await mapLimit([...why.keys()], 4, atStart);
  const factory = await read<Address>("factory");
  await mapLimit(everyone.holdings, 4, async ({ address }) => {
    await atStart(address);
    const balance = await client.readContract({ address: krater, abi: OTHER, functionName: "balanceOf", args: [address], blockNumber: endBlock });
    if (balance !== everyone.balances.get(address)) throw new WrongTransfers(`balance of ${address} differs from its transfers`);
    // A basket that holds KRATER cannot use shares sent to it.
    if (await client.readContract({ address: factory, abi: OTHER, functionName: "isComposite", args: [address], blockNumber: endBlock })) why.set(address, "a Montra basket");
  });

  const { holdings, total } = weigh(transfers, start, end, new Set([...why.keys()].map((x) => x.toLowerCase())), minimum);
  const { root, proofs } = tree(holdings.map((h) => leafOf(chainId, a.pour, round, h)));
  return {
    chainId,
    pour: a.pour,
    krater,
    round: String(round),
    periodStart: String(start),
    periodEnd: String(end),
    endBlock: String(endBlock),
    rule: "weight = KRATER balance (wei) x seconds held, between periodStart and periodEnd. Left out: addresses whose average balance over the period is under minHolding",
    minHolding: String(minHolding),
    excluded: [...why].map(([address, w]) => ({ address, why: w })).sort((x, y) => (x.address < y.address ? -1 : 1)),
    totalWeight: String(total),
    root,
    holders: holdings.map((h, i) => ({ address: h.address, weight: String(h.weight), proof: proofs[i]! })),
    ...(posted ? { matchesChain: posted.root === root && posted.totalWeight === total } : {}),
  };
}

export function flags(argv: readonly string[], allowed: readonly string[]): Record<string, string> {
  const f: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i]!;
    const v = argv[i + 1];
    if (!k.startsWith("--") || !allowed.includes(k.slice(2))) throw new Error(`unknown argument "${k}"`);
    if (v === undefined || v.startsWith("--")) throw new Error(`${k} needs a value`);
    f[k.slice(2)] = v;
  }
  return f;
}
export function wholeNumber(k: string, v: string | undefined): bigint {
  if (v === undefined || !/^\d+$/.test(v)) throw new Error(`--${k} needs a whole number`);
  return BigInt(v);
}
export function addressOf(v: string | undefined): Address {
  if (!v || !isAddress(v)) throw new Error(`bad address "${v ?? ""}"`);
  return getAddress(v);
}

export function parseListArgs(argv: readonly string[], env: NodeJS.ProcessEnv): ListArgs & { url: string; out?: string } {
  const f = flags(argv, ["target", "pour", "from-block", "round", "exclude", "step", "out"]);
  const target = parseTarget(f.target ?? env.KEEPER_TARGET?.trim());
  const url = target === "fork" ? forkUrl(env) : rpcUrl(env);
  if (target === "fork" && !isLocalUrl(url)) throw new Error("--target fork needs a local URL");
  const step = wholeNumber("step", f.step ?? "10000");
  if (step === 0n) throw new Error("--step must be above 0");
  return {
    url,
    pour: addressOf(f.pour),
    fromBlock: wholeNumber("from-block", f["from-block"]),
    exclude: f.exclude ? f.exclude.split(",").map((x) => addressOf(x.trim())) : [],
    step,
    ...(f.round === undefined ? {} : { round: wholeNumber("round", f.round) }),
    ...(f.out === undefined ? {} : { out: f.out }),
  };
}

export async function main(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  if (argv.length === 0) {
    console.log(USAGE);
    return 0;
  }
  try {
    assertDryRun(env);
    const a = parseListArgs(argv, env);
    const list = await makeList(readOnlyClient(a.url, { retryCount: 4, timeout: 30_000 }) as PublicClient, a);
    if (a.out) writeFileSync(a.out, JSON.stringify(list, null, 2) + "\n");
    else console.log(JSON.stringify(list, null, 2));
    console.error(`round ${list.round}: ${list.holders.length} holders, root ${list.root}${list.matchesChain === undefined ? "" : list.matchesChain ? ", SAME as on chain" : ", DIFFERENT from the chain"}`);
    return list.matchesChain === false ? 3 : 0;
  } catch (e) {
    console.error(`REFUSED/FAILED: ${scrubUrls(String((e as Error).message).split("\n")[0] ?? "")}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  process.exitCode = await main(process.argv.slice(2));
}
