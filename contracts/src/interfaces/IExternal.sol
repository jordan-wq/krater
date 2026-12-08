// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

// Minimal interfaces written for Krater from public function signatures. No third-party source is copied.
// Composite and factory selectors were checked against the deployed bytecode on an Elysium fork.

/// @dev Same ABI layout as Uniswap v4's PoolKey (Currency and IHooks are addresses at the ABI level).
struct PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

/// @dev Same ABI layout as Uniswap v4's SwapParams. Negative amountSpecified means exact input.
struct SwapParams {
    bool zeroForOne;
    int256 amountSpecified;
    uint160 sqrtPriceLimitX96;
}

interface IPoolManager {
    function unlock(bytes calldata data) external returns (bytes memory);
    /// @return delta BalanceDelta: amount0 in the high 128 bits, amount1 in the low 128 bits (caller's view).
    function swap(PoolKey calldata key, SwapParams calldata params, bytes calldata hookData)
        external
        returns (int256 delta);
    function sync(address currency) external;
    function take(address currency, address to, uint256 amount) external;
    function settle() external payable returns (uint256 paid);
}

interface IComposite {
    function assets() external view returns (address[] memory);
    function claimMask() external view returns (uint256);
    function previewMint(uint256 shares) external view returns (uint256[] memory);
    function previewRedeem(uint256 shares) external view returns (uint256[] memory);
    function harvest(uint256 mask) external;
    // Return values are deliberately not declared: callers measure balances instead.
    function mint(uint256 shares, address to, uint256[] calldata maxIn) external;
    function redeem(uint256 shares, address to, uint256 skipMask, uint256[] calldata minOut) external;
}

interface ICompositeFactory {
    function isComposite(address composite) external view returns (bool);
    function wrapped() external view returns (address);
}

interface IMontraRegistry {
    function isKnownHook(address hook) external view returns (bool);
}

interface IMontraRegistryGet {
    function get(bytes32 key) external view returns (address);
}

/// @dev Montra's CompositeZapV3, written from the ABI its composites site uses (2026-12-07). Address from the registry.
interface IMontraZap {
    struct Buy {
        address composite;
        uint256 shares;
        PoolKey[][] routes;
        uint256[] maxSpend;
        address to;
        uint256 deadline;
    }

    function zapIn(Buy calldata b) external payable returns (uint256[] memory spent);
}

interface IERC20Minimal {
    function totalSupply() external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
}

interface IWrappedNative {
    function balanceOf(address account) external view returns (uint256);
    function deposit() external payable;
    function withdraw(uint256 amount) external;
}
