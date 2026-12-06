import { stringToHex, zeroAddress, type Address } from "viem";
import { factoryAbi, launchRouterAbi, registryAbi, stateViewAbi, v4QuoterAbi } from "./abis.js";
import { CHAIN_ID, PINNED, REGISTRY, REQUIRED_KEYS, type RegistryKey } from "./pinned.js";
import type { Reader } from "./reader.js";

export class StartupCheckError extends Error {
  constructor(message: string) {
    super(`startup check failed: ${message}`);
    this.name = "StartupCheckError";
  }
}

export interface Resolved {
  registry: Address;
  chainId: number;
  addresses: Record<RegistryKey, Address>;
  stateView: Address;
  whype: Address;
  /** Hooks Montra lists (lowercased). */
  hooks: ReadonlySet<string>;
}

const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Startup checks (ADR 0001 acceptance criterion 1). Throws StartupCheckError on the first failure: the keeper must
 * refuse to run. Addresses resolve from Montra's registry only; the two that are not in it (WHYPE, StateView)
 * are pinned from Kinetiq's page and cross-checked on chain.
 */
export async function resolveRegistry(r: Reader): Promise<Resolved> {
  const chainId = await r.chainId();
  if (chainId !== CHAIN_ID) throw new StartupCheckError(`chain id is ${chainId}, expected ${CHAIN_ID}`);

  const code = await r.code(REGISTRY);
  if (!code || code === "0x") throw new StartupCheckError(`no code at registry ${REGISTRY}`);

  const addresses = {} as Record<RegistryKey, Address>;
  for (const key of REQUIRED_KEYS) {
    const a = (await r.read({
      address: REGISTRY,
      abi: registryAbi,
      functionName: "get",
      args: [stringToHex(key, { size: 32 })],
    })) as Address;
    if (eq(a, zeroAddress)) throw new StartupCheckError(`registry key "${key}" is unset`);
    const c = await r.code(a);
    if (!c || c === "0x") throw new StartupCheckError(`registry key "${key}" -> ${a} has no code`);
    addresses[key] = a;
  }

  // The registry's PoolManager must equal the one on Kinetiq's and Uniswap's pages.
  if (!eq(addresses.poolManager, PINNED.poolManager))
    throw new StartupCheckError(`registry poolManager ${addresses.poolManager} != pinned ${PINNED.poolManager}`);

  // Every helper that touches pools must point at that same PoolManager.
  const pmChecks: [string, Address, Parameters<Reader["read"]>[0]["abi"]][] = [
    ["quoter", addresses.quoter, v4QuoterAbi],
    ["router", addresses.router, launchRouterAbi],
    ["stateView", PINNED.stateView, stateViewAbi],
  ];
  for (const [name, addr, abi] of pmChecks) {
    const sc = await r.code(addr);
    if (!sc || sc === "0x") throw new StartupCheckError(`${name} ${addr} has no code`);
    let pm: Address;
    try {
      pm = (await r.read({ address: addr, abi, functionName: "poolManager" })) as Address;
    } catch (e) {
      throw new StartupCheckError(`${name}.poolManager() failed: ${(e as Error).message.split("\n")[0]}`);
    }
    if (!eq(pm, addresses.poolManager)) throw new StartupCheckError(`${name}.poolManager() ${pm} != registry poolManager`);
  }

  const whype = (await r.read({ address: addresses.compositeFactory, abi: factoryAbi, functionName: "wrapped" })) as Address;
  if (!eq(whype, PINNED.whype)) throw new StartupCheckError(`factory wrapped() ${whype} != pinned WHYPE ${PINNED.whype}`);

  const hooks = (await r.read({ address: REGISTRY, abi: registryAbi, functionName: "hooks" })) as Address[];
  return {
    registry: REGISTRY,
    chainId,
    addresses,
    stateView: PINNED.stateView,
    whype,
    hooks: new Set(hooks.map((h) => h.toLowerCase())),
  };
}
