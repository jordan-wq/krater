import { createPublicClient, http, type Abi, type Address, type Hex, type PublicClient, type Transport } from "viem";
import { elysiumMainnet } from "./chains.js";

// A deliberately small, read-only view of a chain client. It exists so that unit tests can mock the chain
// and so that no module in this package can reach a wallet or a send method.

/** The only JSON-RPC methods the transport lets through. Everything else is refused before it leaves the process. */
export const READ_METHODS: ReadonlySet<string> = new Set([
  "eth_chainId",
  "eth_blockNumber",
  "eth_getCode",
  "eth_call",
  "eth_getBlockByNumber",
  "eth_getStorageAt",
  // Read-only: the holder list is made from Transfer events.
  "eth_getLogs",
  // Read-only: both are needed to cost a simulated route. Neither can change state.
  "eth_estimateGas",
  "eth_gasPrice",
]);

export function readOnlyTransport(url: string, opts: Parameters<typeof http>[1] = {}): Transport {
  const inner = http(url, opts);
  return ((args: Parameters<typeof inner>[0]) => {
    const t = inner(args);
    const request = async (r: { method: string; params?: unknown }) => {
      if (!READ_METHODS.has(r.method)) throw new Error(`RPC method ${r.method} is not on the read-only allowlist`);
      return t.request(r as never);
    };
    return { ...t, request: request as never };
  }) as Transport;
}

/**
 * The only way this package builds a chain client. CCIP-Read is OFF: with it on, any contract we merely call (a hostile
 * token in the frozen probe, say) can revert `OffchainLookup` and make viem POST to a URL of its choosing and then
 * report the callback's answer as the call's result. With it off, OffchainLookup is an ordinary revert.
 */
export function readOnlyClient(url: string, opts: Parameters<typeof http>[1] = {}) {
  return createPublicClient({ chain: elysiumMainnet(url), transport: readOnlyTransport(url, opts), ccipRead: false });
}

// ---- errors: "the chain said no" (revert) versus "we do not know" (transport) ----

/** We do not know what the chain would have answered. Never treat this as a revert. */
export class TransportError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "TransportError";
  }
}
/** The request budget of the current window is used up. */
export class BudgetExceededError extends TransportError {
  constructor(max: number) {
    super(`request budget of ${max} RPC calls used up`);
    this.name = "BudgetExceededError";
  }
}
/** The caller gave up (time budget). */
export class AbortedError extends TransportError {
  constructor() {
    super("aborted: time budget used up");
    this.name = "AbortedError";
  }
}
/** Our own "this route cannot fill" verdict, derived from chain answers (behaves like a revert). */
export class Unfillable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Unfillable";
  }
}

interface ErrLike {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  data?: unknown;
  message?: unknown;
  shortMessage?: unknown;
  details?: unknown;
  cause?: unknown;
}

const TRANSPORT_NAMES = new Set(["HttpRequestError", "TimeoutError", "WebSocketRequestError", "SocketClosedError", "LimitExceededRpcError", "TransportError", "BudgetExceededError", "AbortedError", "AbortError"]);
const TRANSPORT_TEXT = /\b429\b|rate.?limit|too many requests|timed? ?out|ECONNRESET|ECONNREFUSED|ETIMEDOUT|fetch failed|socket hang up|bad gateway|service unavailable/i;
const REVERT_NAMES = new Set(["ContractFunctionRevertedError", "ContractFunctionZeroDataError", "ExecutionRevertedError", "RawContractError", "Unfillable"]);
const REVERT_TEXT = /execution reverted|\brevert(ed)?\b|out of gas|invalid opcode|stack (under|over)flow|NotActivated|EvmError|InvalidFEOpcode|call too deep|returned no data/i;

function chain(e: unknown): ErrLike[] {
  const out: ErrLike[] = [];
  let cur: unknown = e;
  for (let i = 0; i < 8 && cur && typeof cur === "object"; i++) {
    out.push(cur as ErrLike);
    cur = (cur as ErrLike).cause;
  }
  return out;
}
const textOf = (o: ErrLike) => [o.shortMessage, o.details].filter((x) => typeof x === "string").join(" ");

/** ABI-shaped revert data (selector plus whole words), however the library nested it. */
const REVERT_DATA = /^0x[0-9a-fA-F]{8}(?:[0-9a-fA-F]{64})*$/;
function hasRevertData(o: ErrLike & { raw?: unknown }): boolean {
  const d = o.data;
  return [d, o.raw, (d as { data?: unknown } | null | undefined)?.data].some((x) => typeof x === "string" && REVERT_DATA.test(x));
}

/**
 * "revert" only on positive evidence that the EVM answered. Anything else, including errors we do not recognise,
 * is "transport" (fail closed). Order: (1) structured transport signals (error class, HTTP 429, rate-limit code), so a
 * 429 is never read as a revert; (2) structured revert evidence (JSON-RPC code 3 or revert data), which beats any
 * words, because a contract chooses its own revert string and could write "429" or "timeout" in it; (3) text.
 */
export function classifyError(e: unknown): "revert" | "transport" {
  const list = chain(e);
  for (const o of list) {
    if (typeof o.name === "string" && TRANSPORT_NAMES.has(o.name)) return "transport";
    if (o.code === 429 || o.code === -32005 || o.status === 429) return "transport";
  }
  if (list.some((o) => o.code === 3 || hasRevertData(o))) return "revert";
  for (const o of list) {
    if (TRANSPORT_TEXT.test(textOf(o))) return "transport";
  }
  for (const o of list) {
    if (typeof o.name === "string" && REVERT_NAMES.has(o.name)) return "revert";
    const msg = textOf(o) || (typeof o.message === "string" ? (o.message.split("\n")[0] ?? "") : "");
    if (REVERT_TEXT.test(msg)) return "revert";
  }
  return "transport";
}
export const isTransportError = (e: unknown): boolean => classifyError(e) === "transport";

/** Replace any URL in a message with scheme://host. API keys usually live in the path or query. */
export function scrubUrls(s: string): string {
  return s.replace(/\b(?:https?|wss?):\/\/[^\s"'<>)\]]+/gi, (m) => {
    try {
      const u = new URL(m);
      return `${u.protocol}//${u.host}`;
    } catch {
      return "[url]";
    }
  });
}

// ---- request budget per window, backoff, abort ----

export interface GuardOptions {
  /** RPC attempts this reader may make in one window (retries count). */
  maxRequests?: number;
  /** Length of the budget window. The budget refills when a window ends, so a long-running keeper is not stopped for good. */
  windowMs?: number;
  /** Wall clock in milliseconds (tests). */
  now?: () => number;
  /** Retries after a transport error. Reverts are never retried. */
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface StateOverrideEntry {
  address: Address;
  balance?: bigint;
  code?: Hex;
  stateDiff?: { slot: Hex; value: Hex }[];
}

/** `ok: false` is a revert (the chain said no); `data` is its revert data, possibly "0x". */
export type RawResult = { ok: true; data: Hex } | { ok: false; data: Hex; message: string };

export interface CallOpts {
  blockNumber?: bigint;
  /** eth_call `from`. Simulation only: nothing is signed or sent. */
  account?: Address;
  value?: bigint;
  /** eth_call / eth_estimateGas state override. It changes only what that one simulation sees. */
  stateOverride?: StateOverrideEntry[];
  /** Stops the call (and its retries) when aborted. An HTTP request already in flight runs to its own timeout. */
  signal?: AbortSignal;
}

export interface Head {
  number: bigint;
  /** Seconds since the epoch, from the block header. */
  timestamp: bigint;
}

type ContractCall = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] } & CallOpts;

export interface Reader {
  chainId(): Promise<number>;
  blockNumber(): Promise<bigint>;
  head(): Promise<Head>;
  code(address: Address, opts?: { blockNumber?: bigint; signal?: AbortSignal }): Promise<Hex | undefined>;
  /** Raw storage word (eth_getStorageAt), used to pin proxy slots. */
  storageAt(address: Address, slot: Hex, opts?: { blockNumber?: bigint; signal?: AbortSignal }): Promise<Hex>;
  /** Plain view call, decoded. */
  read(args: ContractCall): Promise<unknown>;
  /** eth_call of a non-view function (quoters, simulations), decoded result. */
  simulate(args: ContractCall): Promise<unknown>;
  /** Raw eth_call: true if it did not revert, false if it reverted. THROWS on transport errors. */
  callSucceeds(args: { to: Address; data: Hex } & CallOpts): Promise<boolean>;
  /** Raw eth_call with return or revert data. Without `to` it runs creation code and returns the runtime code. */
  rawCall(args: { to?: Address; data: Hex } & CallOpts): Promise<RawResult>;
  /** eth_estimateGas. Rejects if the call would revert. */
  estimateGas(args: { to: Address; data: Hex } & CallOpts): Promise<bigint>;
  gasPrice(): Promise<bigint>;
}

/** Revert data from anywhere in an error's cause chain ("0x" when none). */
export function revertDataOf(e: unknown): Hex {
  for (const o of chain(e) as (ErrLike & { raw?: unknown })[]) {
    const d = o.data;
    for (const x of [d, o.raw, (d as { data?: unknown } | null | undefined)?.data]) {
      if (typeof x === "string" && REVERT_DATA.test(x)) return x as Hex;
    }
  }
  return "0x";
}

function abortable<T>(p: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return p;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new AbortedError());
    if (signal.aborted) {
      p.catch(() => undefined);
      return onAbort();
    }
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

export function makeGuard(o: GuardOptions = {}) {
  const max = o.maxRequests ?? 100_000;
  const retries = o.retries ?? 3;
  const base = o.baseDelayMs ?? 250;
  const cap = o.maxDelayMs ?? 4_000;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const windowMs = o.windowMs ?? 3_600_000;
  const now = o.now ?? Date.now;
  let used = 0;
  let windowStart = now();
  return {
    used: () => used,
    async run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
      for (let attempt = 0; ; attempt++) {
        if (signal?.aborted) throw new AbortedError();
        if (now() - windowStart >= windowMs) {
          windowStart = now();
          used = 0;
        }
        if (used >= max) throw new BudgetExceededError(max);
        used++;
        try {
          return await abortable(fn(), signal);
        } catch (e) {
          if (classifyError(e) === "revert" || e instanceof AbortedError) throw e;
          if (attempt >= retries) {
            const first = String((e as { shortMessage?: string }).shortMessage ?? (e as Error)?.message ?? e).split("\n")[0] ?? "";
            throw new TransportError(`RPC transport error: ${scrubUrls(first).slice(0, 160)}`, { cause: e });
          }
          await abortable(sleep(Math.min(cap, base * 2 ** attempt)), signal);
        }
      }
    },
  };
}

export function makeReader(client: PublicClient, guard: GuardOptions = {}): Reader {
  const g = makeGuard(guard);
  const base = (o: CallOpts) => ({
    ...(o.blockNumber !== undefined ? { blockNumber: o.blockNumber } : {}),
    ...(o.account ? { account: o.account } : {}),
  });
  return {
    chainId: () => g.run(() => client.getChainId()),
    blockNumber: () => g.run(() => client.getBlockNumber({ cacheTime: 0 })),
    head: () =>
      g.run(async () => {
        const b = await client.getBlock({ blockTag: "latest" });
        return { number: b.number as bigint, timestamp: b.timestamp };
      }),
    code: (address, o = {}) =>
      g.run(() => client.getCode({ address, ...(o.blockNumber !== undefined ? { blockNumber: o.blockNumber } : {}) }), o.signal),
    storageAt: (address, slot, o = {}) =>
      g.run(async () => {
        const v = await client.getStorageAt({ address, slot, ...(o.blockNumber !== undefined ? { blockNumber: o.blockNumber } : {}) });
        // No answer is not the same as an empty slot.
        if (v === undefined) throw new TransportError("eth_getStorageAt returned nothing");
        return v;
      }, o.signal),
    read: (a) =>
      g.run(
        () => client.readContract({ address: a.address, abi: a.abi, functionName: a.functionName, args: a.args as never, ...base(a) } as never),
        a.signal,
      ),
    simulate: (a) =>
      g.run(async () => {
        const r = await client.simulateContract({
          address: a.address,
          abi: a.abi,
          functionName: a.functionName,
          args: a.args as never,
          ...base(a),
          ...(a.value !== undefined ? { value: a.value } : {}),
          ...(a.stateOverride ? { stateOverride: a.stateOverride } : {}),
        } as never);
        return (r as { result: unknown }).result;
      }, a.signal),
    async callSucceeds(a) {
      try {
        await g.run(() => client.call({ to: a.to, data: a.data, ...base(a) } as never), a.signal);
        return true;
      } catch (e) {
        if (classifyError(e) === "revert") return false;
        throw e;
      }
    },
    async rawCall(a) {
      try {
        const res = await g.run(
          () =>
            client.call({
              ...(a.to ? { to: a.to } : {}),
              data: a.data,
              ...base(a),
              ...(a.value !== undefined ? { value: a.value } : {}),
              ...(a.stateOverride ? { stateOverride: a.stateOverride } : {}),
            } as never),
          a.signal,
        );
        return { ok: true, data: (res as { data?: Hex }).data ?? "0x" };
      } catch (e) {
        if (classifyError(e) !== "revert") throw e;
        const message = String((e as { shortMessage?: string }).shortMessage ?? (e as Error).message).split("\n")[0] ?? "";
        return { ok: false, data: revertDataOf(e), message: scrubUrls(message).slice(0, 200) };
      }
    },
    estimateGas: (a) =>
      g.run(
        () =>
          client.estimateGas({
            to: a.to,
            data: a.data,
            ...base(a),
            ...(a.value !== undefined ? { value: a.value } : {}),
            ...(a.stateOverride ? { stateOverride: a.stateOverride } : {}),
          } as never),
        a.signal,
      ),
    gasPrice: () => g.run(() => client.getGasPrice()),
  };
}

/** A view of `r` that refuses to start, or stops waiting for, any call once `signal` aborts. */
export function scoped(r: Reader, signal: AbortSignal): Reader {
  const run = <T>(fn: () => Promise<T>): Promise<T> => (signal.aborted ? Promise.reject(new AbortedError()) : abortable(fn(), signal));
  return {
    chainId: () => run(() => r.chainId()),
    blockNumber: () => run(() => r.blockNumber()),
    head: () => run(() => r.head()),
    code: (a, o) => run(() => r.code(a, { ...o, signal })),
    storageAt: (a, slot, o) => run(() => r.storageAt(a, slot, { ...o, signal })),
    read: (a) => run(() => r.read({ ...a, signal })),
    simulate: (a) => run(() => r.simulate({ ...a, signal })),
    callSucceeds: (a) => run(() => r.callSucceeds({ ...a, signal })),
    rawCall: (a) => run(() => r.rawCall({ ...a, signal })),
    estimateGas: (a) => run(() => r.estimateGas({ ...a, signal })),
    gasPrice: () => run(() => r.gasPrice()),
  };
}
