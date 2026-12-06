import { toFunctionSelector } from "viem";

// Revert selectors we recognise in quote failures (names from Montra's ABI JSON; Uniswap v4 PoolManager).
const KNOWN: Record<string, string> = {};
for (const sig of [
  "PartialFillRejected()",
  "DonationsLocked()",
  "PastOpening()",
  "PoolNotSeeded()",
  "UnknownPool()",
  "PoolNotAtStartTick()",
  "PoolNotInitialized()",
]) {
  KNOWN[toFunctionSelector(sig).slice(2).toLowerCase()] = sig.replace("()", "");
}

/** One short line saying why a call failed; recognises Montra and v4 error selectors even when wrapped. */
export function reasonOf(e: unknown): string {
  let text = "";
  let cur: unknown = e;
  for (let i = 0; i < 8 && cur; i++) {
    const o = cur as { shortMessage?: string; message?: string; data?: unknown; details?: string; cause?: unknown };
    text += ` ${o.shortMessage ?? ""} ${o.details ?? ""} ${typeof o.data === "string" ? o.data : ""} ${o.message ?? ""}`;
    cur = o.cause;
  }
  const lower = text.toLowerCase();
  for (const [sel, name] of Object.entries(KNOWN)) if (lower.includes(sel) || text.includes(name)) return name;
  const first = ((e as { shortMessage?: string }).shortMessage ?? (e as Error)?.message ?? String(e)).split("\n")[0] ?? "call failed";
  return first.slice(0, 160);
}
