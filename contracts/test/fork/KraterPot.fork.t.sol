// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {KraterPot} from "../../src/KraterPot.sol";
import {
    IComposite,
    IERC20Minimal,
    IMontraRegistry,
    IPoolManager,
    IWrappedNative,
    PoolKey
} from "../../src/interfaces/IExternal.sol";
import {ForkBase, IRegistryGet, IStateView} from "./ForkBase.sol";
import {Hop, IPoolSetup, LiquidityParams} from "./ForkTrader.sol";
import {ICompositeCreate, IMontraHook, IMontraLaunchFactory, LaunchConfig, LaunchParams} from "./MontraLaunch.sol";

/// @dev Fills one tick's liquidity cap with a one-spacing position: above the price it pays HYPE, below it shares.
contract TickFiller {
    IPoolManager immutable pm;

    constructor(IPoolManager p) {
        pm = p;
    }

    function fill(PoolKey calldata key, int24 lower, uint256 alreadyThere) external returns (uint256) {
        return abi.decode(pm.unlock(abi.encode(key, lower, alreadyThere)), (uint256));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, int24 lower, uint256 alreadyThere) = abi.decode(data, (PoolKey, int24, uint256));
        int256 l = int256(uint256(type(uint128).max) / 29_576 - alreadyThere); // Uniswap's cap at tick spacing 60
        (int256 d,) = IPoolSetup(address(pm)).modifyLiquidity(key, LiquidityParams(lower, lower + 60, l, 0), "");
        uint256 hype = uint256(-int256(int128(d >> 128)));
        uint256 shares = uint256(-int256(int128(d)));
        if (hype != 0) {
            pm.sync(address(0));
            pm.settle{value: hype}();
            return abi.encode(hype);
        }
        pm.sync(key.currency1);
        IERC20Full(key.currency1).transfer(address(pm), shares);
        pm.settle();
        return abi.encode(shares);
    }
}

contract FlashRecorder {
    IPoolManager immutable pm;
    KraterPot immutable pot;

    constructor(IPoolManager p, KraterPot k) {
        (pm, pot) = (p, k);
    }

    function shrink(uint256 shares) external {
        pm.unlock(abi.encode(shares));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        uint256 shares = abi.decode(data, (uint256));
        address basket = pot.basket();
        pm.take(basket, address(this), shares);
        IComposite(basket).redeem(shares, address(this), 0, new uint256[](2));
        pot.record();
        revert("recorded a borrowed share count");
    }
}

/// @notice KraterPot against the real Montra launch, composite and Uniswap v4 contracts on an Elysium fork.
///         Trading volume is made up by the test.
contract KraterPotForkTest is ForkBase {
    KraterPot.Side constant FEED = KraterPot.Side.Feed;
    KraterPot.Side constant DEEPEN = KraterPot.Side.Deepen;
    uint128 constant THRESHOLD = 4.8 ether; // 0.1 HYPE per side per hour

    IMontraLaunchFactory launches;
    KraterPot pot;
    address token;
    bytes32 launchId;
    address basket;
    address creator = makeAddr("creator");
    address caller = makeAddr("caller");

    function setUp() public override {
        super.setUp();
        if (!enabled) return;
        launches = IMontraLaunchFactory(IRegistryGet(REGISTRY).get("factory"));
        _launchAll(1); // 2%, no anti-snipe window
    }

    function _launchAll(uint256 config) internal {
        pot = new KraterPot(address(this), pm, factory, IMontraRegistry(REGISTRY), THRESHOLD, 5000);
        LaunchConfig memory cfg = launches.getConfig(config);
        LaunchParams memory p;
        (p.name, p.symbol, p.configId, p.supply) = ("Krater Pot Test", "KPOT", config, cfg.baseSupply);
        p.salt = keccak256(abi.encode("krater-pot", config));
        p.feeRecipients = new address[](2);
        p.feeShares = new uint16[](2);
        (p.feeRecipients[0], p.feeRecipients[1]) = (launches.HOLDERS(), address(pot));
        (p.feeShares[0], p.feeShares[1]) = (6000, 4000);
        p.firstBuyAmount = 30 ether;
        uint256 value = launches.launchFee() + p.firstBuyAmount;
        vm.deal(creator, value);
        vm.startPrank(creator);
        (token, launchId) = launches.launch{value: value}(p);
        IERC20Full(token).transfer(address(trader), IERC20Minimal(token).balanceOf(creator));
        vm.stopPrank();

        // One share: 100,000 tokens, 0.01 WHYPE.
        bool first = token < whype;
        address[] memory assets = new address[](2);
        uint256[] memory units = new uint256[](2);
        (assets[0], assets[1]) = first ? (token, whype) : (whype, token);
        (units[0], units[1]) =
            first ? (uint256(100_000 ether), uint256(0.01 ether)) : (uint256(0.01 ether), uint256(100_000 ether));
        _fund(assets, units, address(factory));
        basket = abi.decode(
            trader.call(
                address(factory),
                abi.encodeCall(ICompositeCreate.create, ("Pot Basket", "PBSK", assets, units, first ? 1 : 2)),
                0
            ),
            (address)
        );
        _mintShares(500 ether);

        KraterPot.Pool[] memory pools = new KraterPot.Pool[](2);
        (, PoolKey memory k) = _launchKey(token);
        pools[first ? 0 : 1] = KraterPot.Pool(k.fee, k.tickSpacing, k.hooks);
        pot.wire(k.hooks, launchId, basket, pools);
    }

    function _fund(address[] memory assets, uint256[] memory amounts, address spender) internal {
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == whype) trader.call(whype, abi.encodeCall(IWrappedNative.deposit, ()), amounts[i]);
            trader.call(assets[i], abi.encodeWithSignature("approve(address,uint256)", spender, amounts[i]), 0);
        }
    }

    function _mintShares(uint256 shares) internal {
        IComposite(basket).harvest(IComposite(basket).claimMask());
        uint256[] memory amounts = IComposite(basket).previewMint(shares);
        _fund(IComposite(basket).assets(), amounts, basket);
        trader.call(basket, abi.encodeCall(IComposite.mint, (shares, address(trader), amounts)), 0);
    }

    function _launchPath() internal view returns (Hop[] memory path) {
        (, PoolKey memory k) = _launchKey(token);
        path = new Hop[](1);
        path[0] = Hop(token, k.fee, k.tickSpacing, k.hooks);
    }

    /// @dev Back-and-forth trading that ends near the price it started at.
    function _volume(uint256 rounds) internal {
        for (uint256 i; i < rounds; ++i) {
            uint256 got = trader.swap(_launchPath(), true, false, 20 ether);
            trader.swap(_launchPath(), false, false, got);
        }
    }

    function _record() internal {
        vm.prank(caller, caller);
        pot.record();
    }

    function _recordHour() internal {
        for (uint256 i; i < 6; ++i) {
            _record();
            vm.warp(block.timestamp + 10 minutes);
        }
    }

    function _ready() internal {
        _volume(20);
        pot.collect();
        pot.ignite();
        _recordHour();
    }

    function _erupt(KraterPot.Side side, uint256 shares) internal returns (uint256) {
        vm.prank(caller, caller);
        return pot.erupt(side, shares, 0);
    }

    /// @dev Largest size that fits, found off chain the way a caller would: by trying.
    function _eruptMost(KraterPot.Side side) internal returns (uint256 spent) {
        uint256 shares = IERC20Full(basket).totalSupply() / 50;
        for (uint256 i; i < 40; ++i) {
            vm.prank(caller, caller);
            try pot.erupt(side, shares, 0) returns (uint256 s) {
                return s;
            } catch {
                shares = shares * 8 / 10;
            }
        }
        revert("no size fits");
    }

    function _sqrt(uint256 x) internal pure returns (uint256 y) {
        y = x;
        for (uint256 z = x / 2 + 1; z < y; z = (x / z + z) / 2) {
            y = z;
        }
    }

    function _sharePool() internal view returns (bytes32) {
        return keccak256(abi.encode(PoolKey(address(0), basket, 3000, 60, address(0))));
    }

    // ---------- the normal life of a pot ----------

    function test_fork_pot_collectsIgnitesAndPaysBothSides() public onFork {
        assertEq(address(pot).balance, 0);
        _volume(20);
        uint256 got = pot.collect();
        assertGe(got, THRESHOLD);
        assertEq(address(pot).balance, got);
        assertEq(pot.collect(), 0);
        pot.ignite();
        _recordHour();

        IComposite(basket).harvest(IComposite(basket).claimMask());
        uint256[] memory before = IComposite(basket).previewRedeem(1 ether);
        uint256 fed = _eruptMost(FEED);
        uint256 g = vm.lastCallGas().gasTotalUsed;
        uint256[] memory afterFeed = IComposite(basket).previewRedeem(1 ether);
        assertGt(afterFeed[0], before[0]);
        assertGt(afterFeed[1], before[1]);
        assertLe(fed, 0.1 ether);
        console2.log("feed gas / HYPE spent", g, fed);

        uint256 added = _eruptMost(DEEPEN);
        g = vm.lastCallGas().gasTotalUsed;
        assertGt(IStateView(STATE_VIEW).getLiquidity(_sharePool()), 0);
        assertLe(added, 0.1 ether);
        console2.log("deepen gas / HYPE spent", g, added);
        console2.log("tips (wei)", caller.balance);
        assertEq(IERC20Minimal(token).balanceOf(address(pot)), 0);
        assertEq(IERC20Minimal(whype).balanceOf(address(pot)), 0);
    }

    function test_fork_pot_fullEruption() public onFork {
        _ready();
        uint256 start = block.timestamp;
        uint128 liquidity;
        uint256 arbitraged;
        for (uint256 i; i < 24; ++i) {
            _eruptMost(FEED);
            _eruptMost(DEEPEN);
            uint128 l = IStateView(STATE_VIEW).getLiquidity(_sharePool());
            assertGt(l, liquidity, "liquidity must only grow");
            liquidity = l;
            arbitraged += _arbitrage();
            _recordHour();
        }
        (uint256 feedLeft,,,,) = pot.sides(0);
        (uint256 deepenLeft,,,,) = pot.sides(1);
        assertGt(arbitraged, 0);
        assertGe(block.timestamp - start, 24 hours);
        assertGe(address(pot).balance, feedLeft + deepenLeft);
        assertLt(feedLeft + deepenLeft, THRESHOLD * 60 / 100);
        console2.log("left after 24 hours: feed, deepen", feedLeft, deepenLeft);
    }

    /// @dev Feeds lift what a share is worth, and the pool only follows when someone trades it. With no such trader,
    ///      deepen stops until one turns up. Feeds go on.
    function test_fork_pot_deepenWaitsWhenNobodyTradesThePool() public onFork {
        _ready();
        _eruptMost(DEEPEN);
        for (uint256 i; i < 20; ++i) {
            _eruptMost(FEED);
            _recordHour();
        }
        vm.expectPartialRevert(KraterPot.SharePoolOff.selector);
        _erupt(DEEPEN, 1 ether);
        _arbitrage();
        _erupt(DEEPEN, 1 ether);
    }

    /// @dev An ordinary trader buying shares until the pool matches what they hold.
    function _arbitrage() internal returns (uint256 hypeIn) {
        address[] memory a = IComposite(basket).assets();
        uint256[] memory held = IComposite(basket).previewRedeem(1 ether);
        (uint160 tokenP,,,) = IStateView(STATE_VIEW).getSlot0(launchId);
        uint256 value;
        for (uint256 i; i < a.length; ++i) {
            value += a[i] == whype ? held[i] : (held[i] << 96) / tokenP * 2 ** 96 / tokenP;
        }
        uint256 target = _sqrt((uint256(1 ether) << 128) / value) << 32;
        (uint160 p,,,) = IStateView(STATE_VIEW).getSlot0(_sharePool());
        if (p <= target) return 0;
        uint256 l = IStateView(STATE_VIEW).getLiquidity(_sharePool());
        hypeIn = (l << 96) / target - (l << 96) / p;
        trader.swap(_sharePath(basket), true, false, hypeIn);
    }

    /// @dev The launch token stops moving. Feeds go on without it after 14 days, and the deepen money follows after 30.
    function test_fork_pot_frozenTokenDoesNotLockTheMoney() public onFork {
        _ready();
        vm.mockCallRevert(token, abi.encodeWithSignature("transfer(address,uint256)"), "frozen");
        uint256 skipToken = token < whype ? 1 : 2;
        uint256 shares = IERC20Full(basket).totalSupply() / 100;
        vm.prank(caller, caller);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.NotStuck.selector, token));
        pot.erupt(FEED, shares, skipToken);
        vm.warp(block.timestamp + 14 days);
        _recordHour();
        uint256 held = IERC20Minimal(whype).balanceOf(basket);
        vm.prank(caller, caller);
        uint256 spent = pot.erupt(FEED, shares, skipToken);
        assertGt(spent, 0);
        assertGt(IERC20Minimal(whype).balanceOf(basket), held);
        vm.warp(block.timestamp + 16 days);
        (uint256 feed,,,,) = pot.sides(0);
        (uint256 deepen,,,,) = pot.sides(1);
        pot.redirect();
        (uint256 feedAfter,,,,) = pot.sides(0);
        assertEq(feedAfter, feed + deepen);
    }

    /// @dev Worse than frozen: nothing about the token can be called, so the real basket's previewMint fails as well.
    function test_fork_pot_brokenTokenDoesNotLockTheMoney() public onFork {
        _ready();
        vm.warp(block.timestamp + 14 days);
        _recordHour();
        uint256 shares = IERC20Full(basket).totalSupply() / 100;
        vm.mockCallRevert(token, bytes(""), bytes("gone"));
        vm.expectRevert();
        IComposite(basket).previewMint(shares);
        vm.prank(caller, caller);
        assertGt(pot.erupt(FEED, shares, token < whype ? 1 : 2), 0);
        vm.warp(block.timestamp + 30 days);
        pot.redirect();
    }

    /// @dev The pot works out the feed amounts itself. They must match the real basket's own.
    function test_fork_pot_feedAmountsMatchTheBasket() public onFork {
        _ready();
        uint256 shares = IERC20Full(basket).totalSupply() / 200 + 1;
        uint256[] memory want = IComposite(basket).previewMint(shares);
        uint256 tokens = IERC20Minimal(token).balanceOf(basket);
        uint256 whypes = IERC20Minimal(whype).balanceOf(basket);
        vm.prank(caller, caller);
        pot.erupt(FEED, shares, 0);
        uint256 i = token < whype ? 0 : 1;
        assertEq(IERC20Minimal(token).balanceOf(basket) - tokens, want[i]);
        assertEq(IERC20Minimal(whype).balanceOf(basket) - whypes, want[1 - i]);
    }

    // ---------- attacks ----------

    function _shareKey() internal view returns (PoolKey memory) {
        return PoolKey(address(0), basket, 3000, 60, address(0));
    }

    /// @dev Filling Uniswap's per-tick liquidity cap at the extreme tick costs about 0.000002 HYPE and once blocked deepen
    ///      for good. At the pot's own ticks the same attack must cost far more than anyone would pay.
    function test_fork_pot_attack_fillTheTickCap() public onFork {
        _ready();
        _erupt(DEEPEN, 1 ether);
        TickFiller f = new TickFiller(pm);
        vm.deal(address(f), 1e30);
        assertLt(f.fill(_shareKey(), 887_160, 0), 1e14, "control: the extreme tick is cheap to fill");
        _erupt(DEEPEN, 1 ether);
        uint256 cost = f.fill(_shareKey(), pot.centerTick() + pot.HALF_RANGE() - 60, pot.positionLiquidity());
        assertGt(cost, 1_000_000 ether);
        console2.log("HYPE to fill the pot's upper tick", cost / 1 ether);

        // The lower tick is paid in shares. More than exist, so price them at the pool.
        deal(basket, address(f), 1e40);
        uint256 shares = f.fill(_shareKey(), pot.centerTick() - pot.HALF_RANGE(), pot.positionLiquidity());
        (uint160 p,,,) = IStateView(STATE_VIEW).getSlot0(_sharePool());
        cost = shares * 2 ** 96 / p * 2 ** 96 / p;
        assertGt(cost, 1_000_000 ether);
        console2.log("the same for the lower tick, in HYPE", cost / 1 ether);
    }

    /// @dev Borrow the pool's shares, redeem, record the low share count, mint back. It used to block feeds for gas only.
    function test_fork_pot_attack_borrowedSharesCannotPoisonReadings() public onFork {
        _ready();
        _eruptMost(DEEPEN);
        FlashRecorder a = new FlashRecorder(pm, pot);
        uint256 shares = IERC20Minimal(basket).balanceOf(address(pm)) / 2;
        vm.prank(caller, caller);
        vm.expectRevert(KraterPot.OnlyWallets.selector);
        a.shrink(shares);
    }

    /// @dev The pot's range really brackets the live price.
    function test_fork_pot_rangeIsCentredOnThePrice() public onFork {
        _ready();
        _erupt(DEEPEN, 1 ether);
        (, int24 tick,,) = IStateView(STATE_VIEW).getSlot0(_sharePool());
        assertApproxEqAbs(int256(pot.centerTick()), int256(tick), 60);
        assertEq(IStateView(STATE_VIEW).getLiquidity(_sharePool()), pot.positionLiquidity());
    }

    function test_fork_pot_attack_pushPriceThenErupt() public onFork {
        _ready();
        trader.swap(_launchPath(), true, false, 10 ether);
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(FEED, 2 ether);
        vm.expectPartialRevert(KraterPot.PriceMoved.selector);
        _erupt(DEEPEN, 2 ether);
    }

    function test_fork_pot_attack_lastSecondMint() public onFork {
        _ready();
        trader.swap(_launchPath(), true, false, 1 ether);
        _mintShares(100 ether);
        vm.expectPartialRevert(KraterPot.SharesJumped.selector);
        _erupt(FEED, 2 ether);
    }

    function test_fork_pot_attack_poolOpenedAtNonsensePrice() public onFork {
        _ready();
        (bool ok,) = address(pm)
            .call(
                abi.encodeWithSignature(
                    "initialize((address,address,uint24,int24,address),uint160)",
                    PoolKey(address(0), basket, 3000, 60, address(0)),
                    uint160(2 ** 96) * 1000
                )
            );
        assertTrue(ok);
        vm.expectPartialRevert(KraterPot.SharePoolOff.selector);
        _erupt(DEEPEN, 2 ether);
        _erupt(FEED, 2 ether);
    }

    /// @dev None of Montra's known redirect selectors appear in the pot's bytecode.
    function test_fork_pot_bytecodeHasNoRedirectCalls() public onFork {
        bytes memory code = address(pot).code;
        assertTrue(_contains(code, IMontraHook.claim.selector), "control");
        assertFalse(_contains(code, IMontraHook.updateRecipient.selector));
        assertFalse(_contains(code, IMontraHook.lowerTotalFee.selector));
        assertFalse(_contains(code, IMontraHook.lockFee.selector));
        assertFalse(_contains(code, bytes4(keccak256("rotate(address)"))));
        assertFalse(_contains(code, bytes4(keccak256("redeem(uint256,address,uint256,uint256[])"))));
        console2.log("pot bytecode size", code.length);
    }

    function _contains(bytes memory code, bytes4 sel) internal pure returns (bool) {
        for (uint256 i; i + 4 <= code.length; ++i) {
            if (code[i] == sel[0] && code[i + 1] == sel[1] && code[i + 2] == sel[2] && code[i + 3] == sel[3]) {
                return true;
            }
        }
        return false;
    }
}

interface IERC20Full {
    function transfer(address to, uint256 amount) external returns (bool);
    function totalSupply() external view returns (uint256);
}
