// `simulate` command: the actionable pass under the configured guards and, with --what-if, route math for every size
// regardless of the guards, labelled NOT ACTIONABLE. Read-only: eth_call and eth_estimateGas.
import { keccak256, parseEther } from "viem";
import { boot, parseTarget, type Runtime, type Target } from "../runtime.js";
import { loadSnapshot, verifySnapshot } from "../snapshot.js";
import { parseArbConfig, type ArbConfig } from "./config.js";
import { ArbEngine, jsonLine, NOT_ACTIONABLE, type Result } from "./engine.js";
import { loadArtifact, OverrideSimulator, type Artifact } from "./executor.js";
import { DIRECTIONS, OnchainHopQuoter } from "./route.js";
import type { CompositeInfo } from "../value.js";

export interface SimulateArgs {
  target: Target;
  whatIf: boolean;
  sizes: bigint[];
  only?: number;
  file: string;
}

export function parseSimulateArgs(argv: readonly string[], env: NodeJS.ProcessEnv, defaultFile: string): SimulateArgs {
  const flags: Record<string, string> = {};
  let whatIf = false;
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]!;
    if (k === "--what-if") {
      whatIf = true;
      continue;
    }
    if (!["--target", "--sizes", "--composite", "--file"].includes(k)) throw new Error(`unknown argument "${k}"`);
    const v = argv[++i];
    if (v === undefined || v.startsWith("--")) throw new Error(`${k} needs a value`);
    flags[k.slice(2)] = v;
  }
  if (flags.sizes !== undefined && !whatIf) throw new Error("--sizes applies to --what-if only: actionable sizes come from the caps");
  const sizes = (flags.sizes ?? "0.001,0.01,0.1,1").split(",").map((s) => {
    const t = s.trim();
    if (!/^\d+(\.\d{1,18})?$/.test(t) || parseEther(t) <= 0n) throw new Error(`bad size "${t}": need a positive decimal share amount`);
    return parseEther(t);
  });
  if (flags.composite !== undefined && !/^\d+$/.test(flags.composite)) throw new Error(`bad --composite "${flags.composite}"`);
  return {
    target: parseTarget(flags.target ?? env.KEEPER_TARGET?.trim()),
    whatIf,
    sizes,
    ...(flags.composite === undefined ? {} : { only: Number(flags.composite) }),
    file: flags.file ?? defaultFile,
  };
}

export function engineFor(rt: Runtime, config: ArbConfig, artifact: Artifact, log: (r: Record<string, unknown>) => void): ArbEngine {
  const a = rt.resolved.addresses;
  return new ArbEngine({
    reader: rt.reader,
    calc: rt.calc,
    sim: new OverrideSimulator({
      reader: rt.reader, artifact, poolManager: a.poolManager, factory: a.compositeFactory, registry: rt.resolved.registry, l1GasExtra: config.l1GasExtra,
    }),
    hops: new OnchainHopQuoter(rt.reader, { quoter: a.quoter, router: a.router, stateView: rt.resolved.stateView }),
    config,
    whype: rt.resolved.whype,
    recheck: rt.recheck,
    log,
  });
}

export function summarize(actionable: readonly Result[], whatIf: readonly Result[]) {
  const count = (list: readonly Result[]) => {
    const by: Record<string, number> = {};
    for (const r of list) if (r.kind === "skip") by[r.reason!] = (by[r.reason!] ?? 0) + 1;
    return by;
  };
  const composites = (list: readonly Result[]) => [...new Set(list.map((r) => r.index))].sort((a, b) => a - b);
  const simulated = whatIf.filter((r) => r.gross !== undefined);
  const gross = simulated.filter((r) => r.gross! > 0n);
  const net = gross.filter((r) => r.net !== undefined && r.net > 0n);
  const clears = whatIf.filter((r) => r.kind === "opportunity");
  const configOnly = new Set(["not-allowlisted", "caps-zero", "daily-cap-exhausted", "over-cap", "gas-price-cap"]);
  const clean = clears.filter((r) => (r.blockers ?? []).every((b) => configOnly.has(b)));
  return {
    event: "summary",
    dryRun: true,
    actionable: actionable.filter((r) => r.kind === "opportunity").length,
    actionableSkips: count(actionable),
    whatIf: {
      label: NOT_ACTIONABLE,
      rows: whatIf.length,
      simulated: simulated.length,
      grossPositive: gross.length,
      netPositiveAfterGas: net.length,
      netPositiveComposites: composites(net),
      clearsMinProfitWithLimits: clears.length,
      clearsComposites: composites(clears),
      /** Clears everything except the operator's own config (allowlist, caps, gas price cap). */
      clearsAllMarketGuards: clean.length,
      skips: count(whatIf),
    },
  };
}

export async function simulateCommand(args: SimulateArgs, env: NodeJS.ProcessEnv, out: (line: string) => void = console.log): Promise<void> {
  const config = parseArbConfig(env);
  const artifact = loadArtifact();
  const snap = loadSnapshot(args.file);
  const rt = await boot(args.target, env);
  const names: Record<string, string> = {};
  for (const c of snap.composites) for (const a of c.assets) names[a.address] = a.symbol;
  rt.source.setNames(names);
  const head = await rt.reader.head();
  const { composites, rejected } = await verifySnapshot(rt.reader, snap, rt.resolved.addresses.compositeFactory, head.number);
  const log = (r: Record<string, unknown>) => out(jsonLine(r));
  log({
    event: "start", dryRun: true, target: args.target, host: rt.host, chain: rt.resolved.chainId, block: head.number,
    executor: "not deployed: eth_call state override", executorCreationCodeHash: keccak256(artifact.bytecode),
    allowlisted: config.allowlist.size, perTradeCap: config.perTradeCap, dailyCap: config.dailyCap, slippageBps: config.slippageBps,
  });
  for (const r of rejected) log({ event: "skip", composite: r.info.address, index: r.info.index, reason: "composite-broken", detail: `snapshot entry rejected: ${r.reason}` });
  const list: CompositeInfo[] = composites.filter((c) => args.only === undefined || c.index === args.only);
  if (list.length === 0) throw new Error("no composite to inspect");

  const engine = engineFor(rt, config, artifact, log);
  const actionable: Result[] = [];
  for (const c of list) for (const d of DIRECTIONS) actionable.push(await engine.search(c, d));
  const whatIf: Result[] = [];
  if (args.whatIf) {
    for (const c of list) for (const s of args.sizes) whatIf.push(...(await engine.whatIf(c, s)));
  }
  await rt.recheck(); // throws: discard the output above if the startup values changed during the run
  log(summarize(actionable, whatIf));
}
