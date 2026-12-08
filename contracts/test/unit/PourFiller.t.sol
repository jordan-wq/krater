// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {KraterPour} from "../../src/KraterPour.sol";
import {PourFiller} from "../../src/PourFiller.sol";
import {IMontraZap, PoolKey} from "../../src/interfaces/IExternal.sol";
import {MockERC20} from "../mocks/Mocks.sol";
import {PourBase} from "./KraterPour.t.sol";

/// @dev Makes shares for `cost` HYPE each and gives the rest back.
contract MockZap {
    uint256 public cost = 0.4 ether;
    uint256 public extra; // shares on top
    uint256 public missing; // shares not delivered
    bytes public again;
    bool public againOk;
    bytes public againRet;

    function set(uint256 cost_, uint256 extra_, uint256 missing_) external {
        (cost, extra, missing) = (cost_, extra_, missing_);
    }

    function setAgain(bytes calldata data) external {
        again = data;
    }

    function zapIn(IMontraZap.Buy calldata b) external payable returns (uint256[] memory spent) {
        require(block.timestamp <= b.deadline, "late");
        spent = new uint256[](1);
        spent[0] = b.shares * cost / 1e18;
        require(spent[0] <= b.maxSpend[0], "too dear");
        if (again.length != 0) (againOk, againRet) = msg.sender.call(again);
        MockERC20(b.composite).mint(b.to, b.shares + extra - missing);
        (bool ok,) = msg.sender.call{value: msg.value - spent[0]}("");
        require(ok, "refund");
    }
}

contract NoHype {
    function go(PourFiller f, uint256 id, uint256 shares, uint256[] calldata max) external payable {
        f.fill{value: msg.value}(id, shares, new PoolKey[][](1), max, 0, block.timestamp);
    }
}

contract PourFillerTest is PourBase {
    PourFiller filler;
    MockZap zap;
    address caller = makeAddr("caller");
    uint256 id;

    function setUp() public override {
        super.setUp();
        filler = new PourFiller(pour);
        zap = new MockZap();
        registry.setAddress("compositeZap", address(zap));
        _fund(1 ether);
        id = _open();
        _skip(WAIT + AT_HALF); // the round pays 0.5, shares cost 0.4
        vm.deal(caller, 10 ether);
    }

    function _max(uint256 m) internal pure returns (uint256[] memory max) {
        max = new uint256[](1);
        max[0] = m;
    }

    function _fill(uint256 shares, uint256 value, uint256 max, uint256 minGain) internal returns (uint256) {
        vm.prank(caller);
        return filler.fill{value: value}(id, shares, new PoolKey[][](1), _max(max), minGain, block.timestamp);
    }

    function _empty() internal view {
        assertEq(address(filler).balance, 0);
        assertEq(basket.balanceOf(address(filler)), 0);
    }

    function test_buysAndSellsInOneGo() public {
        vm.expectEmit(address(filler));
        emit PourFiller.Filled(id, caller, 2 ether, 0.8 ether, 1 ether);
        assertEq(_fill(2 ether, 3 ether, 1 ether, 0.2 ether), 0.2 ether);
        assertEq(caller.balance, 10.2 ether);
        assertEq(pour.round(id).shares, 2 ether);
        assertTrue(pour.round(id).settled);
        _empty();
    }

    function test_makesOnlyWhatTheRoundStillTakes() public {
        _skip(AT_ONE - AT_HALF); // the price doubled since the caller looked
        assertEq(_fill(2 ether, 3 ether, 1 ether, 0), 0.6 ether);
        assertEq(pour.round(id).shares, 1 ether);
        assertEq(basket.balanceOf(caller), 0);
        _empty();
    }

    function test_partOfARound() public {
        assertEq(_fill(0.5 ether, 1 ether, 1 ether, 0), 0.05 ether);
        assertEq(pour.round(id).left, 0.75 ether);
        _empty();
    }

    /// @dev B-3: the reason this contract exists.
    function test_someoneElseWasFaster() public {
        _sell(id, 100 ether);
        uint256 before = caller.balance;
        vm.prank(caller);
        vm.expectRevert(PourFiller.NotOnSale.selector);
        filler.fill{value: 1 ether}(id, 2 ether, new PoolKey[][](1), _max(1 ether), 0, block.timestamp);
        assertEq(caller.balance, before);
        assertEq(basket.balanceOf(caller), 0);
    }

    function test_neverAtALoss() public {
        vm.startPrank(caller);
        vm.expectRevert(abi.encodeWithSelector(PourFiller.TooLittleGain.selector, 3.2 ether, 3.2 ether + 1));
        filler.fill{value: 3 ether}(id, 2 ether, new PoolKey[][](1), _max(1 ether), 0.2 ether + 1, block.timestamp);
        zap.set(0.5 ether + 1, 0, 0); // dearer than the sale pays
        vm.expectRevert();
        filler.fill{value: 3 ether}(id, 2 ether, new PoolKey[][](1), _max(2 ether), 0, block.timestamp);
        vm.expectRevert("too dear");
        filler.fill{value: 3 ether}(id, 2 ether, new PoolKey[][](1), _max(1 ether), 0, block.timestamp);
        vm.expectRevert(bytes("late"));
        filler.fill{value: 3 ether}(id, 2 ether, new PoolKey[][](1), _max(2 ether), 0, block.timestamp - 1);
        vm.stopPrank();
        assertEq(caller.balance, 10 ether);
    }

    function testFuzz_neverAtALoss(uint256 cost, uint256 shares, uint256 value, uint256 wait, uint256 minGain) public {
        zap.set(bound(cost, 1, 2 ether), 0, 0);
        value = bound(value, 0, 10 ether);
        _skip(bound(wait, 0, SALE));
        uint256 before = caller.balance;
        minGain = bound(minGain, 0, 0.1 ether);
        vm.prank(caller);
        try filler.fill{value: value}(
            id, bound(shares, 0, 100 ether), new PoolKey[][](1), _max(type(uint256).max), minGain, block.timestamp
        ) returns (
            uint256 gain
        ) {
            assertGe(gain, minGain);
            assertEq(caller.balance, before + gain);
        } catch {
            assertEq(caller.balance, before);
        }
        _empty();
    }

    function test_aZapThatDeliversTooLittle() public {
        zap.set(0.4 ether, 0, 1);
        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TokenCallFailed.selector, address(basket)));
        filler.fill{value: 1 ether}(id, 2 ether, new PoolKey[][](1), _max(1 ether), 0, block.timestamp);
    }

    function test_extraSharesGoToTheCaller() public {
        zap.set(0.4 ether, 5, 0);
        _fill(2 ether, 1 ether, 1 ether, 0);
        assertEq(basket.balanceOf(caller), 5);
        _empty();
    }

    /// @dev HYPE or shares sent to it by mistake do not count as gain, and go to the next caller.
    function test_strayMoneyDoesNotHideALoss() public {
        vm.deal(address(filler), 1 ether);
        zap.set(0.6 ether, 0, 0); // 0.2 lost
        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(PourFiller.TooLittleGain.selector, 3.8 ether, 4 ether));
        filler.fill{value: 3 ether}(id, 2 ether, new PoolKey[][](1), _max(2 ether), 0, block.timestamp);
        zap.set(0.4 ether, 0, 0);
        assertEq(_fill(2 ether, 3 ether, 1 ether, 0), 0.2 ether);
        assertEq(caller.balance, 11.2 ether);
        _empty();
    }

    function test_cannotBeEnteredTwice() public {
        zap.setAgain(
            abi.encodeCall(PourFiller.fill, (id, 1 ether, new PoolKey[][](1), _max(1 ether), 0, block.timestamp))
        );
        _fill(2 ether, 3 ether, 1 ether, 0);
        assertFalse(zap.againOk());
        assertEq(bytes4(zap.againRet()), PourFiller.Reentrancy.selector);
    }

    function test_aCallerThatTakesNoHypeGetsNothingDone() public {
        NoHype n = new NoHype();
        vm.deal(address(this), 1 ether);
        vm.expectRevert(PourFiller.PaymentFailed.selector);
        n.go{value: 1 ether}(filler, id, 2 ether, _max(1 ether));
    }

    function test_needsARealPour() public {
        vm.expectRevert();
        new PourFiller(KraterPour(payable(address(basket))));
    }
}
