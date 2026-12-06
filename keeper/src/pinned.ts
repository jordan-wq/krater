import type { Address } from "viem";

// Addresses that are NOT in Montra's registry. Per CLAUDE.md they may come only from
// Kinetiq's contract-addresses page or Uniswap's deployment registry (copied via docs/ELYSIUM_BRIEF.md,
// researched 2026-12-06). Each is cross-checked on chain at startup (see registry.ts); a mismatch refuses to run.
export const CHAIN_ID = 99901;
export const REGISTRY: Address = "0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7"; // Montra docs, the one pinned address
export const PINNED = {
  // Kinetiq contract-addresses page: WHYPE. Cross-check: CompositeFactory.wrapped().
  whype: "0xbA876237B0F021A6c6D852d6c26E107997cC5E81" as Address,
  // Kinetiq page and Uniswap v4 deployments (Elysium 99901): PoolManager. Cross-check: registry poolManager.
  poolManager: "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1" as Address,
  // Kinetiq page: v4 StateView (not in Montra's registry). Cross-check: StateView.poolManager() == registry poolManager.
  stateView: "0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE" as Address,
} as const;

// Registry keys the keeper requires. Others exist but are unused here.
export const REQUIRED_KEYS = [
  "poolManager",
  "quoter",
  "lens",
  "router",
  "quoteRegistry",
  "compositeFactory",
] as const;
export type RegistryKey = (typeof REQUIRED_KEYS)[number];
