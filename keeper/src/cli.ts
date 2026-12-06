#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { parseEther } from "viem";
import { boot, parseTarget, type Target } from "./runtime.js";
import { loadSnapshot, verifySnapshot } from "./snapshot.js";
import { parseSimulateArgs, simulateCommand } from "./arb/command.js";
import type { Health, SizeReport } from "./value.js";
import { scrubUrls } from "./reader.js";
import { fmtBps, fmtHype, mapLimit } from "./util.js";

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SNAPSHOT = resolve(here, "../../deployments/composites.elysium-99901.snapshot.json");
const USAGE =
  "usage: cli.ts snapshot --target fork|rpc [--sizes 0.01,0.1,1] [--composite N] [--file path]\n" +
  "       cli.ts simulate --target fork|rpc [--what-if [--sizes 0.001,0.01,0.1,1]] [--composite N] [--file path]";

export interface SnapshotArgs {
  target: Target;
  sizes: bigint[];
  only?: number;
  file: string;
}

/** Strict: unknown flags, missing values and non-positive sizes are errors, not silently defaulted. */
export function parseSnapshotArgs(argv: readonly string[], env: NodeJS.ProcessEnv): SnapshotArgs {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i]!;
    const v = argv[i + 1];
    if (!["--target", "--sizes", "--composite", "--file"].includes(k)) throw new Error(`unknown argument "${k}"`);
    if (v === undefined || v.startsWith("--")) throw new Error(`${k} needs a value`);
    flags[k.slice(2)] = v;
  }
  const sizes = (flags.sizes ?? "0.01,0.1,1").split(",").map((s) => {
    const t = s.trim();
    if (!/^\d+(\.\d{1,18})?$/.test(t) || parseEther(t) <= 0n) throw new Error(`bad size "${t}": need a positive decimal share amount`);
    return parseEther(t);
  });
  if (flags.composite !== undefined && !/^\d+$/.test(flags.composite)) throw new Error(`bad --composite "${flags.composite}"`);
  return {
    target: parseTarget(flags.target ?? env.KEEPER_TARGET?.trim()),
    sizes,
    ...(flags.composite === undefined ? {} : { only: Number(flags.composite) }),
    file: flags.file ?? DEFAULT_SNAPSHOT,
  };
}

async function snapshotCmd(args: SnapshotArgs, env: NodeJS.ProcessEnv) {
  const { sizes, target, only } = args;
  const snap = loadSnapshot(args.file);
  const rt = await boot(target, env);
  const names: Record<string, string> = {};
  for (const c of snap.composites) for (const a of c.assets) names[a.address] = a.symbol;
  rt.source.setNames(names);
  const head = await rt.reader.head();
  const block = head.number;
  const { composites, rejected } = await verifySnapshot(rt.reader, snap, rt.resolved.addresses.compositeFactory, block);
  console.log(`snapshot  DRY_RUN=true  target=${target} host=${rt.host}  chain=${rt.resolved.chainId}  pinned block=${block}  composites=${snap.composites.length}`);
  console.log(`head block age ${Math.floor(Date.now() / 1000) - Number(head.timestamp)}s; wall-clock staleness limit: ${rt.maxHeadAgeSec === undefined ? "NOT ENFORCED (fork)" : rt.maxHeadAgeSec + "s"}; second RPC cross-check: ${rt.crossChecked ? "yes" : "not configured"}`);
  console.log(`read-only: no wallet, no signing, no transactions. Gaps are before gas. "value" = previewRedeem priced by executable sell quotes.`);
  console.log(`dg=yes needs both value sides AND the composite pool to pass; dg=no means: do not act on the row (reasons below). Confidence uses placeholder thresholds; it is not a manipulation defence.\n`);
  rejected.forEach(({ info, reason }) => console.log(`REJECTED snapshot entry #${info.index} ${info.address}: ${reason}`));

  const list = composites.filter((c) => only === undefined || c.index === only);
  if (list.length === 0) throw new Error("no composite to inspect");
  const results = await mapLimit(list, 2, async (c) => {
    const h = await rt.calc.inspect(c, block);
    const rows: SizeReport[] = [];
    for (const s of sizes) rows.push(await rt.calc.size(c, h, s));
    return { c, h, rows };
  });

  const columns = ["#", "sym", "sh", "redeemVal", "mintCost", "poolMid", "midGap", "buy>redeem", "mint>sell", "conf", "dg", "status"];
  const lines: string[][] = [columns];
  for (const { c, h, rows } of results) {
    for (const r of rows) {
      const status = statusOf(h, r);
      lines.push([
        String(c.index), c.symbol.slice(0, 8), fmtHype(r.shares, 2),
        fmtHype(r.redeem.totalHype, 5), fmtHype(r.mint.totalHype, 5), fmtHype(r.pool.midHype, 5),
        fmtBps(r.pool.midGapBps), fmtBps(r.pool.buyRedeemBps), fmtBps(r.pool.mintSellBps),
        r.redeem.confidence, r.pool.decisionGrade ? "yes" : "no", status,
      ]);
    }
  }
  console.log(table(lines));

  console.log("\nPer-asset status (unique assets, one quote at the largest size, else the reason):");
  const seen = new Map<string, string>();
  for (const { c, rows } of results) {
    for (const l of rows[rows.length - 1]!.redeem.legs.concat(rows[rows.length - 1]!.mint.legs)) {
      const key = l.asset.toLowerCase();
      const prev = seen.get(key);
      const text = l.quote ? `priced via ${l.quote.route} [${l.quote.confidence}${l.quote.priceImpactBps === null ? "" : `, impact ${l.quote.priceImpactBps}bps`}]` : `${l.status}: ${l.reason ?? ""}`;
      if (!prev || (prev.startsWith("unpriceable") && l.quote)) seen.set(key, `${l.symbol.padEnd(9)} ${l.asset}  ${text}`);
      void c;
    }
  }
  [...seen.values()].sort().forEach((s) => console.log("  " + s));

  console.log("\nSkip reasons and flags per composite:");
  for (const { c, h, rows } of results) {
    const reasons = new Set<string>();
    rows.forEach((r) => { r.redeem.reasons.forEach((x) => reasons.add("redeem: " + x)); r.mint.reasons.forEach((x) => reasons.add("mint: " + x)); r.pool.reasons.forEach((x) => reasons.add("pool: " + x)); });
    h.flags.forEach((f) => reasons.add(`FLAG ${f.code}: ${f.detail}`));
    if (reasons.size) { console.log(`  #${c.index} ${c.symbol}`); [...reasons].forEach((x) => console.log("     - " + x.slice(0, 300))); }
  }

  const priceable = results.filter(({ rows }) => rows.every((r) => r.redeem.complete) && rows[0]!.redeem.amounts !== null);
  const withGap = results.flatMap(({ c, rows }) => rows.map((r) => ({ c, r }))).filter(({ r }) => r.pool.midGapBps !== null);
  withGap.sort((a, b) => Math.abs(b.r.pool.midGapBps!) - Math.abs(a.r.pool.midGapBps!));
  const real = priceable.filter(({ h }) => !h.flags.some((f) => f.code === "tiny-supply"));
  console.log(`\nSummary: composites with a complete redeem value at every size: ${priceable.length} of ${list.length} (${real.length} of them with real supply, not just the locked share)`);
  const unp = list.filter((c) => !priceable.some((p) => p.c.index === c.index));
  console.log(`Unpriceable (a named asset has no priced route): ${unp.map((c) => "#" + c.index + " " + c.symbol).join(", ") || "none"}`);
  console.log("Largest |mid gap| (pool mid vs redeem value):");
  withGap.slice(0, 6).forEach(({ c, r }) => console.log(`  #${c.index} ${c.symbol} at ${fmtHype(r.shares, 2)} sh: ${fmtBps(r.pool.midGapBps)} bps; buy>redeem ${fmtBps(r.pool.buyRedeemBps)}; mint>sell ${fmtBps(r.pool.mintSellBps)}; conf ${r.redeem.confidence}; dg ${r.pool.decisionGrade ? "yes" : "no"}`));
  const all = results.flatMap(({ rows }) => rows);
  const conf = (k: string) => all.filter((r) => r.redeem.confidence === k).length;
  console.log(`\nRows (composite x size): ${all.length}. Redeem confidence: high ${conf("high")}, medium ${conf("medium")}, low ${conf("low")}, none ${conf("none")}.`);
  console.log(`Decision-grade redeem: ${all.filter((r) => r.redeem.decisionGrade).length}; decision-grade mint: ${all.filter((r) => r.mint.decisionGrade).length}; rows with a pool and decision-grade on both sides: ${all.filter((r) => r.pool.exists && r.pool.decisionGrade).length}.`);
  await rt.recheck(); // throws: discard the output above if the startup values changed during the run
  console.log("Startup checks re-run after the snapshot: unchanged.");
}

function statusOf(h: Health, r: SizeReport): string {
  if (h.broken) return "BROKEN previews";
  const bad = r.redeem.legs.filter((l) => l.status === "unpriceable").map((l) => l.symbol);
  if (bad.length) return `unpriced: ${[...new Set(bad)].join(",")}`.slice(0, 40);
  if (!r.pool.exists) return "no pool";
  const fl = h.flags.filter((f) => f.code !== "tiny-supply").map((f) => f.code);
  if (h.flags.some((f) => f.code === "tiny-supply")) return "tiny supply" + (fl.length ? `+${fl.length}flag` : "");
  return fl.length ? `ok +${[...new Set(fl)].join("/")}`.slice(0, 40) : "ok";
}

function table(rows: string[][]): string {
  const w = rows[0]!.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? "").length)));
  return rows.map((r) => r.map((c, i) => (i >= 2 && i <= 8 ? c.padStart(w[i]!) : c.padEnd(w[i]!))).join("  ")).join("\n");
}

/** Returns the process exit code. */
export async function main(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd !== "snapshot" && cmd !== "simulate") {
    console.log(USAGE);
    return cmd ? 2 : 0;
  }
  try {
    if (cmd === "snapshot") await snapshotCmd(parseSnapshotArgs(rest, env), env);
    else await simulateCommand(parseSimulateArgs(rest, env, DEFAULT_SNAPSHOT), env);
    return 0;
  } catch (e) {
    // Only the first line, with URLs cut to scheme://host: viem errors can quote the full RPC URL.
    console.error(`REFUSED/FAILED: ${scrubUrls(String((e as Error).message).split("\n")[0] ?? "")}`);
    return 1;
  }
}

// Run only when executed, not when imported by tests.
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  process.exitCode = await main(process.argv.slice(2));
}
