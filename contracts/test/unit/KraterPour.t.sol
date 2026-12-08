// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {KraterPour} from "../../src/KraterPour.sol";
import {ICompositeFactory, IMontraRegistry, PoolKey} from "../../src/interfaces/IExternal.sol";
import {MockERC20, MockFactory, MockRegistry} from "../mocks/Mocks.sol";
import {MockLaunchHook} from "../mocks/PotMocks.sol";

/// @dev Plays KRATER: takes HYPE, or refuses it.
contract HypeTaker {
    bool public refuse;
    uint256 public totalSupply = 1e27;

    function setSupply(uint256 s) external {
        totalSupply = s;
    }

    function setRefuse(bool r) external {
        refuse = r;
    }

    receive() external payable {
        require(!refuse, "refused");
    }
}

/// @dev Sells shares and tries to call back in when it is paid.
contract GreedySeller {
    KraterPour immutable pour;
    bytes public again;
    bool public innerOk;
    bool public refuse;

    constructor(KraterPour p, MockERC20 b) {
        pour = p;
        b.approve(address(p), type(uint256).max);
    }

    function set(bytes calldata data, bool refuse_) external {
        (again, refuse) = (data, refuse_);
    }

    function sell(uint256 id, uint256 shares) external {
        pour.sell(id, shares);
    }

    receive() external payable {
        require(!refuse, "refused");
        if (again.length != 0) (innerOk,) = address(pour).call(again);
    }
}

abstract contract PourBase is Test {
    uint256 constant WAIT = 12 hours;
    uint256 constant SALE = 6 hours;
    uint256 constant PRICE = 1 ether;
    uint256 constant MIN = 0.1 ether;
    // The price goes from 0.25 to 1.5. These are the moments it is 0.5 and 1.
    uint256 constant AT_HALF = SALE / 5;
    uint256 constant AT_ONE = SALE * 3 / 5;

    KraterPour pour;
    MockFactory factory;
    MockRegistry registry;
    MockLaunchHook hook;
    MockERC20 basket;
    HypeTaker krater;
    bytes32 constant POOL = keccak256("krater pool");
    address admin = makeAddr("admin");
    address operator = makeAddr("operator");
    address seller = makeAddr("seller");
    address stranger = makeAddr("stranger");
    address[4] people = [makeAddr("a"), makeAddr("b"), makeAddr("c"), makeAddr("d")];
    uint256[4] parts = [uint256(50), 30, 15, 5];

    function setUp() public virtual {
        vm.chainId(99901);
        vm.warp(1_800_000_000);
        factory = new MockFactory(address(1));
        registry = new MockRegistry();
        hook = new MockLaunchHook();
        registry.set(address(hook), true);
        krater = new HypeTaker();
        basket = new MockERC20();
        factory.set(address(basket), true);
        pour = _new(WAIT, SALE);
        hook.set(POOL, _key(address(krater)), address(pour), address(0));
        vm.startPrank(admin);
        pour.wire(address(hook), POOL, address(krater));
        pour.proposeBasket(address(basket), PRICE);
        vm.stopPrank();
        basket.mint(seller, 1_000_000 ether);
        vm.prank(seller);
        basket.approve(address(pour), type(uint256).max);
        _skip(1 days);
    }

    function _new(uint256 wait_, uint256 sale_) internal returns (KraterPour) {
        return new KraterPour(
            admin,
            operator,
            ICompositeFactory(address(factory)),
            IMontraRegistry(address(registry)),
            wait_,
            sale_,
            MIN,
            10_000 ether
        );
    }

    function _key(address token) internal view returns (PoolKey memory) {
        return PoolKey(address(0), token, 0, 60, address(hook));
    }

    function _skip(uint256 t) internal {
        vm.warp(vm.getBlockTimestamp() + t);
    }

    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(bytes.concat(a, b)) : keccak256(bytes.concat(b, a));
    }

    function _leaves(uint256 id) internal view returns (bytes32[4] memory l) {
        for (uint256 i; i < 4; ++i) {
            l[i] = pour.leaf(id, people[i], parts[i]);
        }
    }

    function _root(uint256 id) internal view returns (bytes32) {
        bytes32[4] memory l = _leaves(id);
        return _pair(_pair(l[0], l[1]), _pair(l[2], l[3]));
    }

    function _proof(uint256 id, uint256 i) internal view returns (bytes32[] memory p) {
        bytes32[4] memory l = _leaves(id);
        p = new bytes32[](2);
        p[0] = l[i ^ 1];
        p[1] = i < 2 ? _pair(l[2], l[3]) : _pair(l[0], l[1]);
    }

    function _fund(uint256 amount) internal {
        vm.deal(address(this), amount);
        hook.accrue{value: amount}(POOL);
        pour.collect();
    }

    function _open() internal returns (uint256 id) {
        id = pour.rounds();
        uint64 from = pour.paidUntil();
        bytes32 root = _root(id);
        uint128 least = pour.minHolding();
        vm.prank(operator, operator);
        pour.open(id, from, uint64(vm.getBlockTimestamp()), root, 100, least, string("ipfs://list"));
    }

    function _sell(uint256 id, uint256 shares) internal returns (uint256 taken, uint256 paid) {
        vm.prank(seller);
        return pour.sell(id, shares);
    }

    function _sendAll(uint256 id) internal {
        address[] memory h = new address[](4);
        uint256[] memory w = new uint256[](4);
        bytes32[][] memory p = new bytes32[][](4);
        for (uint256 i; i < 4; ++i) {
            (h[i], w[i], p[i]) = (people[i], parts[i], _proof(id, i));
        }
        pour.send(id, h, w, p);
    }

    /// @dev Its own call, so `expectRevert` covers all of it.
    function sendAll(uint256 id) external {
        _sendAll(id);
    }

    function _sendOne(uint256 id, address who, uint256 weight, bytes32[] memory proof) internal {
        address[] memory h = new address[](1);
        uint256[] memory w = new uint256[](1);
        bytes32[][] memory p = new bytes32[][](1);
        (h[0], w[0], p[0]) = (who, weight, proof);
        pour.send(id, h, w, p);
    }
}

contract KraterPourTest is PourBase {
    // ---------- the normal way ----------

    function test_holdersGetSharesWithoutDoingAnything() public {
        _fund(10 ether);
        uint256 id = _open();
        _skip(WAIT + AT_ONE); // the price has risen from 0.5 to 1
        assertEq(pour.priceOf(id), 1 ether);
        (uint256 taken, uint256 paid) = _sell(id, 1000 ether);
        assertEq(taken, 10 ether);
        assertEq(paid, 10 ether);
        assertEq(seller.balance, 10 ether);
        assertTrue(pour.round(id).settled, "sold out settles at once");
        vm.prank(stranger);
        _sendAll(id);
        for (uint256 i; i < 4; ++i) {
            assertEq(basket.balanceOf(people[i]), 10 ether * parts[i] / 100);
        }
        assertEq(basket.balanceOf(address(pour)), 0);
        assertEq(pour.lastPrice(), 1 ether);
    }

    function test_priceRisesFromAQuarterToOneAndAHalf() public {
        _fund(1 ether);
        uint256 id = _open();
        assertEq(pour.priceOf(id), 0);
        _skip(WAIT - 1);
        assertEq(pour.priceOf(id), 0);
        _skip(1);
        assertEq(pour.priceOf(id), 0.25 ether);
        _skip(SALE - 1);
        assertApproxEqRel(pour.priceOf(id), 1.5 ether, 0.001e18);
        _skip(1);
        assertEq(pour.priceOf(id), 0);
    }

    function test_severalSellersAndCheapLastPrice() public {
        _fund(10 ether);
        uint256 id = _open();
        _skip(WAIT + AT_HALF);
        _sell(id, 10 ether); // 5 HYPE at 0.5
        _skip(AT_ONE - AT_HALF);
        _sell(id, 5 ether); // 5 HYPE at 1
        assertTrue(pour.round(id).settled);
        assertEq(pour.round(id).shares, 15 ether);
        assertEq(pour.lastPrice(), uint256(10 ether) * 1e18 / 15 ether);
    }

    function test_feesArrivingDuringARoundWaitForTheNext() public {
        _fund(10 ether);
        uint256 id = _open();
        _fund(3 ether);
        assertEq(pour.waiting(), 3 ether);
        _skip(WAIT + AT_ONE);
        _sell(id, 1000 ether);
        assertEq(seller.balance, 10 ether);
        assertEq(pour.waiting(), 3 ether);
        uint256 next = _open();
        assertEq(pour.round(next).budget, 3 ether);
        assertEq(pour.round(next).periodStart, pour.round(id).periodEnd, "no gap and no overlap");
    }

    // ---------- when shares cannot be bought ----------

    function test_unsoldHypeGoesToHolders() public {
        _fund(10 ether);
        uint256 id = _open();
        _skip(WAIT + AT_HALF);
        _sell(id, 4 ether); // 2 HYPE
        vm.expectRevert(KraterPour.TooSoon.selector);
        pour.settle(id);
        _skip(SALE);
        vm.expectRevert(KraterPour.NotOnSale.selector);
        _sell(id, 1 ether);
        vm.prank(stranger);
        pour.settle(id);
        assertEq(address(krater).balance, 8 ether);
        assertEq(pour.misses(), 1);
        assertEq(pour.lastPrice(), PRICE, "only filled sales set the price");
        _sendAll(id);
        assertEq(basket.balanceOf(people[0]), 2 ether);
        vm.expectRevert(KraterPour.NotReady.selector);
        pour.settle(id);
    }

    function test_missesRaiseOnlyTheTopPriceAndStop() public {
        uint256[5] memory top = [uint256(1.5 ether), 3 ether, 6 ether, 12 ether, 12 ether];
        for (uint256 i; i < 5; ++i) {
            _fund(1 ether);
            uint256 id = _open();
            assertEq(pour.round(id).startPrice, 0.25 ether);
            assertEq(pour.round(id).endPrice, top[i]);
            _skip(WAIT + SALE);
        }
        _fund(1 ether);
        uint256 last = _open();
        _skip(WAIT);
        _sell(last, 100 ether);
        assertEq(pour.misses(), 0);
    }

    function test_aCrumbLeftCountsAsFilled() public {
        _fund(10 ether);
        uint256 id = _open();
        _skip(WAIT + AT_HALF);
        _sell(id, 19.98 ether); // leaves 0.01 HYPE
        _skip(SALE);
        pour.settle(id);
        assertEq(pour.misses(), 0);
        assertEq(pour.lastPrice(), 0.5 ether);
        assertEq(address(krater).balance, 0);
        assertEq(pour.waiting(), 0.01 ether, "waits for the next round");
    }

    function test_aTokenThatRefusesHypeCannotBlockRounds() public {
        krater.setRefuse(true);
        _fund(10 ether);
        uint256 id = _open();
        _skip(WAIT + SALE);
        uint256 next = _open(); // settles the first
        assertTrue(pour.round(id).settled);
        assertEq(pour.round(next).budget, 10 ether);
    }

    function test_idleHypeGoesToHoldersWithoutTheTeam() public {
        _fund(10 ether);
        vm.startPrank(stranger, stranger);
        vm.expectRevert(KraterPour.TooSoon.selector);
        pour.giveIdle();
        _skip(13 days);
        pour.giveIdle();
        vm.stopPrank();
        assertEq(address(krater).balance, 10 ether);
        assertEq(pour.paidUntil(), vm.getBlockTimestamp(), "that time is paid");
        _skip(14 days);
        vm.expectRevert(KraterPour.NothingToShare.selector);
        vm.prank(stranger, stranger);
        pour.giveIdle();
    }

    function test_openingAndCancellingDoesNotStopTheIdleClock() public {
        _fund(10 ether);
        for (uint256 i; i < 14; ++i) {
            uint256 id = _open();
            vm.prank(admin);
            pour.cancel(id);
            _skip(1 days);
        }
        vm.prank(stranger, stranger);
        pour.giveIdle();
        assertEq(address(krater).balance, 10 ether);
    }

    function test_idleDoesNotTouchARunningRound() public {
        _fund(10 ether);
        _open();
        _skip(20 days);
        vm.expectRevert(KraterPour.RoundRunning.selector);
        vm.prank(stranger, stranger);
        pour.giveIdle();
    }

    function test_idleRevertsIfTheTokenRefuses() public {
        krater.setRefuse(true);
        _fund(1 ether);
        _skip(14 days);
        vm.expectRevert(KraterPour.PaymentFailed.selector);
        vm.prank(stranger, stranger);
        pour.giveIdle();
    }

    // ---------- lists ----------

    function test_cancelFreesTheHypeAndTheTime() public {
        _fund(10 ether);
        uint64 from = pour.paidUntil();
        uint256 id = _open();
        vm.prank(operator, operator);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.cancel(id);
        vm.startPrank(admin);
        pour.cancel(id);
        vm.expectRevert(KraterPour.NotReady.selector);
        pour.cancel(id);
        vm.stopPrank();
        assertEq(pour.waiting(), 10 ether);
        assertEq(pour.paidUntil(), from);
        _skip(WAIT);
        vm.expectRevert(KraterPour.NotOnSale.selector);
        _sell(id, 1 ether);
        vm.expectRevert(KraterPour.NotSettled.selector);
        this.sendAll(id);
        vm.expectRevert(KraterPour.NotReady.selector);
        pour.settle(id);
        assertEq(pour.round(_open()).budget, 10 ether);
    }

    function test_noCancelOnceTheSaleStarts() public {
        _fund(10 ether);
        uint256 id = _open();
        _skip(WAIT);
        vm.prank(admin);
        vm.expectRevert(KraterPour.TooLate.selector);
        pour.cancel(id);
    }

    function test_openRefusals() public {
        uint64 nowT = uint64(vm.getBlockTimestamp());
        uint64 from = pour.paidUntil();
        bytes32 one = bytes32(uint256(1));
        vm.startPrank(operator, operator);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TooLittle.selector, 0, MIN));
        pour.open(0, from, nowT, one, 100, 10_000 ether, "list");
        vm.deal(address(pour), MIN - 1);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TooLittle.selector, MIN - 1, MIN));
        pour.open(0, from, nowT, one, 100, 10_000 ether, "list");
        vm.deal(address(pour), MIN);
        vm.expectRevert(KraterPour.BadList.selector);
        pour.open(0, from, nowT, 0, 100, 10_000 ether, "list");
        vm.expectRevert(KraterPour.BadList.selector);
        pour.open(0, from, nowT, one, 0, 10_000 ether, "list");
        vm.expectRevert(KraterPour.BadList.selector);
        pour.open(0, from, nowT, one, 100, 10_000 ether, "");
        vm.expectRevert(KraterPour.BadList.selector);
        pour.open(0, from, nowT + 1, one, 100, 10_000 ether, "list");
        vm.expectRevert(KraterPour.BadList.selector);
        pour.open(0, from, nowT - 2 hours - 1, one, 100, 10_000 ether, "list");
        vm.expectRevert(abi.encodeWithSelector(KraterPour.NotNext.selector, 0, from));
        pour.open(1, from, nowT, one, 100, 10_000 ether, "list");
        vm.expectRevert(abi.encodeWithSelector(KraterPour.NotNext.selector, 0, from));
        pour.open(0, from - 1, nowT, one, 100, 10_000 ether, "list");
        pour.open(0, from, nowT - 2 hours, one, 100, 10_000 ether, "list");
        vm.expectRevert(KraterPour.RoundRunning.selector);
        pour.open(1, nowT - 2 hours, nowT, one, 100, 10_000 ether, "list");
        vm.stopPrank();
        vm.prank(admin, admin);
        vm.expectRevert(KraterPour.NotOperator.selector);
        pour.open(1, nowT - 2 hours, nowT, one, 100, 10_000 ether, "list");
    }

    function test_theSameTimeIsNeverPaidTwice() public {
        _fund(1 ether);
        uint64 end = uint64(vm.getBlockTimestamp());
        _open();
        _skip(WAIT);
        _sell(0, 100 ether);
        _fund(1 ether);
        vm.prank(operator, operator);
        vm.expectRevert(KraterPour.BadList.selector);
        pour.open(1, end, end, bytes32(uint256(1)), 100, 10_000 ether, "list");
    }

    /// @dev A list made before a cancel, or for another round, cannot be posted by mistake: its proofs would never work.
    function test_aListForAnotherRoundIsRefused() public {
        _fund(1 ether);
        uint64 from = pour.paidUntil();
        uint64 nowT = uint64(vm.getBlockTimestamp());
        uint256 id = _open();
        vm.prank(admin);
        pour.cancel(id);
        vm.prank(operator, operator);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.NotNext.selector, 1, from));
        pour.open(0, from, nowT, bytes32(uint256(1)), 100, 10_000 ether, "list");
    }

    // ---------- findings of the first review ----------

    /// @dev H-1: rounds worth nothing could push the price up and use up holding time. Now real fees come in first, and too
    ///      little does not open a round.
    function test_worthlessRoundsCannotBeOpened() public {
        vm.deal(address(this), 100 ether);
        hook.accrue{value: 100 ether}(POOL); // waiting at Montra, nobody collected it
        vm.deal(address(pour), 1000);
        uint256 id = _open();
        assertEq(pour.round(id).budget, 100 ether + 1000);
        vm.prank(admin);
        pour.cancel(id);

        KraterPour p = _new(WAIT, SALE);
        hook.set(POOL, _key(address(krater)), address(p), address(0));
        vm.startPrank(admin);
        p.wire(address(hook), POOL, address(krater));
        p.proposeBasket(address(basket), PRICE);
        vm.stopPrank();
        uint64 from = p.paidUntil();
        _skip(1 hours);
        vm.deal(address(p), 1000);
        vm.prank(operator, operator);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TooLittle.selector, 1000, MIN));
        p.open(0, from, uint64(vm.getBlockTimestamp()), bytes32(uint256(1)), 100, 10_000 ether, "list");
    }

    function test_aLateSaleMovesTheNextPriceByAtMostTwice() public {
        for (uint256 i; i < 3; ++i) {
            _fund(1 ether);
            _open();
            _skip(WAIT + SALE);
        }
        _fund(1 ether);
        uint256 id = _open();
        _skip(WAIT + SALE - 1);
        assertGt(pour.priceOf(id), 11 ether);
        _sell(id, 100 ether);
        assertEq(pour.lastPrice(), 2 ether);
    }

    function test_openWorksWhenCollectingFails() public {
        _fund(1 ether);
        hook.set(POOL, _key(address(krater)), stranger, address(0)); // calls to it fail
        uint256 id = _open();
        assertEq(pour.round(id).budget, 1 ether);
        vm.expectRevert(KraterPour.NotReady.selector);
        pour.collectForSelf();
    }

    /// @dev M-1: one wei could wipe two weeks of holding while the fees still waited at Montra, again and again.
    function test_idleTakesTheWaitingFeesAlongAndStartsItsClockAgain() public {
        vm.deal(address(this), 10 ether);
        hook.accrue{value: 10 ether}(POOL);
        vm.deal(address(pour), 1);
        _skip(14 days);
        vm.prank(stranger, stranger);
        pour.giveIdle();
        assertEq(address(krater).balance, 10 ether + 1);
        vm.deal(address(pour), 1);
        vm.expectRevert(KraterPour.TooSoon.selector);
        vm.prank(stranger, stranger);
        pour.giveIdle();
        _skip(1 hours);
        _fund(1 ether);
        _open();
    }

    /// @dev R-1: why, see `onlyWallets` and the fork test.
    function test_onlyPlainWalletsOpenAndGiveIdle() public {
        _fund(1 ether);
        uint64 from = pour.paidUntil();
        _skip(14 days);
        vm.prank(stranger);
        vm.expectRevert(KraterPour.OnlyWallets.selector);
        pour.giveIdle();
        vm.prank(operator);
        vm.expectRevert(KraterPour.OnlyWallets.selector);
        pour.open(0, from, uint64(vm.getBlockTimestamp()), bytes32(uint256(1)), 100, 10_000 ether, "list");
        vm.etch(operator, abi.encodePacked(hex"ef0100", address(basket))); // a wallet with code
        vm.prank(operator, operator);
        vm.expectRevert(KraterPour.OnlyWallets.selector);
        pour.open(0, from, uint64(vm.getBlockTimestamp()), bytes32(uint256(1)), 100, 10_000 ether, "list");
    }

    /// @dev R-2: a wait served long ago does not count.
    function test_anOldOperatorProposalExpires() public {
        vm.prank(admin);
        pour.proposeOperator(admin);
        _skip(10 days + 1);
        vm.expectRevert(KraterPour.TooOld.selector);
        pour.useNextOperator();
    }

    /// @dev R-8: the limit counts when the correction is used, too.
    function test_aCorrectionIsCheckedAgainWhenUsed() public {
        vm.prank(admin);
        pour.proposeBasket(address(basket), PRICE * 4);
        _fund(1 ether);
        uint256 id = _open();
        _skip(WAIT);
        _sell(id, 100 ether);
        _skip(7 days);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.useNextBasket();
    }

    /// @dev H-2: the admin can still become the operator, but only after everyone could see it coming.
    function test_aNewOperatorWaitsInPublic() public {
        vm.prank(admin);
        pour.proposeOperator(admin);
        assertEq(pour.operator(), operator);
        vm.expectRevert(KraterPour.TooSoon.selector);
        pour.useNextOperator();
        _skip(3 days);
        pour.useNextOperator();
        assertEq(pour.operator(), admin);
        vm.expectRevert(KraterPour.NotReady.selector);
        pour.useNextOperator();

        vm.startPrank(admin);
        pour.proposeOperator(stranger);
        pour.proposeOperator(address(0));
        vm.stopPrank();
        assertEq(pour.operator(), address(0), "a stolen key is cut off at once");
        _skip(4 days);
        vm.expectRevert(KraterPour.NotReady.selector);
        pour.useNextOperator();
    }

    /// @dev M-3 and L-1: a correction for the same basket stays near the last price, and a running round cannot undo it.
    function test_aPriceCorrectionIsLimitedAndHolds() public {
        vm.startPrank(admin);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.proposeBasket(address(basket), PRICE * 4 + 1);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.proposeBasket(address(basket), PRICE / 4 - 1);
        pour.proposeBasket(address(basket), PRICE / 4);
        vm.stopPrank();
        _skip(7 days);
        _fund(1 ether);
        uint256 id = _open();
        pour.useNextBasket();
        _skip(WAIT + AT_ONE);
        _sell(id, 100 ether);
        assertEq(pour.lastPrice(), PRICE / 4);
    }

    function test_theMinimumHoldingCanOnlyGoDown() public {
        _fund(1 ether);
        uint256 id = _open();
        vm.prank(stranger);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.lowerMinHolding(5000 ether);
        vm.startPrank(admin);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.lowerMinHolding(10_000 ether);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.lowerMinHolding(20_000 ether);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.lowerMinHolding(1000 ether - 1);
        pour.lowerMinHolding(1000 ether);
        vm.stopPrank();
        assertEq(pour.round(id).minHolding, 10_000 ether, "a round keeps its rule");
        _skip(WAIT + AT_ONE);
        _sell(id, 100 ether);
        _fund(1 ether);
        assertEq(pour.round(_open()).minHolding, 1000 ether);
    }

    /// @dev N-1: without this the round would say 1,000 for a list made with 10,000, and the list would look wrong.
    function test_aListMadeBeforeTheMinimumWasLoweredIsRefused() public {
        _fund(1 ether);
        uint64 from = pour.paidUntil();
        vm.prank(admin);
        pour.lowerMinHolding(1000 ether);
        vm.prank(operator, operator);
        vm.expectRevert(KraterPour.BadList.selector);
        pour.open(0, from, uint64(vm.getBlockTimestamp()), bytes32(uint256(1)), 100, 10_000 ether, "list");
        assertEq(pour.round(_open()).minHolding, 1000 ether);
    }

    /// @dev N-2: with more tokens the minimum holding would mean nothing.
    function test_wireRefusesAHugeSupply() public {
        KraterPour p = _new(WAIT, SALE);
        hook.set(POOL, _key(address(krater)), address(p), address(0));
        krater.setSupply(1e27 + 1);
        vm.startPrank(admin);
        vm.expectRevert(KraterPour.BadLaunch.selector);
        p.wire(address(hook), POOL, address(krater));
        krater.setSupply(1e27);
        p.wire(address(hook), POOL, address(krater));
    }

    function test_anOldProposalExpires() public {
        factory.set(address(2), true);
        vm.prank(admin);
        pour.proposeBasket(address(2), 1 ether);
        _skip(14 days + 1);
        vm.expectRevert(KraterPour.TooOld.selector);
        pour.useNextBasket();
    }

    /// @dev L-3: the sale starts at a quarter, so a basket that lost up to three quarters since still gets a fair price.
    function test_aSeriesOfSalesFollowsAFallingMarket() public {
        uint256 market = 1 ether;
        for (uint256 i; i < 6; ++i) {
            market = market * 2 / 5;
            _fund(1 ether);
            uint256 id = _open();
            _skip(WAIT);
            while (pour.priceOf(id) < market) _skip(30);
            assertLe(pour.priceOf(id), market * 101 / 100);
            _sell(id, 1e30);
        }
    }

    // ---------- sending ----------

    function _settled() internal returns (uint256 id) {
        _fund(10 ether);
        id = _open();
        _skip(WAIT + AT_ONE);
        _sell(id, 1000 ether);
    }

    function test_nobodyIsPaidTwiceAndABatchCannotBeSpoiled() public {
        uint256 id = _settled();
        vm.prank(stranger);
        _sendOne(id, people[1], parts[1], _proof(id, 1));
        _sendAll(id);
        _sendAll(id);
        assertEq(basket.balanceOf(people[1]), 3 ether);
        assertEq(basket.balanceOf(address(pour)), 0);
    }

    function test_wrongProofsAreRefused() public {
        uint256 id = _settled();
        bytes32[] memory proof = _proof(id, 0);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongProof.selector, stranger));
        _sendOne(id, stranger, parts[0], proof);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongProof.selector, people[0]));
        _sendOne(id, people[0], parts[0] + 1, proof);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongProof.selector, people[0]));
        _sendOne(id, people[0], parts[0], new bytes32[](0));
    }

    function test_aProofFromAnotherRoundIsRefused() public {
        uint256 id = _settled();
        _fund(10 ether);
        uint256 next = _open();
        _skip(WAIT + AT_ONE);
        _sell(next, 1000 ether);
        bytes32[] memory old = _proof(id, 0);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongProof.selector, people[0]));
        _sendOne(next, people[0], parts[0], old);
        _sendAll(next);
        _sendAll(id);
        assertEq(basket.balanceOf(address(pour)), 0);
    }

    /// @dev A list that adds up to more than it says can never reach another round's shares.
    function test_aListThatLiesAboutItsTotalStaysInsideItsRound() public {
        uint256 first = _settled();
        _fund(10 ether);
        bytes32 root = _root(1);
        uint64 from = pour.paidUntil();
        uint256 id = 1;
        vm.prank(operator, operator);
        pour.open(id, from, uint64(vm.getBlockTimestamp()), root, 60, 10_000 ether, "list");
        _skip(WAIT + AT_ONE);
        _sell(id, 1000 ether);
        _sendOne(id, people[0], parts[0], _proof(id, 0));
        bytes32[] memory proof = _proof(id, 1);
        vm.expectRevert(KraterPour.OverTotal.selector);
        _sendOne(id, people[1], parts[1], proof);
        _sendAll(first);
        assertGe(basket.balanceOf(people[3]), 0.5 ether, "the first round is whole");
    }

    function test_sendNeedsASettledRoundAndEqualLengths() public {
        _fund(10 ether);
        uint256 id = _open();
        vm.expectRevert(KraterPour.NotSettled.selector);
        this.sendAll(id);
        vm.expectRevert(KraterPour.LengthMismatch.selector);
        pour.send(id, new address[](1), new uint256[](0), new bytes32[][](1));
    }

    function test_aFailedTransferRevertsAndCanBeRetried() public {
        uint256 id = _settled();
        basket.setReturnFalse(true, false);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TokenCallFailed.selector, address(basket)));
        this.sendAll(id);
        basket.setReturnFalse(false, false);
        _sendAll(id);
        assertEq(basket.balanceOf(people[0]), 5 ether);
    }

    // ---------- selling ----------

    function test_sellRefusals() public {
        _fund(10 ether);
        uint256 id = _open();
        vm.expectRevert(KraterPour.NotOnSale.selector);
        _sell(id, 1 ether);
        _skip(WAIT);
        vm.expectRevert(KraterPour.TooSmall.selector);
        _sell(id, 1);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TokenCallFailed.selector, address(basket)));
        pour.sell(id, 1 ether);
        basket.setFee(100, address(0), address(pour));
        vm.expectRevert(KraterPour.ShortDelivery.selector);
        _sell(id, 1 ether);
    }

    function test_reentryIsRefused() public {
        GreedySeller g = new GreedySeller(pour, basket);
        basket.mint(address(g), 100 ether);
        _fund(10 ether);
        uint256 id = _open();
        _skip(WAIT + AT_HALF);
        g.set(abi.encodeCall(KraterPour.sell, (id, 1 ether)), false);
        g.sell(id, 1 ether);
        assertFalse(g.innerOk());
        assertEq(address(g).balance, 0.5 ether);
        g.set("", true);
        vm.expectRevert(KraterPour.PaymentFailed.selector);
        g.sell(id, 1 ether);
    }

    /// @dev Never pays more than the price, never more than the budget, and only for shares that arrived.
    function testFuzz_sell(uint96 budget, uint128 shares, uint256 at) public {
        budget = uint96(bound(budget, MIN, type(uint96).max));
        at = bound(at, 0, SALE - 1);
        basket.mint(seller, type(uint128).max);
        _fund(budget);
        uint256 id = _open();
        _skip(WAIT + at);
        uint256 price = pour.priceOf(id);
        assertGe(price, PRICE / 4);
        assertLe(price, PRICE * 3 / 2);
        if (uint256(shares) * price / 1e18 == 0) {
            vm.expectRevert(KraterPour.TooSmall.selector);
            _sell(id, shares);
            return;
        }
        uint256 had = basket.balanceOf(address(pour));
        (uint256 taken, uint256 paid) = _sell(id, shares);
        assertLe(taken, shares);
        assertLe(paid, budget);
        assertLe(paid * 1e18, taken * price);
        assertEq(basket.balanceOf(address(pour)) - had, taken);
        assertEq(address(pour).balance, budget - paid);
    }

    // ---------- baskets and roles ----------

    function test_aNewBasketWaitsSevenDaysAndLeavesOldRoundsAlone() public {
        MockERC20 two = new MockERC20();
        vm.prank(admin);
        vm.expectRevert(KraterPour.BadBasket.selector);
        pour.proposeBasket(address(two), 2 ether);
        factory.set(address(two), true);
        vm.prank(admin);
        pour.proposeBasket(address(two), 2 ether);
        _skip(7 days - 1);
        vm.expectRevert(KraterPour.TooSoon.selector);
        pour.useNextBasket();
        assertEq(pour.basket(), address(basket));

        _fund(10 ether);
        uint256 id = _open();
        _skip(WAIT + AT_ONE);
        vm.prank(stranger);
        pour.useNextBasket();
        _sell(id, 1000 ether); // the running round still buys the old basket
        assertEq(basket.balanceOf(address(pour)), 10 ether);
        assertEq(pour.lastPrice(), 2 ether, "the old basket's price does not overwrite the new one's");
        _sendAll(id);
        assertEq(basket.balanceOf(people[0]), 5 ether);
        vm.expectRevert(KraterPour.NotReady.selector);
        pour.useNextBasket();
    }

    function test_aProposalCanBeDropped() public {
        factory.set(address(2), true);
        vm.startPrank(admin);
        pour.proposeBasket(address(2), 1 ether);
        pour.dropBasketProposal();
        vm.stopPrank();
        _skip(8 days);
        vm.expectRevert(KraterPour.NotReady.selector);
        pour.useNextBasket();
    }

    function test_badBasketPrices() public {
        vm.startPrank(admin);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.proposeBasket(address(basket), 1e6 - 1);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.proposeBasket(address(basket), uint256(type(uint96).max) + 1);
    }

    function test_onlyTheAdminHasItsPowers() public {
        vm.startPrank(stranger);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.wire(address(hook), POOL, address(krater));
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.proposeOperator(stranger);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.proposeBasket(address(basket), 1 ether);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.dropBasketProposal();
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.proposeAdmin(stranger);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.acceptAdmin();
        vm.stopPrank();

        vm.prank(admin);
        pour.proposeAdmin(stranger);
        assertEq(pour.admin(), admin);
        vm.prank(stranger);
        pour.acceptAdmin();
        assertEq(pour.admin(), stranger);
        vm.prank(admin);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.proposeOperator(admin);
        vm.prank(stranger);
        pour.proposeOperator(seller);
        assertEq(pour.nextOperator(), seller);
    }

    // ---------- setup ----------

    function test_constructorRefusals() public {
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(1 hours - 1, SALE);
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(7 days + 1, SALE);
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(WAIT, 1 hours - 1);
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(WAIT, 7 days + 1);
        admin = address(0);
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(WAIT, SALE);
        vm.chainId(1);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongChain.selector, 1));
        _new(WAIT, SALE);
    }

    function test_wireRefusals() public {
        KraterPour p = _new(WAIT, SALE);
        vm.expectRevert(KraterPour.NotReady.selector);
        p.collect();
        vm.expectRevert(KraterPour.NotReady.selector);
        vm.prank(stranger, stranger);
        p.giveIdle();
        vm.prank(operator, operator);
        vm.expectRevert(KraterPour.NotReady.selector);
        p.open(0, 0, uint64(vm.getBlockTimestamp()), bytes32(uint256(1)), 1, 10_000 ether, "list");
        vm.startPrank(admin);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.UnknownHook.selector, stranger));
        p.wire(stranger, POOL, address(krater));
        hook.set(POOL, _key(address(krater)), stranger, address(0));
        vm.expectRevert(KraterPour.BadLaunch.selector); // pays someone else
        p.wire(address(hook), POOL, address(krater));
        hook.set(POOL, _key(address(krater)), address(p), address(9)); // not paired with HYPE
        vm.expectRevert(KraterPour.BadLaunch.selector);
        p.wire(address(hook), POOL, address(krater));
        hook.set(POOL, _key(address(krater)), address(p), address(0));
        vm.expectRevert(KraterPour.BadLaunch.selector); // someone else's launch that pays this contract
        p.wire(address(hook), POOL, stranger);
        p.wire(address(hook), POOL, address(krater));
        vm.expectRevert(KraterPour.AlreadyWired.selector);
        p.wire(address(hook), POOL, address(krater));
    }
}

/// @dev Random order of everything anyone can do, with the books kept outside the contract.
contract PourHandler is PourBase {
    uint256 public funded;
    uint256 public paidToSellers;
    uint256 public sends;

    constructor() {
        setUp();
    }

    function fund(uint96 a) external {
        uint256 amount = bound(a, 1, 1000 ether);
        _fund(amount);
        funded += amount;
    }

    function open() external {
        try this.openIt() {} catch {}
    }

    function openIt() external {
        _open();
    }

    function cancel() external {
        uint256 n = pour.rounds();
        if (n == 0) return;
        vm.prank(admin);
        try pour.cancel(n - 1) {} catch {}
    }

    function sell(uint128 shares) external {
        uint256 n = pour.rounds();
        if (n == 0) return;
        // Usually go to the sale first, or almost no random run would have one.
        uint256 start = pour.round(n - 1).saleStart;
        if (shares % 4 != 0 && vm.getBlockTimestamp() < start) vm.warp(start + shares % SALE);
        vm.prank(seller);
        try pour.sell(n - 1, bound(shares, 1, 5000 ether)) returns (uint256, uint256 paid) {
            paidToSellers += paid;
        } catch {}
    }

    function settle() external {
        uint256 n = pour.rounds();
        if (n != 0) {
            try pour.settle(n - 1) {} catch {}
        }
    }

    function send(uint256 seed, uint256 who) external {
        uint256 n = pour.rounds();
        if (n == 0) return;
        uint256 id = seed % n;
        who %= 4;
        try this.sendIt(id, who) {
            ++sends;
        } catch {}
    }

    function sendIt(uint256 id, uint256 who) external {
        _sendOne(id, people[who], parts[who], _proof(id, who));
    }

    function idle() external {
        vm.prank(stranger, stranger);
        try pour.giveIdle() {} catch {}
    }

    function pass(uint32 t) external {
        _skip(bound(t, 1 minutes, 1 days));
    }

    function roundCount() external view returns (uint256) {
        return pour.rounds();
    }

    /// @dev Shares the contract still owes to lists.
    function owedShares() external view returns (uint256 owed) {
        for (uint256 id; id < pour.rounds(); ++id) {
            KraterPour.Round memory r = pour.round(id);
            owed += uint256(r.shares) * (r.totalWeight - r.sentWeight) / r.totalWeight;
        }
    }

    function check() external view {
        assertEq(funded, address(pour).balance + paidToSellers + address(krater).balance, "HYPE went elsewhere");
        uint256 n = pour.rounds();
        if (n != 0) assertGe(address(pour).balance, pour.round(n - 1).left, "a round's HYPE is missing");
        assertGe(basket.balanceOf(address(pour)), this.owedShares(), "holders' shares are missing");
    }
}

contract KraterPourInvariantTest is Test {
    PourHandler handler;

    function setUp() public {
        handler = new PourHandler();
        bytes4[] memory s = new bytes4[](9);
        s[0] = PourHandler.fund.selector;
        s[1] = PourHandler.open.selector;
        s[2] = PourHandler.cancel.selector;
        s[3] = PourHandler.sell.selector;
        s[4] = PourHandler.settle.selector;
        s[5] = PourHandler.send.selector;
        s[6] = PourHandler.idle.selector;
        s[7] = PourHandler.pass.selector;
        s[8] = PourHandler.pass.selector;
        targetContract(address(handler));
        targetSelector(FuzzSelector(address(handler), s));
    }

    /// @dev The random runs are only worth something if sales and sends really happen in them.
    function afterInvariant() public view {
        // Checked over a fixed run in test_theRandomHandlerReallySellsAndSends.
        console2.log(
            "rounds / HYPE paid to sellers / sends", handler.roundCount(), handler.paidToSellers(), handler.sends()
        );
    }

    function test_theRandomHandlerReallySellsAndSends() public {
        for (uint256 i; i < 5; ++i) {
            handler.fund(10 ether);
            handler.open();
            handler.sell(4001 ether + 1);
            handler.pass(type(uint32).max);
            handler.settle();
            handler.send(i, i);
            handler.check();
        }
        assertEq(handler.roundCount(), 5);
        assertGt(handler.paidToSellers(), 0);
        assertEq(handler.sends(), 5);
    }

    function invariant_moneyOnlyGoesToSellersAndHolders() public view {
        handler.check();
    }
}
