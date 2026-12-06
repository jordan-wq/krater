// Simulation of contracts/KraterArbExecutor with eth_call state overrides. The executor is NOT deployed: its runtime
// code is obtained by running the compiled creation code in an eth_call (so immutables and constructor checks are real),
// then placed at a placeholder address together with the storage a configured deployment would have. Nothing is sent.
import { readFileSync } from "node:fs";
import {
  concatHex,
  decodeErrorResult,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeDeployData,
  encodeFunctionData,
  keccak256,
  parseAbi,
  toHex,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import type { Reader, StateOverrideEntry } from "../reader.js";

/** Placeholders. No one holds keys for them; they only exist inside eth_call. */
export const SIM_EXECUTOR: Address = "0x4b7261746572000000000000000000000000e8ec";
export const SIM_OWNER: Address = "0x4b726174657200000000000000000000000000a1";
export const SIM_OPERATOR: Address = "0x4b726174657200000000000000000000000000b2";

/** Storage slots, from `forge inspect KraterArbExecutor storageLayout`. Checked by a test against the built artifact. */
export const SLOTS = { operator: 1n, allowedComposite: 2n, perTradeCap: 3n, dailyCap: 4n } as const;

const NODE_INTERFACE: Address = "0x00000000000000000000000000000000000000C8";
const nodeInterfaceAbi = parseAbi([
  "function gasEstimateComponents(address to, bool contractCreation, bytes data) payable returns (uint64 gasEstimate, uint64 gasEstimateForL1, uint256 baseFee, uint256 l1BaseFeeEstimate)",
]);

export interface ExecHop {
  currency: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
  limit: bigint;
}
export interface ExecLeg {
  path: ExecHop[];
  assetLimit: bigint;
}
export interface BuyRedeemParams {
  composite: Address;
  hypeIn: bigint;
  minShares: bigint;
  skipMask: bigint;
  harvest: boolean;
  legs: ExecLeg[];
  minProfit: bigint;
  deadline: bigint;
}
export interface MintSellParams {
  composite: Address;
  shares: bigint;
  minHypeOut: bigint;
  legs: ExecLeg[];
  minProfit: bigint;
  deadline: bigint;
}
export type ExecCall = { fn: "buyAndRedeem"; params: BuyRedeemParams } | { fn: "mintAndSell"; params: MintSellParams };

export interface Artifact {
  abi: Abi;
  bytecode: Hex;
}

const ARTIFACT_URL = new URL("../../../contracts/out/KraterArbExecutor.sol/KraterArbExecutor.json", import.meta.url);
const ABI_URL = new URL("../../../contracts/abi/KraterArbExecutor.json", import.meta.url);

export function loadArtifact(): Artifact {
  let built: { bytecode: { object: Hex } };
  try {
    built = JSON.parse(readFileSync(ARTIFACT_URL, "utf8")) as typeof built;
  } catch {
    throw new Error("contracts/out/KraterArbExecutor.sol/KraterArbExecutor.json not found: run `forge build` in contracts/");
  }
  return { abi: JSON.parse(readFileSync(ABI_URL, "utf8")) as Abi, bytecode: built.bytecode.object };
}

export function encodeExecCall(abi: Abi, call: ExecCall): Hex {
  return encodeFunctionData({ abi, functionName: call.fn, args: [call.params] });
}

const word = (v: bigint): Hex => toHex(v, { size: 32 });
export const mappingSlot = (key: Address, slot: bigint): Hex =>
  keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [key, slot]));

export interface SimEnv {
  composite: Address;
  /** Native HYPE the simulated executor holds. */
  balance: bigint;
  perTradeCap: bigint;
  /** What is left of the daily cap. */
  dailyCap: bigint;
}

export function executorOverride(runtime: Hex, e: SimEnv): StateOverrideEntry[] {
  return [
    {
      address: SIM_EXECUTOR,
      code: runtime,
      balance: e.balance,
      stateDiff: [
        { slot: word(SLOTS.operator), value: word(BigInt(SIM_OPERATOR)) },
        { slot: mappingSlot(e.composite, SLOTS.allowedComposite), value: word(1n) },
        { slot: word(SLOTS.perTradeCap), value: word(e.perTradeCap) },
        { slot: word(SLOTS.dailyCap), value: word(e.dailyCap) },
      ],
    },
  ];
}

export type SimOutcome =
  /** The route succeeds; `profit` is the executor's native + WHYPE balance delta, as the contract measured it. */
  | { ok: true; profit: bigint }
  /** The profit guard fired: `gross` is the measured delta (end - start), usually negative. */
  | { ok: false; kind: "profit-guard"; gross: bigint }
  | { ok: false; kind: "revert"; error: string };

export interface GasQuote {
  /** eth_estimateGas, plus the configured L1 extra. */
  gasUnits: bigint;
  /** Arbitrum NodeInterface L1 component, or null where it cannot be read (anvil has no NodeInterface). */
  l1Gas: bigint | null;
  gasPrice: bigint;
}

export interface Simulator {
  run(call: ExecCall, env: SimEnv, block: bigint): Promise<SimOutcome>;
  gas(call: ExecCall, env: SimEnv, block: bigint): Promise<GasQuote>;
}

export function decodeRevert(abi: Abi, data: Hex, message: string): SimOutcome & { ok: false } {
  if (data !== "0x") {
    try {
      const d = decodeErrorResult({ abi, data });
      const args = (d.args ?? []) as readonly unknown[];
      if (d.errorName === "ProfitTooSmall") {
        const [start, end] = args as [bigint, bigint, bigint];
        return { ok: false, kind: "profit-guard", gross: end - start };
      }
      return { ok: false, kind: "revert", error: `${d.errorName}(${args.map(String).join(", ")})`.slice(0, 200) };
    } catch {
      return { ok: false, kind: "revert", error: `unrecognised revert data ${data.slice(0, 74)}` };
    }
  }
  return { ok: false, kind: "revert", error: message || "reverted without data" };
}

export interface OverrideSimulatorDeps {
  reader: Reader;
  artifact: Artifact;
  poolManager: Address;
  factory: Address;
  registry: Address;
  /** Extra gas units added to every estimate (an L1 share the node leaves out). */
  l1GasExtra?: bigint;
}

export class OverrideSimulator implements Simulator {
  private runtime: Promise<Hex> | undefined;
  constructor(private readonly d: OverrideSimulatorDeps) {}

  /** The runtime code the constructor would deploy, with immutables filled in. */
  runtimeCode(): Promise<Hex> {
    return (this.runtime ??= (async () => {
      const data = encodeDeployData({
        abi: this.d.artifact.abi,
        bytecode: this.d.artifact.bytecode,
        args: [SIM_OWNER, SIM_OWNER, this.d.poolManager, this.d.factory, this.d.registry, 0n, 0n],
      });
      const res = await this.d.reader.rawCall({ data });
      if (!res.ok || res.data === "0x") throw new Error(`executor constructor reverted in simulation: ${res.ok ? "no code returned" : res.message}`);
      return res.data;
    })());
  }

  async run(call: ExecCall, env: SimEnv, block: bigint): Promise<SimOutcome> {
    const res = await this.d.reader.rawCall({
      to: SIM_EXECUTOR,
      data: encodeExecCall(this.d.artifact.abi, call),
      account: SIM_OPERATOR,
      blockNumber: block,
      stateOverride: executorOverride(await this.runtimeCode(), env),
    });
    if (!res.ok) return decodeRevert(this.d.artifact.abi, res.data, res.message);
    // An address without code would "succeed" with no data: never read that as a profit.
    if (res.data === "0x") return { ok: false, kind: "revert", error: "empty return data: the executor code was not applied" };
    const profit = decodeFunctionResult({ abi: this.d.artifact.abi, functionName: call.fn, data: res.data }) as bigint;
    return { ok: true, profit };
  }

  async gas(call: ExecCall, env: SimEnv, block: bigint): Promise<GasQuote> {
    const data = encodeExecCall(this.d.artifact.abi, call);
    const estimate = await this.d.reader.estimateGas({
      to: SIM_EXECUTOR,
      data,
      account: SIM_OPERATOR,
      blockNumber: block,
      stateOverride: executorOverride(await this.runtimeCode(), env),
    });
    return { gasUnits: estimate + (this.d.l1GasExtra ?? 0n), l1Gas: await this.l1Component(data, block), gasPrice: await this.d.reader.gasPrice() };
  }

  /** On a Nitro node eth_estimateGas already contains this; it is reported, not added again. */
  private async l1Component(data: Hex, block: bigint): Promise<bigint | null> {
    try {
      const r = (await this.d.reader.simulate({
        address: NODE_INTERFACE,
        abi: nodeInterfaceAbi,
        functionName: "gasEstimateComponents",
        args: [SIM_EXECUTOR, false, concatHex([data])],
        blockNumber: block,
      })) as readonly [bigint, bigint, bigint, bigint];
      return r[1];
    } catch {
      return null;
    }
  }
}
