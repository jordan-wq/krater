import { forkUrl, rpcUrl } from "./chains.js";
import { OnchainPriceSource } from "./pricing/onchain.js";
import { makeReader, readOnlyClient, type Reader } from "./reader.js";
import { assertSameResolution, resolveRegistry, type Resolved, type ResolveOptions } from "./registry.js";
import { endpointKey, isLocalUrl, rpcHost } from "./util.js";
import { ValueCalculator } from "./value.js";
import { loadSitePools } from "./sitepools.js";

export type Target = "fork" | "rpc";

/** The target must be chosen explicitly: a keeper must never end up on a local fork (or the public RPC) by default. */
export function parseTarget(v: string | undefined): Target {
  if (v === "fork" || v === "rpc") return v;
  throw new Error(v ? `unknown target "${v}": use fork or rpc` : "no target: pass --target fork|rpc or set KEEPER_TARGET");
}

/**
 * Dry-run guard. This package contains no wallet, key or signing code, so there is no live mode to enable.
 * DRY_RUN must be unset or "true"; anything else refuses to start.
 */
export function assertDryRun(env: NodeJS.ProcessEnv = process.env): void {
  const v = (env.DRY_RUN ?? "true").trim().toLowerCase();
  if (v !== "true") {
    throw new Error(`DRY_RUN=${env.DRY_RUN}: refusing. This package is read-only and has no live mode; live trading needs the founder's approval in chat.`);
  }
}

/** On the public RPC a head block older than this (local clock) makes quotes unpriceable. Not applied to forks. */
export const RPC_MAX_HEAD_AGE_SEC = 60;

export interface Runtime {
  reader: Reader;
  resolved: Resolved;
  calc: ValueCalculator;
  source: OnchainPriceSource;
  /** RPC host only; the full URL is never kept or printed. */
  host: string;
  maxHeadAgeSec: number | undefined;
  crossChecked: boolean;
  /** Re-runs every startup check (and the second-RPC comparison); throws if anything changed or fails. */
  recheck(): Promise<void>;
}

export interface BootOverrides extends ResolveOptions {
  reader?: Reader;
  crossReader?: Reader;
  /** Measuring tools only: see `OnchainOptions.pinnedReading`. */
  pinnedReading?: boolean;
}

export function readerFor(url: string, timeout: number): Reader {
  // Public Elysium RPC batches are limited to 4 (docs/REFERENCE.md): no JSON-RPC batching here, calls are paced by the caller.
  const client = readOnlyClient(url, { retryCount: 0, timeout });
  return makeReader(client as never, { maxRequests: 200_000, windowMs: 3_600_000, retries: 2 });
}

export async function boot(target: Target, env: NodeJS.ProcessEnv = process.env, o: BootOverrides = {}): Promise<Runtime> {
  assertDryRun(env);
  const url = target === "fork" ? forkUrl(env) : rpcUrl(env);
  // The fork target skips the wall-clock staleness check, so it must never be pointed at a real endpoint.
  if (target === "fork" && !isLocalUrl(url)) throw new Error(`--target fork needs a local URL (127.0.0.1, localhost or [::1]), got host ${rpcHost(url)}`);
  const timeout = target === "fork" ? 30_000 : 15_000;
  const reader = o.reader ?? readerFor(url, timeout);
  const crossUrl = env.ELYSIUM_CROSSCHECK_RPC_URL?.trim();
  if (crossUrl) {
    const [a, b] = [endpointKey(url), endpointKey(crossUrl)];
    if (a === null || b === null) throw new Error("ELYSIUM_CROSSCHECK_RPC_URL or the primary RPC URL cannot be parsed");
    if (a === b) throw new Error("ELYSIUM_CROSSCHECK_RPC_URL is on the same host as the primary: not a cross-check");
  }
  const cross = o.crossReader ?? (crossUrl ? readerFor(crossUrl, timeout) : undefined);

  const check = async () => {
    const resolved = await resolveRegistry(reader, o); // throws StartupCheckError: the keeper refuses to run
    if (cross) assertSameResolution(resolved, await resolveRegistry(cross, o), "second RPC disagrees");
    return resolved;
  };
  const resolved = await check();

  const maxHeadAgeSec = target === "rpc" ? RPC_MAX_HEAD_AGE_SEC : undefined;
  const source = new OnchainPriceSource(
    reader,
    {
      quoter: resolved.addresses.quoter,
      router: resolved.addresses.router,
      lens: resolved.addresses.lens,
      stateView: resolved.stateView,
      whype: resolved.whype,
      hooks: resolved.hooks,
    },
    { ...(maxHeadAgeSec === undefined ? {} : { maxHeadAgeSec }), ...(o.pinnedReading ? { pinnedReading: true } : {}) },
  );
  const calc = new ValueCalculator(
    reader,
    { stateView: resolved.stateView, quoter: resolved.addresses.quoter, lens: resolved.addresses.lens },
    source,
    target === "fork" ? 8 : 3,
    loadSitePools(), // throws if missing or malformed: no pool list, no run
  );
  return {
    reader,
    resolved,
    calc,
    source,
    host: rpcHost(url),
    maxHeadAgeSec,
    crossChecked: cross !== undefined,
    recheck: async () => assertSameResolution(resolved, await check(), "startup values changed since boot"),
  };
}

/** Re-run the checks on a timer. `onFail` must stop the keeper. Returns a function that stops the timer. */
export function startRecheckTimer(rt: Pick<Runtime, "recheck">, intervalMs: number, onFail: (e: unknown) => void): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    rt.recheck().catch(onFail).finally(() => (running = false));
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
