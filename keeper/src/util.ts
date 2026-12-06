import { formatUnits } from "viem";

/** Run `fn` over `items` with at most `limit` in flight; results keep input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i] as T, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Wei -> decimal string with at most `dp` decimals (truncated, never rounded up). */
export function fmtHype(wei: bigint | null | undefined, dp = 6): string {
  if (wei === null || wei === undefined) return "n/a";
  const s = formatUnits(wei < 0n ? -wei : wei, 18);
  const [i, f = ""] = s.split(".");
  const frac = f.slice(0, dp).padEnd(dp, "0");
  const body = `${i}${dp ? "." + frac : ""}`;
  // never print "-0.000000" for a tiny negative that truncates to zero
  return wei < 0n && /[1-9]/.test(body) ? `-${body}` : body;
}

export const fmtBps = (b: number | null | undefined) => (b === null || b === undefined ? "n/a" : `${b > 0 ? "+" : ""}${b === 0 ? 0 : b}`);

/** Host and port only: RPC URLs often carry an API key in the path, query or user info. */
export function rpcHost(url: string): string {
  try {
    return new URL(url).host || "[unparseable url]";
  } catch {
    return "[unparseable url]";
  }
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** True only for an http(s) URL whose parsed host is the loopback interface. */
export function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === "http:" || u.protocol === "https:") && LOOPBACK.has(u.hostname.replace(/\.$/, ""));
  } catch {
    return false;
  }
}

/**
 * Identity of an RPC endpoint for "is the cross-check really someone else": the parsed host name, so another path, key,
 * scheme or port does not count. On loopback the port tells nodes apart. Null if unparseable.
 */
export function endpointKey(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/\.$/, "");
    if (!host) return null;
    return LOOPBACK.has(host) ? `loopback:${u.port || (u.protocol === "https:" ? "443" : "80")}` : host;
  } catch {
    return null;
  }
}
