// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {KraterPot} from "../../src/KraterPot.sol";
import {PotBase} from "./PotBase.sol";

/// @notice What happens when a basket token can no longer be bought. Assets are 0: launch token, 1: plain, 2: WHYPE.
contract KraterPotStuckTest is PotBase {
    uint256 constant SKIP_PLAIN = 2;

    /// @dev The token refuses to move. Its balances can still be read.
    function _freeze() internal {
        vm.mockCallRevert(address(plain), abi.encodeWithSignature("transfer(address,uint256)"), "frozen");
    }

    function _unfreeze() internal {
        vm.clearMockedCalls();
    }

    function _feedWithout(uint256 skip) internal returns (uint256) {
        vm.prank(caller, caller);
        return pot.erupt(FEED, 100 ether, skip);
    }

    function _expectNotStuck(address asset) internal {
        vm.expectRevert(abi.encodeWithSelector(KraterPot.NotStuck.selector, asset));
    }

    /// @dev Ignited and frozen. Ends with fresh readings, `t` seconds after the ignition.
    function _stuckFor(uint256 t) internal {
        _freeze();
        vm.deal(address(pot), THRESHOLD);
        pot.ignite();
        skip(t - 1 hours);
        _recordHour();
    }

    // ---------------------------------------------------------------- leaving a token out of a feed

    function test_feed_canLeaveOutATokenAfterFourteenDays() public {
        _stuckFor(14 days);
        rewind(1);
        _expectNotStuck(address(plain));
        _feedWithout(SKIP_PLAIN);
        skip(1);
        vm.prank(caller, caller);
        vm.expectRevert();
        pot.erupt(FEED, 100 ether, 0);

        uint256 tokens = token.balanceOf(address(basket));
        uint256 plains = plain.balanceOf(address(basket));
        uint256 whypes = whype.balanceOf(address(basket));
        uint256 spent = _feedWithout(SKIP_PLAIN);
        assertEq(token.balanceOf(address(basket)) - tokens, 100_000 ether);
        assertEq(plain.balanceOf(address(basket)), plains);
        assertEq(whype.balanceOf(address(basket)) - whypes, 0.2 ether);
        assertApproxEqRel(spent, 0.3 ether, 0.03e18);
        assertEq(_reserve(FEED), 24 ether - spent);
    }

    /// @dev Only tokens that really went unbought can be left out, so a caller cannot steer the money once others are bought.
    function test_feed_aTokenBoughtLatelyCannotBeLeftOut() public {
        _stuckFor(14 days);
        _feedWithout(SKIP_PLAIN);
        _expectNotStuck(address(token));
        _feedWithout(1);
        _expectNotStuck(address(whype));
        _feedWithout(4 | SKIP_PLAIN);
        _feedWithout(SKIP_PLAIN); // the frozen one still can

        _unfreeze();
        skip(1 hours);
        _recordHour();
        _feedWithout(0);
        _expectNotStuck(address(plain));
        _feedWithout(SKIP_PLAIN);
    }

    function test_feed_leavingOutEverythingPaysNothing() public {
        _stuckFor(14 days);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.TooSmall.selector, 0));
        _feedWithout(7);
    }

    /// @dev The wait counts only while there is money to pay out.
    function test_feed_theWaitStartsAtTheIgnition() public {
        skip(100 days);
        _ready();
        _expectNotStuck(address(plain));
        _feedWithout(SKIP_PLAIN);
    }

    function test_feed_theWaitStartsAgainAfterAQuietTime() public {
        _ready();
        while (_reserve(FEED) > 0.5 ether) {
            _resetPools();
            uint256 most = _reserve(FEED) * 240;
            _erupt(FEED, _sized(most < 240 ether ? most : 240 ether));
            _recordHour();
        }
        assertGt(_reserve(FEED), 0);
        skip(100 days);
        _resetPools();
        vm.deal(address(pot), address(pot).balance + THRESHOLD);
        pot.ignite();
        _recordHour();
        _expectNotStuck(address(plain));
        _feedWithout(SKIP_PLAIN);
    }

    /// @dev New fees must not keep pushing the date back while a token is frozen.
    function test_feed_moreIgnitionsDoNotRestartTheWait() public {
        _freeze();
        for (uint256 i; i < 14; ++i) {
            vm.deal(address(pot), address(pot).balance + THRESHOLD);
            pot.ignite();
            skip(1 days);
        }
        rewind(1 hours);
        _recordHour();
        _feedWithout(SKIP_PLAIN);
    }

    function test_deepen_cannotLeaveAnythingOut() public {
        _stuckFor(60 days);
        vm.prank(caller, caller);
        vm.expectRevert(KraterPot.FeedOnly.selector);
        pot.erupt(DEEPEN, 50 ether, SKIP_PLAIN);
    }

    /// @dev Worse than frozen: nothing about the token can be called any more, not even a balance.
    function test_feed_aBrokenTokenCanBeLeftOutToo() public {
        _stuckFor(14 days);
        vm.mockCallRevert(address(plain), bytes(""), bytes("gone"));
        vm.mockCallRevert(address(basket), abi.encodeWithSignature("previewMint(uint256)"), "gone");
        uint256 spent = _feedWithout(SKIP_PLAIN);
        assertApproxEqRel(spent, 0.3 ether, 0.03e18);
        skip(16 days);
        pot.redirect();
        _recordHour();
        _resetPools();
        _feedWithout(SKIP_PLAIN);
    }

    /// @dev A quiet month with a little money left over must not let the next ignition's money be steered or moved at once.
    function test_attack_leftoversDoNotStartTheWaitEarly() public {
        _ready();
        while (_reserve(FEED) > 2 ether) {
            _resetPools();
            _erupt(FEED, _sized(225 ether));
            _recordHour();
        }
        while (_reserve(DEEPEN) > 2 ether) {
            _resetPools();
            _erupt(DEEPEN, 115 ether);
            _recordHour();
        }
        assertGt(_reserve(FEED), 1 ether); // more than one slice on both sides
        assertGt(_reserve(DEEPEN), 1 ether);
        skip(60 days);
        _resetPools();
        vm.deal(address(pot), address(pot).balance + THRESHOLD);
        pot.ignite();
        vm.expectRevert(KraterPot.TooSoon.selector);
        pot.redirect();
        _recordHour();
        _expectNotStuck(address(plain));
        _feedWithout(SKIP_PLAIN);
    }

    /// @dev Once a token was left out, it stays left out without a new wait, until someone manages to buy it.
    function test_feed_aKnownStuckTokenNeedsNoNewWait() public {
        _stuckFor(14 days);
        while (_reserve(FEED) > 0.5 ether) {
            _resetPools();
            uint256 most = _reserve(FEED) * 320;
            most = _sized(most < 320 ether ? most : 320 ether);
            vm.prank(caller, caller);
            pot.erupt(FEED, most, SKIP_PLAIN);
            _recordHour();
        }
        _resetPools();
        vm.deal(address(pot), address(pot).balance + THRESHOLD);
        pot.ignite();
        _expectNotStuck(address(token));
        _feedWithout(1 | SKIP_PLAIN);
        _feedWithout(SKIP_PLAIN);
        _unfreeze();
        _feedWithout(0);
        _expectNotStuck(address(plain));
        _feedWithout(SKIP_PLAIN);
    }

    // ---------------------------------------------------------------- moving a stuck deepen reserve to the feed side

    function test_redirect_afterThirtyDays() public {
        _stuckFor(30 days);
        rewind(1);
        vm.expectRevert(KraterPot.TooSoon.selector);
        pot.redirect();
        skip(1);
        uint256 balance = address(pot).balance;
        vm.prank(stranger);
        pot.redirect();
        assertEq(address(pot).balance, balance);
        assertEq(_reserve(FEED), 48 ether);
        assertEq(_reserve(DEEPEN), 0);
        assertEq(pot.available(FEED), 2 ether);
        assertEq(pot.available(DEEPEN), 0);
        assertEq(pot.filling(), 0);
        _feedWithout(SKIP_PLAIN); // moving the money does not restart the feed side's wait
        vm.expectRevert(KraterPot.TooSoon.selector);
        pot.redirect();
    }

    function test_redirect_theWaitStartsAtTheIgnitionAndAtEachDeepen() public {
        skip(100 days);
        vm.expectRevert(KraterPot.TooSoon.selector);
        pot.redirect();
        _ready();
        vm.expectRevert(KraterPot.TooSoon.selector);
        pot.redirect();
        skip(29 days);
        _recordHour();
        _erupt(DEEPEN, 50 ether);
        skip(30 days - 1);
        vm.expectRevert(KraterPot.TooSoon.selector);
        pot.redirect();
        skip(1);
        pot.redirect();
    }

    function test_redirect_nextDeepenReserveWaitsItsOwnThirtyDays() public {
        _stuckFor(30 days);
        pot.redirect();
        vm.deal(address(pot), address(pot).balance + THRESHOLD);
        pot.ignite();
        assertEq(_reserve(DEEPEN), 24 ether);
        skip(30 days - 1);
        vm.expectRevert(KraterPot.TooSoon.selector);
        pot.redirect();
        skip(1);
        pot.redirect();
        assertEq(_reserve(DEEPEN), 0);
    }

    /// @dev A small reserve must stay spendable: its slice may not fall below the smallest payout.
    function test_redirect_smallReservesStaySpendable() public {
        pot = _newPot(1 ether, 9750); // 0.975 feed, 0.025 deepen
        hook.set(launchId, tokenKey, address(pot), address(0));
        pot.wire(address(hook), launchId, address(basket), _pools());
        vm.deal(address(pot), 1 ether);
        pot.ignite();
        _recordHour();
        while (_reserve(FEED) > 0.004 ether) {
            _resetPools();
            uint256 most = _reserve(FEED) * 240;
            _erupt(FEED, most < 9.5 ether ? most : 9.5 ether);
            _recordHour();
        }
        while (_reserve(DEEPEN) > 0.012 ether) {
            _resetPools();
            _erupt(DEEPEN, 0.2 ether);
            _recordHour();
        }
        skip(30 days);
        pot.redirect();
        assertLt(_reserve(FEED), 0.024 ether);
        assertGe(pot.available(FEED), 0.002 ether);
        _recordHour();
        _resetPools();
        _erupt(FEED, 0.4 ether);
    }
}
