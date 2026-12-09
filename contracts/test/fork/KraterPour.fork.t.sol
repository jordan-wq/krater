// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {FeeSlot} from "../../src/FeeSlot.sol";
import {KraterBurn} from "../../src/KraterBurn.sol";
import {KraterGas} from "../../src/KraterGas.sol";
import {KraterPour} from "../../src/KraterPour.sol";
import {PourFiller} from "../../src/PourFiller.sol";
import {
    IComposite,
    IERC20Minimal,
    IMontraRegistry,
    IPoolManager,
    PoolKey,
    SwapParams
} from "../../src/interfaces/IExternal.sol";
import {IStateView} from "./ForkBase.sol";
import {IERC20Like, IPoolSetup, LiquidityParams} from "./ForkTrader.sol";
import {SeasonsBase} from "./KraterSeasons.fork.t.sol";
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

/// @dev Trades and adds or removes liquidity in one range of 200 ticks.
contract Attacker {
    IPoolManager immutable pm;

    constructor(IPoolManager p) {
        pm = p;
    }

    receive() external payable {}

    function swap(PoolKey memory k, bool buy, uint256 amount) external {
        pm.unlock(abi.encode(k, true, buy, -int256(amount), int24(0)));
    }

    function liquidity(PoolKey memory k, int24 low, int256 amount) external {
        pm.unlock(abi.encode(k, false, false, amount, low));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory k, bool trade, bool buy, int256 amount, int24 low) =
            abi.decode(data, (PoolKey, bool, bool, int256, int24));
        int256 d;
        if (trade) {
            uint160 limit = buy ? 4295128740 : 1461446703485210103287273052203988822378723970341;
            d = pm.swap(k, SwapParams(buy, amount, limit), "");
        } else {
            (d,) = IPoolSetup(address(pm)).modifyLiquidity(k, LiquidityParams(low, low + 200, amount, 0), "");
        }
        _square(address(0), int128(d >> 128));
        _square(k.currency1, int128(d));
        return "";
    }

    function _square(address currency, int256 d) private {
        if (d > 0) pm.take(currency, address(this), uint256(d));
        if (d >= 0) return;
        pm.sync(currency);
        if (currency == address(0)) {
            pm.settle{value: uint256(-d)}();
        } else {
            IERC20Like(currency).transfer(address(pm), uint256(-d));
            pm.settle();
        }
    }
}

/// @notice KraterPour, KraterBurn and KraterGas with Montra's live contracts at the fork block and the planned split: 80% basket
///         shares, 10% buy back and burn, 9% team, 1% gas. The holders in these tests never send a transaction.
contract KraterPourForkTest is SeasonsBase {
    KraterPour pour;
    KraterBurn burn;
    KraterGas tank;
    PourFiller filler;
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
        pour.wire(address(hook), launchId, token, address(burn), address(tank));
        pour.proposeBasket(one, 1 ether);
        vm.stopPrank();
        filler = new PourFiller(pour);
        vm.deal(bot, 100 ether);
        vm.warp(vm.getBlockTimestamp() + 1 hours);
    }

    /// @dev KRATER is planned with Montra's 3% fee (config 2: HYPE, no anti-snipe window).
    function _config() internal pure override returns (uint256, uint24) {
        return (2, 30_000);
    }

    function _pour() internal returns (KraterPour) {
        return new KraterPour(
            admin, operator, factory, IMontraRegistry(REGISTRY), 12 hours, 25 minutes, 0.1 ether, 100_000 ether
        );
    }

    function _split(address) internal override returns (address[] memory to, uint16[] memory part) {
        pour = _pour();
        burn = new KraterBurn(pour, 0.25 ether);
        tank = new KraterGas(pour, 5 gwei, 1 ether);
        (to, part) = (new address[](4), new uint16[](4));
        (to[0], to[1], to[2], to[3]) = (address(pour), address(burn), team, address(tank));
        (part[0], part[1], part[2], part[3]) = (8000, 1000, 900, 100);
    }

    /// @dev Alice and the others, weighted by what they hold.
    function _open() internal returns (uint256 id, uint256 a, uint256 b) {
        id = pour.rounds();
        (a, b) = (IERC20Minimal(token).balanceOf(alice), IERC20Minimal(token).balanceOf(others));
        (bytes32 x, bytes32 y) = (pour.leaf(id, alice, a), pour.leaf(id, others, b));
        bytes32 root = x < y ? keccak256(bytes.concat(x, y)) : keccak256(bytes.concat(y, x));
        uint64 from = pour.paidUntil();
        vm.prank(operator, operator);
        pour.open(id, from, uint64(vm.getBlockTimestamp()), root, uint128(a + b), 100_000 ether, "list");
    }

    function _sendBoth(uint256 id, uint256 a, uint256 b) internal returns (uint256 back) {
        address[] memory h = new address[](2);
        uint256[] memory w = new uint256[](2);
        bytes32[][] memory p = new bytes32[][](2);
        (h[0], h[1], w[0], w[1]) = (alice, others, a, b);
        (p[0], p[1]) = (new bytes32[](1), new bytes32[](1));
        (p[0][0], p[1][0]) = (pour.leaf(id, others, b), pour.leaf(id, alice, a));
        vm.prank(bot, bot);
        (, back) = tank.send(id, h, w, p);
    }

    function _start() internal returns (uint256) {
        vm.prank(bot, bot);
        return pour.startSale();
    }

    function _max() internal view returns (uint256[] memory max) {
        max = new uint256[](IComposite(one).assets().length);
        for (uint256 i; i < max.length; ++i) {
            max[i] = type(uint256).max;
        }
    }

    /// @dev Makes shares and sells them in one transaction, as soon as it pays.
    function _fill(uint256 id) internal returns (uint256 gain) {
        PoolKey[][] memory routes = _routes(one);
        uint256[] memory max = _max();
        while (gain == 0) {
            vm.warp(vm.getBlockTimestamp() + 5);
            require(vm.getBlockTimestamp() < pour.sale().end, "never paid");
            vm.prank(bot);
            try filler.fill{value: 50 ether}(
                id, type(uint128).max, routes, max, 0.001 ether, vm.getBlockTimestamp()
            ) returns (
                uint256 g
            ) {
                gain = g;
            } catch {}
        }
    }

    function test_fork_split_80_10_9_1() public onFork {
        _trade(1000 ether);
        uint256 p = pour.collect();
        uint256 b = burn.collect();
        uint256 g = tank.collect();
        uint256 t = splitter.owed(team);
        console2.log("HYPE from 1000 traded: shares / burn / team / gas", p, b);
        console2.log(t, g);
        uint256 all = p + b + g + t;
        assertApproxEqAbs(p, all * 80 / 100, 10);
        assertApproxEqAbs(b, all * 10 / 100, 10);
        assertApproxEqAbs(t, all * 9 / 100, 10);
        assertApproxEqAbs(g, all * 1 / 100, 10);
    }

    function test_fork_pour_holdersOnlyHold() public onFork {
        _trade(1000 ether);
        uint256 spent;
        for (uint256 i; i < 3; ++i) {
            uint256 s = _start();
            console2.log("gas to start a sale", vm.lastCallGas().gasTotalUsed);
            uint256 budget = pour.sale().left;
            uint256 gain = _fill(s);
            console2.log("sale / bot's gain in 1/100 %", budget, gain * 10_000 / budget);
            spent += budget;
            assertEq(pour.sale().left, 0);
            vm.warp(pour.sale().end);
            _trade(100 ether);
        }
        assertEq(address(filler).balance, 0);
        assertEq(IERC20Minimal(one).balanceOf(address(filler)), 0);
        assertEq(IERC20Minimal(one).balanceOf(bot), 0);

        (uint256 id, uint256 a, uint256 b) = _open();
        uint256 shares = pour.round(id).shares;
        assertEq(pour.round(id).spent, spent);
        vm.warp(pour.round(id).readyAt);
        assertGt(tank.collect(), 0);
        vm.fee(1 gwei);
        uint256 back = _sendBoth(id, a, b);
        uint256 used = vm.lastCallGas().gasTotalUsed;
        console2.log("gas to send to 2 new wallets / paid back", used, back / 1 gwei);
        assertLe(back, used * 1 gwei, "never more than it cost");
        assertGe(back, used * 1 gwei * 75 / 100, "most of it, even for a batch of two");
        assertEq(IERC20Minimal(one).balanceOf(alice), shares * a / (a + b));
        assertEq(IERC20Minimal(one).balanceOf(others), shares * b / (a + b));
        assertLe(IERC20Minimal(one).balanceOf(address(pour)), 2);
        assertEq(vm.getNonce(alice), 0, "alice never sent a transaction");
        // What she was sent is worth something: it can be cashed out.
        assertGt(_cashOut(alice, one, IERC20Minimal(one).balanceOf(alice)), 0);
    }

    /// @dev B-3: making and selling shares in one transaction, or nothing happens.
    function test_fork_pour_fillTooEarlyDoesNothing() public onFork {
        _trade(1000 ether);
        uint256 id = _start();
        PoolKey[][] memory routes = _routes(one);
        uint256[] memory max = _max();
        vm.prank(bot);
        vm.expectPartialRevert(PourFiller.TooLittleGain.selector);
        filler.fill{value: 50 ether}(id, 1 ether, routes, max, 0, vm.getBlockTimestamp());
        assertEq(bot.balance, 100 ether);
    }

    function test_fork_pour_teamGoneHoldersStillGetHype() public onFork {
        _trade(200 ether);
        uint256 snap = vm.snapshotState();
        uint256 all = pour.collect();
        vm.revertToState(snap); // the fees still wait at Montra
        uint256 had = IMontraToken(token).earned(alice);
        vm.warp(vm.getBlockTimestamp() + 14 days);
        vm.prank(makeAddr("anyone"), makeAddr("anyone"));
        pour.giveIdle();
        assertGe(IMontraToken(token).distribute(), all);
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        assertGt(IMontraToken(token).earned(alice), had);
    }

    /// @dev R-1: without `onlyWallets`, small sales could be started and burned HYPE counted with the fees left at Montra.
    function test_fork_pour_feesCannotBeLeftBehindFromInsideACallback() public onFork {
        _trade(200 ether);
        vm.deal(address(pour), 1);
        InsideUnlock u = new InsideUnlock(pm, address(pour));
        // The cause: collecting in there succeeds and brings nothing.
        u.go(abi.encodeCall(KraterPour.collect, ()));
        assertTrue(u.ok());
        assertEq(address(pour).balance, 1);
        u.go(abi.encodeCall(KraterPour.startSale, ()));
        assertFalse(u.ok());
        assertEq(bytes4(u.ret()), FeeSlot.OnlyWallets.selector);
        assertGt(pour.collect(), 1 ether, "the fees were there all along");
    }

    function test_fork_pour_onlyTheRealLaunchCanBeWired() public onFork {
        KraterPour p = _pour();
        KraterBurn b = new KraterBurn(p, 0.25 ether);
        KraterGas g = new KraterGas(p, 5 gwei, 1 ether);
        vm.startPrank(admin);
        vm.expectRevert(KraterPour.BadSplit.selector);
        p.wire(address(hook), launchId, token, address(b), address(g));
        vm.expectRevert(KraterPour.BadBasket.selector);
        p.proposeBasket(token, 1 ether);
    }

    // ---------- buy back and burn ----------

    function _burn() internal returns (uint256 spent, uint256 burned) {
        vm.prank(bot, bot);
        return burn.buyAndBurn();
    }

    function test_fork_burn_lowersTheSupply() public onFork {
        _trade(1000 ether);
        uint256 supply = IERC20Minimal(token).totalSupply();
        uint256 total;
        for (uint256 i; i < 3; ++i) {
            (uint256 spent, uint256 burned) = _burn();
            console2.log("gas / HYPE / KRATER burned", vm.lastCallGas().gasTotalUsed, spent, burned);
            assertGt(spent, 0);
            assertLe(spent, 0.25 ether);
            total += burned;
            vm.warp(vm.getBlockTimestamp() + 25 minutes);
        }
        assertEq(IERC20Minimal(token).totalSupply(), supply - total);
        assertEq(IERC20Minimal(token).balanceOf(address(burn)), 0);
    }

    /// @dev Everyone who bought sells again, so the pool is as thin as right after a launch.
    function _toOpening() internal {
        address[3] memory who = [alice, others, team];
        for (uint256 i; i < 3; ++i) {
            uint256 b = IERC20Minimal(token).balanceOf(who[i]);
            vm.prank(who[i]);
            IERC20Like(token).transfer(address(trader), b);
        }
        trader.swap(_path(token), false, false, IERC20Minimal(token).balanceOf(address(trader)) * 98 / 100);
    }

    function _state() internal view returns (uint256 hype, int24 tick, uint128 l) {
        uint160 s;
        (s, tick,,) = IStateView(STATE_VIEW).getSlot0(launchId);
        l = IStateView(STATE_VIEW).getLiquidity(launchId);
        hype = uint256(l) * 2 ** 96 / s;
    }

    /// @dev Push the price up, perhaps add liquidity right there so the contract buys from it, let it buy, undo everything.
    function _attack(uint256 push, bool addLiquidity) internal returns (int256 gain) {
        Attacker a = new Attacker(pm);
        vm.deal(address(a), 10_000 ether);
        PoolKey memory k = _key(token);
        a.swap(k, true, push);
        (, int24 t, uint128 l) = _state();
        int24 low = t / 200 * 200;
        if (t < 0 && t % 200 != 0) low -= 200;
        int256 add = int256(uint256(l)) * 5;
        // As much as the KRATER in hand allows.
        while (addLiquidity) {
            try a.liquidity(k, low, add) {
                break;
            } catch {
                add /= 2;
                require(add > 1e15, "none added");
            }
        }
        _burn();
        if (addLiquidity) a.liquidity(k, low, -add);
        a.swap(k, false, IERC20Minimal(token).balanceOf(address(a)));
        gain = int256(address(a).balance) - 10_000 ether;
    }

    /// @dev Review L-1: with 1 HYPE a purchase this paid. At the depth a launch starts with, every size now loses.
    function test_fork_burn_frontRunningLosesMoney() public onFork {
        _toOpening();
        (uint256 depth,,) = _state();
        console2.log("HYPE of depth near the opening price", depth);
        assertLt(depth, 50 ether);
        vm.deal(address(burn), 10 ether);
        for (uint256 push = 0.25 ether; push < 150 ether; push *= 2) {
            for (uint256 way; way < 2; ++way) {
                uint256 snap = vm.snapshotState();
                int256 gain = _attack(push, way == 1);
                console2.log("pushed with / added liquidity / lost", push, way, uint256(-gain));
                assertLt(gain, 0);
                vm.revertToState(snap);
            }
        }
    }
}
