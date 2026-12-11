/** Pure maths over saved depth readings. Depths and capacity are HYPE wei, weights are basis points. */
import type { Address } from "viem";
import type { DayReading, TokenReading } from "./measure.js";

// Placeholder settings, not calibrated (docs/superpowers/specs/2026-12-11-depth-tool-design.md).
const WINDOW_DAYS = 14;
const MIN_READINGS = 7;
// 4000 bps in one token also means at least 3 tokens: two reach only 8000.
const MAX_BPS = 4000n;
const MIN_DEPTH_WEI = 25n * 10n ** 18n;
// A tinier part would force a very large share to reach MIN_UNITS.
const MIN_BPS = 100n;
// Montra's limits for one recipe (docs/MONTRA_BRIEF.md, "Composites").
const MAX_TOKENS = 16;
const MIN_UNITS = 1_000_000n;

const BPS = 10_000n;
const STEP_WEI = 10n ** 17n; // capacity is searched to 0.1 HYPE

export interface Candidate { address: Address; symbol: string; decimals: number; depthWei: bigint | null;
  latestWei: bigint | null; midWei: bigint; pool: string | null; paysRewards: boolean }
type Part = { token: Candidate; weightBps: number };
type Mix = { parts: Part[]; capacityWei: bigint; limitedBy: string };

const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const lowest = (values: bigint[]): bigint | null => (values.length ? values.reduce(min) : null);
const wei = (s: string | null): bigint | null => (s === null ? null : BigInt(s));
const byAddress = (a: Candidate, b: Candidate): number => (BigInt(a.address) < BigInt(b.address) ? -1 : 1);

export function candidates(days: DayReading[], today: string): { in: Candidate[]; shared: Map<string, bigint>; out: { symbol: string; why: string }[] } {
  const first = new Date(Date.parse(today) - (WINDOW_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  // One reading per date, oldest first.
  const window = [...new Map(days.filter((d) => d.date >= first && d.date <= today).map((d) => [d.date, d])).values()]
    .sort((a, b) => a.date.localeCompare(b.date));

  const seen = new Map<string, TokenReading[]>();
  for (const t of window.flatMap((d) => d.tokens)) {
    const key = t.address.toLowerCase();
    seen.set(key, [...(seen.get(key) ?? []), t]);
  }
  const newest = new Map(window.at(-1)?.tokens.map((t) => [t.address.toLowerCase(), t]));

  const kept: Candidate[] = [];
  const out: { symbol: string; why: string }[] = [];
  for (const [key, readings] of seen) {
    const symbol = readings.at(-1)!.symbol;
    const drop = (why: string) => out.push({ symbol, why });
    const latest = newest.get(key);
    if (!latest) { drop("not in the newest reading"); continue; }
    if (latest.status !== "ok") { drop(`newest reading is unknown: ${latest.why ?? "no reason given"}`); continue; }
    if (latest.frozen === "yes") { drop("frozen"); continue; }
    const ok = readings.filter((r) => r.status === "ok");
    if (ok.length < MIN_READINGS) { drop(`fewer than ${MIN_READINGS} readings`); continue; }
    const midWei = wei(latest.midWei);
    if (!midWei) { drop("no price in the newest reading"); continue; }
    const depthWei = lowest(ok.flatMap((r) => (r.depthWei === null ? [] : [BigInt(r.depthWei)])));
    if (depthWei !== null && depthWei < MIN_DEPTH_WEI) { drop("depth under 25 HYPE"); continue; }
    kept.push({
      address: latest.address, symbol, decimals: latest.decimals, depthWei, latestWei: wei(latest.depthWei),
      midWei, pool: latest.firstPool, paysRewards: latest.paysRewards,
    });
  }

  const pools = new Map<string, bigint[]>();
  for (const s of window.flatMap((d) => d.shared)) {
    const values = pools.get(s.poolId) ?? [];
    if (s.depthWei !== null) values.push(BigInt(s.depthWei));
    pools.set(s.poolId, values);
  }
  const shared = new Map<string, bigint>();
  for (const [poolId, values] of pools) {
    // Never read: hold the members together to the smallest of their own depths.
    const depth = lowest(values) ?? lowest(kept.flatMap((c) => (c.pool === poolId && c.depthWei !== null ? [c.depthWei] : [])));
    if (depth !== null) shared.set(poolId, depth);
  }
  return { in: kept, shared, out };
}

/** The most this token may weigh if the basket is to take a sale of `capacity`. */
const allowance = (c: Candidate, capacity: bigint): bigint =>
  c.depthWei === null ? MAX_BPS : min(MAX_BPS, (c.depthWei * BPS) / capacity);

/** Weights adding to 10000 for this capacity, largest first, or null if the tokens cannot take it. */
function fill(c: Candidate[], shared: Map<string, bigint>, capacity: bigint): Part[] | null {
  const room = new Map([...shared].map(([pool, depth]) => [pool, (depth * BPS) / capacity]));
  const usable = (t: Candidate, freed = 0n): bigint => {
    const inPool = room.get(t.pool ?? "");
    return min(allowance(t, capacity), inPool === undefined ? BPS : inPool + freed);
  };
  const waiting = [...c];
  const parts: Part[] = [];
  let left = BPS;
  const add = (token: Candidate, weight: bigint) => {
    left -= weight;
    const pool = token.pool ?? "";
    if (room.has(pool)) room.set(pool, room.get(pool)! - weight);
    parts.push({ token, weightBps: Number(weight) });
  };
  while (left >= MIN_BPS && parts.length < MAX_TOKENS) {
    let best = -1;
    let weight = MIN_BPS - 1n;
    waiting.forEach((t, i) => {
      const w = usable(t);
      if (w > weight) [best, weight] = [i, w];
    });
    if (best < 0) return null;
    add(waiting.splice(best, 1)[0]!, min(weight, left));
  }
  if (left === 0n) return parts;
  if (left >= MIN_BPS || parts.length >= MAX_TOKENS) return null;

  // The remainder is under the floor: give one more token the floor and take the difference from an earlier part.
  const short = MIN_BPS - left;
  for (const donor of parts) {
    if (BigInt(donor.weightBps) - short < MIN_BPS) continue;
    // Taking from a part in the same shared pool also frees room there.
    const next = waiting.find((t) => usable(t, t.pool === donor.token.pool ? short : 0n) >= MIN_BPS);
    if (!next) continue;
    donor.weightBps -= Number(short);
    left += short;
    const pool = donor.token.pool ?? "";
    if (room.has(pool)) room.set(pool, room.get(pool)! + short);
    add(next, MIN_BPS);
    return parts;
  }
  return null;
}

/** Names of the depths that stop the capacity going higher. */
function limits(c: Candidate[], shared: Map<string, bigint>, parts: Part[], capacity: bigint): string {
  const names = new Set<string>();
  for (const { token } of parts) {
    const depth = token.pool === null ? undefined : shared.get(token.pool);
    const members = c.filter((t) => depth !== undefined && t.pool === token.pool);
    if (depth !== undefined && (depth * BPS) / capacity < members.reduce((a, t) => a + allowance(t, capacity), 0n)) {
      names.add(`shared pool of ${members.map((t) => t.symbol).join(", ")}`);
    } else if (allowance(token, capacity) < MAX_BPS) {
      names.add(token.symbol);
    }
  }
  return [...names].join(", ");
}

function search(c: Candidate[], shared: Map<string, bigint>): Mix | null {
  const sorted = [...c].sort(byAddress); // equal weights always come out in the same order
  const unlimited = sorted.filter((t) => t.depthWei === null && !shared.has(t.pool ?? ""));
  if (BigInt(unlimited.length) * MAX_BPS >= BPS) throw new Error("capacity has no limit: too many tokens without a depth");

  // In steps of STEP_WEI. `low` always fits (or is 0), `high` never does.
  let low = 0n;
  let high = (sorted.reduce((a, t) => a + (t.depthWei ?? 0n), 0n) * BPS) / STEP_WEI + 1n;
  while (high - low > 1n) {
    const middle = (low + high) / 2n;
    if (fill(sorted, shared, middle * STEP_WEI)) low = middle;
    else high = middle;
  }
  if (low === 0n) return null;
  const capacityWei = low * STEP_WEI;
  const parts = fill(sorted, shared, capacityWei)!;
  return { parts, capacityWei, limitedBy: limits(sorted, shared, parts, capacityWei) };
}

/** The mix that can take the largest sale. With `oneOf`, at most one of the listed tokens is used. */
export function bestMix(c: Candidate[], shared: Map<string, bigint>, o: { oneOf?: Address[] } = {}): Mix | null {
  const listed = (o.oneOf ?? []).map((a) => a.toLowerCase());
  if (listed.length === 0) return search(c, shared);
  let best: Mix | null = null;
  for (const one of listed) {
    const mix = search(c.filter((t) => t.address.toLowerCase() === one || !listed.includes(t.address.toLowerCase())), shared);
    if (mix && (!best || mix.capacityWei > best.capacityWei)) best = mix;
  }
  return best;
}

/** Token amounts for one share. The share grows if needed so that every amount reaches Montra's minimum. */
export function amounts(parts: Part[], shareWei = 10n ** 18n): { shareWei: bigint; assets: Address[]; units: bigint[] } {
  const sorted = [...parts].sort((a, b) => byAddress(a.token, b.token));
  const sizes = sorted.map(({ token, weightBps }) => ({
    per: BigInt(weightBps) * 10n ** BigInt(token.decimals), // units = share * per / cost
    cost: BPS * token.midWei,
  }));
  for (const { per, cost } of sizes) {
    const needed = (MIN_UNITS * cost + per - 1n) / per;
    if (needed > shareWei) shareWei = needed;
  }
  return { shareWei, assets: sorted.map((p) => p.token.address), units: sizes.map((s) => (shareWei * s.per) / s.cost) };
}
