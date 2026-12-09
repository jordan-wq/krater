// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {FeeSlot} from "../../src/FeeSlot.sol";
import {KraterPour} from "../../src/KraterPour.sol";
import {MockERC20} from "../mocks/Mocks.sol";
import {Part, PartSplitter, PourBase} from "./PourBase.sol";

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

contract KraterPourTest is PourBase {
    // ---------- the normal way ----------

    function test_holdersGetSharesWithoutDoingAnything() public {
        _accrue(12.5 ether);
        uint256 s = _start(); // brings the fees in: 80% of them
        assertEq(pour.sale().left, 10 ether);
        _skip(AT_ONE);
        assertEq(pour.priceOf(s), 1 ether);
        (uint256 taken, uint256 paid) = _sell(s, 1000 ether);
        assertEq(taken, 10 ether);
        assertEq(paid, 10 ether);
        assertEq(seller.balance, 10 ether);
        assertEq(pour.priceOf(s), 0, "nothing left to spend");
        uint256 id = _open();
        _skip(WAIT);
        vm.prank(stranger);
        assertEq(_sendAll(id), 4);
        for (uint256 i; i < 4; ++i) {
            assertEq(basket.balanceOf(people[i]), 10 ether * parts[i] / 100);
        }
        assertEq(basket.balanceOf(address(pour)), 0);
    }

    function test_priceRisesFromAQuarterToOneAndAHalf() public {
        assertEq(pour.priceOf(0), 0);
        _fund(1 ether);
        uint256 id = _start();
        assertEq(pour.priceOf(id), 0.25 ether);
        assertEq(pour.priceOf(id + 1), 0);
        _skip(SALE - 1);
        assertApproxEqRel(pour.priceOf(id), 1.5 ether, 0.001e18);
        _skip(1);
        assertEq(pour.priceOf(id), 0);
    }

    function test_aDayOfSalesGoesIntoOneList() public {
        uint256 n;
        for (uint256 end = vm.getBlockTimestamp() + 1 days - SALE; vm.getBlockTimestamp() < end; ++n) {
            _buy(1 ether);
        }
        assertEq(n, 57, "every 25 minutes");
        uint256 id = _open();
        assertEq(pour.round(id).shares, 57 ether);
        assertEq(pour.round(id).spent, 57 ether);
        assertEq(pour.bought().shares, 0);
        _skip(WAIT);
        _sendAll(id);
        assertEq(basket.balanceOf(people[0]), 28.5 ether);
    }

    function test_severalSellersInOneSale() public {
        _fund(10 ether);
        uint256 id = _start();
        _skip(AT_HALF);
        _sell(id, 10 ether); // 5 HYPE at 0.5
        _skip(AT_ONE - AT_HALF);
        _sell(id, 5 ether); // 5 HYPE at 1
        assertEq(pour.bought().shares, 15 ether);
        assertEq(pour.bought().spent, 10 ether);
    }

    function test_onlyOneSalePerInterval() public {
        _fund(10 ether);
        uint256 id = _start();
        _skip(AT_ONE);
        _sell(id, 1000 ether); // sold out early
        _fund(10 ether);
        _skip(SALE - AT_ONE - 1);
        vm.prank(stranger, stranger);
        vm.expectRevert(KraterPour.SaleRunning.selector);
        pour.startSale();
        _skip(1);
        assertEq(_start(), id + 1);
    }

    function test_hypeArrivingDuringASaleWaitsForTheNext() public {
        _fund(10 ether);
        uint256 id = _start();
        _fund(3 ether);
        assertEq(pour.waiting(), 3 ether);
        _skip(AT_ONE);
        _sell(id, 1000 ether);
        assertEq(seller.balance, 10 ether);
        _skip(SALE);
        _start();
        assertEq(pour.sale().left, 3 ether);
    }

    function test_sharesBoughtAfterAListGoToTheNext() public {
        _buy(1 ether);
        _fund(2 ether);
        uint256 s = _start();
        uint256 id = _open(); // while a sale runs
        _skip(AT_ONE);
        _sell(s, 1000 ether);
        assertEq(pour.round(id).shares, 1 ether);
        assertEq(pour.bought().shares, 2 ether);
        _skip(WAIT);
        uint256 next = _open();
        assertEq(pour.round(next).shares, 2 ether);
        assertEq(pour.round(next).periodStart, pour.round(id).periodEnd, "no gap and no overlap");
        _sendAll(id);
        _skip(WAIT);
        _sendAll(next);
        assertEq(basket.balanceOf(address(pour)), 0);
    }

    // ---------- when shares cannot be bought ----------

    function test_unsoldHypeIsOfferedAgain() public {
        _fund(10 ether);
        uint256 id = _start();
        _skip(AT_HALF);
        _sell(id, 4 ether); // 2 HYPE
        _skip(SALE);
        vm.expectRevert(KraterPour.NotOnSale.selector);
        _sell(id, 1 ether);
        assertEq(pour.waiting(), 8 ether);
        _start();
        assertEq(pour.sale().left, 8 ether);
        // A seller who comes too late does not slip into the next sale at a quarter of the price.
        vm.expectRevert(KraterPour.NotOnSale.selector);
        _sell(id, 1 ether);
    }

    function _failADay() internal {
        for (uint256 end = vm.getBlockTimestamp() + 1 days; vm.getBlockTimestamp() < end;) {
            _start();
            _skip(SALE);
        }
    }

    function test_missedDaysRaiseOnlyTheTopPriceAndStop() public {
        uint256[5] memory top = [uint256(1.5 ether), 3 ether, 6 ether, 12 ether, 12 ether];
        _fund(1 ether);
        for (uint256 i; i < 5; ++i) {
            uint256 s = vm.snapshotState();
            _start();
            assertEq(pour.sale().startPrice, 0.25 ether);
            assertEq(pour.sale().endPrice, top[i]);
            vm.revertToState(s);
            _failADay();
        }
        assertEq(pour.lastPrice(), PRICE);
    }

    /// @dev Many sales a day must not mean many price changes a day. Nobody else sells here, and one seller always waits for
    ///      the top.
    function test_thePriceMovesAtMostOnceADayAndAtMostTwice() public {
        _fund(1 ether);
        for (uint256 i; i < 3; ++i) {
            _failADay();
        }
        _start();
        assertEq(pour.misses(), 3);
        _skip(SALE - 1);
        _sell(0 + pour.sales() - 1, type(uint128).max);
        _skip(1);
        uint256 changes;
        for (uint256 i; i < 56; ++i) {
            _fund(1 ether);
            uint256 before = pour.lastPrice();
            uint256 id = _start();
            if (pour.lastPrice() != before) ++changes;
            _skip(SALE - 1);
            _sell(id, type(uint128).max);
            _skip(1);
        }
        assertEq(changes, 0, "less than a day");
        _fund(1 ether);
        _skip(SALE);
        _start();
        assertEq(pour.lastPrice(), 2 ether, "they paid about 12");
        assertEq(pour.misses(), 0);
    }

    function test_thePriceFollowsADaysAverage() public {
        _fund(10 ether);
        uint256 id = _start();
        _skip(AT_HALF);
        _sell(id, 10 ether); // 5 HYPE at 0.5
        _skip(AT_ONE - AT_HALF);
        _sell(id, 5 ether); // 5 HYPE at 1
        _skip(1 days);
        _fund(1 ether);
        _start();
        assertEq(pour.lastPrice(), uint256(10 ether) * 1e18 / 15 ether);
        assertEq(pour.lastFilled(), vm.getBlockTimestamp());
    }

    /// @dev Less than half spent: the day counts as missed, so buying a crumb does not keep the idle clock from running out.
    function test_aCrumbDoesNotMakeAGoodDay() public {
        _fund(10 ether);
        uint256 since = pour.lastFilled();
        uint256 id = _start();
        _sell(id, 1 ether);
        _skip(1 days);
        _start();
        assertEq(pour.misses(), 1);
        assertEq(pour.lastFilled(), since);
        assertEq(pour.lastPrice(), PRICE);
    }

    /// @dev L-3: sales start at a quarter, so a basket that lost up to three quarters in a day still gets a fair price.
    function test_salesFollowAFallingMarket() public {
        uint256 market = 1 ether;
        for (uint256 i; i < 6; ++i) {
            market = market * 2 / 5;
            _fund(1 ether);
            uint256 id = _start();
            while (pour.priceOf(id) < market) {
                _skip(1);
            }
            assertLe(pour.priceOf(id), market * 101 / 100);
            _sell(id, type(uint128).max);
            _skip(1 days);
            _open();
        }
    }

    function test_idleHypeGoesToHoldersWithoutTheTeam() public {
        _accrue(12.5 ether);
        vm.startPrank(stranger, stranger);
        vm.expectRevert(KraterPour.TooSoon.selector);
        pour.giveIdle();
        _skip(13 days);
        pour.giveIdle();
        assertEq(address(krater).balance, 10 ether, "what waited at Montra too");
        _fund(1);
        vm.expectRevert(KraterPour.TooSoon.selector); // the clock starts again
        pour.giveIdle();
        vm.deal(address(pour), 0);
        _skip(14 days);
        vm.expectRevert(KraterPour.NothingToShare.selector);
        pour.giveIdle();
        vm.stopPrank();
    }

    function test_idleTakesUnsoldHypeButNotARunningSale() public {
        _fund(10 ether);
        _skip(14 days);
        _start();
        vm.prank(stranger, stranger);
        vm.expectRevert(KraterPour.SaleRunning.selector);
        pour.giveIdle();
        _skip(SALE);
        vm.prank(stranger, stranger);
        pour.giveIdle();
        assertEq(address(krater).balance, 10 ether);
        assertEq(pour.waiting(), 0);
    }

    function test_idleRevertsIfTheTokenRefuses() public {
        krater.setRefuse(true);
        _fund(1 ether);
        _skip(14 days);
        vm.expectRevert(FeeSlot.PaymentFailed.selector);
        vm.prank(stranger, stranger);
        pour.giveIdle();
    }

    /// @dev With the operator gone, shares nobody can send must not pile up. The HYPE then goes to holders.
    function test_buyingStopsWhenNoListComes() public {
        _buy(1 ether);
        uint256 since = pour.bought().since;
        _fund(1 ether);
        vm.warp(since + 3 days);
        uint256 s = vm.snapshotState();
        _start();
        vm.revertToState(s);
        _skip(1);
        vm.prank(stranger, stranger);
        vm.expectRevert(KraterPour.ListFirst.selector);
        pour.startSale();
        s = vm.snapshotState();
        _open();
        _start();
        vm.revertToState(s);
        _skip(14 days);
        vm.prank(stranger, stranger);
        pour.giveIdle();
        assertEq(address(krater).balance, 1 ether);
        assertEq(pour.bought().shares, 1 ether, "bought shares still wait for a list");
    }

    /// @dev Review M-1: a rest too small for a list, older than three days, blocked both `startSale` and `open` for good.
    function test_aSmallRestDoesNotStopBuyingForGood() public {
        _fund(1 ether);
        _sell(_start(), 100);
        vm.deal(address(pour), 0);
        _skip(30 days);
        _fund(1 ether);
        uint256 id = _start();
        _skip(AT_ONE);
        _sell(id, type(uint128).max);
        _skip(SALE);
        _fund(1 ether);
        vm.prank(stranger, stranger);
        vm.expectRevert(KraterPour.ListFirst.selector); // now there is enough for one, and it is overdue
        pour.startSale();
        _open();
        _start();
    }

    /// @dev Review L-3: after a quiet time, anyone could give HYPE away although buying worked again.
    function test_idleWaitsWhenBuyingWorksAgain() public {
        _skip(20 days);
        _buy(10 ether);
        _fund(10 ether);
        vm.prank(stranger, stranger);
        vm.expectRevert(KraterPour.TooSoon.selector);
        pour.giveIdle();
        _skip(14 days); // and then nothing again
        vm.prank(stranger, stranger);
        pour.giveIdle();
        assertEq(address(krater).balance, 10 ether);
    }

    /// @dev Review P-1: sale after sale, without one purchase, kept everyone from giving idle HYPE to holders.
    function test_endlessSalesDoNotBlockIdle() public {
        _fund(1 ether);
        uint256 id;
        for (uint256 i; i < 14 days / SALE + 1; ++i) {
            id = _start();
            _skip(SALE);
        }
        id = _start();
        assertGt(pour.priceOf(id), 0);
        vm.prank(stranger, stranger);
        pour.giveIdle();
        assertEq(address(krater).balance, 1 ether);
        assertEq(pour.priceOf(id), 0);
        assertEq(pour.waiting(), 0);
    }

    function test_startRefusals() public {
        vm.prank(stranger, stranger);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TooLittle.selector, 0, MIN));
        pour.startSale();
        _fund(1 ether);
        vm.startPrank(stranger); // a contract
        vm.expectRevert(FeeSlot.OnlyWallets.selector);
        pour.startSale();
        vm.expectRevert(FeeSlot.OnlyWallets.selector);
        pour.giveIdle();
        vm.stopPrank();
        vm.etch(stranger, abi.encodePacked(hex"ef0100", address(basket))); // a wallet with code
        vm.prank(stranger, stranger);
        vm.expectRevert(FeeSlot.OnlyWallets.selector);
        pour.startSale();
    }

    function test_aSaleStartsWhenCollectingFails() public {
        _fund(1 ether);
        hook.set(POOL, _key(address(krater)), stranger, address(0)); // calls to it fail
        _start();
        assertEq(pour.sale().left, 1 ether);
        vm.expectRevert(FeeSlot.NotReady.selector);
        pour.collectForSelf();
    }

    // ---------- lists ----------

    function test_cancelFreesTheSharesAndTheTime() public {
        _buy(10 ether);
        uint64 from = pour.paidUntil();
        uint256 id = _open();
        vm.prank(operator, operator);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.cancel(id);
        vm.startPrank(admin);
        pour.cancel(id);
        vm.expectRevert(FeeSlot.NotReady.selector);
        pour.cancel(id);
        vm.stopPrank();
        assertEq(pour.bought().shares, 10 ether);
        assertEq(pour.bought().spent, 10 ether);
        assertEq(pour.paidUntil(), from);
        _buy(1 ether); // buying went on
        _skip(WAIT);
        vm.expectRevert(KraterPour.TooSoon.selector);
        this.sendAll(id);
        uint256 next = _open();
        assertEq(pour.round(next).shares, 11 ether);
        _skip(WAIT);
        _sendAll(next);
        assertEq(basket.balanceOf(address(pour)), 0);
    }

    function test_noCancelOnceSharesCanBeSent() public {
        _buy(10 ether);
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
        vm.prank(operator, operator);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TooLittle.selector, 0, MIN));
        pour.open(0, from, nowT, one, 100, 10_000 ether, "list");
        _fund(1 ether);
        uint256 s = _start();
        _sell(s, 4 * MIN - 100); // at a quarter: just under the minimum
        vm.prank(operator, operator);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TooLittle.selector, MIN - 25, MIN));
        pour.open(0, from, nowT, one, 100, 10_000 ether, "list");
        _sell(s, 100);
        vm.startPrank(operator, operator);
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
        vm.expectRevert(KraterPour.RoundWaiting.selector);
        pour.open(1, nowT - 2 hours, nowT, one, 100, 10_000 ether, "list");
        vm.stopPrank();
        vm.prank(admin, admin);
        vm.expectRevert(KraterPour.NotOperator.selector);
        pour.open(1, nowT - 2 hours, nowT, one, 100, 10_000 ether, "list");
    }

    function test_theSameTimeIsNeverPaidTwice() public {
        _buy(1 ether);
        uint64 end = uint64(vm.getBlockTimestamp());
        _open();
        _skip(WAIT);
        _buy(1 ether);
        vm.prank(operator, operator);
        vm.expectRevert(KraterPour.BadList.selector);
        pour.open(1, end, end, bytes32(uint256(1)), 100, 10_000 ether, "list");
    }

    /// @dev A list made before a cancel, or for another round, cannot be posted by mistake: its proofs would never work.
    function test_aListForAnotherRoundIsRefused() public {
        _buy(1 ether);
        uint64 from = pour.paidUntil();
        uint64 nowT = uint64(vm.getBlockTimestamp());
        uint256 id = _open();
        vm.prank(admin);
        pour.cancel(id);
        vm.prank(operator, operator);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.NotNext.selector, 1, from));
        pour.open(0, from, nowT, bytes32(uint256(1)), 100, 10_000 ether, "list");
    }

    function test_theMinimumHoldingCanOnlyGoDown() public {
        _buy(1 ether);
        uint256 id = _open();
        vm.prank(stranger);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.lowerMinHolding(5000 ether);
        vm.startPrank(admin);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.lowerMinHolding(10_000 ether);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.lowerMinHolding(1000 ether - 1);
        pour.lowerMinHolding(1000 ether);
        vm.stopPrank();
        assertEq(pour.round(id).minHolding, 10_000 ether, "a round keeps its rule");
        _skip(WAIT);
        _buy(1 ether);
        assertEq(pour.round(_open()).minHolding, 1000 ether);
    }

    /// @dev N-1: without this the round would say 1,000 for a list made with 10,000, and the list would look wrong.
    function test_aListMadeBeforeTheMinimumWasLoweredIsRefused() public {
        _buy(1 ether);
        uint64 from = pour.paidUntil();
        vm.prank(admin);
        pour.lowerMinHolding(1000 ether);
        vm.prank(operator, operator);
        vm.expectRevert(KraterPour.BadList.selector);
        pour.open(0, from, uint64(vm.getBlockTimestamp()), bytes32(uint256(1)), 100, 10_000 ether, "list");
    }

    // ---------- roles ----------

    /// @dev R-2: a wait served long ago does not count.
    function test_anOldOperatorProposalExpires() public {
        vm.prank(admin);
        pour.proposeOperator(admin);
        _skip(10 days + 1);
        vm.expectRevert(KraterPour.TooOld.selector);
        pour.useNextOperator();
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
        vm.expectRevert(FeeSlot.NotReady.selector);
        pour.useNextOperator();

        vm.startPrank(admin);
        pour.proposeOperator(stranger);
        pour.proposeOperator(address(0));
        vm.stopPrank();
        assertEq(pour.operator(), address(0), "a stolen key is cut off at once");
        _skip(4 days);
        vm.expectRevert(FeeSlot.NotReady.selector);
        pour.useNextOperator();
    }

    function test_onlyTheAdminHasItsPowers() public {
        vm.startPrank(stranger);
        vm.expectRevert(KraterPour.NotAdmin.selector);
        pour.wire(address(hook), POOL, address(krater), burner, gasTank);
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

    // ---------- sending ----------

    function _ready() internal returns (uint256 id) {
        _buy(10 ether);
        id = _open();
        _skip(WAIT);
    }

    function test_nobodyIsPaidTwiceAndABatchCannotBeSpoiled() public {
        uint256 id = _ready();
        vm.prank(stranger);
        _sendOne(id, people[1], parts[1], _proof(id, 1));
        assertEq(_sendAll(id), 3);
        assertEq(_sendAll(id), 0);
        assertEq(basket.balanceOf(people[1]), 3 ether);
        assertEq(basket.balanceOf(address(pour)), 0);
    }

    function test_wrongProofsAreRefused() public {
        uint256 id = _ready();
        bytes32[] memory proof = _proof(id, 0);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongProof.selector, stranger));
        _sendOne(id, stranger, parts[0], proof);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongProof.selector, people[0]));
        _sendOne(id, people[0], parts[0] + 1, proof);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongProof.selector, people[0]));
        _sendOne(id, people[0], parts[0], new bytes32[](0));
    }

    function test_aProofFromAnotherRoundIsRefused() public {
        uint256 id = _ready();
        uint256 next = _ready();
        bytes32[] memory old = _proof(id, 0);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongProof.selector, people[0]));
        _sendOne(next, people[0], parts[0], old);
        _sendAll(next);
        _sendAll(id);
        assertEq(basket.balanceOf(address(pour)), 0);
    }

    /// @dev A list that adds up to more than it says can never reach another round's shares, or those on no list yet.
    function test_aListThatLiesAboutItsTotalStaysInsideItsRound() public {
        uint256 first = _ready();
        _buy(10 ether);
        bytes32 root = _root(1);
        uint64 from = pour.paidUntil();
        vm.prank(operator, operator);
        pour.open(1, from, uint64(vm.getBlockTimestamp()), root, 60, 10_000 ether, "list");
        _skip(WAIT);
        _buy(10 ether);
        _sendOne(1, people[0], parts[0], _proof(1, 0));
        bytes32[] memory proof = _proof(1, 1);
        vm.expectRevert(KraterPour.OverTotal.selector);
        _sendOne(1, people[1], parts[1], proof);
        _sendAll(first);
        assertGe(basket.balanceOf(address(pour)), pour.bought().shares);
    }

    function test_sendWaitsForTheListAndNeedsEqualLengths() public {
        _buy(10 ether);
        uint256 id = _open();
        _skip(WAIT - 1);
        vm.expectRevert(KraterPour.TooSoon.selector);
        this.sendAll(id);
        vm.expectRevert(KraterPour.LengthMismatch.selector);
        pour.send(id, new address[](1), new uint256[](0), new bytes32[][](1));
        _skip(1);
        _sendAll(id);
    }

    function test_aFailedTransferRevertsAndCanBeRetried() public {
        uint256 id = _ready();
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
        vm.expectRevert(KraterPour.NotOnSale.selector);
        _sell(0, 1 ether);
        uint256 id = _start();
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
        uint256 id = _start();
        _skip(AT_HALF);
        g.set(abi.encodeCall(KraterPour.sell, (id, 1 ether)), false);
        g.sell(id, 1 ether);
        assertFalse(g.innerOk());
        assertEq(address(g).balance, 0.5 ether);
        g.set("", true);
        vm.expectRevert(FeeSlot.PaymentFailed.selector);
        g.sell(id, 1 ether);
    }

    /// @dev Never pays more than the price, never more than the budget, and only for shares that arrived.
    function testFuzz_sell(uint96 budget, uint128 shares, uint256 at) public {
        budget = uint96(bound(budget, MIN, type(uint96).max));
        at = bound(at, 0, SALE - 1);
        _fund(budget);
        uint256 id = _start();
        _skip(at);
        uint256 price = pour.priceOf(id);
        assertGe(price, PRICE / 4);
        assertLe(price, PRICE * 3 / 2);
        if (uint256(shares) * price / 1e18 == 0) {
            vm.expectRevert(KraterPour.TooSmall.selector);
            _sell(id, shares);
            return;
        }
        (uint256 taken, uint256 paid) = _sell(id, shares);
        assertLe(taken, shares);
        assertLe(paid, budget);
        assertLe(paid * 1e18, taken * price);
        assertEq(basket.balanceOf(address(pour)), taken);
        assertEq(pour.bought().shares, taken);
        assertEq(address(pour).balance, budget - paid);
    }

    // ---------- seasons ----------

    function _second(uint256 price) internal returns (MockERC20 two) {
        two = new MockERC20();
        factory.set(address(two), true);
        vm.prank(admin);
        pour.proposeBasket(address(two), price);
    }

    function test_aNewBasketWaitsSevenDaysAndLeavesOldSharesAlone() public {
        vm.prank(admin);
        vm.expectRevert(KraterPour.BadBasket.selector);
        pour.proposeBasket(address(2), 2 ether);
        MockERC20 two = _second(2 ether);
        _skip(7 days - SALE);
        vm.expectRevert(KraterPour.TooSoon.selector);
        pour.useNextBasket();
        _buy(10 ether);
        // The wait is over. Buying stops until the old shares are on a list that is final.
        _fund(1 ether);
        vm.prank(stranger, stranger);
        vm.expectRevert(KraterPour.ListFirst.selector);
        pour.startSale();
        vm.expectRevert(KraterPour.ListFirst.selector);
        pour.useNextBasket();
        uint256 id = _open();
        vm.prank(stranger, stranger);
        vm.expectRevert(KraterPour.RoundWaiting.selector);
        pour.startSale();
        _skip(WAIT);
        _start();
        assertEq(pour.basket(), address(two));
        assertEq(pour.sale().startPrice, 0.5 ether);
        _sendAll(id);
        assertEq(basket.balanceOf(people[0]), 5 ether);
        vm.expectRevert(FeeSlot.NotReady.selector);
        pour.useNextBasket();
    }

    /// @dev A list that is cancelled brings its shares back, so the basket must still be theirs.
    function test_aCancelledListKeepsItsBasket() public {
        _second(2 ether);
        _buy(10 ether);
        _skip(7 days);
        uint256 id = _open();
        vm.prank(admin);
        pour.cancel(id);
        vm.expectRevert(KraterPour.ListFirst.selector);
        pour.useNextBasket();
        id = _open();
        _skip(WAIT);
        pour.useNextBasket();
        _sendAll(id);
        assertEq(basket.balanceOf(people[0]), 5 ether);
    }

    /// @dev A rest too small for a list of its own must not block the next season.
    function test_aSmallRestCanBeListedBeforeASeasonChange() public {
        _second(2 ether);
        _fund(1 ether);
        _sell(_start(), 100);
        uint64 from = pour.paidUntil();
        vm.prank(operator, operator);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.TooLittle.selector, 25, MIN));
        pour.open(0, from, uint64(vm.getBlockTimestamp()), bytes32(uint256(1)), 100, 10_000 ether, "list");
        _skip(7 days);
        assertEq(pour.round(_open()).shares, 100);
        _skip(WAIT);
        pour.useNextBasket();
    }

    function test_noSwitchWhileASaleRuns() public {
        MockERC20 two = _second(2 ether);
        _skip(7 days - 1);
        _fund(1 ether);
        uint256 id = _start();
        _skip(1);
        vm.expectRevert(KraterPour.SaleRunning.selector);
        pour.useNextBasket();
        _sell(id, 1 ether); // still the old basket
        assertEq(basket.balanceOf(address(pour)), 1 ether);
        assertEq(two.balanceOf(address(pour)), 0);
    }

    /// @dev R-8 and M-3: a correction for the same basket stays near the last price, also when it is used.
    function test_aPriceCorrectionIsLimited() public {
        vm.startPrank(admin);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.proposeBasket(address(basket), PRICE * 4 + 1);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.proposeBasket(address(basket), PRICE / 4 - 1);
        pour.proposeBasket(address(basket), PRICE * 4);
        vm.stopPrank();
        _fund(1 ether);
        _sell(_start(), type(uint128).max); // at a quarter
        _skip(1 days);
        _open();
        _fund(1 ether);
        _start();
        assertEq(pour.lastPrice(), PRICE / 4);
        _skip(7 days);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.useNextBasket();
        _start(); // drops it and goes on
        assertEq(pour.nextBasket(), address(0));
        assertEq(pour.basket(), address(basket));
        assertEq(pour.season(), 1);
    }

    function test_anOldProposalExpiresAndBuyingGoesOn() public {
        _second(1 ether);
        _skip(14 days + 1);
        vm.expectRevert(KraterPour.TooOld.selector);
        pour.useNextBasket();
        _fund(1 ether);
        _start();
        assertEq(pour.basket(), address(basket));
    }

    function test_aProposalCanBeDropped() public {
        _second(1 ether);
        vm.prank(admin);
        pour.dropBasketProposal();
        _skip(8 days);
        vm.expectRevert(FeeSlot.NotReady.selector);
        pour.useNextBasket();
    }

    function test_badBasketPrices() public {
        vm.startPrank(admin);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.proposeBasket(address(basket), 1e6 - 1);
        vm.expectRevert(KraterPour.BadSettings.selector);
        pour.proposeBasket(address(basket), uint256(type(uint96).max) + 1);
    }

    // ---------- setup ----------

    function test_constructorRefusals() public {
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(1 hours - 1, SALE);
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(7 days + 1, SALE);
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(WAIT, 20 minutes - 1);
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(WAIT, 30 minutes + 1);
        admin = address(0);
        vm.expectRevert(KraterPour.BadSettings.selector);
        _new(WAIT, SALE);
        vm.chainId(1);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.WrongChain.selector, 1));
        _new(WAIT, SALE);
    }

    function test_wireRefusals() public {
        KraterPour p = _new(WAIT, SALE);
        vm.expectRevert(FeeSlot.NotReady.selector);
        p.collect();
        vm.startPrank(stranger, stranger);
        vm.expectRevert(FeeSlot.NotReady.selector);
        p.giveIdle();
        vm.expectRevert(FeeSlot.NotReady.selector);
        p.startSale();
        vm.stopPrank();
        vm.prank(operator, operator);
        vm.expectRevert(FeeSlot.NotReady.selector);
        p.open(0, 0, uint64(vm.getBlockTimestamp()), bytes32(uint256(1)), 1, 10_000 ether, "list");

        (burner, gasTank) = (address(new Part(address(p))), address(new Part(address(p))));
        address right = _splitter(p);
        vm.startPrank(admin);
        vm.expectRevert(abi.encodeWithSelector(KraterPour.UnknownHook.selector, stranger));
        p.wire(stranger, POOL, address(krater), burner, gasTank);
        hook.set(POOL, _key(address(krater)), right, address(9)); // not paired with HYPE
        vm.expectRevert(KraterPour.BadLaunch.selector);
        p.wire(address(hook), POOL, address(krater), burner, gasTank);
        hook.set(POOL, _key(address(krater)), right, address(0));
        vm.expectRevert(KraterPour.BadLaunch.selector); // someone else's launch that pays this contract
        p.wire(address(hook), POOL, stranger, burner, gasTank);
        krater.setSupply(1e27 + 1); // N-2: the minimum holding would mean nothing
        vm.expectRevert(KraterPour.BadLaunch.selector);
        p.wire(address(hook), POOL, address(krater), burner, gasTank);
        krater.setSupply(1e27);
        p.wire(address(hook), POOL, address(krater), burner, gasTank);
        vm.expectRevert(KraterPour.AlreadyWired.selector);
        p.wire(address(hook), POOL, address(krater), burner, gasTank);
    }

    function _trySplit(KraterPour p, address[] memory to, uint16[] memory part, bool ok) internal {
        hook.set(POOL, _key(address(krater)), address(new PartSplitter(hook, POOL, to, part)), address(0));
        vm.prank(admin);
        if (!ok) vm.expectRevert(KraterPour.BadSplit.selector);
        p.wire(address(hook), POOL, address(krater), burner, gasTank);
    }

    /// @dev 80% shares, 10% burned, 9% team, 1% gas. Nothing else can be connected.
    function test_onlyTheRightSplitCanBeWired() public {
        KraterPour p = _new(WAIT, SALE);
        (burner, gasTank) = (address(new Part(address(p))), address(new Part(address(p))));
        address[] memory to = new address[](4);
        uint16[] memory part = new uint16[](4);
        (to[0], to[1], to[2], to[3]) = (team, gasTank, address(p), burner); // any order
        (part[0], part[1], part[2], part[3]) = (901, 100, 7999, 1000);
        _trySplit(p, to, part, false);
        (part[0], part[1], part[2], part[3]) = (100, 900, 8000, 1000);
        _trySplit(p, to, part, false);
        (part[0], part[1], part[2], part[3]) = (900, 100, 8000, 1000);
        to[3] = team;
        _trySplit(p, to, part, false);
        to[3] = burner;
        address[] memory three = new address[](3);
        uint16[] memory threeParts = new uint16[](3);
        (three[0], three[1], three[2]) = (address(p), burner, gasTank);
        (threeParts[0], threeParts[1], threeParts[2]) = (8900, 1000, 100);
        _trySplit(p, three, threeParts, false);

        address real = burner;
        burner = address(new Part(stranger)); // belongs to another pour
        to[3] = burner;
        _trySplit(p, to, part, false);
        (burner, to[3]) = (real, real);
        hook.set(POOL, _key(address(krater)), stranger, address(0)); // pays one wallet
        vm.prank(admin);
        vm.expectRevert(KraterPour.BadSplit.selector);
        p.wire(address(hook), POOL, address(krater), burner, gasTank);

        _trySplit(p, to, part, true);
        assertEq(p.burner(), burner);
        assertEq(p.gasTank(), gasTank);
    }
}
