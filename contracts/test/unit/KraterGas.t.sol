// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {FeeSlot} from "../../src/FeeSlot.sol";
import {KraterGas} from "../../src/KraterGas.sol";
import {KraterPour} from "../../src/KraterPour.sol";
import {Part, PourBase} from "./PourBase.sol";

contract KraterGasTest is PourBase {
    KraterGas tank;

    function _parts() internal override returns (address, address) {
        tank = new KraterGas(pour, 5 gwei, 1 ether);
        return (address(new Part(address(pour))), address(tank));
    }

    function setUp() public override {
        super.setUp();
        vm.fee(1 gwei);
        vm.txGasPrice(1 gwei);
    }

    function _ready() internal returns (uint256 id) {
        _buy(10 ether);
        id = _open();
        _skip(WAIT);
    }

    function _pay(uint256 id) internal returns (uint256 paid, uint256 back) {
        (address[] memory h, uint256[] memory w, bytes32[][] memory p) = _batch(id);
        vm.prank(stranger, stranger);
        return tank.send(id, h, w, p);
    }

    function test_sendsAndPaysTheGasBack() public {
        _accrue(50 ether);
        tank.collect();
        assertEq(address(tank).balance, 0.5 ether);
        uint256 id = _ready();
        (uint256 paid, uint256 back) = _pay(id);
        assertEq(paid, 4);
        for (uint256 i; i < 4; ++i) {
            assertEq(basket.balanceOf(people[i]), pour.round(id).shares * parts[i] / 100);
        }
        assertGt(back, 100_000 gwei);
        assertLe(back, 400_000 gwei);
        assertEq(stranger.balance, back);
        assertEq(address(tank).balance, 0.5 ether - back);
    }

    /// @dev Nothing is paid for holders who already have their shares, so nobody can empty it by sending again.
    function test_paysOnlyForNewHolders() public {
        vm.deal(address(tank), 1 ether);
        uint256 id = _ready();
        _sendAll(id);
        (uint256 paid, uint256 back) = _pay(id);
        assertEq(paid, 0);
        assertEq(back, 0);
        assertEq(address(tank).balance, 1 ether);
        address[] memory none = new address[](0);
        vm.prank(stranger, stranger);
        (, back) = tank.send(id, none, new uint256[](0), new bytes32[][](0));
        assertEq(back, 0);
    }

    function test_sendsWithoutMoneyToo() public {
        uint256 id = _ready();
        (uint256 paid, uint256 back) = _pay(id);
        assertEq(paid, 4);
        assertEq(back, 0);
        id = _ready();
        vm.deal(address(tank), 7);
        (, back) = _pay(id);
        assertEq(back, 7);
    }

    function test_aHighGasPriceIsPaidOnlyUpToTheLimit() public {
        vm.deal(address(tank), 1 ether);
        uint256 id = _ready();
        uint256 s = vm.snapshotState();
        vm.fee(5 gwei);
        (, uint256 atLimit) = _pay(id);
        vm.revertToState(s);
        vm.fee(500 gwei);
        (, uint256 above) = _pay(id);
        assertApproxEqRel(above, atLimit, 0.001e18);
        vm.revertToState(s);
        vm.txGasPrice(500 gwei); // a tip is the sender's own choice
        (, uint256 tip) = _pay(id);
        assertApproxEqRel(tip, atLimit / 5, 0.001e18);
    }

    function test_whatItDoesNotNeedGoesToHolders() public {
        _accrue(1000 ether); // 10 for it
        vm.prank(stranger);
        tank.collect();
        assertEq(address(tank).balance, 1 ether);
        assertEq(address(pour).balance, 9 ether);
    }

    function test_onlyWallets() public {
        uint256 id = _ready();
        (address[] memory h, uint256[] memory w, bytes32[][] memory p) = _batch(id);
        vm.prank(stranger);
        vm.expectRevert(FeeSlot.OnlyWallets.selector);
        tank.send(id, h, w, p);
    }

    function test_aRefusedBatchPaysNothing() public {
        vm.deal(address(tank), 1 ether);
        uint256 id = _ready();
        (address[] memory h, uint256[] memory w, bytes32[][] memory p) = _batch(id);
        w[0] += 1;
        vm.prank(stranger, stranger);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongProof.selector, people[0]));
        tank.send(id, h, w, p);
        assertEq(address(tank).balance, 1 ether);
    }

    function test_setup() public {
        vm.expectRevert(KraterGas.BadSettings.selector);
        new KraterGas(pour, 0.1 gwei - 1, 1 ether);
        vm.expectRevert(KraterGas.BadSettings.selector);
        new KraterGas(pour, 100 gwei + 1, 1 ether);
        vm.expectRevert(KraterGas.BadSettings.selector);
        new KraterGas(pour, 1 gwei, 0.1 ether - 1);
        vm.expectRevert(KraterGas.BadSettings.selector);
        new KraterGas(pour, 1 gwei, 100 ether + 1);
        vm.expectRevert();
        new KraterGas(KraterPour(payable(address(basket))), 1 gwei, 1 ether);
        KraterGas early = new KraterGas(_new(WAIT, SALE), 1 gwei, 1 ether);
        vm.expectRevert(FeeSlot.NotReady.selector);
        early.collect();
    }
}
