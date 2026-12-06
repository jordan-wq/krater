import { defineChain } from "viem";

// Elysium mainnet 99901 and testnet 99801, defined here on purpose:
// viem's built-in `elysiumTestnet` is a different chain (Vulcan Forged, 1338).
export const DEFAULT_RPC = "https://rpc.elysium.kinetiq.xyz";
export const DEFAULT_FORK_URL = "http://127.0.0.1:8545";

export function rpcUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.ELYSIUM_RPC_URL?.trim() || DEFAULT_RPC;
}
export function forkUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.ELYSIUM_FORK_URL?.trim() || DEFAULT_FORK_URL;
}

export function elysiumMainnet(url: string = rpcUrl()) {
  return defineChain({
    id: 99901,
    name: "Elysium",
    nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
    rpcUrls: { default: { http: [url] } },
  });
}

export function elysiumTestnetChain(url: string = rpcUrl()) {
  return defineChain({
    id: 99801,
    name: "Elysium Testnet",
    nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
    rpcUrls: { default: { http: [url] } },
  });
}
