// Shared by the basket check (preflight.ts) and the website's exit depth panel.
type Quote = (amount: bigint) => Promise<{ hype: bigint; impactBps: number } | null>;

type Sale = { ok: true; amountHype: bigint; priceImpactBps: number | null } | { ok: false; reason: string };

/**
 * Turns a sell quote into the search's question. Only "no route fills" means the sale is too big. A node error, a
 * timeout or an old block must not read as a small pool, so it throws. A quote better than the pool's own price is
 * not believed.
 */
export const probe = (quoteSell: (amount: bigint) => Promise<Sale>): Quote => async (amount) => {
  const q = await quoteSell(amount);
  if (!q.ok) {
    if (q.reason.startsWith("no route fills")) return null;
    throw new Error(q.reason);
  }
  return q.priceImpactBps === null || q.priceImpactBps < 0 ? null : { hype: q.amountHype, impactBps: q.priceImpactBps };
};

/**
 * HYPE from the largest sale that brings less than `maxBps` below the pool's current price, fees included. This is
 * what the seller loses, not how far the pool price moves (which is more). Doubles, then narrows.
 */
export async function largestSale(quote: Quote, start: bigint, maxBps: number, doublings = 24): Promise<bigint | null> {
  const first = await quote(start);
  if (!first) return null;
  if (first.impactBps >= maxBps) return 0n;
  let low = start, best = first.hype, high = start * 2n;
  const fits = async (n: bigint) => {
    const q = await quote(n);
    if (!q || q.impactBps >= maxBps) return false;
    best = q.hype;
    return true;
  };
  for (let i = 0; i < doublings && (await fits(high)); i++) [low, high] = [high, high * 2n];
  for (let i = 0; i < 6; i++) {
    const mid = (low + high) / 2n;
    if (await fits(mid)) low = mid;
    else high = mid;
  }
  return best;
}
