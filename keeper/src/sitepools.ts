// Composite pools come from the pool ids shown on Montra's site (founder instruction, 2026-12-06), not from our own
// discovery. A composite that is not listed has no pool. The file supplies ids only: no contract address is taken from
// it for calling; its composite addresses are just the lookup key for composites already confirmed by the factory.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isAddress, type Hex } from "viem";

/** Composite address (lowercased) to listed pool id (lowercased). */
export type SitePools = ReadonlyMap<string, Hex>;

export const SITE_POOLS_FILE = fileURLToPath(new URL("../../deployments/montra-site-pools.2026-12-06.json", import.meta.url));

export function parseSitePools(json: string): SitePools {
  const list = (JSON.parse(json) as { compositePools?: unknown }).compositePools;
  if (!Array.isArray(list)) throw new Error("site pool file: compositePools is not a list");
  const out = new Map<string, Hex>();
  for (const e of list as { composite?: unknown; poolId?: unknown }[]) {
    const { composite, poolId } = e;
    if (typeof composite !== "string" || !isAddress(composite, { strict: false })) throw new Error("site pool file: bad composite address");
    if (typeof poolId !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(poolId)) throw new Error(`site pool file: bad pool id for ${composite}`);
    if (out.has(composite.toLowerCase())) throw new Error(`site pool file: ${composite} is listed twice`);
    out.set(composite.toLowerCase(), poolId.toLowerCase() as Hex);
  }
  return out;
}

export const loadSitePools = (file: string = SITE_POOLS_FILE): SitePools => parseSitePools(readFileSync(file, "utf8"));
