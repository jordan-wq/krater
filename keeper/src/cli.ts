#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type { Address } from "viem";
import { boot, type Target } from "./runtime.js";
import { loadSnapshot } from "./snapshot.js";
import type { CompositeInfo, Health, SizeReport } from "./value.js";
import { fmtBps, fmtHype, mapLimit } from "./util.js";
import { parseEther } from "viem";

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SNAPSHOT = resolve(here, "../../deployments/composites.elysium-99901.snapshot.json");

function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
}

async function snapshotCmd() {
  const target = (arg("target", process.env.KEEPER_TARGET ?? "fork") as Target);
  const sizes = (arg("sizes", "0.01,0.1,1") as string).split(",").map((s) => parseEther(s.trim()));
  const only = arg("composite");
  const rt = await boot(target);
  const snap = loadSnapshot(arg("file", DEFAULT_SNAPSHOT) as string);
  const block = await rt.reader.blockNumber();
  console.log(`snapshot  DRY_RUN=true  target=${target} (${rt.url})  chain=${rt.resolved.chainId}  pinned block=${block}  composites=${snap.composites.length}`);
  console.log(`read-only: no wallet, no signing, no transactions. Gaps are before gas. "value" = previewRedeem priced by executable sell quotes.\n`);

  const list = snap.composites.filter((c) => !only || String(c.index) === only);
  const results = await mapLimit(list, 2, async (c) => {
    const h = await rt.calc.inspect(c, block);
    const rows: SizeReport[] = [];
    for (const s of sizes) rows.push(await rt.calc.size(c, h, s));
    return { c, h, rows };
  });

  const head = ["#", "sym", "sh", "redeemVal", "mintCost", "poolMid", "midGap", "buy>redeem", "mint>sell", "conf", "status"];
  const lines: string[][] = [head];
  for (const { c, h, rows } of results) {
    for (const r of rows) {
      const status = statusOf(h, r);
      lines.push([
        String(c.index), c.symbol.slice(0, 8), fmtHype(r.shares, 2),
        fmtHype(r.redeem.totalHype, 5), fmtHype(r.mint.totalHype, 5), fmtHype(r.pool.midHype, 5),
        fmtBps(r.pool.midGapBps), fmtBps(r.pool.buyRedeemBps), fmtBps(r.pool.mintSellBps),
        r.redeem.confidence, status,
      ]);
    }
  }
  console.log(table(lines));

  console.log("\nPer-asset status (unique assets across all composites, sell quote at the smallest size where it priced, else the reason):");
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
  console.log(`\nSummary: composites with a complete redeem value at every size: ${priceable.length} of ${list.length}`);
  console.log("Largest |mid gap| (pool mid vs redeem value):");
  withGap.slice(0, 6).forEach(({ c, r }) => console.log(`  #${c.index} ${c.symbol} at ${fmtHype(r.shares, 2)} sh: ${fmtBps(r.pool.midGapBps)} bps; buy>redeem ${fmtBps(r.pool.buyRedeemBps)}; mint>sell ${fmtBps(r.pool.mintSellBps)}; conf ${r.redeem.confidence}`));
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

const [cmd] = process.argv.slice(2);
try {
  if (cmd === "snapshot") await snapshotCmd();
  else {
    console.log("usage: cli.ts snapshot [--target fork|rpc] [--sizes 0.01,0.1,1] [--composite N] [--file path]");
    process.exitCode = cmd ? 2 : 0;
  }
} catch (e) {
  console.error(`REFUSED/FAILED: ${(e as Error).message.split("\n")[0]}`);
  process.exitCode = 1;
}
