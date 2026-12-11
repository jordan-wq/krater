import type { Address } from "viem";

export interface TokenReading {
  address: Address; symbol: string; decimals: number;
  status: "ok" | "unknown"; why: string | null;
  /** HYPE wei as a decimal string. null with status "ok" means no limit (wrapped HYPE). */
  depthWei: string | null;
  midWei: string | null;          // HYPE wei per whole token
  firstPool: string | null;       // poolId of the HYPE-side pool
  frozen: "no" | "yes" | "not-checked";
  paysRewards: boolean;
  gapBps: number | null;
}

export interface DayReading {
  date: string; block: string; time: number;   // date is YYYY-MM-DD (UTC)
  tokens: TokenReading[];
  shared: { poolId: string; depthWei: string | null }[];
}
