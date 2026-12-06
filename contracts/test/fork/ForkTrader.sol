// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {IPoolManager, PoolKey, SwapParams} from "../../src/interfaces/IExternal.sol";
import {KraterArbExecutor} from "../../src/KraterArbExecutor.sol";

interface IERC20Like {
    function transfer(address, uint256) external;
}

/// @dev Test-only market mover: swaps on the forked PoolManager to create price gaps. Never deployed anywhere.
contract ForkTrader {
    IPoolManager immutable pm;

    constructor(IPoolManager pm_) {
        pm = pm_;
    }

    receive() external payable {}

    function swap(KraterArbExecutor.Hop[] memory path, bool buying, bool exactOut, uint256 amount)
        public
        returns (uint256 result)
    {
        result = abi.decode(pm.unlock(abi.encode(path, buying, exactOut, amount)), (uint256));
    }

    function call(address target, bytes memory data, uint256 value) external returns (bytes memory) {
        (bool ok, bytes memory ret) = target.call{value: value}(data);
        require(ok, "ForkTrader call");
        return ret;
    }

    /// @dev buying: HYPE -> end of path. Otherwise end of path -> HYPE. Returns the other side's amount.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(pm));
        (KraterArbExecutor.Hop[] memory path, bool buying, bool exactOut, uint256 amount) =
            abi.decode(data, (KraterArbExecutor.Hop[], bool, bool, uint256));
        address end = path[path.length - 1].currency;
        uint256 cur = amount;
        if (buying && !exactOut) {
            for (uint256 j; j < path.length; ++j) {
                (, cur) = _swap(j == 0 ? address(0) : path[j - 1].currency, path[j].currency, path[j], -int256(cur));
            }
            _pay(address(0), amount);
            pm.take(end, address(this), cur);
        } else if (buying) {
            for (uint256 j = path.length; j != 0; --j) {
                (cur,) =
                    _swap(j == 1 ? address(0) : path[j - 2].currency, path[j - 1].currency, path[j - 1], int256(cur));
            }
            _pay(address(0), cur);
            pm.take(end, address(this), amount);
        } else {
            for (uint256 j = path.length; j != 0; --j) {
                (, cur) =
                    _swap(path[j - 1].currency, j == 1 ? address(0) : path[j - 2].currency, path[j - 1], -int256(cur));
            }
            _pay(end, amount);
            pm.take(address(0), address(this), cur);
        }
        return abi.encode(cur);
    }

    function _pay(address currency, uint256 amount) private {
        pm.sync(currency);
        if (currency == address(0)) {
            pm.settle{value: amount}();
        } else {
            IERC20Like(currency).transfer(address(pm), amount);
            pm.settle();
        }
    }

    function _swap(address tokenIn, address tokenOut, KraterArbExecutor.Hop memory h, int256 spec)
        private
        returns (uint256 paid, uint256 received)
    {
        bool z = tokenIn < tokenOut;
        PoolKey memory key = PoolKey(z ? tokenIn : tokenOut, z ? tokenOut : tokenIn, h.fee, h.tickSpacing, h.hooks);
        int256 d =
            pm.swap(key, SwapParams(z, spec, z ? 4295128740 : 1461446703485210103287273052203988822378723970341), "");
        (int128 i, int128 o) = z ? (int128(d >> 128), int128(d)) : (int128(d), int128(d >> 128));
        paid = uint256(-int256(i));
        received = uint256(int256(o));
    }
}

struct LiquidityParams {
    int24 tickLower;
    int24 tickUpper;
    int256 liquidityDelta;
    bytes32 salt;
}

interface IPoolSetup {
    function initialize(PoolKey calldata key, uint160 sqrtPriceX96) external returns (int24);
    function modifyLiquidity(PoolKey calldata key, LiquidityParams calldata params, bytes calldata hookData)
        external
        returns (int256 callerDelta, int256 feesAccrued);
}

/// @dev Test-only: opens a native/token pool on the fork and adds full-range liquidity. Never deployed anywhere.
contract ForkSeeder {
    IPoolManager immutable pm;

    constructor(IPoolManager pm_) {
        pm = pm_;
    }

    function seed(PoolKey calldata key, uint160 sqrtPriceX96, int256 liquidity) external {
        IPoolSetup(address(pm)).initialize(key, sqrtPriceX96);
        pm.unlock(abi.encode(key, liquidity));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(pm));
        (PoolKey memory key, int256 liquidity) = abi.decode(data, (PoolKey, int256));
        (int256 d,) =
            IPoolSetup(address(pm)).modifyLiquidity(key, LiquidityParams(-887220, 887220, liquidity, bytes32(0)), "");
        pm.sync(address(0));
        pm.settle{value: uint256(-int256(int128(d >> 128)))}();
        pm.sync(key.currency1);
        IERC20Like(key.currency1).transfer(address(pm), uint256(-int256(int128(d))));
        pm.settle();
        return "";
    }
}
