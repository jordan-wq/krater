// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {IComposite, IERC20Minimal, IWrappedNative, PoolKey} from "../../src/interfaces/IExternal.sol";
import {ICompositeCreate, LaunchConfig, LaunchParams} from "../../src/interfaces/IMontraLaunch.sol";
import {ForkBase, IRegistryGet} from "./ForkBase.sol";
import {Hop} from "./ForkTrader.sol";
import {IMontraHook, IMontraLaunchFactory, IMontraSplitter, IMontraToken} from "./MontraLaunch.sol";

/// @dev Montra's CompositeZapV3, written from the ABI its composites site uses (2026-12-07). Address from the registry.
interface IZap {
    struct Buy {
        address composite;
        uint256 shares;
        PoolKey[][] routes;
        uint256[] maxSpend;
        address to;
        uint256 deadline;
    }

    struct Sell {
        address composite;
        uint256 shares;
        uint256 skipMask;
        uint256[] minAssets;
        PoolKey[][] routes;
        uint256[] minOut;
        address to;
        uint256 deadline;
    }

    function zapIn(Buy calldata b) external payable returns (uint256[] memory spent);
    function zapOut(Sell calldata s) external returns (uint256[] memory amounts, uint256[] memory out);
}

interface IPushRewards {
    function pushRewards(address[] calldata holders) external returns (uint256 pushed, uint256 bounty);
}

interface IApprove {
    function approve(address, uint256) external returns (bool);
}

/// @dev Test-only: the smallest contract that can pass a launch's fee slot on to another token's holders. Not for use.
contract Forwarder {
    address immutable target;

    constructor(address target_) {
        target = target_;
    }

    receive() external payable {}

    function forward(IMontraSplitter from) external {
        from.distribute();
        from.collect(address(this), from.owed(address(this)));
        (bool ok,) = target.call{value: address(this).balance}("");
        require(ok, "not accepted");
    }
}

/// @dev A stand-in token that plays KRATER, season baskets and ordinary wallets using Montra's zap.
abstract contract SeasonsBase is ForkBase {
    uint256 constant CONFIG = 1; // HYPE-paired, 2%, no anti-snipe window; checked in setUp

    // Assets of Montra baskets, found through Montra's own factory, each with a plain 0.3% HYPE pool.
    address constant EQTSLA = 0x7559191F12413d122493Fe43dE6d0B4544C6579F;
    address constant EQSPCX = 0x8264c91CedFE6CC078116083d5a3e198c16B1898;
    address constant KNTQ = 0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0;

    IZap zap;
    IMontraHook hook;
    IMontraSplitter splitter;
    address token; // plays KRATER
    bytes32 launchId;
    address alice = makeAddr("alice");
    address team = makeAddr("team");
    address poolWallet = makeAddr("poolWallet");

    function setUp() public virtual override {
        super.setUp();
        if (!enabled) return;
        zap = IZap(IRegistryGet(REGISTRY).get("compositeZap"));
        IMontraLaunchFactory launches = IMontraLaunchFactory(IRegistryGet(REGISTRY).get("factory"));
        (uint256 configId, uint24 feePips) = _config();
        LaunchConfig memory cfg = launches.getConfig(configId);
        assertEq(cfg.quote, address(0));
        assertEq(cfg.totalFeePips, feePips);
        LaunchParams memory p;
        (p.name, p.symbol, p.configId, p.supply) = ("Stand-in", "STANDIN", configId, cfg.baseSupply);
        p.salt = keccak256("krater-seasons");
        (p.feeRecipients, p.feeShares) = _split(launches.HOLDERS());
        p.firstBuyAmount = 1 ether;
        uint256 value = launches.launchFee() + p.firstBuyAmount;
        vm.deal(team, 10 ether);
        bytes32 id;
        vm.prank(team);
        (token, id) = launches.launch{value: value}(p);
        hook = IMontraHook(launches.getModuleSet(cfg.moduleSetId).hook);
        launchId = id;
        splitter = IMontraSplitter(hook.recipientOf(id));
        // Alice and others hold; the trader keeps none, so only they and the team earn.
        _give(alice, _buy(token, 2 ether));
        _give(makeAddr("others"), _buy(token, 40 ether));
    }

    /// @dev Montra launch setting and its fee in 1/10000 %.
    function _config() internal pure virtual returns (uint256 id, uint24 feePips) {
        return (CONFIG, 20_000);
    }

    /// @dev Who gets the fees left after Montra's part.
    function _split(address holders) internal virtual returns (address[] memory to, uint16[] memory part) {
        (to, part) = (new address[](3), new uint16[](3));
        (to[0], to[1], to[2]) = (holders, poolWallet, team);
        (part[0], part[1], part[2]) = (7000, 1000, 2000);
    }

    // ---------- helpers ----------

    function _key(address a) internal view returns (PoolKey memory k) {
        bool launch;
        (launch, k) = _launchKey(a);
        if (!launch) k = PoolKey(address(0), a, 3000, 60, address(0));
    }

    function _path(address a) internal view returns (Hop[] memory path) {
        PoolKey memory k = _key(a);
        path = new Hop[](1);
        path[0] = Hop(a, k.fee, k.tickSpacing, k.hooks);
    }

    function _buy(address a, uint256 hypeIn) internal returns (uint256) {
        return trader.swap(_path(a), true, false, hypeIn);
    }

    function _give(address to, uint256 amount) internal {
        trader.call(token, abi.encodeWithSignature("transfer(address,uint256)", to, amount), 0);
    }

    /// @dev Buys and sells the stand-in until `volume` HYPE has been traded. The trader ends with none.
    function _trade(uint256 volume) internal {
        for (uint256 done; done < volume;) {
            uint256 got = _buy(token, 10 ether);
            done += 10 ether + trader.swap(_path(token), false, false, got);
        }
    }

    /// @dev Books the fees and lets them stream out to holders.
    function _payHolders() internal returns (uint256 received) {
        splitter.distribute();
        received = IMontraToken(token).distribute();
        vm.warp(block.timestamp + 1 hours);
    }

    /// @dev One share is bought with `hypeEach[i]` of HYPE per asset. The stand-in's rewards are switched on.
    function _basket(address[] memory assets, uint256[] memory hypeEach) internal returns (address c) {
        for (uint256 i; i < assets.length; ++i) {
            for (uint256 j = i + 1; j < assets.length; ++j) {
                if (assets[j] < assets[i]) {
                    (assets[i], assets[j]) = (assets[j], assets[i]);
                    (hypeEach[i], hypeEach[j]) = (hypeEach[j], hypeEach[i]);
                }
            }
        }
        uint256[] memory units = new uint256[](assets.length);
        uint256 mask;
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == whype) {
                trader.call(whype, abi.encodeCall(IWrappedNative.deposit, ()), hypeEach[i]);
                units[i] = hypeEach[i];
            } else {
                units[i] = _buy(assets[i], hypeEach[i]);
            }
            if (assets[i] == token) mask = 1 << i;
            trader.call(assets[i], abi.encodeCall(IApprove.approve, (address(factory), units[i])), 0);
        }
        bytes memory data = abi.encodeCall(ICompositeCreate.create, ("Season", "SEASON", assets, units, mask));
        c = abi.decode(trader.call(address(factory), data, 0), (address));
        assertTrue(factory.isComposite(c));
        assertEq(IComposite(c).claimMask(), mask);
    }

    /// @dev Season 1: stand-in 20%, HYPE 20%, two stock tokens 30% each.
    function _season1() internal returns (address) {
        address[] memory a = new address[](4);
        uint256[] memory h = new uint256[](4);
        (a[0], a[1], a[2], a[3]) = (token, whype, EQTSLA, EQSPCX);
        (h[0], h[1], h[2], h[3]) = (0.2 ether, 0.2 ether, 0.3 ether, 0.3 ether);
        return _basket(a, h);
    }

    /// @dev Season 2 swaps one stock token for KNTQ.
    function _season2() internal returns (address) {
        address[] memory a = new address[](4);
        uint256[] memory h = new uint256[](4);
        (a[0], a[1], a[2], a[3]) = (token, whype, EQTSLA, KNTQ);
        (h[0], h[1], h[2], h[3]) = (0.2 ether, 0.2 ether, 0.3 ether, 0.3 ether);
        return _basket(a, h);
    }

    function _routes(address c) internal view returns (PoolKey[][] memory r) {
        address[] memory a = IComposite(c).assets();
        r = new PoolKey[][](a.length);
        for (uint256 i; i < a.length; ++i) {
            if (a[i] == whype) continue; // wrapped by the zap
            r[i] = new PoolKey[](1);
            r[i][0] = _key(a[i]);
        }
    }

    function _zapIn(address who, address c, uint256 shares, uint256 value) internal returns (uint256 spent) {
        uint256 n = IComposite(c).assets().length;
        uint256[] memory max = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            max[i] = type(uint256).max;
        }
        IZap.Buy memory b = IZap.Buy(c, shares, _routes(c), max, who, block.timestamp);
        uint256 before = who.balance;
        vm.prank(who);
        zap.zapIn{value: value}(b);
        spent = before - who.balance;
    }

    /// @dev Shares that `hypeIn` buys: found by trying, then undone. A site would do the same with eth_call.
    function _quote(address who, address c, uint256 hypeIn) internal returns (uint256 shares) {
        shares = hypeIn; // a share is worth about 1 HYPE
        for (uint256 i; i < 4; ++i) {
            uint256 snap = vm.snapshotState();
            vm.deal(who, hypeIn * 100);
            uint256 cost = _zapIn(who, c, shares, hypeIn * 100);
            vm.revertToState(snap);
            shares = shares * hypeIn / cost;
        }
        shares = shares * 9999 / 10_000;
    }

    /// @dev Spends up to `hypeIn` of `who`'s HYPE on shares.
    function _claimAsShares(address who, address c, uint256 hypeIn) internal returns (uint256 shares, uint256 spent) {
        shares = _quote(who, c, hypeIn);
        uint256 had = IERC20Minimal(c).balanceOf(who);
        spent = _zapIn(who, c, shares, hypeIn);
        assertEq(IERC20Minimal(c).balanceOf(who) - had, shares);
        assertLe(spent, hypeIn);
        assertGe(spent, hypeIn * 99 / 100);
    }

    function _cashOut(address who, address c, uint256 shares) internal returns (uint256 got) {
        uint256 n = IComposite(c).assets().length;
        IZap.Sell memory s =
            IZap.Sell(c, shares, 0, new uint256[](n), _routes(c), new uint256[](n), who, block.timestamp);
        uint256 before = who.balance;
        vm.startPrank(who);
        IApprove(c).approve(address(zap), shares);
        zap.zapOut(s);
        vm.stopPrank();
        got = who.balance - before;
    }
}

/// @notice Step S1 of the KRATER and season baskets idea (docs/superpowers/specs/2026-12-07-krater-seasons-design.md):
///         hold, earn HYPE, claim it as basket shares, cash out, convert. A stand-in token plays KRATER. No Krater contract
///         is used: this checks Montra's live contracts at the fork block, from ordinary wallets.
contract KraterSeasonsForkTest is SeasonsBase {
    // ---------- 1. hold and earn ----------

    function test_fork_s1_holdersPoolAndTeamGetTheirParts() public onFork {
        _payHolders();
        uint256 poolHad = splitter.owed(poolWallet);
        uint256 teamHad = splitter.owed(team);
        uint256 feesHad = poolHad * 10; // all that reached the splitter so far
        assertApproxEqRel(feesHad, 43 ether * 16 / 1000, 0.001e18, "buys: 1.6% of 43 HYPE");

        _trade(200 ether);
        uint256 toHolders = _payHolders();
        uint256 toPool = splitter.owed(poolWallet) - poolHad;
        uint256 toTeam = splitter.owed(team) - teamHad;
        assertApproxEqRel(toHolders, toPool * 7, 0.001e18);
        assertApproxEqRel(toTeam, toPool * 2, 0.001e18);
        console2.log("buys and sells, ~200 HYPE: holders / pool / team (wei)", toHolders, toPool, toTeam);
    }

    function test_fork_s1_sellsPayTheSameFee() public onFork {
        _payHolders();
        uint256 got = _buy(token, 10 ether);
        _payHolders();
        uint256 before = splitter.owed(poolWallet);
        uint256 out = trader.swap(_path(token), false, false, got);
        _payHolders();
        uint256 fees = (splitter.owed(poolWallet) - before) * 10;
        console2.log("sell: HYPE received / split (wei)", out, fees);
        // 1.6% of the HYPE before the 2% fee was taken.
        assertApproxEqRel(fees, out * 16 / 980, 0.01e18);
    }

    // ---------- 2. the whole way from a plain wallet ----------

    function test_fork_s1_holdClaimCashOutConvert() public onFork {
        address one = _season1();
        _trade(1000 ether);
        _payHolders();
        uint256 earned = IMontraToken(token).earned(alice);
        assertGt(earned, 0);
        vm.prank(alice);
        uint256 claimed = IMontraToken(token).claimRewards();
        assertEq(alice.balance, claimed, "rewards are native HYPE in her own wallet");

        (uint256 shares,) = _claimAsShares(alice, one, claimed);
        uint256 half = shares / 2;
        uint256 cash = _cashOut(alice, one, half);
        assertGt(cash, 0);

        address two = _season2();
        uint256 hypeBack = _cashOut(alice, one, shares - half);
        (uint256 newShares,) = _claimAsShares(alice, two, hypeBack);
        assertGt(newShares, 0);
        assertEq(IERC20Minimal(one).balanceOf(alice), 0);
        console2.log("claimed / cash for half / into season 2 (wei)", claimed, cash, hypeBack);
    }

    /// @dev With no pool for the shares and no one selling, an old season can always be given back for its tokens.
    function test_fork_s1_redeemingNeedsNoPoolAndNoZap() public onFork {
        address one = _season1();
        vm.deal(alice, 1 ether);
        (uint256 shares,) = _claimAsShares(alice, one, 1 ether);
        uint256[] memory expected = IComposite(one).previewRedeem(shares);
        uint256 had = IERC20Minimal(EQTSLA).balanceOf(alice);
        vm.prank(alice);
        IComposite(one).redeem(shares, alice, 0, new uint256[](4));
        address[] memory a = IComposite(one).assets();
        for (uint256 i; i < 4; ++i) {
            if (a[i] == EQTSLA) assertEq(IERC20Minimal(EQTSLA).balanceOf(alice) - had, expected[i]);
        }
    }

    // ---------- 3. what it costs ----------

    function test_fork_s1_costs() public onFork {
        address one = _season1();
        address two = _season2();
        uint256[5] memory sizes = [uint256(0.01 ether), 0.1 ether, 1 ether, 10 ether, 50 ether];
        for (uint256 i; i < sizes.length; ++i) {
            uint256 snap = vm.snapshotState();
            vm.deal(alice, sizes[i]);
            uint256 shares = _quote(alice, one, sizes[i]);
            uint256 spent = _zapIn(alice, one, shares, sizes[i]);
            uint256 gasIn = vm.lastCallGas().gasTotalUsed;
            uint256 back = _cashOut(alice, one, shares);
            uint256 gasOut = vm.lastCallGas().gasTotalUsed;
            console2.log("--- HYPE in (wei)", sizes[i]);
            console2.log("in and straight out, lost (1/100 %)", (spent - back) * 10_000 / spent);
            console2.log("gas in / out", gasIn, gasOut);
            // Convert: what the same HYPE would have bought in season 2, against going through season 1.
            vm.deal(alice, sizes[i]);
            uint256 direct = _quote(alice, two, spent);
            uint256 via = _quote(alice, two, back);
            console2.log("season 2 shares lost by converting (1/100 %)", (direct - via) * 10_000 / direct);
            vm.revertToState(snap);
        }
        vm.prank(alice);
        IMontraToken(token).claimRewards();
        console2.log("gas claimRewards", vm.lastCallGas().gasTotalUsed);
    }

    // ---------- 4. shares grow from the stand-in's own rewards ----------

    function test_fork_s1_sharesGrowFromRewards() public onFork {
        address one = _season1();
        vm.deal(alice, 10 ether);
        _claimAsShares(alice, one, 10 ether);
        uint256[] memory before = IComposite(one).previewRedeem(1 ether);
        _trade(1000 ether);
        _payHolders();
        IComposite(one).harvest(IComposite(one).claimMask());
        uint256[] memory later = IComposite(one).previewRedeem(1 ether);
        address[] memory a = IComposite(one).assets();
        for (uint256 i; i < a.length; ++i) {
            if (a[i] == whype) {
                assertGt(later[i], before[i], "a share holds more HYPE");
                console2.log("HYPE in one share, before / after 1000 HYPE of trading (wei)", before[i], later[i]);
            } else {
                assertGe(later[i], before[i]);
            }
        }
    }

    // ---------- 5. can money from elsewhere reach the holders? ----------

    /// @dev HYPE sent straight to the token is paid to its holders, all of it, the next time anyone calls `distribute`.
    function test_fork_s1_hypeSentToTheTokenGoesToHolders() public onFork {
        _payHolders();
        uint256 aliceHad = IMontraToken(token).earned(alice);
        uint256 teamHad = splitter.owed(team);
        _send(token, 10 ether);
        assertEq(_payHolders(), 10 ether);
        uint256 aliceGot = IMontraToken(token).earned(alice) - aliceHad;
        assertGt(aliceGot, 0);
        assertEq(splitter.owed(team), teamHad);
        vm.prank(alice);
        IMontraToken(token).claimRewards();
        assertGe(alice.balance, aliceGot, "really paid");
    }

    /// @dev HYPE sent to the splitter is split like fees.
    function test_fork_s1_hypeSentToTheSplitterIsSplit() public onFork {
        _payHolders();
        uint256 teamHad = splitter.owed(team);
        _send(address(splitter), 10 ether);
        assertEq(_payHolders(), 7 ether);
        assertEq(splitter.owed(team) - teamHad, 2 ether);
    }

    /// @dev A later launch by someone else pays 10% of its fees to holders of the stand-in. No one deposits anything.
    function test_fork_s1_anotherLaunchPaysTheStandInsHolders() public onFork {
        _payHolders();
        IMontraLaunchFactory launches = IMontraLaunchFactory(IRegistryGet(REGISTRY).get("factory"));
        Forwarder forwarder = new Forwarder(token);
        LaunchParams memory p;
        (p.name, p.symbol, p.configId, p.supply) = ("Other", "OTHER", CONFIG, launches.getConfig(CONFIG).baseSupply);
        p.salt = keccak256("other");
        (p.feeRecipients, p.feeShares) = (new address[](3), new uint16[](3));
        (p.feeShares[0], p.feeShares[1], p.feeShares[2]) = (5000, 4000, 1000);
        (p.feeRecipients[0], p.feeRecipients[1]) = (launches.HOLDERS(), makeAddr("itsCreator"));
        p.firstBuyAmount = 1 ether;
        uint256 value = launches.launchFee() + 1 ether;
        address creator = makeAddr("itsCreator");
        vm.deal(creator, 10 ether);

        p.feeRecipients[2] = token;
        vm.prank(creator);
        (bool named,) = address(launches).call{value: value}(abi.encodeCall(launches.launch, (p)));
        console2.log("a launch may name another token as a recipient:", named);

        p.salt = keccak256("other 2");
        p.feeRecipients[2] = address(forwarder);
        vm.prank(creator);
        (address other, bytes32 id) = launches.launch{value: value}(p);
        trader.swap(_path(other), true, false, 99 ether);
        uint256 aliceHad = IMontraToken(token).earned(alice);
        vm.prank(makeAddr("anyone"));
        forwarder.forward(IMontraSplitter(hook.recipientOf(id)));
        assertApproxEqRel(_payHolders(), 0.16 ether, 0.001e18, "10% of 1.6 HYPE");
        assertGt(IMontraToken(token).earned(alice), aliceHad);
        assertEq(address(forwarder).balance, 0);
    }

    function _send(address to, uint256 amount) internal {
        address outside = makeAddr("outside");
        vm.deal(outside, amount);
        vm.prank(outside);
        (bool ok,) = to.call{value: amount}("");
        assertTrue(ok);
    }

    /// @dev The wallet that gets the pool's part can hand its slot to a contract later, and no one else can.
    function test_fork_s1_poolSlotCanBeHandedOver() public onFork {
        address later = makeAddr("laterContract");
        vm.prank(alice);
        vm.expectRevert();
        splitter.rotate(later);
        vm.prank(poolWallet);
        splitter.rotate(later);
        _trade(100 ether);
        _payHolders();
        assertGt(splitter.owed(later), 0);
        assertEq(splitter.recipients()[1], later);
    }

    // ---------- 6. half in HYPE, half in shares: can shares follow the HYPE each holder earned? ----------

    /// @dev Moving tokens between wallets does not count them twice: both wallets together earn what one would have.
    function test_fork_s1_earnedHypeIsNotCountedTwice() public onFork {
        _payHolders();
        uint256 snap = vm.snapshotState();
        uint256 had = IMontraToken(token).earned(alice);
        _send(token, 10 ether);
        _payHolders();
        uint256 alone = IMontraToken(token).earned(alice) - had;
        vm.revertToState(snap);

        _send(token, 10 ether);
        IMontraToken(token).distribute();
        uint256 start = vm.getBlockTimestamp();
        vm.warp(start + 30 minutes);
        address second = makeAddr("second wallet");
        uint256 all = IERC20Minimal(token).balanceOf(alice);
        vm.prank(alice);
        (bool ok,) = token.call(abi.encodeWithSignature("transfer(address,uint256)", second, all));
        assertTrue(ok);
        vm.warp(start + 1 hours);
        uint256 both = IMontraToken(token).earned(alice) - had + IMontraToken(token).earned(second);
        assertApproxEqRel(both, alone, 0.0001e18);
    }

    /// @dev Anyone can push a holder's HYPE out, which sets `earned` back to zero. So a contract that reads `earned` now and
    ///      then misses what was pushed in between. What was paid is in the events, and the sum of both is exact.
    function test_fork_s1_aPushByAStrangerResetsTheCount() public onFork {
        _payHolders();
        uint256 first = IMontraToken(token).earned(alice);
        assertGt(first, 0);
        address[] memory who = new address[](1);
        who[0] = alice;
        address pusher = makeAddr("pusher");
        vm.prank(pusher);
        (uint256 pushed, uint256 bounty) = IPushRewards(token).pushRewards(who);
        console2.log("earned / pushed / bounty (wei)", first, pushed, bounty);
        assertEq(IMontraToken(token).earned(alice), 0);
        assertGt(alice.balance, 0);
        assertApproxEqRel(alice.balance, first * 9975 / 10_000, 0.0001e18);
    }

    /// @dev What it costs to send shares to wallets that never held any.
    function test_fork_s1_costOfSendingShares() public onFork {
        address one = _season1();
        vm.deal(alice, 1 ether);
        (uint256 shares,) = _claimAsShares(alice, one, 1 ether);
        vm.prank(alice);
        (bool ok,) = one.call(abi.encodeWithSignature("transfer(address,uint256)", makeAddr("new holder"), shares / 10));
        assertTrue(ok);
        console2.log("gas to send shares to a new wallet, as its own transaction", vm.lastCallGas().gasTotalUsed);
    }
}
