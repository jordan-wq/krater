import { readFileSync } from "node:fs";
import { isAddress, type Address } from "viem";
import { factoryAbi } from "./abis.js";
import { CHAIN_ID } from "./pinned.js";
import { eqAddr } from "./pricing/poolmath.js";
import { isTransportError, type Reader } from "./reader.js";
import type { CompositeInfo } from "./value.js";

// The snapshot file is a convenience list of composites. It is NOT trusted: shape and chain id are validated here,
// factory and membership are checked on chain by verifySnapshot, assets/claimMask/decimals again in value.inspect.

export class SnapshotError extends Error {
  constructor(message: string) {
    super(`bad snapshot: ${message}`);
    this.name = "SnapshotError";
  }
}

export interface Snapshot {
  chainId: number;
  factory: Address;
  researchedBlock: bigint;
  composites: CompositeInfo[];
}

type Obj = Record<string, unknown>;

export function loadSnapshot(path: string): Snapshot {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new SnapshotError(`cannot read ${path} (${(e as NodeJS.ErrnoException).code ?? "error"})`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError(`${path} is not JSON`);
  }
  return parseSnapshot(raw);
}

export function parseSnapshot(raw: unknown): Snapshot {
  const obj = (v: unknown, what: string): Obj => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw new SnapshotError(`${what} is not an object`);
    return v as Obj;
  };
  const list = (v: unknown, what: string): unknown[] => {
    if (!Array.isArray(v) || v.length === 0) throw new SnapshotError(`${what} is not a non-empty array`);
    return v;
  };
  const addr = (v: unknown, what: string): Address => {
    if (typeof v !== "string" || !isAddress(v, { strict: false })) throw new SnapshotError(`${what} is not an address`);
    return v as Address;
  };
  const uint = (v: unknown, what: string): bigint => {
    if (typeof v !== "string" || !/^\d+$/.test(v)) throw new SnapshotError(`${what} is not an unsigned integer string`);
    return BigInt(v);
  };
  const text = (v: unknown, what: string): string => {
    if (typeof v !== "string") throw new SnapshotError(`${what} is not a string`);
    return v.replace(/[^\x20-\x7e]/g, "?").slice(0, 64); // names reach the terminal: printable ASCII only
  };

  const top = obj(raw, "top level");
  if (top.chainId !== CHAIN_ID) throw new SnapshotError(`chainId is ${String(top.chainId)}, expected ${CHAIN_ID}`);
  const seen = new Set<string>();
  const composites = list(top.composites, "composites").map((v, n): CompositeInfo => {
    const c = obj(v, `composites[${n}]`);
    const address = addr(c.composite, `composites[${n}].composite`);
    if (seen.has(address.toLowerCase())) throw new SnapshotError(`composite ${address} listed twice`);
    seen.add(address.toLowerCase());
    if (!Number.isInteger(c.index)) throw new SnapshotError(`composites[${n}].index is not an integer`);
    return {
      index: c.index as number,
      address,
      name: text(c.name, `composites[${n}].name`),
      symbol: text(c.symbol, `composites[${n}].symbol`),
      claimMask: uint(c.claimMask, `composites[${n}].claimMask`),
      assets: list(c.assets, `composites[${n}].assets`).map((x, i) => {
        const a = obj(x, `composites[${n}].assets[${i}]`);
        const d = a.decimals;
        if (typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > 36) throw new SnapshotError(`composites[${n}].assets[${i}].decimals is not an integer in 0..36`);
        return { address: addr(a.address, `composites[${n}].assets[${i}].address`), symbol: text(a.symbol, `composites[${n}].assets[${i}].symbol`), decimals: d };
      }),
    };
  });
  return { chainId: CHAIN_ID, factory: addr(top.factory, "factory"), researchedBlock: uint(top.researchedBlock, "researchedBlock"), composites };
}

/**
 * On-chain check of a loaded snapshot: its factory must be the registry's, and every entry must be a composite of that
 * factory. Entries that are not are returned in `rejected` and must not be valued. Transport errors throw.
 */
export async function verifySnapshot(
  r: Reader,
  snap: Snapshot,
  factory: Address,
  blockNumber?: bigint,
): Promise<{ composites: CompositeInfo[]; rejected: { info: CompositeInfo; reason: string }[] }> {
  if (!eqAddr(snap.factory, factory)) throw new SnapshotError(`factory ${snap.factory} is not the registry's compositeFactory ${factory}`);
  const composites: CompositeInfo[] = [];
  const rejected: { info: CompositeInfo; reason: string }[] = [];
  for (const info of snap.composites) {
    try {
      const ok = await r.read({ address: factory, abi: factoryAbi, functionName: "isComposite", args: [info.address], ...(blockNumber === undefined ? {} : { blockNumber }) });
      if (ok === true) composites.push(info);
      else rejected.push({ info, reason: "factory.isComposite is false" });
    } catch (e) {
      if (isTransportError(e)) throw e;
      rejected.push({ info, reason: "factory.isComposite reverted" });
    }
  }
  return { composites, rejected };
}
