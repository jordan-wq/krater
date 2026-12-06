import { createPublicClient, http } from "viem";
import { elysiumMainnet, forkUrl, rpcUrl } from "./chains.js";
import { OnchainPriceSource } from "./pricing/onchain.js";
import { makeReader, type Reader } from "./reader.js";
import { resolveRegistry, type Resolved } from "./registry.js";
import { ValueCalculator } from "./value.js";

export type Target = "fork" | "rpc";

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

export interface Runtime {
  reader: Reader;
  resolved: Resolved;
  calc: ValueCalculator;
  source: OnchainPriceSource;
  url: string;
}

export async function boot(target: Target, env: NodeJS.ProcessEnv = process.env): Promise<Runtime> {
  assertDryRun(env);
  const url = target === "fork" ? forkUrl(env) : rpcUrl(env);
  // Public Elysium RPC batches are limited to 4 (docs/PRIOR_ART.md): no JSON-RPC batching here, calls are paced by the caller.
  const client = createPublicClient({ chain: elysiumMainnet(url), transport: http(url, { retryCount: 2, timeout: 30_000 }) });
  const reader = makeReader(client as never);
  const resolved = await resolveRegistry(reader); // throws StartupCheckError: the keeper refuses to run
  const source = new OnchainPriceSource(reader, {
    quoter: resolved.addresses.quoter,
    router: resolved.addresses.router,
    lens: resolved.addresses.lens,
    stateView: resolved.stateView,
    whype: resolved.whype,
    hooks: resolved.hooks,
  });
  const calc = new ValueCalculator(
    reader,
    { stateView: resolved.stateView, quoter: resolved.addresses.quoter, lens: resolved.addresses.lens },
    source,
    target === "fork" ? 8 : 3,
  );
  return { reader, resolved, calc, source, url };
}
