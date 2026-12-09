// A pretend chain for the launch tests: one launcher, its launches, their pots and their events.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Address, Hex } from 'viem';
import { makeCache } from '../src/server/cache';
import type { Chain } from '../src/server/chain';
import type { Config } from '../src/server/config';
import type { Deps } from '../src/server/deps';

export const addr = (n: number): Address => `0x${n.toString(16).padStart(40, '0')}`;
export const E = 10n ** 18n;

export const LAUNCHER = addr(0x1000);
export const REGISTRY = addr(0x2000);
export const SENDER = addr(0x3000);
const WHYPE = addr(0x4000);
export const START = 100_000n;

export const word = (n: bigint): Hex => `0x${n.toString(16).padStart(64, '0')}`;

export interface FakeLog {
  address: Address;
  eventName: string;
  args: Record<string, unknown>;
  blockNumber: bigint;
  blockHash: Hex;
  logIndex: number;
  transactionHash: Hex;
}

export const log = (address: Address, eventName: string, args: Record<string, unknown>, block: bigint, i = 0): FakeLog => ({
  address,
  eventName,
  args,
  blockNumber: block,
  blockHash: word(block),
  logIndex: i,
  transactionHash: word(block * 1000n + BigInt(i)),
});

export const ids = (n: number) => ({ basket: addr(0xb000 + n), token: addr(0xc000 + n), pot: addr(0xd000 + n) });

export const launched = (n: number, block: bigint, from: Address = LAUNCHER) =>
  log(
    from,
    'Launched',
    { sender: SENDER, ...ids(n), seed: 10n * E, lockedHype: 5n * E, lockedShares: E, configId: 21n },
    block,
  );

export class Revert extends Error {
  code = 3;
}
export class Down extends Error {
  override name = 'HttpRequestError';
}

export function fake(over: Partial<Config> = {}) {
  const state = {
    head: START + 20_000n,
    logs: [launched(1, START + 10n)] as FakeLog[],
    down: false,
    maxSpan: null as bigint | null,
    code: '0x6000' as Hex,
    /** `${address}.${function}` */
    answers: new Map<string, unknown>(),
    storage: new Map<string, Hex>(),
    /** True: the node ignores the address filter, as a careless or hostile one might. */
    ignoreFilter: false,
    /** Not 0: another chain, with other block hashes. */
    otherChain: 0n,
    spans: [] as { from: bigint; to: bigint; address: unknown }[],
    calls: 0,
    connects: 0,
    time: Math.floor(Date.now() / 1000),
    now: 0,
  };

  const answer = (address: string, fn: string, args: readonly unknown[]): unknown => {
    const set = state.answers.get(`${address.toLowerCase()}.${fn}`);
    if (set !== undefined) {
      if (set instanceof Error) throw set;
      return set;
    }
    const a = address.toLowerCase();
    if (a === LAUNCHER) {
      if (fn === 'registry') return REGISTRY;
      if (fn === 'listLength') return 1n;
      if (fn === 'list') return [addr(0xa001), 3000, 60];
      if (fn === 'launches') {
        const n = Number(BigInt(args[0] as string) - 0xb000n);
        const x = ids(n);
        return [x.token, x.pot, 0, 2n * E];
      }
    }
    if (fn === 'filling') return E;
    if (fn === 'threshold') return 5n * E;
    if (fn === 'sides') return [0n, 0n, 0n, 0n, 0n];
    if (fn === 'available') return 0n;
    if (fn === 'references') return [false, [], [], 0n];
    if (fn === 'centerTick') return 0;
    if (fn === 'positionLiquidity') return 0n;
    if (fn === 'name') return 'A name';
    if (fn === 'symbol') return 'SYM';
    if (fn === 'decimals') return 18;
    if (fn === 'assets') return [WHYPE];
    if (fn === 'claimMask') return 0n;
    if (fn === 'totalSupply') return E;
    if (fn === 'balanceOf') return E / 4n;
    if (fn === 'getSlot0') return [1n << 96n, 0, 0, 3000];
    throw new Error(`unexpected call ${address}.${fn}`);
  };

  const guard = () => {
    state.calls++;
    if (state.down) throw new Down('fetch failed https://user:secret@node.example/key');
  };

  const chain = {
    queue: (read: () => Promise<unknown>) => read(),
    logsBackup: null,
    reader: {
      head: async () => (guard(), { number: state.head, timestamp: BigInt(state.time) }),
      code: async () => (guard(), state.code),
      read: async (a: { address: string; functionName: string; args?: readonly unknown[] }) => {
        guard();
        return answer(a.address, a.functionName, a.args ?? []);
      },
      storageAt: async (address: string, slot: Hex) => {
        guard();
        return state.storage.get(`${address.toLowerCase()}:${BigInt(slot)}`) ?? word(0n);
      },
    },
    logs: {
      getLogs: async (a: { address: Address | Address[]; fromBlock: bigint; toBlock: bigint; events: { name: string }[] }) => {
        guard();
        state.spans.push({ from: a.fromBlock, to: a.toBlock, address: a.address });
        if (state.maxSpan !== null && a.toBlock - a.fromBlock + 1n > state.maxSpan) throw new Error('block range too wide');
        const wanted = new Set([a.address].flat().map((x) => x.toLowerCase()));
        const names = new Set(a.events.map((e) => e.name));
        return state.logs.filter(
          (l) =>
            names.has(l.eventName) &&
            l.blockNumber >= a.fromBlock &&
            l.blockNumber <= a.toBlock &&
            (state.ignoreFilter || wanted.has(l.address.toLowerCase())),
        );
      },
      getBlock: async (a: { blockNumber: bigint }) => {
        guard();
        return { hash: word(a.blockNumber + state.otherChain), timestamp: 1_000_000n + a.blockNumber };
      },
    },
    resolved: { registry: REGISTRY, stateView: addr(0x5000), addresses: {} },
    calc: {
      inspect: async () => (guard(), { flags: [], supply: E, balances: [] }),
      redeemSide: async (info: { assets: { address: Address; symbol: string }[] }) => {
        guard();
        return {
          amounts: [E],
          totalHype: 2n * E,
          confidence: 'medium',
          reasons: [],
          legs: info.assets.map((a) => ({
            asset: a.address,
            symbol: a.symbol,
            decimals: 18,
            amount: E,
            status: 'priced',
            quote: { amountHype: 2n * E },
          })),
        };
      },
    },
  } as unknown as Chain;

  const config: Config = {
    rpcUrl: 'http://rpc.invalid',
    network: 'elysium',
    launchers: [{ address: LAUNCHER, block: START }],
    rpcFallbackUrl: null,
    requestsPerHour: 20_000,
    parallel: 3,
    cacheSeconds: { prices: 3, history: 15, baskets: 60, index: 30, launches: 30, recorders: 60 },
    dataDir: mkdtempSync(join(tmpdir(), 'krater-test-')),
    eventsDb: null,
    ...over,
  };
  Object.assign(chain, { config });
  const deps: Deps = {
    config: () => config,
    chain: async () => {
      state.connects++;
      return chain;
    },
    cached: makeCache(() => state.now),
  };
  return { state, chain, config, deps, client: chain.logs };
}
