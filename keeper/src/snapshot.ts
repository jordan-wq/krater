import { readFileSync } from "node:fs";
import type { Address } from "viem";
import type { CompositeInfo } from "./value.js";

interface RawSnapshot {
  chainId: number;
  factory: Address;
  researchedBlock: string;
  composites: {
    index: number;
    composite: Address;
    name: string;
    symbol: string;
    claimMask: string;
    assets: { address: Address; symbol: string; decimals: number }[];
  }[];
}

export interface Snapshot {
  chainId: number;
  factory: Address;
  researchedBlock: bigint;
  composites: CompositeInfo[];
}

export function loadSnapshot(path: string): Snapshot {
  const raw = JSON.parse(readFileSync(path, "utf8")) as RawSnapshot;
  return {
    chainId: raw.chainId,
    factory: raw.factory,
    researchedBlock: BigInt(raw.researchedBlock),
    composites: raw.composites.map((c) => ({
      index: c.index,
      address: c.composite,
      name: c.name,
      symbol: c.symbol,
      claimMask: BigInt(c.claimMask),
      assets: c.assets.map((a) => ({ address: a.address, symbol: a.symbol, decimals: a.decimals })),
    })),
  };
}
