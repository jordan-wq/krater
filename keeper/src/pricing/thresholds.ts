// PLACEHOLDERS. None of these is calibrated against data. They are deliberately strict: a wrong "low" costs a missed
// row, a wrong "medium" can cost money. Loosening one needs data and a recorded decision (docs/adr/0004).

/** Virtual in-range depth a pool must show on its HYPE side (or the mid-price equivalent), in HYPE wei. PLACEHOLDER. */
export const MIN_DEPTH_HYPE = 100n * 10n ** 18n;
/**
 * Price impact (bps, pool fee excluded) allowed when the pool actually executes a probe of max(trade, 5% of the depth
 * floor). The same figure bounds the trade against the virtual reserve. PLACEHOLDER.
 */
export const MAX_DEPTH_SHARE_BPS = 500n;
/**
 * Two routes differing by more than this (bps) do not confirm each other. Meant to sit below any plausible arbitrage
 * margin (a composite pool alone charges 30 bps). PLACEHOLDER.
 */
export const MAX_ROUTE_DIVERGENCE_BPS = 25n;
/** Shortfall against the mid price, fees included, from which a quote is `low`. PLACEHOLDER. */
export const MAX_PRICE_IMPACT_BPS = 500;
/** A quote more than this many blocks behind the head is kept but is `low`: not for decisions. PLACEHOLDER. */
export const DECISION_MAX_AGE_BLOCKS = 3n;
/** Where wall-clock staleness is checked: a head older than this (seconds) makes quotes `low`. PLACEHOLDER. */
export const DECISION_MAX_HEAD_AGE_SEC = 10;
/** A quote more than this many blocks behind the head is unpriceable (a snapshot stays usable under this). PLACEHOLDER. */
export const MAX_AGE_BLOCKS = 50n;
