import { decodeAbiParameters, toFunctionSelector } from "viem";
import { scrubUrls } from "../reader.js";

// Revert selectors we recognise in quote failures (names from Montra's ABI JSON; Uniswap v4 PoolManager / quoter).
const KNOWN: Record<string, string> = {};
for (const sig of [
  "PartialFillRejected()",
  "DonationsLocked()",
  "PastOpening()",
  "PoolNotSeeded()",
  "UnknownPool()",
  "PoolNotAtStartTick()",
  "PoolNotInitialized()",
  "NotEnoughLiquidity(bytes32)",
  // EIP-3668. CCIP-Read is disabled: this is a plain revert, and a sign of a hostile contract.
  "OffchainLookup(address,string[],bytes,bytes4,bytes)",
]) {
  KNOWN[toFunctionSelector(sig).slice(2).toLowerCase()] = sig.slice(0, sig.indexOf("("));
}
const UNEXPECTED_REVERT_BYTES = toFunctionSelector("UnexpectedRevertBytes(bytes)").slice(2).toLowerCase();

function hexData(e: unknown): string[] {
  const out: string[] = [];
  let cur: unknown = e;
  for (let i = 0; i < 8 && cur; i++) {
    const o = cur as { data?: unknown; cause?: unknown };
    if (typeof o.data === "string" && o.data.startsWith("0x")) out.push(o.data);
    else if (o.data && typeof (o.data as { data?: unknown }).data === "string") out.push((o.data as { data: string }).data);
    cur = o.cause;
  }
  return out;
}

/** One short line saying why a call failed; recognises Montra and v4 error selectors even when wrapped. Never throws. */
export function reasonOf(e: unknown): string {
  try {
    return scrubUrls(String(describe(e))) || "call failed";
  } catch {
    return "call failed (unreadable error)";
  }
}

function describe(e: unknown): string {
  // 1. raw revert data: unwrap the v4 quoter's UnexpectedRevertBytes(bytes) to the inner error when we can
  for (const d of hexData(e)) {
    const sel = d.slice(2, 10).toLowerCase();
    if (sel === UNEXPECTED_REVERT_BYTES) {
      try {
        const [inner] = decodeAbiParameters([{ type: "bytes" }], `0x${d.slice(10)}`);
        const isel = inner.slice(2, 10).toLowerCase();
        return KNOWN[isel] ? `pool reverted: ${KNOWN[isel]}` : inner.length > 2 ? `pool reverted with 0x${isel}` : "pool reverted with no reason (size beyond the pool's depth?)";
      } catch {
        return "pool reverted (UnexpectedRevertBytes)";
      }
    }
    if (KNOWN[sel]) return KNOWN[sel]!;
  }
  // 2. text search
  let text = "";
  let cur: unknown = e;
  for (let i = 0; i < 8 && cur; i++) {
    const o = cur as { shortMessage?: string; message?: string; details?: string; cause?: unknown };
    text += ` ${o.shortMessage ?? ""} ${o.details ?? ""} ${o.message ?? ""}`;
    cur = o.cause;
  }
  const lower = text.toLowerCase();
  for (const [sel, name] of Object.entries(KNOWN)) if (lower.includes(sel) || text.includes(name)) return name;
  const m = text.match(/signature:\s*(0x[0-9a-fA-F]{8})/);
  if (m) return `reverted with ${m[1]}`;
  const first = String((e as { shortMessage?: string } | null)?.shortMessage ?? (e as Error | null)?.message ?? e).split("\n")[0] ?? "call failed";
  return first.slice(0, 160);
}
