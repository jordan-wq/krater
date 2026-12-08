import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createTestClient, encodeDeployData, encodeFunctionData, http, parseAbi, publicActions, stringToHex, zeroHash, type Abi, type Address, type Hex } from "viem";
import { expect } from "vitest";
import { elysiumMainnet } from "../src/chains.js";
import { REGISTRY } from "../src/pinned.js";
import { isLocalUrl } from "../src/util.js";

// A launch that pays KraterPour, with Montra's contracts, on a fork that the tests change.
const url = process.env.ELYSIUM_FORK_MUT_URL;
export const on = process.env.ELYSIUM_FORK === "true" && !!url && isLocalUrl(url);

const registryAbi = parseAbi(["function get(bytes32) view returns (address)"]);
const launchAbi = parseAbi([
  "struct Socials { string telegram; string twitter; string discord; string website; string extra; }",
  "struct Profile { string logo; string description; Socials socials; }",
  "struct Permit { uint256 deadline; uint8 v; bytes32 r; bytes32 s; }",
  "struct Launch { string name; string symbol; string metadataURI; Profile profile; uint256 configId; uint256 supply; bytes32 salt; address[] feeRecipients; uint16[] feeShares; uint256 firstBuyAmount; uint256 firstBuyMinOut; Permit permit; }",
  "function launch(Launch p) payable returns (address token, bytes32 poolId)",
  "function launchFee() view returns (uint256)",
]);
export const tokenAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)",
  "function approve(address,uint256) returns (bool)",
  "function hook() view returns (address)",
]);

/** `which` basket of the snapshot, its first price, and the HYPE of the first buy, which makes the fees. */
export async function setup(which: number, price: bigint, firstBuy: bigint) {
  const c = createTestClient({ mode: "anvil", chain: elysiumMainnet(url!), transport: http(url!, { timeout: 120_000 }) }).extend(publicActions);
  await c.mine({ blocks: 1 }); // anvil cannot run calls on the forked block itself
  const send = async (from: Address, to: Address | undefined, data: Hex, value = 0n) => {
    await c.impersonateAccount({ address: from });
    const hash = (await c.request({ method: "eth_sendTransaction", params: [{ from, to, data, gas: "0x1c9c380", value: `0x${value.toString(16)}` }] } as never)) as Hex;
    const r = await c.waitForTransactionReceipt({ hash });
    expect(r.status).toBe("success");
    return r;
  };
  const person = async (n: number) => {
    const a = `0x${(0xabc000 + n).toString(16).padStart(40, "7")}` as Address;
    await c.setBalance({ address: a, value: 10n ** 21n });
    return a;
  };
  const [team, admin, operator, x, y, small] = [await person(1), await person(2), await person(3), await person(4), await person(5), await person(6)];
  const get = (k: string) => c.readContract({ address: REGISTRY, abi: registryAbi, functionName: "get", args: [stringToHex(k, { size: 32 })] });
  const [launches, factory] = [await get("factory"), await get("compositeFactory")];

  const artifact = (name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../contracts/out/${name}.sol/${name}.json`, import.meta.url)), "utf8")) as { abi: Abi; bytecode: { object: Hex } };
  const deploy = async (name: string, args: unknown[]) => {
    const a = artifact(name);
    return (await send(team, undefined, encodeDeployData({ abi: a.abi, bytecode: a.bytecode.object, args }))).contractAddress!;
  };
  const art = artifact("KraterPour");
  const pour = await deploy("KraterPour", [admin, operator, factory, REGISTRY, 3600n, 1500n, 10n ** 16n, 10_000n * 10n ** 18n]);
  const filler = await deploy("PourFiller", [pour]);
  const burner = await deploy("KraterBurn", [pour, 25n * 10n ** 16n]);
  const gasTank = await deploy("KraterGas", [pour, 5n * 10n ** 9n, 10n ** 18n]);
  const call = (from: Address, functionName: string, args: unknown[]) => send(from, pour, encodeFunctionData({ abi: art.abi, functionName, args }));

  // Config 1: paired with HYPE, 2% fee (checked by the Foundry fork tests).
  const p = {
    name: "Stand-in", symbol: "STANDIN", metadataURI: "", profile: { logo: "", description: "", socials: { telegram: "", twitter: "", discord: "", website: "", extra: "" } },
    configId: 1n, supply: 0n, salt: `0x${Date.now().toString(16).padStart(64, "0")}` as Hex,
    feeRecipients: [pour, burner, team, gasTank], feeShares: [8000, 1000, 900, 100],
    firstBuyAmount: firstBuy, firstBuyMinOut: 0n, permit: { deadline: 0n, v: 0, r: zeroHash, s: zeroHash },
  };
  const cfg = parseAbi(["function getConfig(uint256) view returns ((uint256 moduleSetId, address quote, uint256 baseSupply, int24 tickSpacing, int24 startTick, uint24 graduationTicks, uint24 lpLineTicks, uint24 totalFeePips, uint24 totalFeeMinPips, uint24 protocolFeePips, uint24 lpFeePips, uint24 earlyBuyFeeStartPips, uint32 earlyBuyFeeWindow, address liquidityPolicy, bool liquiditySealed, uint32 streamDuration, uint16 pushBountyBps, uint128 pushFloor, bool enabled, bool exists))"]);
  p.supply = (await c.readContract({ address: launches, abi: cfg, functionName: "getConfig", args: [1n] })).baseSupply;
  const value = (await c.readContract({ address: launches, abi: launchAbi, functionName: "launchFee" })) + p.firstBuyAmount;
  const sim = await c.simulateContract({ address: launches, abi: launchAbi, functionName: "launch", args: [p], value, account: team });
  const launched = await send(team, launches, encodeFunctionData({ abi: launchAbi, functionName: "launch", args: [p] }), value);
  const [token, poolId] = sim.result;

  const hook = await c.readContract({ address: token, abi: tokenAbi, functionName: "hook" });
  await call(admin, "wire", [hook, poolId, token, burner, gasTank]);
  const snapshot = JSON.parse(readFileSync(fileURLToPath(new URL("../../deployments/composites.elysium-99901.snapshot.json", import.meta.url)), "utf8")) as { composites: { composite: Address }[] };
  const basket = snapshot.composites[which]!.composite;
  await call(admin, "proposeBasket", [basket, price]);
  const move = (from: Address, to: Address, amount: bigint) => send(from, token, encodeFunctionData({ abi: tokenAbi, functionName: "transfer", args: [to, amount] }));
  return { c, send, call, move, team, admin, operator, x, y, small, pour, filler, burner, gasTank, token, basket, fromBlock: launched.blockNumber };
}
