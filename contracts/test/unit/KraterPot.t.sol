// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {KraterPot} from "../../src/KraterPot.sol";
import {PoolKey} from "../../src/interfaces/IExternal.sol";
import {MockComposite, MockERC20} from "../mocks/Mocks.sol";
import {MockSplitter} from "../mocks/PotMocks.sol";
import {PotBase} from "./PotBase.sol";

contract Forwarder {
    function go(address target, bytes calldata data) external {
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }
}

contract CallsWhileCreated {
    constructor(address target, bytes memory data) {
        (bool ok, bytes memory ret) = target.call(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }
}

contract KraterPotTest is PotBase {
    // ---------------------------------------------------------------- construction and wiring

    function test_constructor_rejectsBadSettings() public {
        vm.expectRevert(KraterPot.BadSettings.selector);
        _newPot(1 ether - 1, 5000);
        vm.expectRevert(KraterPot.BadSettings.selector);
        _newPot(1 ether, 10_001);
        // A side that gets anything must have an hourly slice above the smallest allowed payout.
        vm.expectRevert(KraterPot.BadSettings.selector);
        _newPot(1 ether, 200);
        vm.expectRevert(KraterPot.BadSettings.selector);
        _newPot(1 ether, 9800);
        _newPot(1 ether, 250);
        _newPot(1 ether, 0);
        _newPot(1 ether, 10_000);
        vm.chainId(1);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.WrongChain.selector, 1));
        _newPot(1 ether, 5000);
    }

    function test_wire_onlyDeployerAndOnlyOnce() public {
        KraterPot p = _newPot(THRESHOLD, 5000);
        hook.set(launchId, tokenKey, address(p), address(0));
        vm.prank(stranger);
        vm.expectRevert(KraterPot.NotDeployer.selector);
        p.wire(address(hook), launchId, address(basket), _pools());
        p.wire(address(hook), launchId, address(basket), _pools());
        vm.expectRevert(KraterPot.AlreadyWired.selector);
        p.wire(address(hook), launchId, address(basket), _pools());
    }

    function _badWire(KraterPot.Pool[] memory pools, bytes4 err) internal {
        KraterPot p = _newPot(THRESHOLD, 5000);
        hook.set(launchId, tokenKey, address(p), address(0));
        vm.expectPartialRevert(err);
        p.wire(address(hook), launchId, address(basket), pools);
    }

    function test_wire_rejectsBadPools() public {
        _badWire(new KraterPot.Pool[](2), KraterPot.BadPools.selector); // one per asset
        KraterPot.Pool[] memory p = _pools();
        p[0] = KraterPot.Pool(3000, 60, address(0)); // the launch token must use its own launch pool
        pm.setPool(PoolKey(address(0), address(token), 3000, 60, address(0)), uint160(Q96), 1e18);
        _badWire(p, KraterPot.BadPools.selector);
        p = _pools();
        p[1].fee = 500; // pool does not exist
        _badWire(p, KraterPot.BadPools.selector);
        p = _pools();
        p[1].hooks = makeAddr("evil hook");
        pm.setPool(PoolKey(address(0), address(plain), 3000, 60, p[1].hooks), uint160(Q96), 1e18);
        _badWire(p, KraterPot.UnknownHook.selector);
        p = _pools();
        p[2].fee = 3000; // WHYPE is wrapped, never bought
        _badWire(p, KraterPot.BadPools.selector);
    }

    function test_wire_rejectsBadLaunchOrBasket() public {
        KraterPot p = _newPot(THRESHOLD, 5000);
        KraterPot.Pool[] memory pools = _pools();
        hook.set(launchId, tokenKey, address(p), address(0));

        registry.set(address(hook), false);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.UnknownHook.selector, address(hook)));
        p.wire(address(hook), launchId, address(basket), pools);
        registry.set(address(hook), true);

        factory.set(address(basket), false);
        vm.expectRevert(KraterPot.BadBasket.selector);
        p.wire(address(hook), launchId, address(basket), pools);
        factory.set(address(basket), true);

        hook.set(launchId, tokenKey, address(p), address(whype)); // not paired with native HYPE
        vm.expectRevert(KraterPot.BadLaunch.selector);
        p.wire(address(hook), launchId, address(basket), pools);

        hook.set(launchId, tokenKey, address(new MockSplitter(hook, launchId, address(token), stranger)), address(0));
        vm.expectRevert(KraterPot.BadLaunch.selector); // the pot gets none of the fees
        p.wire(address(hook), launchId, address(basket), pools);

        MockERC20 other = new MockERC20();
        PoolKey memory k = PoolKey(address(0), address(other), 0x800000, 200, address(hook));
        hook.set(launchId, k, address(p), address(0)); // the launched token is not in the basket
        vm.expectRevert(KraterPot.BadBasket.selector);
        p.wire(address(hook), launchId, address(basket), pools);
    }

    /// @dev Nine assets that would all pass every other check.
    function test_wire_rejectsMoreThanEightAssets() public {
        address[] memory a = new address[](9);
        KraterPot.Pool[] memory pools = new KraterPot.Pool[](9);
        (a[0], pools[0]) = (address(token), _pools()[0]);
        for (uint256 i = 1; i < 9; ++i) {
            a[i] = address(new MockERC20());
            pools[i] = KraterPot.Pool(3000, 60, address(0));
            pm.setPool(PoolKey(address(0), a[i], 3000, 60, address(0)), uint160(Q96), 1e18);
        }
        MockComposite big = new MockComposite(a, new uint256[](9));
        factory.set(address(big), true);
        KraterPot p = _newPot(THRESHOLD, 5000);
        hook.set(launchId, tokenKey, address(p), address(0));
        vm.expectRevert(KraterPot.BadPools.selector);
        p.wire(address(hook), launchId, address(big), pools);
    }

    function test_wire_rejectsExtraPools() public {
        KraterPot.Pool[] memory four = new KraterPot.Pool[](4);
        (four[0], four[1]) = (_pools()[0], _pools()[1]);
        _badWire(four, KraterPot.BadPools.selector);
    }

    function test_unwired_everythingReverts() public {
        KraterPot p = _newPot(THRESHOLD, 5000);
        vm.deal(address(p), 100 ether);
        vm.expectRevert(KraterPot.NotWired.selector);
        p.collect();
        vm.expectRevert(KraterPot.NotWired.selector);
        p.ignite();
        vm.expectRevert(KraterPot.NotWired.selector);
        p.record();
        vm.expectRevert(KraterPot.NotWired.selector);
        p.erupt(FEED, 1 ether, 0);
        vm.expectRevert(KraterPot.NotWired.selector);
        p.redirect();
    }

    // ---------------------------------------------------------------- collecting

    function test_collect_directRecipient() public {
        hook.accrue{value: 3 ether}(launchId);
        vm.prank(stranger);
        assertEq(pot.collect(), 3 ether);
        assertEq(address(pot).balance, 3 ether);
        assertEq(pot.collect(), 0); // nothing pending is not an error
    }

    function test_collect_splitter() public {
        KraterPot p = _newPot(THRESHOLD, 5000);
        hook.set(launchId, tokenKey, address(new MockSplitter(hook, launchId, address(token), address(p))), address(0));
        p.wire(address(hook), launchId, address(basket), _pools());
        hook.accrue{value: 10 ether}(launchId);
        assertEq(p.collect(), 7 ether);
        assertEq(address(p).balance, 7 ether);
        assertEq(p.collect(), 0);
    }

    // ---------------------------------------------------------------- ignition

    function test_ignite_needsAFullPot() public {
        vm.deal(address(pot), THRESHOLD - 1);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.NotFull.selector, THRESHOLD - 1, THRESHOLD));
        pot.ignite();
    }

    /// @dev Money already set aside must not count towards filling the next krater.
    function test_ignite_reservedHypeDoesNotCount() public {
        vm.deal(address(pot), THRESHOLD);
        pot.ignite();
        skip(24 hours);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.NotFull.selector, 0, THRESHOLD));
        pot.ignite();
    }

    function test_ignite_setsAsideEverythingInThePot() public {
        vm.deal(address(pot), THRESHOLD * 2);
        pot.ignite();
        assertEq(_reserve(FEED), 48 ether);
        assertEq(_reserve(DEEPEN), 48 ether);
        assertEq(pot.filling(), 0);
        assertEq(pot.available(FEED), 2 ether);
        assertEq(pot.available(DEEPEN), 2 ether);
    }

    function test_ignite_oncePerDayAndAddsToWhatIsLeft() public {
        vm.deal(address(pot), THRESHOLD);
        pot.ignite();
        vm.deal(address(pot), THRESHOLD * 2);
        skip(24 hours - 1);
        vm.expectRevert(KraterPot.TooSoon.selector);
        pot.ignite();
        skip(1);
        pot.ignite();
        assertEq(_reserve(FEED), 48 ether);
        assertEq(pot.available(FEED), 2 ether);
    }

    function test_ignite_customSplit() public {
        KraterPot p = _newPot(THRESHOLD, 2500);
        hook.set(launchId, tokenKey, address(p), address(0));
        p.wire(address(hook), launchId, address(basket), _pools());
        vm.deal(address(p), THRESHOLD);
        p.ignite();
        assertEq(p.available(FEED), 0.5 ether);
        assertEq(p.available(DEEPEN), 1.5 ether);
    }

    // ---------------------------------------------------------------- readings

    function test_references_needFourOfTheLastSixFullBuckets() public {
        for (uint256 i; i < 3; ++i) {
            _record();
            skip(10 minutes);
        }
        _record(); // fourth, but its bucket is still open
        assertFalse(_isReady());
        skip(10 minutes);
        assertTrue(_isReady());
        skip(20 minutes); // the first is now the sixth full bucket back
        assertTrue(_isReady());
        skip(10 minutes); // and now out of the window
        assertFalse(_isReady());
    }

    function test_references_goStale() public {
        _recordHour();
        _recordHour();
        assertTrue(_isReady());
        skip(1 days);
        assertFalse(_isReady());
    }

    /// @dev The ring is reused: an extreme from an old bucket must not leak into the new one.
    function test_record_startsFreshWhenTheRingWraps() public {
        pm.setPool(tokenKey, uint160(5000 * Q96), 1e23);
        _recordHour();
        pm.setPool(tokenKey, uint160(100 * Q96), 1e23);
        _record();
        skip(10 minutes);
        pm.setPool(tokenKey, uint160(1000 * Q96), 1e23);
        _recordHour();
        _recordHour();
        (, uint160[] memory cheap, uint160[] memory dear,) = pot.references();
        assertEq(cheap[0], 1000 * Q96);
        assertEq(dear[0], 1000 * Q96);
    }

    function _isReady() internal view returns (bool ready) {
        (ready,,,) = pot.references();
    }

    function test_record_keepsExtremesWithinABucket() public {
        _recordHour();
        for (uint256 i; i < 6; ++i) {
            pm.setPool(tokenKey, uint160(1000 * Q96), 1e23);
            _record();
            pm.setPool(tokenKey, uint160(900 * Q96), 1e23);
            basket.mint(stranger, 1000 ether);
            _record();
            pm.setPool(tokenKey, uint160(1100 * Q96), 1e23);
            _record();
            skip(10 minutes);
        }
        (bool ready, uint160[] memory cheap, uint160[] memory dear, uint256 supply) = pot.references();
        assertTrue(ready);
        assertEq(cheap[0], 1100 * Q96);
        assertEq(dear[0], 900 * Q96);
        assertEq(cheap[2], 0); // WHYPE has no pool
        assertEq(supply, 22_000 ether); // bucket minima 20k to 25k: lower median
    }

    function test_references_ignoreAMinorityOfFalseReadings() public {
        for (uint256 i; i < 6; ++i) {
            uint256 p = i < 2 ? 500 : i < 4 ? 2000 : 1000;
            pm.setPool(tokenKey, uint160(p * Q96), 1e23);
            _record();
            skip(10 minutes);
        }
        (, uint160[] memory cheap, uint160[] memory dear,) = pot.references();
        assertEq(cheap[0], 1000 * Q96);
        assertEq(dear[0], 1000 * Q96);
    }

    /// @dev With an even count the median leans to the protective side: cheaper for `cheapest`, dearer for `dearest`.
    function test_references_evenCountsLeanProtective() public {
        for (uint256 i; i < 4; ++i) {
            pm.setPool(tokenKey, uint160((i < 2 ? 1000 : 500) * Q96), 1e23);
            _record();
            skip(10 minutes);
        }
        (, uint160[] memory cheap, uint160[] memory dear,) = pot.references();
        assertEq(cheap[0], 1000 * Q96);
        assertEq(dear[0], 500 * Q96);
    }

    /// @dev After a fall the old, higher price must not stay acceptable: someone could push the price back up and sell
    ///      into the pot's buy.
    function test_attack_pushBackUpAfterAFall() public {
        vm.deal(address(pot), THRESHOLD);
        pot.ignite();
        for (uint256 i; i < 5; ++i) {
            _record();
            skip(10 minutes);
        }
        pm.setPool(tokenKey, uint160(1200 * Q96), 1e23); // about 30% cheaper
        _record();
        skip(10 minutes);
        (, uint160[] memory cheap,,) = pot.references();
        assertEq(cheap[0], 1200 * Q96);
        _erupt(FEED, 50 ether);
        pm.setPool(tokenKey, uint160(1000 * Q96), 1e23);
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(FEED, 50 ether);
    }

    function _cheapest() internal view returns (uint256) {
        (, uint160[] memory cheap,,) = pot.references();
        return cheap[0];
    }

    /// @dev The first honest reading after a fall counts at once. Until then the old price is still accepted.
    function test_references_aFallCountsFromTheNextReading() public {
        _ready();
        _record();
        pm.setPool(tokenKey, uint160(1200 * Q96), 1e23);
        assertEq(_cheapest(), 1000 * Q96);
        _record();
        assertEq(_cheapest(), 1200 * Q96);
        pm.setPool(tokenKey, uint160(1000 * Q96), 1e23);
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(FEED, 50 ether);
    }

    /// @dev Before its first reading, the current bucket's place in the ring still holds one from 80 minutes ago.
    function test_references_ignoreTheOldReadingInTheCurrentSlot() public {
        pm.setPool(tokenKey, uint160(1200 * Q96), 1e23);
        _record();
        skip(10 minutes);
        _resetPools();
        for (uint256 i; i < 7; ++i) {
            _record();
            skip(10 minutes);
        }
        assertEq(_cheapest(), 1000 * Q96);
    }

    /// @dev A quiet recorder must not bring the old price back.
    function test_references_aFallStaysKnownWhenReadingsStop() public {
        _recordHour();
        pm.setPool(tokenKey, uint160(1200 * Q96), 1e23);
        _record();
        skip(20 minutes);
        assertTrue(_isReady());
        assertEq(_cheapest(), 1200 * Q96);
    }

    /// @dev The price of the two tests above: one false low price makes payouts wait until the next full bucket is clean.
    function test_attack_oneFalseLowPriceDelaysButClears() public {
        _ready();
        pm.setPool(tokenKey, uint160(1200 * Q96), 1e23);
        _record();
        pm.setPool(tokenKey, uint160(1000 * Q96), 1e23);
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(FEED, 50 ether);
        skip(10 minutes);
        _record();
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(FEED, 50 ether);
        skip(10 minutes);
        _erupt(FEED, 50 ether);
    }

    /// @dev Known limit: a real owner of a little over 9% of the shares can redeem, record and mint back, and so delay
    ///      feeds. Deepen goes on.
    function test_knownLimit_bigOwnerCanDelayFeeds() public {
        vm.deal(address(pot), THRESHOLD);
        pot.ignite();
        uint256 snap = vm.snapshotState();
        _redeemAroundReadings(1600 ether); // 8%
        _erupt(FEED, 50 ether);
        vm.revertToState(snap);
        _redeemAroundReadings(2000 ether); // 10%
        vm.expectPartialRevert(KraterPot.SharesJumped.selector);
        _erupt(FEED, 50 ether);
        _erupt(DEEPEN, 50 ether);
    }

    function _redeemAroundReadings(uint256 shares) internal {
        for (uint256 i; i < 6; ++i) {
            _record();
            if (i % 2 == 0) {
                vm.mockCall(
                    address(basket), abi.encodeWithSignature("totalSupply()"), abi.encode(20_000 ether - shares)
                );
                _record();
                vm.clearMockedCalls();
            }
            skip(10 minutes);
        }
    }

    /// @dev One honest reading in a bucket beats any number of inflated ones.
    function test_references_oneHonestReadingPerBucketWins() public {
        for (uint256 i; i < 6; ++i) {
            pm.setPool(tokenKey, uint160(500 * Q96), 1e23); // token shown 4x dearer
            _record();
            pm.setPool(tokenKey, uint160(1000 * Q96), 1e23);
            _record();
            pm.setPool(tokenKey, uint160(500 * Q96), 1e23);
            _record();
            skip(10 minutes);
        }
        (, uint160[] memory cheap,,) = pot.references();
        assertEq(cheap[0], 1000 * Q96);
    }

    // ---------------------------------------------------------------- feed

    function test_feed_buysTheRecipeAndSendsItToTheBasket() public {
        _ready();
        uint256 before = address(pot).balance;
        uint256 spent = _erupt(FEED, 200 ether);
        assertEq(token.balanceOf(address(basket)), 20_200_000 ether);
        assertEq(plain.balanceOf(address(basket)), 40.4 ether);
        assertEq(whype.balanceOf(address(basket)), 40.4 ether);
        assertEq(before - address(pot).balance, spent);
        assertEq(_reserve(FEED), 24 ether - spent);
        assertEq(pot.available(FEED), 1 ether - spent);
        assertEq(_reserve(DEEPEN), 24 ether);
        assertGt(spent, 0.8 ether);
        assertLt(spent, 0.82 ether);
        assertEq(basket.totalSupply(), 20_000 ether); // no new shares
        uint256 tip = caller.balance;
        assertEq(tip, (spent - tip) * 50 / 10_000);
        assertEq(token.balanceOf(address(pot)), 0);
    }

    function _bigReserves(uint256 times) internal {
        vm.deal(address(pot), THRESHOLD * times);
        pot.ignite();
        _recordHour();
    }

    function test_tip_isCapped() public {
        _bigReserves(3);
        _erupt(FEED, 400 ether); // about 1.6 HYPE, where 0.5% would be 0.008
        assertEq(caller.balance, 0.005 ether);
    }

    function test_feed_hourlyLimitRefillsSteadily() public {
        _ready();
        uint256 used = _erupt(FEED, 200 ether);
        vm.expectPartialRevert(KraterPot.OverBudget.selector);
        _erupt(FEED, 100 ether);
        used += _erupt(FEED, 40 ether); // the rest of the slice is still usable
        for (uint256 i; i < 3; ++i) {
            skip(10 minutes);
            _record();
        }
        assertEq(pot.available(FEED), 1 ether - (used - 0.5 ether)); // half an hour gives back half a slice
        vm.expectPartialRevert(KraterPot.OverBudget.selector);
        _erupt(FEED, 200 ether);
        _erupt(FEED, 100 ether);
        skip(1 hours);
        assertEq(pot.available(FEED), 1 ether);
    }

    /// @dev Two slices must not fit around an hour boundary.
    function test_attack_twoSlicesAroundTheHour() public {
        _ready();
        _erupt(FEED, 1 ether);
        for (uint256 i; i < 5; ++i) {
            skip(10 minutes);
            _record();
        }
        skip(10 minutes - 1);
        _erupt(FEED, 230 ether);
        skip(1);
        assertLt(pot.available(FEED), 0.1 ether);
        vm.expectPartialRevert(KraterPot.OverBudget.selector);
        _erupt(FEED, 100 ether);
    }

    /// @dev A big backlog, mostly spent, then a small ignition: the new slice is below what was just used.
    function test_available_isZeroWhenTheSliceShrinks() public {
        vm.deal(address(pot), THRESHOLD * 2);
        pot.ignite();
        _recordHour();
        while (_reserve(DEEPEN) > 2 ether) {
            _resetPools();
            _erupt(DEEPEN, 240 ether);
            _recordHour();
        }
        uint256 reserve = _reserve(DEEPEN);
        _resetPools();
        uint256 spent = _erupt(DEEPEN, reserve * 110); // most of what is left
        assertGt(spent, 1.05 ether);
        vm.deal(address(pot), address(pot).balance + THRESHOLD - pot.filling());
        pot.ignite();
        (, uint256 slice,,,) = pot.sides(uint256(DEEPEN));
        assertLt(slice, spent);
        assertEq(pot.available(DEEPEN), 0);
        skip(1 hours);
        assertEq(pot.available(DEEPEN), slice);
    }

    function test_feed_wholeSliceIsBackAfterAnHour() public {
        _ready();
        _erupt(FEED, 200 ether);
        _resetPools();
        _recordHour();
        uint256 first = _erupt(FEED, 100 ether);
        assertEq(pot.available(FEED), 1 ether - first);
        _erupt(FEED, 100 ether);
    }

    /// @dev Near the end a side may only spend what it has left, not a whole slice.
    function test_available_neverAboveTheReserve() public {
        _ready();
        while (_reserve(FEED) > 0.5 ether) {
            _resetPools();
            _erupt(FEED, _sized(240 ether));
            _recordHour();
            if (_reserve(FEED) < 1 ether) break;
        }
        assertLt(_reserve(FEED), 1 ether);
        assertEq(pot.available(FEED), _reserve(FEED));
    }

    function test_feed_atMostTwoPercentOfSharesPerHour() public {
        _bigReserves(4);
        assertEq(pot.available(FEED), 4 ether);
        _erupt(FEED, 250 ether);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.FeedTooLarge.selector, 401 ether, 400 ether));
        _erupt(FEED, 151 ether);
        _erupt(FEED, 150 ether);
        _resetPools();
        _recordHour();
        _erupt(FEED, 400 ether);
    }

    function test_feed_minimumSpend() public {
        _ready();
        vm.expectPartialRevert(KraterPot.TooSmall.selector);
        _erupt(FEED, 0.2 ether);
        vm.expectRevert();
        _erupt(FEED, 0);
    }

    function test_erupt_needsIgnition() public {
        vm.deal(address(pot), 1000 ether);
        _recordHour();
        vm.expectPartialRevert(KraterPot.OverBudget.selector);
        _erupt(FEED, 1 ether);
        vm.expectPartialRevert(KraterPot.OverBudget.selector);
        _erupt(DEEPEN, 1 ether);
    }

    function test_erupt_needsReadings() public {
        vm.deal(address(pot), THRESHOLD);
        pot.ignite();
        vm.expectRevert(KraterPot.NoReadings.selector);
        _erupt(FEED, 100 ether);
        vm.expectRevert(KraterPot.NoReadings.selector);
        _erupt(DEEPEN, 100 ether);
    }

    function test_attack_pricePushedUpFirst() public {
        _ready();
        uint256 snap = vm.snapshotState();
        mover.trade(tokenKey, true, 4 ether); // about 8% dearer
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(FEED, 100 ether);
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(DEEPEN, 100 ether);
        vm.revertToState(snap);
        mover.trade(plainKey, true, 4 ether);
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(FEED, 100 ether);
        vm.revertToState(snap);
        mover.trade(tokenKey, true, 2 ether); // about 4%: inside the limit
        _erupt(FEED, 100 ether);
    }

    function test_feed_cheaperTokensAreFine() public {
        _ready();
        mover.trade(tokenKey, false, 30_000_000 ether); // about 40% cheaper
        _erupt(FEED, 100 ether);
    }

    /// @dev A whole slice is too big for a thin pool, a part is not, and the rest stays available.
    function test_feed_thinPoolTakesASmallerPart() public {
        pm.setPool(plainKey, SQRT_2, 7_071_067_811_865_475_244); // 5 HYPE deep
        _ready();
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(FEED, 200 ether);
        uint256 spent = _erupt(FEED, 50 ether);
        assertEq(pot.available(FEED), 1 ether - spent);
    }

    function test_attack_antiSnipeFee() public {
        _ready();
        pm.setHookFee(tokenKey, 9900);
        vm.expectPartialRevert(KraterPot.FeeTooHigh.selector);
        _erupt(FEED, 1 ether);
        pm.setHookFee(tokenKey, 1200);
        vm.expectPartialRevert(KraterPot.FeeTooHigh.selector);
        _erupt(FEED, 100 ether);
        pm.setHookFee(tokenKey, 1000); // the highest normal launch fee
        _erupt(FEED, 100 ether);
    }

    function test_attack_mintSharesJustBeforeAFeed() public {
        _ready();
        basket.mint(stranger, 2000 ether); // 10%
        uint256 snap = vm.snapshotState();
        _erupt(FEED, 100 ether);
        vm.revertToState(snap);
        basket.mint(stranger, 1);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.SharesJumped.selector, 22_000 ether + 1, 20_000 ether));
        _erupt(FEED, 100 ether);
        _erupt(DEEPEN, 100 ether); // the share count does not matter to this side
    }

    /// @dev Borrowed money lives for one transaction, so contracts may neither record nor erupt. A wallet with EIP-7702
    ///      code can act like a contract and is refused too.
    function test_attack_contractsCannotRecordOrErupt() public {
        _ready();
        Forwarder f = new Forwarder();
        bytes[2] memory calls =
            [abi.encodeCall(KraterPot.record, ()), abi.encodeCall(KraterPot.erupt, (FEED, 100 ether, 0))];
        for (uint256 i; i < 2; ++i) {
            vm.prank(caller, caller);
            vm.expectRevert(KraterPot.OnlyWallets.selector);
            f.go(address(pot), calls[i]);
            // A contract has no code yet while its constructor runs.
            vm.prank(caller, caller);
            vm.expectRevert(KraterPot.OnlyWallets.selector);
            new CallsWhileCreated(address(pot), calls[i]);
        }
        vm.etch(caller, abi.encodePacked(hex"ef0100", address(f)));
        vm.prank(caller, caller);
        vm.expectRevert(KraterPot.OnlyWallets.selector);
        pot.record();
        vm.prank(caller, caller);
        vm.expectRevert(KraterPot.OnlyWallets.selector);
        pot.erupt(FEED, 100 ether, 0);
    }

    function test_erupt_partialFillReverts() public {
        _ready();
        pm.setFill(tokenKey, 9000);
        vm.expectRevert(KraterPot.BadFill.selector);
        _erupt(FEED, 100 ether);
    }

    function test_feed_shortDeliveryReverts() public {
        _ready();
        plain.setFee(100, address(pm), address(basket));
        vm.expectRevert(abi.encodeWithSelector(KraterPot.ShortDelivery.selector, address(plain)));
        _erupt(FEED, 100 ether);
    }

    function test_reentrancy_fromToken() public {
        _ready();
        bytes[5] memory calls = [
            abi.encodeCall(KraterPot.redirect, ()),
            abi.encodeCall(KraterPot.collect, ()),
            abi.encodeCall(KraterPot.ignite, ()),
            abi.encodeCall(KraterPot.record, ()),
            abi.encodeCall(KraterPot.erupt, (DEEPEN, 10 ether, 0))
        ];
        for (uint256 i; i < 5; ++i) {
            plain.setReenter(address(pot), calls[i]);
            _erupt(FEED, 10 ether);
            assertTrue(plain.reentered());
            assertFalse(plain.reenterOk());
            assertEq(bytes4(plain.reenterRet()), KraterPot.Reentrancy.selector);
        }
    }

    function test_unlockCallback_onlyPoolManagerDuringACall() public {
        vm.expectRevert(KraterPot.BadCallback.selector);
        pot.unlockCallback("");
        vm.prank(address(pm));
        vm.expectRevert(KraterPot.BadCallback.selector);
        pot.unlockCallback("");
        _ready();
        for (uint8 m = 1; m < 5; ++m) {
            pm.setCallbackMode(m);
            vm.expectRevert(KraterPot.BadCallback.selector);
            _erupt(FEED, 100 ether);
        }
    }

    // ---------------------------------------------------------------- deepen

    function test_deepen_opensThePoolAtShareValue() public {
        _ready();
        uint256 before = address(pot).balance;
        uint256 spent = _erupt(DEEPEN, 100 ether);
        assertGt(_liquidity(), 0);
        assertEq(before - address(pot).balance, spent);
        assertEq(_reserve(DEEPEN), 24 ether - spent);
        (uint160 sqrtP,,,,) = pm.pools(keccak256(abi.encode(shareKey)));
        uint256 hypePerShare = (1 ether * Q96 / sqrtP) * Q96 / sqrtP;
        assertApproxEqRel(hypePerShare, 0.004 ether, 0.01e18);
        assertApproxEqRel(basket.balanceOf(address(pm)), 100 ether, 0.0001e18);
        assertLt(basket.balanceOf(address(pot)), 1e6);
        assertGt(spent, 0.8 ether); // 0.4 of tokens and 0.4 of HYPE, plus fees and tip
        assertLt(spent, 0.83 ether);
        assertEq(token.allowance(address(pot), address(basket)), 0);
        assertEq(plain.allowance(address(pot), address(basket)), 0);
        assertEq(whype.allowance(address(pot), address(basket)), 0);
    }

    function test_deepen_addsToAnExistingPool() public {
        _ready();
        _erupt(DEEPEN, 50 ether);
        uint128 first = _liquidity();
        _erupt(DEEPEN, 50 ether);
        assertApproxEqRel(_liquidity(), uint256(first) * 2, 0.02e18);
    }

    /// @dev The range is set once, 230,400 ticks either side of the opening price, and reused when the price moves.
    function test_deepen_rangeIsFixedAroundTheOpeningPrice() public {
        _ready();
        _erupt(DEEPEN, 50 ether);
        assertEq(pm.lastLower(), 55_200 - 230_400);
        assertEq(pm.lastUpper(), 55_200 + 230_400);
        assertEq(pot.positionLiquidity(), _liquidity());
        pm.setTick(shareKey, 56_500);
        _erupt(DEEPEN, 50 ether);
        assertEq(pm.lastLower(), 55_200 - 230_400);
        assertEq(pm.lastUpper(), 55_200 + 230_400);
    }

    function test_deepen_harvestsBeforeSizing() public {
        _ready();
        basket.setPending(2, 0.001 ether, 1);
        _erupt(DEEPEN, 50 ether);
        assertEq(whype.balanceOf(address(basket)), 40.15 ether);
    }

    /// @dev `scaled` is sqrt(shares per HYPE) * 1e9. The true value is 250 shares per HYPE, sqrt 15.811388300.
    function _sharePool(uint256 scaled) internal {
        pm.setPool(shareKey, uint160(scaled * Q96 / 1e9), 100 ether);
        basket.mint(address(pm), 1000 ether);
    }

    function test_attack_sharePoolPushedOrOpenedAtABadPrice() public {
        _ready();
        uint256 snap = vm.snapshotState();
        _sharePool(15_811_388_300 * 95 / 100); // shares about 11% dear: inside
        _erupt(DEEPEN, 50 ether);
        vm.revertToState(snap);
        _sharePool(15_811_388_300 * 93 / 100); // about 16% dear
        vm.expectPartialRevert(KraterPot.SharePoolOff.selector);
        _erupt(DEEPEN, 50 ether);
        vm.revertToState(snap);
        _sharePool(15_811_388_300 * 108 / 100); // about 14% cheap
        vm.expectPartialRevert(KraterPot.SharePoolOff.selector);
        _erupt(DEEPEN, 50 ether);
        vm.revertToState(snap);
        pm.setPool(shareKey, uint160(Q96 / 1e6), 0); // opened by a stranger at nonsense
        vm.expectPartialRevert(KraterPot.SharePoolOff.selector);
        _erupt(DEEPEN, 50 ether);
        _erupt(FEED, 50 ether); // the other side is not held up
    }

    /// @dev Pushing the tokens down as well would otherwise make a too-cheap share pool look right.
    function test_attack_tokensPushedDownBeforeDeepen() public {
        _ready();
        mover.trade(tokenKey, false, 8_000_000 ether); // about 14% cheaper
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(DEEPEN, 50 ether);
        _erupt(FEED, 50 ether);
    }

    function test_deepen_swapFeesComeBackToThePot() public {
        _ready();
        _erupt(DEEPEN, 50 ether);
        pm.setDue(shareKey, 2 ether, 70 ether);
        basket.mint(address(pm), 70 ether);
        uint256 before = address(pot).balance;
        uint256 spent = _erupt(DEEPEN, 50 ether);
        // The pool owed more HYPE than this add needed, so only the token purchase counts as spent.
        assertLt(spent, 0.21 ether);
        assertGt(address(pot).balance, before + 1 ether);
        assertApproxEqRel(basket.balanceOf(address(pot)), 70 ether, 0.01e18);
        assertGt(pot.filling(), 1.7 ether);
    }

    function test_deepen_straySharesAreUsedButCannotBlockIt() public {
        basket.mint(address(pot), 1_000_000 ether);
        _ready();
        uint256 spent = _erupt(DEEPEN, 50 ether);
        assertLt(spent, 0.7 ether); // 0.2 of tokens plus HYPE for at most 100 shares
        assertApproxEqRel(basket.balanceOf(address(pm)), 100 ether, 0.001e18);
    }

    function test_deepen_mintShortfallReverts() public {
        _ready();
        basket.setMintShortfall(1);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.ShortDelivery.selector, address(basket)));
        _erupt(DEEPEN, 50 ether);
    }

    function test_deepen_failingHarvestStopsOnlyThisSide() public {
        _ready();
        basket.setPending(0, 0, 1);
        basket.setHarvestReverts(true);
        vm.expectRevert("harvest leg");
        _erupt(DEEPEN, 50 ether);
        _erupt(FEED, 50 ether);
    }

    function test_deepen_hourlyLimitCountsTheHypeAddedToThePool() public {
        _ready();
        vm.expectPartialRevert(KraterPot.OverBudget.selector);
        _erupt(DEEPEN, 200 ether); // 0.8 of tokens fits, the matching HYPE does not
    }

    // ---------------------------------------------------------------- strays and whole life

    function test_strayTokensDoNotCountAndDoNotMove() public {
        _ready();
        token.mint(address(pot), 5 ether);
        whype.deposit{value: 3 ether}();
        whype.transfer(address(pot), 3 ether);
        _erupt(FEED, 100 ether);
        _erupt(DEEPEN, 50 ether);
        assertEq(token.balanceOf(address(pot)), 5 ether);
        assertEq(whype.balanceOf(address(pot)), 3 ether);
    }

    function test_anyoneCanAddHype() public {
        vm.deal(stranger, 10 ether);
        vm.prank(stranger);
        (bool ok,) = address(pot).call{value: 10 ether}("");
        assertTrue(ok);
        assertEq(pot.filling(), 10 ether);
    }

    function test_wholeEruptionOverAtLeast24Slices() public {
        _ready();
        uint256 slices;
        while (_reserve(FEED) > 0.1 ether && slices < 60) {
            _resetPools(); // arbitrage brings the pools back between slices
            _erupt(FEED, _sized(_min(240 ether, _reserve(FEED) * 240)));
            _erupt(DEEPEN, 115 ether);
            ++slices;
            _recordHour();
        }
        assertGe(slices, 24);
        assertLe(slices, 26);
        assertLt(_reserve(DEEPEN), 2.5 ether);
    }

    function _min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }

    /// @dev However calls are timed, spending stays within one slice plus one slice per hour gone by.
    function testFuzz_spendingRate(uint256 seed) public {
        _ready();
        uint256 start = block.timestamp;
        uint256 spentTotal;
        uint256 sharesTotal;
        for (uint256 i; i < 25; ++i) {
            seed = uint256(keccak256(abi.encode(seed)));
            _resetPools();
            uint256 shares = 1 ether + seed % 250 ether;
            vm.prank(caller, caller);
            try pot.erupt(FEED, shares, 0) returns (uint256 spent) {
                spentTotal += spent;
                sharesTotal += shares;
            } catch {}
            uint256 elapsed = block.timestamp - start;
            assertLe(spentTotal, 1 ether + 1 ether * elapsed / 1 hours + i + 1);
            assertLe(sharesTotal, 400 ether + 400 ether * elapsed / 1 hours + i + 1);
            _record();
            skip((seed >> 128) % 10 minutes);
        }
        assertGt(spentTotal, 0);
    }

    function testFuzz_erupt_neverOverBudget(uint256 shares, bool feed) public {
        _ready();
        shares = bound(shares, 0, 1000 ether);
        uint256 before = address(pot).balance;
        vm.prank(caller, caller);
        try pot.erupt(feed ? FEED : DEEPEN, shares, 0) returns (uint256 spent) {
            assertLe(spent, 1 ether);
            assertGe(spent, 0.001 ether);
            assertEq(before - address(pot).balance, spent);
        } catch {
            assertEq(address(pot).balance, before);
        }
        assertGe(address(pot).balance, _reserve(FEED) + _reserve(DEEPEN));
    }
}
