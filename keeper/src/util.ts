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
  return `${wei < 0n ? "-" : ""}${i}${dp ? "." + frac : ""}`;
}

export const fmtBps = (b: number | null | undefined) => (b === null || b === undefined ? "n/a" : `${b >= 0 ? "+" : ""}${b}`);
