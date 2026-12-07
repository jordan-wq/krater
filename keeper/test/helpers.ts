import type { Abi, Address, Hex } from "viem";
import type { CallOpts, Reader } from "../src/reader.js";

type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] } & CallOpts;
export type Handler = (c: Call) => unknown | Promise<unknown>;

/** A scriptable in-memory Reader. Handlers are keyed "address:functionName" (address lowercased); throw to revert. */
export function fakeReader(o: {
  chainId?: number;
  block?: bigint;
  /** Head block timestamp (seconds). Default: now. */
  timestamp?: bigint;
  code?: Record<string, Hex | undefined>;
  handlers?: Record<string, Handler>;
  callSucceeds?: (a: { to: Address; data: Hex; account?: Address }) => boolean;
} = {}): Reader & { calls: string[] } {
  const calls: string[] = [];
  const run = async (c: Call) => {
    const k = `${c.address.toLowerCase()}:${c.functionName}`;
    calls.push(k);
    const h = o.handlers?.[k];
    if (!h) throw new Error(`fakeReader: no handler for ${k}`);
    return h(c);
  };
  return {
    calls,
    chainId: async () => o.chainId ?? 99901,
    blockNumber: async () => o.block ?? 1000n,
    head: async () => ({ number: o.block ?? 1000n, timestamp: o.timestamp ?? BigInt(Math.floor(Date.now() / 1000)) }),
    code: async (a) => (o.code && a.toLowerCase() in o.code ? o.code[a.toLowerCase()] : "0x60"),
    storageAt: async () => `0x${"0".repeat(64)}` as Hex,
    read: run,
    simulate: run,
    callSucceeds: async (a) => (o.callSucceeds ? o.callSucceeds(a) : true),
    rawCall: async () => {
      throw new Error("fakeReader: rawCall not scripted");
    },
    estimateGas: async () => {
      throw new Error("fakeReader: estimateGas not scripted");
    },
    gasPrice: async () => 1n,
  };
}

/** What a reverting contract call looks like to the classifier (anything else counts as a transport error). */
export function revert(message = "execution reverted"): never {
  const e = new Error(message);
  e.name = "ContractFunctionRevertedError";
  throw e;
}

/** What a rate-limited or broken RPC looks like. */
export function rateLimited(): never {
  const e = new Error("HTTP request failed. Status: 429") as Error & { status: number };
  e.name = "HttpRequestError";
  e.status = 429;
  throw e;
}

export const A = (n: number): Address => `0x${n.toString(16).padStart(40, "0")}` as Address;
