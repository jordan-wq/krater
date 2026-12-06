import { parseAbi } from "viem";

// Minimal ABI fragments. Sources:
// - Registry, LaunchRouter, QuoteRegistry, LaunchLens: https://montramarkets.xyz/docs/abis.json (read 2026-12-06)
// - Composite, CompositeFactory: https://composites.montramarkets.xyz/docs/integrate and /docs/contracts
// - Uniswap v4 Quoter / StateView: Uniswap v4 periphery interfaces (read-only fragments)

export const registryAbi = parseAbi([
  "function get(bytes32 key) view returns (address)",
  "function hooks() view returns (address[])",
  "function isKnownHook(address hook) view returns (bool)",
]);

export const factoryAbi = parseAbi([
  "function isComposite(address composite) view returns (bool)",
  "function indexOf(address composite) view returns (uint256)",
  "function count() view returns (uint256)",
  "function wrapped() view returns (address)",
]);

export const compositeAbi = parseAbi([
  "function assets() view returns (address[])",
  "function claimMask() view returns (uint256)",
  "function previewMint(uint256 shares) view returns (uint256[] amountsIn)",
  "function previewRedeem(uint256 shares) view returns (uint256[] amountsOut)",
  "function redeem(uint256 shares, address to, uint256 skipMask, uint256[] minOut) returns (uint256[] amountsOut)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function wrapped() view returns (address)",
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

const KEY = "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }";

export const launchRouterAbi = parseAbi([
  KEY,
  "struct ExactIn { PoolKey key; bool zeroForOne; uint128 amountIn; uint128 minAmountOut; address recipient; uint256 deadline; }",
  "function poolManager() view returns (address)",
  "function quoteExactIn(PoolKey key, bool zeroForOne, uint128 amountIn) returns (uint256)",
  "function swapExactIn(ExactIn s) payable returns (uint256 amountOut)",
]);

export const v4QuoterAbi = parseAbi([
  KEY,
  "struct QuoteSingle { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteSingle params) returns (uint256 amountOut, uint256 gasEstimate)",
  "function quoteExactOutputSingle(QuoteSingle params) returns (uint256 amountIn, uint256 gasEstimate)",
  "function poolManager() view returns (address)",
]);

export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)",
  "function poolManager() view returns (address)",
]);

// Montra launch token: poolId() and hook() are read from the token; poolKey(poolId) from the hook.
export const launchTokenAbi = parseAbi([
  "function poolId() view returns (bytes32)",
  "function hook() view returns (address)",
]);
export const launchHookAbi = parseAbi([
  KEY,
  "function poolKey(bytes32 poolId) view returns (PoolKey)",
]);

export const launchLensAbi = parseAbi([
  "function buyFeeSchedule(address hook, bytes32 poolId) view returns (uint24 startPips, uint24 endPips, uint40 startsAt, uint40 endsAt, uint24 nowPips)",
  "function earnedMany(address token, address[] holders) view returns (uint256[] amounts)",
]);

export const quoteRegistryAbi = parseAbi([
  "function count() view returns (uint256)",
  "function at(uint256 index) view returns (address)",
  "function get(address asset) view returns ((bool enabled, bool exists, uint8 decimals, int24 defaultTickSpacing, string symbol) q)",
]);
