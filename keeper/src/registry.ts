import { keccak256, stringToHex, zeroAddress, type Address, type Hex } from "viem";
import { factoryAbi, launchRouterAbi, registryAbi, stateViewAbi, v4QuoterAbi } from "./abis.js";
import { CHAIN_ID, PINNED, REGISTRY, REQUIRED_KEYS, type RegistryKey } from "./pinned.js";
import { CODEHASH_PINS, PROXY_SLOTS, SLOT_PINS, type ProxySlots } from "./codehashes.js";
import type { Reader } from "./reader.js";
import { mapLimit } from "./util.js";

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
  /** keccak256 of the code seen at each address, by name (hooks as "hook:<address>"). */
  codehashes: Readonly<Record<string, Hex>>;
  /** ERC-1967 slots seen at each address, by name, as "implementation,admin,beacon". */
  slots: Readonly<Record<string, string>>;
}

export interface ResolveOptions {
  /** Expected code hashes by name. Defaults to the recorded pins; `{}` disables the comparison (unit tests only). */
  codehashPins?: Readonly<Record<string, Hex>>;
  /**
   * Expected ERC-1967 slots by name; a name that is absent must have all three EMPTY. Defaults to the recorded pins;
   * `null` disables the comparison (only for deriving the pins).
   */
  slotPins?: Readonly<Record<string, ProxySlots>> | null;
  /** Contracts checked at the same time. Default 1: one after another. Every check is made either way. */
  concurrency?: number;
}

const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Startup checks (ADR 0001 acceptance criterion 1). Throws StartupCheckError on the first failure: the keeper must
 * refuse to run. Addresses resolve from Montra's registry only; the two that are not in it (WHYPE, StateView)
 * are pinned from Kinetiq's page and cross-checked on chain.
 */
export async function resolveRegistry(r: Reader, o: ResolveOptions = {}): Promise<Resolved> {
  const pins = o.codehashPins ?? CODEHASH_PINS;
  const slotPins = o.slotPins === undefined ? SLOT_PINS : o.slotPins;
  const limit = o.concurrency ?? 1;
  const codehashes: Record<string, Hex> = {};
  const slots: Record<string, string> = {};
  /** Requires code at `address`, records its hash and compares it with the pin for `name` if there is one. */
  const requireCode = async (name: string, address: Address, missing: string): Promise<void> => {
    const c = await r.code(address);
    if (!c || c === "0x") throw new StartupCheckError(missing);
    const h = keccak256(c);
    codehashes[name] = h;
    const pin = pins[name];
    if (pin && !eq(pin, h)) throw new StartupCheckError(`${name} ${address} code hash ${h} != pinned ${pin} (upgrade or wrong chain: re-derive and review)`);

    // A proxy keeps its code while its behaviour changes: pin where it points as well.
    const seen = {} as ProxySlots;
    for (const [field, slot] of Object.entries(PROXY_SLOTS) as [keyof ProxySlots, Hex][]) {
      const word = await r.storageAt(address, slot);
      seen[field] = `0x${word.slice(2).padStart(64, "0").slice(24)}` as Address;
      const want = slotPins === null ? undefined : (slotPins[name]?.[field] ?? zeroAddress);
      if (want !== undefined && !eq(want, seen[field]))
        throw new StartupCheckError(`${name} ${address} ${field} slot is ${seen[field]}, expected ${want} (upgrade: re-derive and review)`);
    }
    slots[name] = Object.values(seen).join(",").toLowerCase();
    if (!name.startsWith("impl:") && !eq(seen.implementation, zeroAddress))
      await requireCode(`impl:${name}`, seen.implementation, `${name} implementation ${seen.implementation} has no code`);
  };
  const chainId = await r.chainId();
  if (chainId !== CHAIN_ID) throw new StartupCheckError(`chain id is ${chainId}, expected ${CHAIN_ID}`);

  await requireCode("registry", REGISTRY, `no code at registry ${REGISTRY}`);

  const addresses = {} as Record<RegistryKey, Address>;
  await mapLimit(REQUIRED_KEYS, limit, async (key) => {
    const a = (await r.read({
      address: REGISTRY,
      abi: registryAbi,
      functionName: "get",
      args: [stringToHex(key, { size: 32 })],
    })) as Address;
    if (eq(a, zeroAddress)) throw new StartupCheckError(`registry key "${key}" is unset`);
    await requireCode(key, a, `registry key "${key}" -> ${a} has no code`);
    addresses[key] = a;
  });

  // The registry's PoolManager must equal the one on Kinetiq's and Uniswap's pages.
  if (!eq(addresses.poolManager, PINNED.poolManager))
    throw new StartupCheckError(`registry poolManager ${addresses.poolManager} != pinned ${PINNED.poolManager}`);

  // Every helper that touches pools must point at that same PoolManager.
  const pmChecks: [string, Address, Parameters<Reader["read"]>[0]["abi"]][] = [
    ["quoter", addresses.quoter, v4QuoterAbi],
    ["router", addresses.router, launchRouterAbi],
    ["stateView", PINNED.stateView, stateViewAbi],
  ];
  await mapLimit(pmChecks, limit, async ([name, addr, abi]) => {
    if (name === "stateView") await requireCode(name, addr, `${name} ${addr} has no code`);
    let pm: Address;
    try {
      pm = (await r.read({ address: addr, abi, functionName: "poolManager" })) as Address;
    } catch (e) {
      throw new StartupCheckError(`${name}.poolManager() failed: ${(e as Error).message.split("\n")[0]}`);
    }
    if (!eq(pm, addresses.poolManager)) throw new StartupCheckError(`${name}.poolManager() ${pm} != registry poolManager`);
  });

  const whype = (await r.read({ address: addresses.compositeFactory, abi: factoryAbi, functionName: "wrapped" })) as Address;
  if (!eq(whype, PINNED.whype)) throw new StartupCheckError(`factory wrapped() ${whype} != pinned WHYPE ${PINNED.whype}`);

  await requireCode("whype", whype, `WHYPE ${whype} has no code`);

  let count: bigint;
  try {
    count = (await r.read({ address: addresses.compositeFactory, abi: factoryAbi, functionName: "count" })) as bigint;
  } catch (e) {
    throw new StartupCheckError(`factory count() failed: ${(e as Error).message.split(String.fromCharCode(10))[0]}`);
  }
  if (count <= 0n) throw new StartupCheckError("factory count() is 0");

  const hooks = (await r.read({ address: REGISTRY, abi: registryAbi, functionName: "hooks" })) as Address[];
  if (hooks.length === 0) throw new StartupCheckError("registry hooks() is empty");
  if (new Set(hooks.map((h) => h.toLowerCase())).size !== hooks.length) throw new StartupCheckError("registry hooks() has duplicates");
  await mapLimit(hooks, limit, async (h) => {
    if (eq(h, zeroAddress)) throw new StartupCheckError("registry hooks() contains the zero address");
    await requireCode(`hook:${h.toLowerCase()}`, h, `hook ${h} has no code`);
  });
  return {
    registry: REGISTRY,
    chainId,
    addresses,
    stateView: PINNED.stateView,
    whype,
    hooks: new Set(hooks.map((h) => h.toLowerCase())),
    codehashes,
    slots,
  };
}

/** Throws if two resolutions disagree (re-check over time, or a second RPC). */
export function assertSameResolution(a: Resolved, b: Resolved, what: string): void {
  const flat = (x: Resolved) => ({
    chainId: String(x.chainId),
    whype: x.whype.toLowerCase(),
    stateView: x.stateView.toLowerCase(),
    hooks: [...x.hooks].sort().join(","),
    ...Object.fromEntries(Object.entries(x.addresses).map(([k, v]) => [`address ${k}`, v.toLowerCase()])),
    ...Object.fromEntries(Object.entries(x.codehashes).map(([k, v]) => [`codehash ${k}`, v.toLowerCase()])),
    ...Object.fromEntries(Object.entries(x.slots).map(([k, v]) => [`proxy slots ${k}`, v])),
  }) as Record<string, string>;
  const l = flat(a);
  const r = flat(b);
  for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
    if (l[k] !== r[k]) throw new StartupCheckError(`${what}: ${k} differs (${l[k] ?? "missing"} vs ${r[k] ?? "missing"})`);
  }
}
