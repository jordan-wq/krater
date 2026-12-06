// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Base} from "./Base.sol";
import {KraterArbExecutor} from "../../src/KraterArbExecutor.sol";

/// @notice Property: a call that succeeds never leaves less HYPE + WHYPE than before (and at least +minProfit);
///         a call that fails changes nothing.
contract KraterArbFuzzTest is Base {
    function _try(bool mintSide, uint256 size, uint256 sharePrice, uint256 minProfit, uint256 skip)
        internal
        returns (bool ok)
    {
        _setSharePrice(sharePrice);
        uint256 before = exec.hypeValue();
        bytes memory data;
        if (mintSide) {
            KraterArbExecutor.MintSell memory m = _mintParams(uint128(size));
            m.minProfit = minProfit;
            data = abi.encodeCall(exec.mintAndSell, (m));
        } else {
            KraterArbExecutor.BuyRedeem memory p = _redeemParams(uint128(size));
            p.minProfit = minProfit;
            p.skipMask = skip;
            if (skip != 0) {
                for (uint256 i; i < 3; ++i) {
                    p.legs[i].assetLimit = 1;
                }
            }
            data = abi.encodeCall(exec.buyAndRedeem, (p));
        }
        vm.prank(owner);
        (ok,) = address(exec).call(data);
        if (ok) {
            assertGe(exec.hypeValue(), before + minProfit, "success lost value");
        } else {
            assertEq(exec.hypeValue(), before, "failure moved value");
        }
        _assertUntouched();
    }

    function testFuzz_neverEndsWithLess(
        bool mintSide,
        uint256 size,
        uint256 sharePrice,
        uint256 minProfit,
        uint256 skip,
        uint256 assetPrice
    ) public {
        size = bound(size, 1, 200 ether);
        sharePrice = bound(sharePrice, 0.5e18, 6e18);
        minProfit = bound(minProfit, 1, 5 ether);
        skip = bound(skip, 0, 7);
        _price(address(aaa), 3000, 60, address(0), address(0), bound(assetPrice, 0.01e18, 4e18));
        _try(mintSide, size, sharePrice, minProfit, skip);
    }

    /// @dev Guards against a vacuous property: both outcomes are reachable on both routes.
    function test_bothOutcomesReachable() public {
        assertTrue(_try(false, 10 ether, 2e18, 1, 0));
        assertFalse(_try(false, 10 ether, 3e18, 1, 0));
        assertTrue(_try(false, 10 ether, 1e18, 1, 1), "skip path");
        assertTrue(_try(true, 4 ether, 3e18, 1, 0));
        assertFalse(_try(true, 4 ether, 2e18, 1, 0));
    }

    /// @dev Rounding: tiny and odd sizes in a break-even market must not turn into a loss.
    function testFuzz_breakEvenMarketNeverLoses(bool mintSide, uint256 size) public {
        _try(mintSide, bound(size, 1, 1e9), FAIR, 1, 0);
    }
}

contract Handler is Base {
    uint256 public successes;
    uint256 public failures;
    uint256 public lastValue;
    bool public lostValue;

    constructor() {
        setUp();
        lastValue = exec.hypeValue();
    }

    function trade(bool mintSide, uint256 size, uint256 sharePrice, uint256 minProfit) external {
        size = bound(size, 1, 80 ether);
        _setSharePrice(bound(sharePrice, 1e18, 4e18));
        minProfit = bound(minProfit, 1, 1 ether);
        uint256 before = exec.hypeValue();
        bytes memory data;
        if (mintSide) {
            KraterArbExecutor.MintSell memory m = _mintParams(uint128(size));
            m.minProfit = minProfit;
            data = abi.encodeCall(exec.mintAndSell, (m));
        } else {
            KraterArbExecutor.BuyRedeem memory p = _redeemParams(uint128(size));
            p.minProfit = minProfit;
            data = abi.encodeCall(exec.buyAndRedeem, (p));
        }
        vm.prank(owner);
        (bool ok,) = address(exec).call(data);
        if (ok) {
            ++successes;
            if (exec.hypeValue() < before + minProfit) lostValue = true;
        } else {
            ++failures;
        }
        if (exec.hypeValue() < lastValue) lostValue = true;
        lastValue = exec.hypeValue();
    }

    function passTime(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 1, 2 days));
    }

    function checkState() external view {
        _assertUntouched();
        assertLe(exec.spentToday(), exec.dailyCap());
        assertGe(exec.hypeValue(), SEED_HYPE);
    }
}

contract KraterArbInvariantTest is Base {
    Handler handler;

    function setUp() public override {
        handler = new Handler();
        targetContract(address(handler));
        bytes4[] memory selectors = new bytes4[](2);
        selectors[0] = Handler.trade.selector;
        selectors[1] = Handler.passTime.selector;
        targetSelector(FuzzSelector(address(handler), selectors));
    }

    function invariant_valueNeverFalls() public view {
        assertFalse(handler.lostValue());
        handler.checkState();
    }

    function afterInvariant() public view {
        assertGt(handler.successes(), 0, "vacuous: no trade ever succeeded");
    }
}
