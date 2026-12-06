// Guard settings, from the environment. Every cap defaults to zero and the allowlist to empty: out of the box the
// route builder acts on nothing.
import { isAddress, parseEther, parseGwei } from "viem";

export interface ArbConfig {
  /** Lowercased composite addresses. */
  allowlist: ReadonlySet<string>;
  perTradeCap: bigint;
  dailyCap: bigint;
  /** Already used today. Nothing is sent, so this is an input, not a ledger. */
  spentToday: bigint;
  maxGasPrice: bigint;
  slippageBps: bigint;
  /** Margin over gas, as a share of the HYPE spent. */
  minProfitBps: bigint;
  /** Margin over gas, absolute floor. */
  minProfit: bigint;
  /** Cushion on the gas cost itself. */
  gasMarginBps: bigint;
  l1GasExtra: bigint;
  deadlineSec: bigint;
  /** Explicit skipMask per composite (lowercased). Absent: any frozen leg aborts. */
  skipMasks: ReadonlyMap<string, bigint>;
}

export function parseArbConfig(env: NodeJS.ProcessEnv): ArbConfig {
  const raw = (k: string, dflt: string) => env[k]?.trim() || dflt;
  const decimal = (k: string, dflt: string, parse: (v: string) => bigint) => {
    const v = raw(k, dflt);
    if (!/^\d+(\.\d{1,9})?$/.test(v)) throw new Error(`${k} must be a non-negative decimal, got "${v}"`);
    return parse(v);
  };
  const int = (k: string, dflt: string, min: bigint, max: bigint) => {
    const v = raw(k, dflt);
    if (!/^\d+$/.test(v) || BigInt(v) < min || BigInt(v) > max) throw new Error(`${k} must be an integer from ${min} to ${max}, got "${v}"`);
    return BigInt(v);
  };
  const list = (k: string) => raw(k, "").split(",").map((s) => s.trim()).filter(Boolean);
  const address = (k: string, a: string) => {
    if (!isAddress(a, { strict: false })) throw new Error(`${k}: "${a}" is not an address`);
    return a.toLowerCase();
  };
  const skipMasks = new Map<string, bigint>();
  for (const entry of list("KEEPER_SKIP_MASKS")) {
    const [a = "", m = ""] = entry.split(":");
    if (!/^\d+$/.test(m)) throw new Error(`KEEPER_SKIP_MASKS: "${entry}" is not address:mask`);
    skipMasks.set(address("KEEPER_SKIP_MASKS", a), BigInt(m));
  }
  return {
    allowlist: new Set(list("KEEPER_ALLOWLIST").map((a) => address("KEEPER_ALLOWLIST", a))),
    perTradeCap: decimal("KEEPER_PER_TRADE_CAP_HYPE", "0", parseEther),
    dailyCap: decimal("KEEPER_DAILY_CAP_HYPE", "0", parseEther),
    spentToday: decimal("KEEPER_SPENT_TODAY_HYPE", "0", parseEther),
    maxGasPrice: decimal("KEEPER_MAX_GAS_PRICE_GWEI", "0", parseGwei),
    slippageBps: int("KEEPER_SLIPPAGE_BPS", "50", 0n, 1000n),
    minProfitBps: int("KEEPER_MIN_PROFIT_BPS", "20", 0n, 10_000n),
    minProfit: decimal("KEEPER_MIN_PROFIT_HYPE", "0.001", parseEther),
    gasMarginBps: int("KEEPER_GAS_MARGIN_BPS", "5000", 0n, 100_000n),
    l1GasExtra: int("KEEPER_L1_GAS_EXTRA", "0", 0n, 100_000_000n),
    deadlineSec: int("KEEPER_DEADLINE_SEC", "15", 1n, 120n),
    skipMasks,
  };
}

/** The most one trade may spend right now: min(per-trade cap, what is left of the daily cap). */
export function effectiveCap(c: Pick<ArbConfig, "perTradeCap" | "dailyCap" | "spentToday">): bigint {
  const left = c.dailyCap > c.spentToday ? c.dailyCap - c.spentToday : 0n;
  return left < c.perTradeCap ? left : c.perTradeCap;
}

/** The `minProfit` sent to the contract: gas with a cushion, plus the margin. Never 0 (the contract rejects 0). */
export function minProfitFor(c: Pick<ArbConfig, "minProfit" | "minProfitBps" | "gasMarginBps">, gasCost: bigint, spend: bigint): bigint {
  const pct = (spend * c.minProfitBps) / 10_000n;
  const margin = pct > c.minProfit ? pct : c.minProfit;
  const v = gasCost + (gasCost * c.gasMarginBps) / 10_000n + margin;
  return v > 0n ? v : 1n;
}
