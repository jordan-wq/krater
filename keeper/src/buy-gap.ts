#!/usr/bin/env node
// Cheaper-way buying, step 1 (docs/KRATER.md, v2 module 1): measure how often buying basket shares from the basket's own pool
// costs less than minting them. Read-only: no wallet, no signing, no transactions.
//
// Each reading prices the same number of shares two ways at one block:
//   mint: previewMint(shares) and an executable buy quote for every part (ValueCalculator.mintSide), all or nothing;
//   pool: the v4 Quoter's exact-output buy in the basket's own hookless HYPE pool, only when the pool id is on Montra's
//         site list (ValueCalculator.poolReport).
// Both are before gas. Zap V3 can route a part through up to 3 pools, so its real mint cost can be a little lower than
// this one; gas for a mint grows with the number of parts, a pool buy is one swap. The pool is never used as a value here.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, parseEther, type Address } from "viem";
import { scrubUrls } from "./reader.js";
import { boot, parseTarget, type Target } from "./runtime.js";
import { loadSnapshot, verifySnapshot } from "./snapshot.js";
import { fmtBps, fmtHype, mapLimit } from "./util.js";
import type { CompositeInfo, Health, SizeReport } from "./value.js";

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SNAPSHOT = resolve(here, "../../deployments/composites.elysium-99901.snapshot.json");
const USAGE =
  "usage: buy-gap.ts --target fork|rpc [--sizes 0.1,1] [--composite N, the snapshot's index, from 1] [--out readings.jsonl] [--every minutes --rounds N] [--file snapshot.json]\n" +
  "       buy-gap.ts --summary readings.jsonl";

/** Which way is cheaper for these shares at this block. */
export type Cheaper = "pool" | "mint" | "even" | "pool-only" | "mint-only" | "neither";

/** One line of the readings file. Amounts are wei strings, so the file is plain JSON. */
export interface GapReading {
  at: number;
  block: string;
  composite: Address;
  symbol: string;
  shares: string;
  /** HYPE to mint `shares`; null when a part cannot be priced, or the basket looks broken. */
  mintHype: string | null;
  /** HYPE to buy `shares` in the basket's own pool; null when there is no listed pool or no quote. */
  poolHype: string | null;
  /** (mint - pool) / mint in bps. Positive: the pool is cheaper. */
  gapBps: number | null;
  cheaper: Cheaper;
  /** Both sides and the pool passed every check. Only these readings count towards "how often". */
  decisionGrade: boolean;
  /** Parts that look frozen: minting may still work, but redeeming them later needs skipMask. */
  frozen: number;
  reasons: string[];
}

export function cheaperOf(mint: bigint | null, pool: bigint | null): Cheaper {
  if (mint === null) return pool === null ? "neither" : "pool-only";
  if (pool === null) return "mint-only";
  return pool < mint ? "pool" : pool > mint ? "mint" : "even";
}

export function readingOf(c: Pick<CompositeInfo, "address" | "symbol">, h: Pick<Health, "block" | "frozen" | "broken">, r: SizeReport, at: number): GapReading {
  const mint = h.broken ? null : r.mint.totalHype;
  const pool = r.pool.buyCostHype;
  // A side can fail every check without a reason of its own: a part's quote is only `low`. Its notes say why.
  const weak = r.mint.legs.filter((l) => l.quote && l.quote.confidence !== "medium" && l.quote.confidence !== "high").map((l) => `mint: ${l.symbol} quote is ${l.quote!.confidence}: ${l.quote!.notes.join("; ") || "no note"}`);
  const reasons = [...new Set([...r.mint.reasons.map((x) => "mint: " + x), ...weak, ...r.pool.reasons.map((x) => "pool: " + x)])].map((x) => x.slice(0, 200));
  if (h.broken) reasons.unshift("basket looks broken: nothing can be minted or valued");
  return {
    at,
    block: h.block.toString(),
    composite: getAddress(c.address),
    symbol: c.symbol,
    shares: r.shares.toString(),
    mintHype: mint === null ? null : mint.toString(),
    poolHype: pool === null ? null : pool.toString(),
    gapBps: mint === null || pool === null || mint <= 0n ? null : Number(((mint - pool) * 10_000n) / mint),
    cheaper: cheaperOf(mint, pool),
    decisionGrade: !h.broken && r.pool.decisionGrade && r.mint.decisionGrade && mint !== null && pool !== null,
    frozen: h.frozen.length,
    reasons: reasons.slice(0, 12),
  };
}

export interface GapSummary {
  composite: Address;
  symbol: string;
  shares: string;
  readings: number;
  /** Readings with both prices that passed every check. */
  compared: number;
  poolCheaper: number;
  mintCheaper: number;
  /** Readings with both prices, whatever the checks said (for example a part with only one route). Weaker evidence. */
  priced: number;
  pricedPoolCheaper: number;
  pricedMedianGapBps: number | null;
  /** Minting could not be priced while the pool could: the case where the pool is the only way to buy. */
  poolOnly: number;
  /** Middle and best gap of the compared readings, bps. */
  medianGapBps: number | null;
  bestGapBps: number | null;
  first: number;
  last: number;
}

export function summarize(readings: readonly GapReading[]): GapSummary[] {
  const groups = new Map<string, GapReading[]>();
  for (const r of readings) {
    const key = `${r.composite.toLowerCase()}:${r.shares}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((g) => {
    const ok = g.filter((r) => r.decisionGrade && r.gapBps !== null);
    const any = g.filter((r) => r.gapBps !== null);
    const gaps = ok.map((r) => r.gapBps!).sort((a, b) => a - b);
    const mid = median(gaps);
    return {
      composite: g[0]!.composite,
      symbol: g[0]!.symbol,
      shares: g[0]!.shares,
      readings: g.length,
      compared: ok.length,
      poolCheaper: ok.filter((r) => r.cheaper === "pool").length,
      mintCheaper: ok.filter((r) => r.cheaper === "mint").length,
      poolOnly: g.filter((r) => r.cheaper === "pool-only").length,
      priced: any.length,
      pricedPoolCheaper: any.filter((r) => r.cheaper === "pool").length,
      pricedMedianGapBps: median(any.map((r) => r.gapBps!).sort((a, b) => a - b)),
      medianGapBps: mid,
      bestGapBps: gaps.length ? gaps[gaps.length - 1]! : null,
      first: Math.min(...g.map((r) => r.at)),
      last: Math.max(...g.map((r) => r.at)),
    };
  });
}

const median = (sorted: readonly number[]): number | null =>
  sorted.length === 0 ? null : sorted.length % 2 ? sorted[(sorted.length - 1) / 2]! : Math.round((sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2);

/** Strict, like the readings file: a line that is not one of ours stops the summary instead of being skipped. */
export function parseReadings(text: string): GapReading[] {
  return text
    .split("\n")
    .filter((l) => l.trim())
    .map((l, i) => {
      const r = JSON.parse(l) as GapReading;
      if (typeof r.at !== "number" || typeof r.composite !== "string" || typeof r.shares !== "string" || typeof r.cheaper !== "string" || typeof r.decisionGrade !== "boolean") {
        throw new Error(`line ${i + 1} is not a buy-gap reading`);
      }
      return r;
    });
}

export interface GapArgs {
  target: Target;
  sizes: bigint[];
  only?: number;
  file: string;
  out?: string;
  everyMin: number;
  rounds: number;
}

export function parseGapArgs(argv: readonly string[], env: NodeJS.ProcessEnv): GapArgs {
  const f: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i]!;
    const v = argv[i + 1];
    if (!["--target", "--sizes", "--composite", "--file", "--out", "--every", "--rounds"].includes(k)) throw new Error(`unknown argument "${k}"`);
    if (v === undefined || v.startsWith("--")) throw new Error(`${k} needs a value`);
    f[k.slice(2)] = v;
  }
  const sizes = (f.sizes ?? "0.1,1").split(",").map((s) => {
    const t = s.trim();
    if (!/^\d+(\.\d{1,18})?$/.test(t) || parseEther(t) <= 0n) throw new Error(`bad size "${t}": need a positive decimal share amount`);
    return parseEther(t);
  });
  const whole = (k: string, d: string, least: number) => {
    const v = f[k] ?? d;
    if (!/^\d+$/.test(v) || Number(v) < least) throw new Error(`--${k} needs a whole number of at least ${least}`);
    return Number(v);
  };
  if (f.composite !== undefined && !/^\d+$/.test(f.composite)) throw new Error(`bad --composite "${f.composite}"`);
  const rounds = whole("rounds", "1", 1);
  const everyMin = whole("every", "10", 1);
  if (rounds > 1 && f.out === undefined) throw new Error("--rounds above 1 needs --out, or the readings are lost");
  return {
    target: parseTarget(f.target ?? env.KEEPER_TARGET?.trim()),
    sizes,
    ...(f.composite === undefined ? {} : { only: Number(f.composite) }),
    file: f.file ?? DEFAULT_SNAPSHOT,
    ...(f.out === undefined ? {} : { out: f.out }),
    everyMin,
    rounds,
  };
}

export function printSummary(rows: readonly GapSummary[], log: (s: string) => void = console.log): void {
  log("How often buying from the basket's own pool cost less than minting (before gas; only readings that passed every check):");
  for (const s of rows) {
    const share = s.compared ? Math.round((s.poolCheaper * 100) / s.compared) : null;
    log(
      `  ${s.symbol.padEnd(9)} ${fmtHype(BigInt(s.shares), 2).padStart(8)} sh: ${s.readings} readings, ${s.compared} compared, pool cheaper ${s.poolCheaper}` +
        `${share === null ? "" : ` (${share}%)`}, mint cheaper ${s.mintCheaper}, only the pool could ${s.poolOnly}; middle gap ${fmtBps(s.medianGapBps)} bps, best ${fmtBps(s.bestGapBps)} bps`,
    );
    if (s.priced > s.compared) log(`  ${"".padEnd(18)}weaker evidence, all ${s.priced} priced readings: pool cheaper ${s.pricedPoolCheaper}, middle gap ${fmtBps(s.pricedMedianGapBps)} bps`);
  }
}

async function measure(a: GapArgs, env: NodeJS.ProcessEnv): Promise<void> {
  const snap = loadSnapshot(a.file);
  // One block per round: the head moving on during the round does not age the reading (OnchainOptions.pinnedReading).
  const rt = await boot(a.target, env, { pinnedReading: true });
  const names: Record<string, string> = {};
  for (const c of snap.composites) for (const x of c.assets) names[x.address] = x.symbol;
  rt.source.setNames(names);
  const all: GapReading[] = [];
  for (let round = 0; round < a.rounds; round++) {
    if (round > 0) await new Promise((ok) => setTimeout(ok, a.everyMin * 60_000));
    const head = await rt.reader.head();
    const { composites } = await verifySnapshot(rt.reader, snap, rt.resolved.addresses.compositeFactory, head.number);
    const list = composites.filter((c) => a.only === undefined || c.index === a.only);
    if (list.length === 0) throw new Error("no composite to measure");
    const at = Number(head.timestamp);
    const got = (
      await mapLimit(list, 2, async (c) => {
        const h = await rt.calc.inspect(c, head.number);
        const out: GapReading[] = [];
        for (const s of a.sizes) out.push(readingOf(c, h, await rt.calc.size(c, h, s), at));
        return out;
      })
    ).flat();
    await rt.recheck(); // throws: a reading taken while the registry changed is not kept
    if (a.out) appendFileSync(a.out, got.map((r) => JSON.stringify(r) + "\n").join(""));
    all.push(...got);
    console.log(`round ${round + 1}/${a.rounds}, block ${head.number}: ${got.length} readings` + (a.out ? ` added to ${a.out}` : ""));
    for (const r of got) {
      console.log(`  ${r.symbol.padEnd(9)} ${fmtHype(BigInt(r.shares), 2).padStart(8)} sh  mint ${fmtHype(r.mintHype === null ? null : BigInt(r.mintHype), 5).padStart(10)}  pool ${fmtHype(r.poolHype === null ? null : BigInt(r.poolHype), 5).padStart(10)}  gap ${fmtBps(r.gapBps).padStart(6)}  ${r.cheaper}${r.decisionGrade ? "" : " (not decision-grade)"}`);
    }
  }
  printSummary(summarize(all));
}

/** Returns the process exit code. */
export async function main(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  try {
    if (argv[0] === "--summary") {
      if (argv.length !== 2 || !existsSync(argv[1]!)) throw new Error("--summary needs one readings file");
      printSummary(summarize(parseReadings(readFileSync(argv[1]!, "utf8"))));
      return 0;
    }
    if (argv.length === 0 || argv[0] === "--help") {
      console.log(USAGE);
      return 0;
    }
    console.log("buy-gap  DRY_RUN=true  read-only: no wallet, no signing, no transactions. Before gas.");
    await measure(parseGapArgs(argv, env), env);
    return 0;
  } catch (e) {
    console.error(`REFUSED/FAILED: ${scrubUrls(String((e as Error).message).split("\n")[0] ?? "")}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  process.exitCode = await main(process.argv.slice(2));
}
