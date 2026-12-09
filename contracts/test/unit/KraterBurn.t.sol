// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {FeeSlot} from "../../src/FeeSlot.sol";
import {KraterBurn} from "../../src/KraterBurn.sol";
import {PoolKey, SwapParams} from "../../src/interfaces/IExternal.sol";
import {PotPoolManager} from "../mocks/PotMocks.sol";
import {Part, PourBase} from "./PourBase.sol";

contract KraterBurnTest is PourBase {
    uint160 constant SQRT_P = uint160(2400 * 2 ** 96); // 5.76 million KRATER per HYPE
    uint128 constant DEPTH = uint128(43 ether * 2400); // about what a launch starts with (fork test)

    KraterBurn burn;
    PotPoolManager pm;

    function _parts() internal override returns (address, address) {
        pm = new PotPoolManager();
        registry.setAddress("poolManager", address(pm));
        burn = new KraterBurn(pour, 0.25 ether);
        return (address(burn), address(new Part(address(pour))));
    }

    function setUp() public override {
        super.setUp();
        _pool(SQRT_P, DEPTH, 200);
        krater.mint(address(pm), 1e27);
    }

    function _k() internal view returns (PoolKey memory) {
        return _key(address(krater));
    }

    function _pool(uint160 sqrtP, uint128 depth, uint256 fee) internal {
        pm.setPool(_k(), sqrtP, depth);
        pm.setHookFee(_k(), fee);
    }

    function _go() internal returns (uint256 spent, uint256 burned) {
        vm.prank(stranger, stranger);
        return burn.buyAndBurn();
    }

    function _refuses(bytes memory why) internal {
        vm.prank(stranger, stranger);
        vm.expectRevert(why);
        burn.buyAndBurn();
    }

    function test_buysFromItsTenPercentAndBurns() public {
        _accrue(2 ether);
        uint256 supply = krater.totalSupply();
        (uint256 spent, uint256 burned) = _go();
        assertEq(spent, 0.2 ether);
        // 98% of it at 5.76 million each, less the small move.
        assertApproxEqRel(burned, 0.196 ether * 5.76e6, 0.006e18);
        assertEq(krater.totalSupply(), supply - burned);
        assertEq(krater.balanceOf(address(burn)), 0);
        assertEq(address(burn).balance, 0);
        assertEq(burn.totalSpent(), spent);
        assertEq(burn.totalBurned(), burned);
    }

    function test_smallPurchasesEveryTwentyFiveMinutes() public {
        vm.deal(address(burn), 0.6 ether);
        _go();
        assertEq(address(burn).balance, 0.35 ether);
        _skip(25 minutes - 1);
        _refuses(abi.encodeWithSelector(KraterBurn.TooSoon.selector));
        _skip(1);
        _go();
        _skip(25 minutes);
        (uint256 spent,) = _go();
        assertEq(spent, 0.1 ether);
        _skip(25 minutes);
        _refuses(abi.encodeWithSelector(KraterBurn.TooLittle.selector, 0, 0.01 ether));
    }

    function test_whatSomeoneSendsIsBurnedToo() public {
        vm.deal(address(burn), 0.1 ether);
        krater.mint(address(burn), 5 ether);
        uint256 supply = krater.totalSupply();
        (, uint256 burned) = _go();
        assertEq(krater.totalSupply(), supply - burned);
        assertEq(krater.balanceOf(address(burn)), 0);
    }

    /// @dev Right after a launch buying can cost up to 99%.
    function test_waitsWhileTheLaunchFeeIsHigh() public {
        vm.deal(address(burn), 1 ether);
        _pool(SQRT_P, DEPTH, 700);
        _refuses(abi.encodeWithSelector(KraterBurn.CannotBuy.selector));
        assertEq(address(burn).balance, 1 ether);
        assertEq(burn.lastBuy(), 0, "a failed try does not use up the interval");
        _pool(SQRT_P, DEPTH, 400);
        _go();
    }

    function test_buysLessFromAThinPool() public {
        vm.deal(address(burn), 1 ether);
        _pool(SQRT_P, DEPTH / 10, 200); // a quarter of a HYPE would move the price by 11%
        (uint256 spent,) = _go();
        assertEq(spent, 0.03125 ether);
        _skip(25 minutes);
        _pool(SQRT_P, DEPTH / 1000, 200);
        _refuses(abi.encodeWithSelector(KraterBurn.CannotBuy.selector));
    }

    /// @dev The rule behind `maxBuy`: whoever pushes the price up before a purchase and sells after it loses money, however
    ///      far they push.
    function testFuzz_frontRunningLosesMoney(uint256 push) public {
        push = bound(push, 0.01 ether, 500 ether);
        vm.deal(address(burn), 1 ether);
        uint256 out = _trade(true, push);
        vm.prank(stranger, stranger);
        try burn.buyAndBurn() {} catch {}
        uint256 back = _trade(false, out);
        assertLt(back * 98 / 100, push); // the mock takes no fee on sales; Montra does
    }

    function _trade(bool buy, uint256 amount) internal returns (uint256) {
        Mover m = new Mover(pm);
        vm.deal(address(m), buy ? amount : 0);
        if (!buy) krater.mint(address(m), amount);
        vm.deal(address(pm), 10_000 ether);
        return m.go(_k(), buy, amount);
    }

    function test_aBurnThatDoesNotLowerTheSupplyIsRefused() public {
        vm.deal(address(burn), 1 ether);
        krater.setFakeBurn(true);
        _refuses(abi.encodeWithSelector(KraterBurn.BadFill.selector));
    }

    function test_onlyWalletsAndNoOneElseGetsIn() public {
        vm.deal(address(burn), 1 ether);
        vm.prank(stranger);
        vm.expectRevert(FeeSlot.OnlyWallets.selector);
        burn.buyAndBurn();
        vm.expectRevert(FeeSlot.NotReady.selector);
        burn.buyForSelf(1 ether);
        bytes memory data = abi.encode(_k(), 1 ether);
        vm.expectRevert(KraterBurn.BadCallback.selector);
        burn.unlockCallback(data);
        vm.prank(address(pm)); // someone else's unlock
        vm.expectRevert(KraterBurn.BadCallback.selector);
        burn.unlockCallback(data);
    }

    function test_worksWhenCollectingFails() public {
        vm.deal(address(burn), 1 ether);
        hook.set(POOL, _k(), stranger, address(0));
        _go();
    }

    function test_setup() public {
        vm.expectRevert(KraterBurn.BadSettings.selector);
        new KraterBurn(pour, 0.01 ether - 1);
        vm.expectRevert(KraterBurn.BadSettings.selector);
        new KraterBurn(pour, 0.25 ether + 1);
        KraterBurn early = new KraterBurn(_new(WAIT, SALE), 0.25 ether);
        vm.expectRevert(FeeSlot.NotReady.selector);
        early.collect();
        vm.prank(stranger, stranger);
        vm.expectRevert(FeeSlot.NotReady.selector);
        early.buyAndBurn();
        registry.setAddress("poolManager", address(0));
        vm.expectRevert(KraterBurn.BadSettings.selector);
        new KraterBurn(pour, 0.25 ether);
    }
}

/// @dev A trader with its own unlock.
contract Mover {
    PotPoolManager immutable pm;

    constructor(PotPoolManager pm_) {
        pm = pm_;
    }

    receive() external payable {}

    function go(PoolKey memory key, bool buy, uint256 amount) external returns (uint256) {
        return abi.decode(pm.unlock(abi.encode(key, buy, amount)), (uint256));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, bool buy, uint256 amount) = abi.decode(data, (PoolKey, bool, uint256));
        int256 d = pm.swap(key, _params(buy, amount), "");
        uint256 out = uint256(int256(buy ? int128(d) : int128(d >> 128)));
        address pay = buy ? key.currency0 : key.currency1;
        pm.sync(pay);
        if (buy) {
            pm.settle{value: amount}();
        } else {
            (bool ok,) = pay.call(abi.encodeWithSignature("transfer(address,uint256)", address(pm), amount));
            require(ok);
            pm.settle();
        }
        pm.take(buy ? key.currency1 : key.currency0, address(this), out);
        return abi.encode(out);
    }

    function _params(bool buy, uint256 amount) private pure returns (SwapParams memory) {
        return SwapParams(buy, -int256(amount), buy ? 4295128740 : 1461446703485210103287273052203988822378723970341);
    }
}
