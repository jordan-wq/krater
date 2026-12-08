// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {PoolKey} from "./IExternal.sol";

// Minimal interfaces written for Krater from public function signatures. No third-party source is copied.

/// @dev Same ABI layout as Uniswap v4's ModifyLiquidityParams.
struct ModifyLiquidityParams {
    int24 tickLower;
    int24 tickUpper;
    int256 liquidityDelta;
    bytes32 salt;
}

interface IPoolManagerLiquidity {
    function initialize(PoolKey calldata key, uint160 sqrtPriceX96) external returns (int24 tick);
    function modifyLiquidity(PoolKey calldata key, ModifyLiquidityParams calldata params, bytes calldata hookData)
        external
        returns (int256 callerDelta, int256 feesAccrued);
    function extsload(bytes32 slot) external view returns (bytes32 value);
}

/// @dev Montra LaunchHook. `updateRecipient`, `lowerTotalFee` and `lockFee` are left out on purpose: the pot must never
///      be able to call them.
interface ILaunchFees {
    function recipientOf(bytes32 poolId) external view returns (address);
    function quoteOf(bytes32 poolId) external view returns (address);
    function poolKey(bytes32 poolId) external view returns (PoolKey memory);
    function claim(bytes32 poolId, address to) external returns (uint256 amount);
}

/// @dev Montra FeeSplitter. `rotate` is left out on purpose.
interface IFeeSplitter {
    function recipients() external view returns (address[] memory);
    function shares() external view returns (uint16[] memory);
    function owed(address recipient) external view returns (uint256);
    function distribute() external returns (uint256 amount);
    function collect(address to, uint256 amount) external returns (uint256);
}

interface ITotalSupply {
    function totalSupply() external view returns (uint256);
}

/// @dev KraterBurn and KraterGas name the KraterPour they belong to.
interface IPourPart {
    function pour() external view returns (address);
}

/// @dev Montra's launch token.
interface IBurnable {
    function burn(uint256 amount) external;
}
