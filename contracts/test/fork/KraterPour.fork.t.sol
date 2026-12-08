// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {KraterPour} from "../../src/KraterPour.sol";
import {PourFiller} from "../../src/PourFiller.sol";
import {IComposite, IERC20Minimal, IMontraRegistry, IPoolManager, PoolKey} from "../../src/interfaces/IExternal.sol";
import {IApprove, IPushRewards, SeasonsBase} from "./KraterSeasons.fork.t.sol";
import {IMontraToken} from "./MontraLaunch.sol";

/// @dev Calls the pour from inside a PoolManager callback, where Montra's collecting brings in nothing without failing.
contract InsideUnlock {
    IPoolManager immutable pm;
    address immutable pour;
    bool public ok;
    bytes public ret;

    constructor(IPoolManager pm_, address pour_) {
        (pm, pour) = (pm_, pour_);
    }

    function go(bytes calldata data) external {
        pm.unlock(data);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (ok, ret) = pour.call(data);
        return "";
    }
}

/// @notice KraterPour with Montra's live contracts at the fork block: 35% HYPE to holders, 35% to the pour, 10% pool,
///         20% team. The holders in these tests never send a transaction.
contract KraterPourForkTest is SeasonsBase {
    KraterPour pour;
    address admin = makeAddr("admin");
    address operator = makeAddr("operator");
    address bot = makeAddr("bot");
    address others = makeAddr("others");
    address one;

    function setUp() public override {
        super.setUp();
        if (!enabled) return;
        one = _season1();
        vm.startPrank(admin);
        pour.wire(address(hook), launchId, token);
        pour.proposeBasket(one, 1 ether);
        vm.stopPrank();
    }

    function _split(address holders) internal override returns (address[] memory to, uint16[] memory part) {
        pour = new KraterPour(
            admin, operator, factory, IMontraRegistry(REGISTRY), 12 hours, 6 hours, 0.1 ether, 10_000 ether
        );
        (to, part) = (new address[](4), new uint16[](4));
        (to[0], to[1], to[2], to[3]) = (holders, address(pour), poolWallet, team);
        (part[0], part[1], part[2], part[3]) = (3500, 3500, 1000, 2000);
    }

    /// @dev Alice and the others, weighted by what they hold.
    function _open() internal returns (uint256 id, uint256 a, uint256 b) {
        id = pour.rounds();
        (a, b) = (IERC20Minimal(token).balanceOf(alice), IERC20Minimal(token).balanceOf(others));
        (bytes32 x, bytes32 y) = (pour.leaf(id, alice, a), pour.leaf(id, others, b));
        bytes32 root = x < y ? keccak256(bytes.concat(x, y)) : keccak256(bytes.concat(y, x));
        uint64 from = pour.paidUntil();
        vm.prank(operator, operator);
        pour.open(id, from, uint64(vm.getBlockTimestamp()), root, uint128(a + b), 10_000 ether, "list");
    }

    function _sendBoth(uint256 id, uint256 a, uint256 b) internal {
        address[] memory h = new address[](2);
        uint256[] memory w = new uint256[](2);
        bytes32[][] memory p = new bytes32[][](2);
        (h[0], h[1], w[0], w[1]) = (alice, others, a, b);
        (p[0], p[1]) = (new bytes32[](1), new bytes32[](1));
        (p[0][0], p[1][0]) = (pour.leaf(id, others, b), pour.leaf(id, alice, a));
        vm.prank(bot);
        pour.send(id, h, w, p);
    }

    function test_fork_pour_holdersOnlyHold() public onFork {
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        _trade(1000 ether);
        vm.prank(bot);
        uint256 got = pour.collect();
        assertApproxEqRel(got, splitter.owed(poolWallet) * 35 / 10, 0.001e18, "35% against the pool's 10%");
        (uint256 id, uint256 a, uint256 b) = _open();

        // The bot buys shares with its own HYPE and sells them to the round when the price covers what they cost.
        vm.deal(bot, 100 ether);
        uint256 shares = _quote(bot, one, got * 11 / 10);
        vm.deal(bot, 100 ether);
        uint256 cost = _zapIn(bot, one, shares, 50 ether);
        vm.warp(pour.round(id).saleStart);
        while (pour.priceOf(id) * shares / 1e18 < cost) {
            vm.warp(vm.getBlockTimestamp() + 1 minutes);
        }
        vm.startPrank(bot);
        IApprove(one).approve(address(pour), shares);
        (uint256 taken, uint256 paid) = pour.sell(id, shares);
        console2.log("gas sell", vm.lastCallGas().gasTotalUsed);
        vm.stopPrank();
        assertEq(paid, got);
        console2.log(
            "HYPE for shares / shares / paid above cost (1/100 %)",
            paid,
            taken,
            (paid * shares / taken - cost) * 10_000 / cost
        );

        _sendBoth(id, a, b);
        console2.log("gas to send to 2 new wallets", vm.lastCallGas().gasTotalUsed);
        assertEq(IERC20Minimal(one).balanceOf(alice), taken * a / (a + b));
        assertEq(IERC20Minimal(one).balanceOf(others), taken * b / (a + b));
        assertLe(IERC20Minimal(one).balanceOf(address(pour)), 2);

        // The HYPE half: the bot pushes it out.
        _payHolders();
        address[] memory who = new address[](2);
        (who[0], who[1]) = (alice, others);
        vm.prank(bot);
        IPushRewards(token).pushRewards(who);
        assertGt(alice.balance, 0);
        assertGt(others.balance, 0);
        assertEq(vm.getNonce(alice), 0, "alice never sent a transaction");

        // What she was sent is worth something: it can be cashed out.
        assertGt(_cashOut(alice, one, IERC20Minimal(one).balanceOf(alice)), 0);
    }

    /// @dev B-3: making and selling shares in one transaction, with Montra's live zap.
    function test_fork_pour_fillInOneTransaction() public onFork {
        PourFiller filler = new PourFiller(pour);
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        _trade(1000 ether);
        uint256 budget = pour.collect();
        (uint256 id,,) = _open();
        uint256 n = IComposite(one).assets().length;
        uint256[] memory max = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            max[i] = type(uint256).max;
        }
        PoolKey[][] memory routes = _routes(one);
        vm.deal(bot, 100 ether);
        vm.warp(pour.round(id).saleStart);
        // Too early: the sale pays less than shares cost, so nothing happens.
        vm.prank(bot);
        vm.expectPartialRevert(PourFiller.TooLittleGain.selector);
        filler.fill{value: 50 ether}(id, budget / 4, routes, max, 0, vm.getBlockTimestamp());
        assertEq(bot.balance, 100 ether);

        uint256 gain;
        while (gain == 0) {
            vm.warp(vm.getBlockTimestamp() + 1 minutes);
            vm.prank(bot);
            try filler.fill{value: 50 ether}(
                id, type(uint128).max, routes, max, 0.001 ether, vm.getBlockTimestamp()
            ) returns (
                uint256 g
            ) {
                gain = g;
            } catch {}
        }
        console2.log("gas fill / gain in 1/100 % of the round", vm.lastCallGas().gasTotalUsed, gain * 10_000 / budget);
        assertEq(bot.balance, 100 ether + gain);
        assertTrue(pour.round(id).settled);
        assertEq(address(filler).balance, 0);
        assertEq(IERC20Minimal(one).balanceOf(address(filler)), 0);
        assertEq(IERC20Minimal(one).balanceOf(bot), 0);
    }

    function test_fork_pour_nobodySellsSharesSoHoldersGetHype() public onFork {
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        _trade(200 ether);
        uint256 got = pour.collect();
        (uint256 id,,) = _open();
        _payHolders();
        uint256 had = IMontraToken(token).earned(alice);
        vm.warp(pour.round(id).saleEnd);
        pour.settle(id);
        assertEq(address(pour).balance, 0);
        assertEq(IMontraToken(token).distribute(), got, "all of it goes to holders");
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        assertGt(IMontraToken(token).earned(alice), had);
    }

    function test_fork_pour_teamGoneHoldersStillGetHype() public onFork {
        _trade(200 ether);
        uint256 snap = vm.snapshotState();
        uint256 all = pour.collect();
        vm.revertToState(snap); // the fees still wait at Montra
        vm.warp(vm.getBlockTimestamp() + 14 days);
        vm.prank(makeAddr("anyone"), makeAddr("anyone"));
        pour.giveIdle();
        assertGe(IMontraToken(token).distribute(), all);
    }

    /// @dev R-1: this wiped two weeks of holding while the fees stayed at Montra.
    function test_fork_pour_feesCannotBeLeftBehindFromInsideACallback() public onFork {
        _trade(200 ether);
        vm.warp(vm.getBlockTimestamp() + 14 days);
        vm.deal(address(pour), 1);
        InsideUnlock u = new InsideUnlock(pm, address(pour));
        uint256 before = pour.paidUntil();
        // The cause: collecting in there succeeds and brings nothing.
        u.go(abi.encodeCall(KraterPour.collect, ()));
        assertTrue(u.ok());
        assertEq(address(pour).balance, 1);
        u.go(abi.encodeCall(KraterPour.giveIdle, ()));
        assertFalse(u.ok());
        assertEq(bytes4(u.ret()), KraterPour.OnlyWallets.selector);
        assertEq(pour.paidUntil(), before);
        assertGt(pour.collect(), 1 ether, "the fees were there all along");
    }

    function test_fork_pour_onlyTheRealLaunchCanBeWired() public onFork {
        KraterPour p = new KraterPour(
            admin, operator, factory, IMontraRegistry(REGISTRY), 12 hours, 6 hours, 0.1 ether, 10_000 ether
        );
        vm.startPrank(admin);
        vm.expectRevert(KraterPour.BadLaunch.selector);
        p.wire(address(hook), launchId, token);
        vm.expectRevert(KraterPour.BadBasket.selector);
        p.proposeBasket(token, 1 ether);
    }
}
