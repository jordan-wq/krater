// The event history of the configured launcher and of the pots its launches created, and of nothing else.
// Blocks older than FINAL_DEPTH are saved to a file; the newest part is read again every time.
// Only eth_getLogs and eth_getBlockByNumber are used.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { getAbiItem, isAddress, type Address, type Hex, type PublicClient } from 'viem';
import { CHAIN_ID } from '../../../keeper/src/pinned.js';
import { launcherAbi, potAbi } from './abis';
import type { Network } from './types';

/** About 15 minutes of Elysium blocks: the longest finality delay in the Elysium brief. */
export const FINAL_DEPTH = 8000n;
const MAX_SPAN = 50_000n;
/** Refusals in a row before giving up: 50,000 blocks halved this often is under 10. */
const MAX_REFUSALS = 13;
/** Pieces per scan. A long first scan saves what it has and goes on at the next read. */
const MAX_LOG_REQUESTS = 300;
const POTS_PER_REQUEST = 50;
/** Block times asked per read. The rest follow at the next reads. */
const TIMES_PER_READ = 40;
/** A node that does not know a block this far behind the newest one is lagging, and its "no events" means nothing. */
const LAG_BLOCKS = 100n;
/**
 * What is kept per launch, newest first. Anyone can make income events (a fee sent or collected) for the price of the gas,
 * so they are counted apart: they can never push the eruptions out, nor make the file grow without end.
 * One more than is shown, so that "there are older ones" can be told.
 */
export const INCOME_SHOWN = 50;
export const OTHER_SHOWN = 150;
export const isIncome = (e: { kind: string }): boolean => e.kind === 'collected' || e.kind === 'fees-sent';

/** The first long scan is not finished. It goes on at the next read. */
export class StillReading extends Error {}

/** Amounts are wei, as decimal strings, so that the file stays plain JSON. */
export interface IndexedLaunch {
  basket: Address;
  token: Address;
  pot: Address;
  sender: Address;
  seed: string;
  lockedHype: string;
  lockedShares: string;
  block: string;
  logIndex: number;
  tx: Hex;
  blockHash: Hex;
  time: number | null;
}

export interface IndexedEvent {
  kind: 'collected' | 'ignited' | 'erupted' | 'redirected' | 'fees-sent';
  basket: Address;
  block: string;
  logIndex: number;
  tx: Hex;
  blockHash: Hex;
  time: number | null;
  side?: 'feed' | 'deepen';
  hype: string;
  toFeed?: string;
  toDeepen?: string;
  shares?: string;
  tip?: string;
}

export interface LaunchIndex {
  /** Oldest first. */
  launches: IndexedLaunch[];
  /** Oldest first. At most INCOME_SHOWN + 1 and OTHER_SHOWN + 1 per launch. */
  events: IndexedEvent[];
  /** False when some pot events could not be read. */
  complete: boolean;
}

export type LogClient = Pick<PublicClient, 'getLogs' | 'getBlock'>;

export interface IndexOptions {
  launcher: Address;
  launcherBlock: bigint;
  network: Network;
  dataDir: string;
}

interface Saved {
  version: 2;
  chainId: number;
  network: Network;
  launcher: string;
  launcherBlock: string;
  /** Last block whose launcher events are saved, and that block's hash (a restarted fork has another one). */
  launcherTo: string;
  anchor: Hex | null;
  potTo: string;
  launches: IndexedLaunch[];
  events: IndexedEvent[];
}

type Log = {
  address: Address;
  eventName: string;
  args: Record<string, unknown>;
  blockNumber: bigint;
  blockHash: Hex;
  logIndex: number;
  transactionHash: Hex;
};

const lower = (a: string) => a.toLowerCase();
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const order = (a: { block: string; logIndex: number }, b: { block: string; logIndex: number }) =>
  Number(BigInt(a.block) - BigInt(b.block)) || a.logIndex - b.logIndex;

/** Oldest first, without the events beyond what is kept per launch. */
function newest(events: IndexedEvent[]): IndexedEvent[] {
  const kept = new Map<string, number>();
  return [...events]
    .sort(order)
    .reverse()
    .filter((e) => {
      const income = isIncome(e);
      const key = `${lower(e.basket)}:${income}`;
      const n = (kept.get(key) ?? 0) + 1;
      kept.set(key, n);
      return n <= (income ? INCOME_SHOWN : OTHER_SHOWN) + 1;
    })
    .reverse();
}

const placed = (x: { block: string; logIndex: number; tx: string }) =>
  BigInt(x.block) >= 0n && Number.isInteger(x.logIndex) && typeof x.tx === 'string';

const launcherEvents = [
  getAbiItem({ abi: launcherAbi, name: 'Launched' }),
  getAbiItem({ abi: launcherAbi, name: 'FeesSent' }),
] as const;
const potEvents = [
  getAbiItem({ abi: potAbi, name: 'Collected' }),
  getAbiItem({ abi: potAbi, name: 'Ignited' }),
  getAbiItem({ abi: potAbi, name: 'Erupted' }),
  getAbiItem({ abi: potAbi, name: 'Redirected' }),
] as const;

const where = (l: Log) => ({
  block: l.blockNumber.toString(),
  logIndex: l.logIndex,
  tx: l.transactionHash,
  blockHash: l.blockHash,
  time: null,
});

export class LogIndex {
  readonly file: string;
  private saved: Saved | null = null;
  private times = new Map<Hex, number>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly o: IndexOptions) {
    this.file = join(o.dataDir, `launches-${CHAIN_ID}-${o.network}-${lower(o.launcher)}.json`);
  }

  /**
   * The history up to `head`. One read runs at a time. `trial`: use this client's answers for this one answer only, and
   * keep nothing of them (for a second node, which must not be able to change the saved history).
   */
  read(client: LogClient, head: bigint, trial = false): Promise<LaunchIndex> {
    const next = this.queue.then(() => this.readNow(client, head, trial));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private empty(): Saved {
    const before = (this.o.launcherBlock - 1n).toString();
    return {
      version: 2,
      chainId: CHAIN_ID,
      network: this.o.network,
      launcher: lower(this.o.launcher),
      launcherBlock: this.o.launcherBlock.toString(),
      launcherTo: before,
      anchor: null,
      potTo: before,
      launches: [],
      events: [],
    };
  }

  /** The saved file, or an empty history when there is none, it is damaged, or it is for something else. */
  private load(head: bigint): Saved {
    const fresh = this.empty();
    try {
      const s = JSON.parse(readFileSync(this.file, 'utf8')) as Saved;
      const same =
        s.version === fresh.version &&
        s.chainId === fresh.chainId &&
        s.network === fresh.network &&
        s.launcher === fresh.launcher &&
        s.launcherBlock === fresh.launcherBlock &&
        typeof s.anchor === 'string' &&
        BigInt(s.launcherTo) <= head &&
        BigInt(s.potTo) <= BigInt(s.launcherTo) &&
        s.launches.every((l) => [l.basket, l.token, l.pot, l.sender].every((a) => isAddress(a)) && BigInt(l.seed) >= 0n && placed(l)) &&
        s.events.every((e) => isAddress(e.basket) && BigInt(e.hype) >= 0n && placed(e));
      return same ? s : fresh;
    } catch {
      return fresh;
    }
  }

  /** The chain we read before must be the chain we read now. A restarted test chain or a deep rewind has other blocks. */
  private async sameChain(client: LogClient, s: Saved): Promise<boolean> {
    if (s.anchor === null) return true;
    return (await client.getBlock({ blockNumber: BigInt(s.launcherTo) })).hash === s.anchor;
  }

  private async save(client: LogClient, s: Saved): Promise<void> {
    if (s !== this.saved || BigInt(s.launcherTo) < this.o.launcherBlock) return;
    try {
      s.anchor ??= (await client.getBlock({ blockNumber: BigInt(s.launcherTo) })).hash;
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(`${this.file}.tmp`, JSON.stringify(s));
      renameSync(`${this.file}.tmp`, this.file);
    } catch {
      // The file only saves work. Without it the next start reads the history again.
    }
  }

  /** Reads [from, to] in pieces, halving the piece when the node refuses it. */
  private async scan(from: bigint, to: bigint, fetch: (a: bigint, b: bigint) => Promise<void>): Promise<void> {
    let span = MAX_SPAN;
    let refusals = 0;
    let accepted = 0;
    let requests = 0;
    while (from <= to) {
      if (++requests > MAX_LOG_REQUESTS) throw new StillReading('the history is still being read; try again shortly');
      const end = min(from + span - 1n, to);
      try {
        await fetch(from, end);
      } catch (e) {
        if (end === from || ++refusals > MAX_REFUSALS) throw e;
        span = (end - from + 1n) / 2n;
        accepted = 0;
        continue;
      }
      refusals = 0;
      if (++accepted % 10 === 0) span = min(span * 2n, MAX_SPAN); // a busy stretch is over
      from = end + 1n;
    }
  }

  private async launcherRange(client: LogClient, a: bigint, b: bigint, into: Saved | LaunchIndex): Promise<void> {
    const logs = (await client.getLogs({
      address: this.o.launcher,
      events: launcherEvents,
      strict: true,
      fromBlock: a,
      toBlock: b,
    })) as unknown as Log[];
    for (const l of logs) {
      if (lower(l.address) !== lower(this.o.launcher)) continue;
      const x = l.args;
      if (l.eventName === 'Launched') {
        into.launches.push({
          basket: x.basket as Address,
          token: x.token as Address,
          pot: x.pot as Address,
          sender: x.sender as Address,
          seed: String(x.seed),
          lockedHype: String(x.lockedHype),
          lockedShares: String(x.lockedShares),
          ...where(l),
        });
      } else if (l.eventName === 'FeesSent' && ((x.hype as bigint) > 0n || (x.shares as bigint) > 0n)) {
        into.events.push({
          kind: 'fees-sent',
          basket: x.basket as Address,
          hype: String(x.hype),
          shares: String(x.shares),
          ...where(l),
        });
      }
    }
  }

  private async potRange(
    client: LogClient,
    a: bigint,
    b: bigint,
    pots: Map<string, Address>,
    into: IndexedEvent[],
  ): Promise<void> {
    const all = [...pots.keys()] as Address[];
    const found: IndexedEvent[] = [];
    for (let i = 0; i < all.length; i += POTS_PER_REQUEST) {
      const logs = (await client.getLogs({
        address: all.slice(i, i + POTS_PER_REQUEST),
        events: potEvents,
        strict: true,
        fromBlock: a,
        toBlock: b,
      })) as unknown as Log[];
      for (const l of logs) {
        const basket = pots.get(lower(l.address));
        if (!basket) continue; // not a pot of ours
        const x = l.args;
        const base = { basket, ...where(l) };
        if (l.eventName === 'Collected') {
          if ((x.amount as bigint) > 0n) found.push({ ...base, kind: 'collected', hype: String(x.amount) });
        }
        else if (l.eventName === 'Redirected') found.push({ ...base, kind: 'redirected', hype: String(x.amount) });
        else if (l.eventName === 'Ignited') {
          const total = (x.toFeed as bigint) + (x.toDeepen as bigint);
          found.push({ ...base, kind: 'ignited', hype: String(total), toFeed: String(x.toFeed), toDeepen: String(x.toDeepen) });
        } else if (l.eventName === 'Erupted') {
          found.push({
            ...base,
            kind: 'erupted',
            side: Number(x.side) === 0 ? 'feed' : 'deepen',
            hype: String(x.spent),
            shares: String(x.shares),
            tip: String(x.tip),
          });
        }
      }
    }
    for (const e of found) into.push(e); // only once the whole range was answered, so a retry cannot double it
  }

  private async fillTimes(client: LogClient, items: { blockHash: Hex; block: string; time: number | null }[]): Promise<void> {
    let asked = 0;
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i]!;
      if (item.time !== null) continue;
      let t = this.times.get(item.blockHash);
      if (t === undefined && asked < TIMES_PER_READ) {
        asked++;
        try {
          const block = await client.getBlock({ blockNumber: BigInt(item.block) });
          if (block.hash === item.blockHash) {
            t = Number(block.timestamp);
            this.times.set(item.blockHash, t);
          }
        } catch {
          // left empty; asked again next time
        }
      }
      if (t !== undefined) item.time = t;
    }
  }

  private async readNow(client: LogClient, head: bigint, trial: boolean): Promise<LaunchIndex> {
    if (!this.saved || BigInt(this.saved.launcherTo) > head) this.saved = this.load(head);
    if (head > LAG_BLOCKS) await client.getBlock({ blockNumber: head - LAG_BLOCKS });
    if (!(await this.sameChain(client, this.saved))) {
      if (trial) throw new Error('the second node has another history');
      this.saved = this.empty();
      this.times.clear();
    }
    const s = trial ? structuredClone(this.saved) : this.saved;
    const final = head - FINAL_DEPTH;
    let complete = true;

    const potsOf = (launches: IndexedLaunch[]) => new Map(launches.map((l) => [lower(l.pot), l.basket]));
    const before = `${s.launcherTo}:${s.potTo}`;
    try {
      await this.scan(BigInt(s.launcherTo) + 1n, final, async (a, b) => {
        await this.launcherRange(client, a, b, s);
        s.launcherTo = b.toString();
        s.anchor = null; // of the block before; save() asks for the new one
      });
    } catch (e) {
      await this.save(client, s); // keep what was read
      throw e;
    }
    // Pot events trail the launches, so a new pot's first events are never passed over.
    const potFinal = BigInt(s.launcherTo);
    try {
      const pots = potsOf(s.launches);
      if (pots.size === 0) s.potTo = potFinal > BigInt(s.potTo) ? potFinal.toString() : s.potTo;
      else {
        await this.scan(BigInt(s.potTo) + 1n, potFinal, async (a, b) => {
          await this.potRange(client, a, b, pots, s.events);
          s.potTo = b.toString();
        });
      }
    } catch {
      complete = false;
    }
    s.events = newest(s.events);
    if (`${s.launcherTo}:${s.potTo}` !== before) await this.save(client, s);

    const tail: LaunchIndex = { launches: [], events: [], complete: true };
    const tailFrom = BigInt(s.launcherTo) + 1n;
    await this.scan(tailFrom, head, (a, b) => this.launcherRange(client, a, b, tail));
    const pots = potsOf([...s.launches, ...tail.launches]);
    if (BigInt(s.potTo) < potFinal) complete = false; // still behind: do not read the gap twice
    else if (pots.size > 0) {
      try {
        await this.scan(BigInt(s.potTo) + 1n, head, (a, b) => this.potRange(client, a, b, pots, tail.events));
      } catch {
        complete = false;
      }
    }

    const launches = [...s.launches, ...tail.launches].sort(order);
    const events = newest([...s.events, ...tail.events]);
    const untimed = () => [...s.launches, ...s.events].filter((x) => x.time === null).length;
    const missing = untimed();
    await this.fillTimes(client, [...events, ...launches]);
    if (untimed() < missing) await this.save(client, s);
    return { launches, events, complete };
  }
}
