// Krater pricing interface. Kept free of any import outside this directory except `viem` types,
// so Phase 1b (Krater Feed) can extract the folder as it stands.
import type { Address } from "viem";

export type Confidence = "high" | "medium" | "low" | "none";

export interface QuoteOpts {
  /** Pin every call of the quote to one block, so several quotes are consistent with each other. */
  blockNumber?: bigint;
}

export interface QuoteOk {
  ok: true;
  /** sell: `amountAsset` in, HYPE out. buy: HYPE in to receive at least `amountAsset`. */
  side: "sell" | "buy";
  asset: Address;
  amountAsset: bigint;
  /** HYPE (wei) out for a sell; HYPE (wei) needed for a buy. Always an executable quote, never a mid price. */
  amountHype: bigint;
  /**
   * Shortfall against the pools' mid prices at the same block, in bps, fees included
   * (so a 0.30% pool reports at least about 30). Null where no mid price was available.
   */
  priceImpactBps: number | null;
  /** Block the quote was taken at. */
  block: bigint;
  /** Stale quotes are returned as failures, so this is false on every successful quote from the on-chain source. */
  stale: boolean;
  confidence: Confidence;
  /** The pools used, ordered from HYPE towards the asset (for route builders and simulation). */
  hops: { key: { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address }; kind: "hookless" | "montra-hook" }[];
  /** Human-readable route, e.g. "HYPE>KNTQ(v4 0.30%/60)>MONTRA(montra hook)". */
  route: string;
  notes: string[];
}

export interface QuoteFail {
  ok: false;
  side: "sell" | "buy";
  asset: Address;
  amountAsset: bigint;
  confidence: "none";
  /** Why there is no quote. Never empty. */
  reason: string;
}

export type QuoteResult = QuoteOk | QuoteFail;

export interface AssetPricing {
  asset: Address;
  /** False when no route was found or the asset is deliberately unpriced. Then every quote fails with `reason`. */
  priceable: boolean;
  confidence: Confidence;
  /** Routes found, best-first is not implied. */
  routes: string[];
  /** Why not priceable, or caveats. */
  reasons: string[];
  /** Pools that exist for the asset but were passed over (for example zero in-range liquidity). */
  skippedPools: string[];
}

export interface PriceSource {
  /** Quote selling an exact `amountAsset` for HYPE. */
  quoteSell(asset: Address, amountAsset: bigint, opts?: QuoteOpts): Promise<QuoteResult>;
  /** Quote the HYPE needed to buy (at least) an exact `amountAsset`. */
  quoteBuy(asset: Address, amountAsset: bigint, opts?: QuoteOpts): Promise<QuoteResult>;
  /** What is known about pricing an asset at all. */
  assetPricing(asset: Address): Promise<AssetPricing>;
}
