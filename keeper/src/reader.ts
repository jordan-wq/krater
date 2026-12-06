import type { Abi, Address, Hex, PublicClient } from "viem";

// A deliberately small, read-only view of a chain client. It exists so that unit tests can mock the chain
// and so that no module in this package can reach a wallet or a send method.
export interface CallOpts {
  blockNumber?: bigint;
  /** eth_call `from`. Simulation only: nothing is signed or sent. */
  account?: Address;
  value?: bigint;
  stateOverride?: { address: Address; balance?: bigint }[];
}

export interface Reader {
  chainId(): Promise<number>;
  blockNumber(): Promise<bigint>;
  code(address: Address): Promise<Hex | undefined>;
  /** Plain view call, decoded. */
  read(args: { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] } & CallOpts): Promise<unknown>;
  /** eth_call of a non-view function (quoters, simulations), decoded result. */
  simulate(args: { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] } & CallOpts): Promise<unknown>;
  /** Raw eth_call; resolves true if it did not revert. */
  callSucceeds(args: { to: Address; data: Hex } & CallOpts): Promise<boolean>;
}

export function makeReader(client: PublicClient): Reader {
  const base = (o: CallOpts) => ({
    ...(o.blockNumber !== undefined ? { blockNumber: o.blockNumber } : {}),
  });
  return {
    chainId: () => client.getChainId(),
    blockNumber: () => client.getBlockNumber(),
    code: (address) => client.getCode({ address }),
    read: (a) =>
      client.readContract({
        address: a.address,
        abi: a.abi,
        functionName: a.functionName,
        args: a.args as never,
        ...base(a),
        ...(a.account ? { account: a.account } : {}),
      } as never),
    async simulate(a) {
      const r = await client.simulateContract({
        address: a.address,
        abi: a.abi,
        functionName: a.functionName,
        args: a.args as never,
        ...base(a),
        ...(a.account ? { account: a.account } : {}),
        ...(a.value !== undefined ? { value: a.value } : {}),
        ...(a.stateOverride ? { stateOverride: a.stateOverride } : {}),
      } as never);
      return (r as { result: unknown }).result;
    },
    async callSucceeds(a) {
      try {
        await client.call({
          to: a.to,
          data: a.data,
          ...base(a),
          ...(a.account ? { account: a.account } : {}),
        } as never);
        return true;
      } catch {
        return false;
      }
    },
  };
}
