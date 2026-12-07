// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {KraterLauncher} from "../../src/KraterLauncher.sol";
import {KraterPot} from "../../src/KraterPot.sol";
import {IComposite, IERC20Minimal, IMontraRegistry, IPoolManager, PoolKey} from "../../src/interfaces/IExternal.sol";
import {ICompositeCreate, LaunchConfig} from "../../src/interfaces/IMontraLaunch.sol";
import {ForkBase, IRegistryGet, IStateView} from "./ForkBase.sol";
import {ForkTrader, Hop, IERC20Like, IPoolSetup, LiquidityParams} from "./ForkTrader.sol";
import {IMontraHook, IMontraLaunchFactory, IMontraSplitter} from "./MontraLaunch.sol";

interface IERC20Supply {
    function totalSupply() external view returns (uint256);
}

/// @dev Puts HYPE on one side of a pool that may hold no shares yet, and can take it out again.
contract EarlyBird {
    address immutable pm;

    constructor(address pm_) payable {
        pm = pm_;
    }

    receive() external payable {}

    function put(PoolKey calldata key, int24 lower, int24 upper, int256 liquidity) external {
        (bool ok,) = pm.call(abi.encodeWithSignature("unlock(bytes)", abi.encode(key, lower, upper, liquidity)));
        require(ok, "put");
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, int24 lower, int24 upper, int256 l) = abi.decode(data, (PoolKey, int24, int24, int256));
        (int256 d,) = IPoolSetup(pm).modifyLiquidity(key, LiquidityParams(lower, upper, l, 0), "");
        require(int128(d) == 0, "only HYPE");
        (bool ok,) = pm.call(abi.encodeWithSignature("sync(address)", address(0)));
        (ok,) = pm.call{value: uint256(-int256(int128(d >> 128)))}(abi.encodeWithSignature("settle()"));
        require(ok, "settle");
        return "";
    }
}

contract ContractCaller {
    function go(KraterLauncher l, KraterLauncher.Request calldata r, bytes calldata code) external payable {
        l.launch{value: msg.value}(r, code);
    }
}

/// @dev A contract has no code yet while it is being created.
contract LaunchesWhileCreated {
    constructor(KraterLauncher l, KraterLauncher.Request memory r, bytes memory code) payable {
        l.launch{value: msg.value}(r, code);
    }
}

/// @dev Adds liquidity from its own balances.
contract TokenLp {
    address immutable pm;

    constructor(address pm_) {
        pm = pm_;
    }

    function put(PoolKey calldata key, address token, int24 lower, int24 upper, int256 liquidity) external {
        IPoolManager(pm).unlock(abi.encode(key, token, lower, upper, liquidity));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, address token, int24 lower, int24 upper, int256 l) =
            abi.decode(data, (PoolKey, address, int24, int24, int256));
        (int256 d,) = IPoolSetup(pm).modifyLiquidity(key, LiquidityParams(lower, upper, l, 0), "");
        IPoolManager(pm).sync(address(0));
        IPoolManager(pm).settle{value: uint256(-int256(int128(d >> 128)))}();
        IPoolManager(pm).sync(token);
        IERC20Like(token).transfer(pm, uint256(-int256(int128(d))));
        IPoolManager(pm).settle();
        return "";
    }
}

/// @dev Pushes another token's pool up when approved, and back down when pulled.
contract HostileToken {
    mapping(address => uint256) public balanceOf;
    ForkTrader trader;
    address target;
    address launcher;
    uint256 public stage;
    uint256 got;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function arm(ForkTrader trader_, address target_, address launcher_) external {
        (trader, target, launcher, stage) = (trader_, target_, launcher_, 1);
    }

    function _path() private view returns (Hop[] memory path) {
        path = new Hop[](1);
        path[0] = Hop(target, 3000, 60, address(0));
    }

    function approve(address, uint256) external returns (bool) {
        if (stage == 1) {
            got = trader.swap(_path(), true, false, 50 ether);
            stage = 2;
            (bool ok,) = launcher.call(abi.encodeWithSignature("sendFees(address)", address(0)));
            require(!ok, "got in");
        }
        return true;
    }

    function transfer(address to, uint256 amount) public returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        if (stage == 2) {
            stage = 3;
            trader.swap(_path(), false, false, got);
        }
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

interface IPositions {
    function getPositionLiquidity(bytes32 poolId, bytes32 positionId) external view returns (uint128);
}

/// @notice KraterLauncher against the real Montra, Uniswap v4 and stock token contracts on an Elysium fork.
contract KraterLauncherForkTest is ForkBase {
    KraterPot.Side constant FEED = KraterPot.Side.Feed;
    KraterPot.Side constant DEEPEN = KraterPot.Side.Deepen;
    uint256 constant CONFIG = 21; // 2%, 60 second anti-snipe window

    // Assets of Montra baskets, found through Montra's own factory. Ascending.
    address constant EQTSLA = 0x7559191F12413d122493Fe43dE6d0B4544C6579F;
    address constant EQSPCX = 0x8264c91CedFE6CC078116083d5a3e198c16B1898;
    address constant WNVDA = 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44;
    address constant WSPY = 0x437c847644ff22Cbcf0eA56896aA25504Aad93b4;
    address constant WQQQ = 0x9039Ebd84eE2a0e198EB265E692390762995872C;
    address constant KNTQ = 0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0;

    // From `forge inspect KraterLauncher storage-layout`.
    bytes32 constant LOCKED_SLOT = bytes32(uint256(3));
    bytes32 constant EXPECTED_SLOT = bytes32(uint256(4));

    KraterLauncher launcher;
    IMontraLaunchFactory launchpad;
    bytes code = type(KraterPot).creationCode;
    address creator = makeAddr("creator");
    address caller = makeAddr("caller");
    address token;
    address basket;
    KraterPot pot;

    function setUp() public override {
        super.setUp();
        if (!enabled) return;
        launchpad = IMontraLaunchFactory(IRegistryGet(REGISTRY).get("factory"));
        launcher = new KraterLauncher(IMontraRegistry(REGISTRY), keccak256(code), _list());
        vm.deal(creator, 1000 ether);
        _readings(6);
    }

    /// @dev Prices of the listed tokens, once in each of the next `n` buckets.
    function _readings(uint256 n) internal {
        for (uint256 i; i < n; ++i) {
            vm.prank(caller, caller);
            launcher.record();
            vm.warp(block.timestamp + 10 minutes);
        }
    }

    function _list() internal pure returns (KraterLauncher.Listed[] memory l) {
        l = new KraterLauncher.Listed[](6);
        address[6] memory a = [WNVDA, WSPY, EQTSLA, EQSPCX, WQQQ, KNTQ];
        for (uint256 i; i < 6; ++i) {
            l[i] = KraterLauncher.Listed(a[i], 3000, 60);
        }
    }

    /// @dev `n` listed tokens, 10% each. The new token is 30% and HYPE the rest.
    function _request(uint256 seed, uint256 n) internal pure returns (KraterLauncher.Request memory r) {
        (r.name, r.symbol, r.basketName, r.basketSymbol) = ("Krater Test", "KT", "Krater Test Basket", "KTB");
        (r.configId, r.seed, r.tokenBps) = (CONFIG, seed, 3000);
        r.picks = new KraterLauncher.Pick[](n);
        for (uint256 i; i < n; ++i) {
            r.picks[i] = KraterLauncher.Pick(i, 1000, 0);
        }
    }

    function _launch(KraterLauncher.Request memory r) internal {
        address p;
        vm.prank(creator, creator);
        (token, basket, p) = launcher.launch{value: r.seed}(r, code);
        pot = KraterPot(payable(p));
    }

    function _refused(KraterLauncher.Request memory r, bytes memory why) internal {
        vm.prank(creator, creator);
        vm.expectRevert(why);
        launcher.launch{value: r.seed}(r, code);
    }

    function _shareKey(address b) internal pure returns (PoolKey memory) {
        return PoolKey(address(0), b, 3000, 60, address(0));
    }

    function _poolLiquidity(address b) internal view returns (uint128) {
        return IStateView(STATE_VIEW).getLiquidity(keccak256(abi.encode(_shareKey(b))));
    }

    function _nothingLeft() internal view {
        assertEq(address(launcher).balance, 0, "HYPE left in the launcher");
        address[] memory a = IComposite(basket).assets();
        for (uint256 i; i < a.length; ++i) {
            assertEq(IERC20Minimal(a[i]).balanceOf(address(launcher)), 0, "tokens left in the launcher");
        }
        assertEq(IERC20Minimal(basket).balanceOf(address(launcher)), 0, "shares left in the launcher");
    }

    function _launchPath() internal view returns (Hop[] memory path) {
        (, PoolKey memory k) = _launchKey(token);
        path = new Hop[](1);
        path[0] = Hop(token, k.fee, k.tickSpacing, k.hooks);
    }

    /// @dev Made-up trading until the pot is full, then an hour of readings.
    function _fillAndIgnite() internal {
        vm.warp(block.timestamp + 1 hours); // the anti-snipe window is over
        Hop[] memory path = _launchPath();
        for (uint256 i; i < 80 && pot.filling() < pot.threshold(); ++i) {
            uint256 got = trader.swap(path, true, false, 20 ether);
            trader.swap(path, false, false, got);
            pot.collect();
        }
        pot.ignite();
        _recordHour();
    }

    function _recordHour() internal {
        for (uint256 i; i < 6; ++i) {
            vm.prank(caller, caller);
            pot.record();
            vm.warp(block.timestamp + 600);
        }
    }

    /// @dev The largest payout that fits, found by trying, as a keeper would.
    function _eruptSome(KraterPot.Side side, uint256 skip) internal returns (uint256 spent) {
        uint256 shares = IERC20Supply(basket).totalSupply() / 50;
        bytes memory why;
        for (uint256 i; i < 40; ++i) {
            vm.prank(caller, caller);
            try pot.erupt(side, shares, skip) returns (uint256 s) {
                return s;
            } catch (bytes memory e) {
                why = e;
                shares = shares * 8 / 10;
            }
        }
        console2.logBytes(why);
        revert("no payout went through");
    }

    // ---------------------------------------------------------------- whole launches

    function _endToEnd(uint256 seed, uint256 picks) internal {
        KraterLauncher.Request memory r = _request(seed, picks);
        uint256 before = creator.balance;
        uint256 gasBefore = gasleft();
        _launch(r);
        console2.log("gas", gasBefore - gasleft());
        assertEq(before - creator.balance, seed);
        _nothingLeft();

        assertEq(pot.basket(), basket);
        assertEq(pot.deployer(), address(launcher));
        assertEq(pot.threshold(), seed / 2);
        assertEq(pot.feedBps(), 5000);
        assertEq(address(pot.registry()), REGISTRY);
        assertEq(IComposite(basket).assets().length, picks + 2);
        assertEq(IERC20Supply(basket).totalSupply(), 1 ether);

        (address t, address p,, uint128 liquidity) = launcher.launches(basket);
        assertEq(t, token);
        assertEq(p, address(pot));
        assertEq(_poolLiquidity(basket), liquidity);
        _checkPosition();
        assertEq(IComposite(basket).claimMask(), _bit(token)); // the basket collects the new token's holder rewards
        uint256 hypeInPool = seed / 2 - address(pot).balance;
        console2.log("HYPE locked, HYPE to pot", hypeInPool, address(pot).balance);
        console2.log("shares to pot", IERC20Minimal(basket).balanceOf(address(pot)));
        assertGt(hypeInPool, seed / 2 * 90 / 100);
        assertGt(IERC20Minimal(basket).balanceOf(address(pm)), 0.9 ether);

        _fillAndIgnite();
        console2.log("fed", _eruptSome(FEED, 0));
        console2.log("deepened", _eruptSome(DEEPEN, 0));
        assertGt(_poolLiquidity(basket), liquidity);
    }

    /// @dev All the liquidity is in one position of the launcher's, on the same wide range as the pot's.
    function _checkPosition() internal view {
        (,, int24 center, uint128 liquidity) = launcher.launches(basket);
        bytes32 pool = keccak256(abi.encode(_shareKey(basket)));
        (, int24 tick,,) = IStateView(STATE_VIEW).getSlot0(pool);
        assertLt(tick > center ? tick - center : center - tick, 60);
        bytes32 id = keccak256(abi.encodePacked(address(launcher), center - 230_400, center + 230_400, bytes32(0)));
        assertEq(IPositions(STATE_VIEW).getPositionLiquidity(pool, id), liquidity);
    }

    function _bit(address a) internal view returns (uint256) {
        address[] memory list = IComposite(basket).assets();
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == a) return 1 << i;
        }
        revert("not in the basket");
    }

    function test_fork_launcher_smallestSeed() public onFork {
        _endToEnd(4 ether, 0);
    }

    function test_fork_launcher_normalSeed() public onFork {
        _endToEnd(20 ether, 2);
    }

    function test_fork_launcher_allTokens() public onFork {
        _endToEnd(10 ether, 6);
    }

    function test_fork_launcher_smallestSeedWithTheSmallestParts() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 6);
        for (uint256 i; i < 6; ++i) {
            r.picks[i].bps = 500;
        }
        _launch(r);
        _nothingLeft();
        _fillAndIgnite();
        _eruptSome(FEED, 0);
        _eruptSome(DEEPEN, 0);
    }

    function test_fork_launcher_everyAllowedFeeTier() public onFork {
        for (uint256 i = 20; i < 24; ++i) {
            uint256 snap = vm.snapshotState();
            KraterLauncher.Request memory r = _request(4 ether, 1);
            r.configId = i;
            _launch(r);
            vm.revertToState(snap);
        }
    }

    function test_fork_launcher_weightsAreKept() public onFork {
        KraterLauncher.Request memory r = _request(20 ether, 2);
        r.picks[1].bps = 2500;
        _launch(r);
        // 10 HYPE: 3 new token, 1 wNVDAx, 2.5 wSPYx, 3.5 HYPE.
        assertEq(IERC20Minimal(whype).balanceOf(basket), 3.5 ether);
        assertApproxEqRel(_worth(WNVDA), 1 ether, 0.02e18);
        assertApproxEqRel(_worth(WSPY), 2.5 ether, 0.02e18);
    }

    function _worth(address a) internal view returns (uint256) {
        bytes32 id = keccak256(abi.encode(PoolKey(address(0), a, 3000, 60, address(0))));
        (uint160 p,,,) = IStateView(STATE_VIEW).getSlot0(id);
        return IERC20Minimal(a).balanceOf(basket) * 2 ** 96 / p * 2 ** 96 / p;
    }

    function test_fork_launcher_feesGoToHoldersAndThePot() public onFork {
        _launch(_request(4 ether, 1));
        IMontraHook hook = IMontraHook(address(pot.hook()));
        IMontraSplitter splitter = IMontraSplitter(hook.recipientOf(pot.launchPoolId()));
        assertEq(splitter.recipients()[0], token); // Montra's way of saying: the holders
        assertEq(splitter.recipients()[1], address(pot));
        assertEq(splitter.shares()[0], 6000);
        assertEq(splitter.shares()[1], 4000);
        // The sender of the launch has none of the creator's rights.
        bytes32 id = pot.launchPoolId();
        vm.startPrank(creator, creator);
        vm.expectRevert();
        hook.updateRecipient(id, creator);
        vm.expectRevert();
        hook.lowerTotalFee(id, 11_000);
        vm.expectRevert();
        hook.lockFee(id);
        vm.expectRevert();
        splitter.rotate(creator);
        vm.stopPrank();
    }

    function test_fork_launcher_returnsWhatWasSentOnTop() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 0);
        uint256 before = creator.balance;
        vm.prank(creator, creator);
        launcher.launch{value: 7 ether}(r, code);
        assertEq(before - creator.balance, 4 ether);
    }

    function test_fork_launcher_paysMontrasLaunchFee() public onFork {
        vm.mockCall(address(launchpad), abi.encodeWithSignature("launchFee()"), abi.encode(0.5 ether));
        KraterLauncher.Request memory r = _request(4 ether, 0);
        _refused(r, abi.encodeWithSelector(KraterLauncher.WrongValue.selector, 4 ether, 4.5 ether));
        vm.clearMockedCalls();

        vm.prank(launchpad.owner());
        (bool ok,) = address(launchpad).call(abi.encodeWithSignature("setLaunchFee(uint256)", 0.5 ether));
        assertTrue(ok);
        assertEq(launchpad.launchFee(), 0.5 ether);
        uint256 before = creator.balance;
        vm.prank(creator, creator);
        launcher.launch{value: 6 ether}(r, code);
        assertEq(before - creator.balance, 4.5 ether);
    }

    function test_fork_launcher_sameSaltForTwoPeople() public onFork {
        _launch(_request(4 ether, 0));
        address first = token;
        creator = makeAddr("someone else");
        vm.deal(creator, 10 ether);
        _launch(_request(4 ether, 0));
        assertTrue(first != token);
    }

    // ---------------------------------------------------------------- the locked pool

    function test_fork_launcher_tradingFeesGoToThePot() public onFork {
        _launch(_request(10 ether, 1));
        (,,, uint128 liquidity) = launcher.launches(basket);
        uint256 got = trader.swap(_sharePath(basket), true, false, 2 ether);
        trader.swap(_sharePath(basket), false, false, got);
        uint256 hype = address(pot).balance;
        uint256 shares = IERC20Minimal(basket).balanceOf(address(pot));
        vm.prank(makeAddr("anyone"));
        (uint256 h, uint256 s) = launcher.sendFees(basket);
        assertApproxEqRel(h, 0.006 ether, 0.01e18); // 0.3% of 2 HYPE
        assertGt(s, 0);
        assertEq(address(pot).balance - hype, h);
        assertEq(IERC20Minimal(basket).balanceOf(address(pot)) - shares, s);
        assertEq(_poolLiquidity(basket), liquidity);
        _nothingLeft();
        (h, s) = launcher.sendFees(basket);
        assertEq(h + s, 0);
    }

    function test_fork_launcher_refusesUnknownBasketsAndStrangersInTheCallback() public onFork {
        vm.expectRevert(KraterLauncher.UnknownBasket.selector);
        launcher.sendFees(makeAddr("basket"));
        vm.expectRevert(KraterLauncher.BadCallback.selector);
        launcher.unlockCallback("");
        vm.prank(address(pm));
        vm.expectRevert(KraterLauncher.BadCallback.selector);
        launcher.unlockCallback(abi.encode(uint8(3), ""));
        vm.expectRevert(KraterLauncher.BadCallback.selector);
        launcher.probe(_shareKey(KNTQ), 1 ether, 1);
        (bool ok,) = address(launcher).call{value: 1}("");
        assertFalse(ok);
    }

    // ---------------------------------------------------------------- refusals

    function test_fork_launcher_refusesBadSettings() public onFork {
        bytes memory weights = abi.encodeWithSelector(KraterLauncher.BadWeights.selector);
        bytes memory picks = abi.encodeWithSelector(KraterLauncher.BadPicks.selector);
        bytes memory config = abi.encodeWithSelector(KraterLauncher.BadConfig.selector);
        KraterLauncher.Request memory r = _request(4 ether - 1, 1);
        _refused(r, abi.encodeWithSelector(KraterLauncher.SeedTooSmall.selector));

        r = _request(4 ether, 1);
        r.tokenBps = 1999;
        _refused(r, weights);
        r.tokenBps = 5001;
        _refused(r, weights);
        r.tokenBps = 5000;
        r.picks[0].bps = 4001; // leaves less than 10% HYPE
        _refused(r, weights);
        r.picks[0].bps = 499;
        _refused(r, weights);
        r.picks[0].bps = type(uint256).max;
        vm.prank(creator, creator);
        vm.expectRevert();
        launcher.launch{value: 4 ether}(r, code);

        r = _request(4 ether, 2);
        r.picks[1].index = 0; // twice the same
        _refused(r, picks);
        r.picks[1].index = 6; // not in the list
        _refused(r, picks);
        r = _request(4 ether, 2);
        (r.tokenBps, r.picks[0].bps, r.picks[1].bps) = (2000, 4000, 4000); // no HYPE left
        _refused(r, weights);

        r = _request(4 ether, 1);
        r.configId = 1; // no anti-snipe window
        _refused(r, config);
        r.configId = 24; // 10% fee
        _refused(r, config);
    }

    /// @dev One wrong thing at a time, on a config that is otherwise fine.
    function test_fork_launcher_refusesEachBadConfig() public onFork {
        for (uint256 i; i < 5; ++i) {
            LaunchConfig memory c = launchpad.getConfig(CONFIG);
            if (i == 0) c.quote = KNTQ;
            if (i == 1) c.totalFeePips = 0;
            if (i == 2) c.totalFeePips = 50_001;
            if (i == 3) c.earlyBuyFeeWindow = 0;
            if (i == 4) c.earlyBuyFeeStartPips = 0;
            vm.mockCall(address(launchpad), abi.encodeWithSignature("getConfig(uint256)", CONFIG), abi.encode(c));
            _refused(_request(4 ether, 0), abi.encodeWithSelector(KraterLauncher.BadConfig.selector));
            vm.clearMockedCalls();
        }
    }

    function test_fork_launcher_refusesMoreThanSixPicks() public onFork {
        KraterLauncher.Listed[] memory l = new KraterLauncher.Listed[](7);
        KraterLauncher.Listed[] memory six = _list();
        l[0] = KraterLauncher.Listed(address(0x1000), 3000, 60);
        IPoolSetup(address(pm)).initialize(PoolKey(address(0), address(0x1000), 3000, 60, address(0)), 2 ** 96);
        for (uint256 i; i < 6; ++i) {
            l[i + 1] = six[i];
        }
        launcher = new KraterLauncher(IMontraRegistry(REGISTRY), keccak256(code), l);
        KraterLauncher.Request memory r = _request(4 ether, 7);
        for (uint256 i; i < 7; ++i) {
            r.picks[i].bps = 500;
        }
        _refused(r, abi.encodeWithSelector(KraterLauncher.BadPicks.selector));
    }

    function test_fork_launcher_atTheLimitsOfTheWeights() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 1);
        (r.tokenBps, r.picks[0].bps) = (5000, 4000);
        _launch(r);
        r = _request(4 ether, 1);
        (r.tokenBps, r.picks[0].bps, r.salt) = (2000, 500, "2");
        _launch(r);
    }

    function test_fork_launcher_refusesOtherPotCode() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 0);
        code[100] = bytes1(uint8(code[100]) ^ 1);
        _refused(r, abi.encodeWithSelector(KraterLauncher.WrongPotCode.selector));
        code = hex"fe"; // the right code, but it cannot be deployed
        launcher = new KraterLauncher(IMontraRegistry(REGISTRY), keccak256(code), _list());
        _refused(r, abi.encodeWithSelector(KraterLauncher.PotFailed.selector));
    }

    /// @dev Sets the guards' storage directly: no real contract here calls back in the middle of a launch.
    function test_fork_launcher_guardsAgainstCallsInTheMiddle() public onFork {
        _launch(_request(4 ether, 1));
        assertEq(vm.load(address(launcher), EXPECTED_SLOT), 0);
        vm.store(address(launcher), LOCKED_SLOT, bytes32(uint256(1)));
        _refused(_request(4 ether, 0), abi.encodeWithSelector(KraterLauncher.Reentrancy.selector));
        vm.expectRevert(KraterLauncher.Reentrancy.selector);
        launcher.sendFees(basket);
        bytes memory data = abi.encode(uint8(3), abi.encode(_shareKey(basket), int24(0), address(this)));
        vm.store(address(launcher), EXPECTED_SLOT, keccak256(data));
        vm.expectRevert(KraterLauncher.BadCallback.selector);
        launcher.unlockCallback(data);
    }

    function test_fork_launcher_refusesContracts() public onFork {
        ContractCaller c = new ContractCaller();
        KraterLauncher.Request memory r = _request(4 ether, 0);
        vm.prank(creator, creator);
        vm.expectRevert(KraterLauncher.OnlyWallets.selector);
        c.go{value: 4 ether}(launcher, r, code);
        vm.prank(creator, creator);
        vm.expectRevert(KraterLauncher.OnlyWallets.selector);
        new LaunchesWhileCreated{value: 4 ether}(launcher, r, code);
        vm.etch(creator, hex"ef01000000000000000000000000000000000000000001"); // EIP-7702
        _refused(r, abi.encodeWithSelector(KraterLauncher.OnlyWallets.selector));
    }

    function test_fork_launcher_keepsToTheCallersPriceLimits() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 1);
        uint256 snap = vm.snapshotState();
        _launch(r);
        uint256 got = IERC20Minimal(WNVDA).balanceOf(basket);
        uint256 gotToken = IERC20Minimal(token).balanceOf(basket);
        vm.revertToState(snap);
        r.picks[0].minOut = got + 1;
        _refused(r, abi.encodeWithSelector(KraterLauncher.TooLittle.selector, WNVDA, got, got + 1));
        r.picks[0].minOut = got;
        r.tokenMinOut = gotToken + 1;
        vm.prank(creator, creator);
        vm.expectRevert();
        launcher.launch{value: 4 ether}(r, code);
        r.tokenMinOut = gotToken;
        _launch(r);
    }

    function test_fork_launcher_refusesThinPools() public onFork {
        Hop[] memory path = new Hop[](1);
        path[0] = Hop(EQTSLA, 3000, 60, address(0));
        KraterLauncher.Request memory r = _request(4 ether, 1);
        r.picks[0].index = 2;
        // Buy the pool down until 10 HYPE would move it too far. The launch's own 0.2 HYPE buy would still be fine.
        uint256 sold;
        while (_takes(path, 10 ether)) {
            trader.swap(path, true, false, 2 ether);
            assertLt(++sold, 100);
        }
        _readings(7); // the pool's new price is the usual one now, so only its depth is left to object to
        assertTrue(_takes(path, 0.2 ether));
        _refused(r, abi.encodeWithSelector(KraterLauncher.PoolTooThin.selector, EQTSLA));
        assertGt(sold, 0);
        // A buy far larger than the pool is refused as well, though the pool is deep enough for a normal one.
        r = _request(1000 ether, 1);
        (r.picks[0].index, r.picks[0].bps, r.tokenBps) = (0, 6500, 2000);
        _refused(r, abi.encodeWithSelector(KraterLauncher.PoolTooThin.selector, WNVDA));
    }

    /// @dev Whether a buy goes through and leaves the sqrt price above 97.6% of what it was.
    function _takes(Hop[] memory path, uint256 amount) internal returns (bool fine) {
        uint256 snap = vm.snapshotState();
        bytes32 id = keccak256(abi.encode(PoolKey(address(0), EQTSLA, 3000, 60, address(0))));
        (uint160 before,,,) = IStateView(STATE_VIEW).getSlot0(id);
        try trader.swap(path, true, false, amount) {
            (uint160 p,,,) = IStateView(STATE_VIEW).getSlot0(id);
            fine = uint256(p) * 10_000 > uint256(before) * 9760;
        } catch {}
        vm.revertToState(snap);
    }

    /// @dev Montra's splitters are small proxies, so answering for their shared code answers for all of them.
    function test_fork_launcher_refusesAnotherSplit() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 0);
        address master = launchpad.getModuleSet(launchpad.getConfig(CONFIG).moduleSetId).splitterMaster;
        uint16[] memory parts = new uint16[](2);
        (parts[0], parts[1]) = (7000, 4000);
        vm.mockCall(master, abi.encodeWithSignature("shares()"), abi.encode(parts));
        _refused(r, abi.encodeWithSelector(KraterLauncher.BadSplit.selector));
        (parts[0], parts[1]) = (6000, 3000);
        vm.mockCall(master, abi.encodeWithSignature("shares()"), abi.encode(parts));
        _refused(r, abi.encodeWithSelector(KraterLauncher.BadSplit.selector));
        vm.clearMockedCalls();

        // Someone else in the pot's place, in the holders' place, or added.
        (address t, address p) = _foreseeTokenAndPot(r);
        address[][3] memory to = [new address[](2), new address[](2), new address[](3)];
        (to[0][0], to[0][1]) = (t, creator);
        (to[1][0], to[1][1]) = (creator, p);
        (to[2][0], to[2][1], to[2][2]) = (t, p, creator);
        for (uint256 i; i < 3; ++i) {
            vm.mockCall(master, abi.encodeWithSignature("recipients()"), abi.encode(to[i]));
            _refused(r, abi.encodeWithSelector(KraterLauncher.BadSplit.selector));
        }
    }

    /// @dev Undoing a launch also undoes this contract's own `token` and `pot`, so they are returned.
    function _foreseeTokenAndPot(KraterLauncher.Request memory r) internal returns (address t, address p) {
        uint256 snap = vm.snapshotState();
        _launch(r);
        (t, p) = (token, address(pot));
        vm.revertToState(snap);
    }

    function test_fork_launcher_badLists() public onFork {
        KraterLauncher.Listed[] memory l = _list();
        (l[0], l[1]) = (l[1], l[0]);
        vm.expectRevert(KraterLauncher.BadList.selector);
        new KraterLauncher(IMontraRegistry(REGISTRY), keccak256(code), l);
        l = _list();
        l[1] = l[0];
        vm.expectRevert(KraterLauncher.BadList.selector);
        new KraterLauncher(IMontraRegistry(REGISTRY), keccak256(code), l);
        l = _list();
        l[0].tickSpacing = 59; // no such pool
        vm.expectRevert(KraterLauncher.BadList.selector);
        new KraterLauncher(IMontraRegistry(REGISTRY), keccak256(code), l);
        l = new KraterLauncher.Listed[](1);
        l[0] = KraterLauncher.Listed(whype, 3000, 61);
        IPoolSetup(address(pm)).initialize(PoolKey(address(0), whype, 3000, 61, address(0)), 2 ** 96);
        vm.expectRevert(KraterLauncher.BadList.selector);
        new KraterLauncher(IMontraRegistry(REGISTRY), keccak256(code), l);
    }

    // ---------------------------------------------------------------- prices and size

    function _tslaPath() internal pure returns (Hop[] memory path) {
        path = new Hop[](1);
        path[0] = Hop(EQTSLA, 3000, 60, address(0));
    }

    /// @dev A pick of 70% EQTSLA, as in the review's attack.
    function _mostlyTsla(uint256 seed) internal pure returns (KraterLauncher.Request memory r) {
        r = _request(seed, 1);
        (r.tokenBps, r.picks[0].index, r.picks[0].bps) = (2000, 2, 7000);
    }

    /// @dev Push a listed token up, launch and buy from yourself, then push it back: 41% of the seed came back this way
    ///      before launches were held to the last hour's prices.
    function test_fork_launcher_attack_launchAtAPushedUpPrice() public onFork {
        KraterLauncher.Request memory r = _mostlyTsla(20 ether);
        uint256 snap = vm.snapshotState();
        _launch(r); // control
        vm.revertToState(snap);
        bytes memory refused = abi.encodeWithSelector(KraterLauncher.PoolTooThin.selector, EQTSLA);
        trader.swap(_tslaPath(), true, false, 80 ether);
        _deepAtThisPrice();
        _refused(r, refused);
        _readings(5); // the oldest of the last hour's readings is still honest
        _refused(r, refused);
        // Limit: with no honest reading in the whole hour it gets through. Only independent recorders can prevent that.
        _readings(2);
        _launch(r);
    }

    /// @dev The attacker's own liquidity just above the pushed price, which the depth check alone would accept.
    function _deepAtThisPrice() internal {
        PoolKey memory key = PoolKey(address(0), EQTSLA, 3000, 60, address(0));
        (, int24 tick,,) = IStateView(STATE_VIEW).getSlot0(keccak256(abi.encode(key)));
        TokenLp lp = new TokenLp(address(pm));
        deal(EQTSLA, address(lp), 1e12);
        lp.put(key, EQTSLA, tick / 60 * 60 - 480, tick / 60 * 60 - 60, 1e14);
    }

    /// @dev One honest reading in the hour, at any time, beats everyone else's inflated ones.
    function test_fork_launcher_oneHonestReadingAnHourIsEnough() public onFork {
        KraterLauncher.Request memory r = _mostlyTsla(20 ether);
        vm.warp(block.timestamp + 2 hours);
        for (uint256 honest; honest < 8; ++honest) {
            uint256 snap = vm.snapshotState();
            uint256 got = trader.swap(_tslaPath(), true, false, 80 ether);
            for (uint256 i; i < 7; ++i) {
                vm.prank(creator, creator);
                launcher.record();
                if (i == honest) {
                    trader.swap(_tslaPath(), false, false, got);
                    vm.prank(caller, caller);
                    launcher.record();
                    got = trader.swap(_tslaPath(), true, false, 80 ether);
                    vm.prank(creator, creator);
                    launcher.record();
                }
                if (i != 6) vm.warp(block.timestamp + 10 minutes); // the last one is in the launch's own bucket
            }
            _deepAtThisPrice();
            if (honest == 7) _launch(r); // control: no honest reading at all
            else _refused(r, abi.encodeWithSelector(KraterLauncher.PoolTooThin.selector, EQTSLA));
            vm.revertToState(snap);
        }
    }

    function test_fork_launcher_needsReadings() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 1);
        bytes memory none = abi.encodeWithSelector(KraterLauncher.NoReadings.selector, WNVDA);
        vm.warp(block.timestamp + 20 minutes); // four of the last six buckets have one
        uint256 snap = vm.snapshotState();
        _launch(r);
        vm.revertToState(snap);
        vm.warp(block.timestamp + 10 minutes);
        assertEq(launcher.cheapest(0), 0);
        _refused(r, none);
        vm.prank(caller, caller);
        launcher.record(); // the current bucket does not count yet
        _refused(r, none);
        vm.warp(block.timestamp + 365 days);
        _refused(r, none);
        _launch(_request(4 ether, 0)); // a basket without listed tokens needs none
    }

    function test_fork_launcher_cheapestOfTheLastHour() public onFork {
        vm.warp(block.timestamp + 2 hours);
        uint256[7] memory p = [uint256(9), 5, 7, 8, 4, 6, 3];
        for (uint256 i; i < 7; ++i) {
            assertEq(launcher.cheapest(0), i < 4 ? 0 : 9);
            vm.mockCall(address(pm), abi.encodeWithSignature("extsload(bytes32)"), abi.encode(p[i]));
            _readings(1);
        }
        assertEq(launcher.cheapest(0), 8); // the 9 is too old
        assertEq(launcher.cheapest(5), 8);
        vm.warp(block.timestamp + 10 minutes);
        assertEq(launcher.cheapest(0), 8);
        vm.mockCall(address(pm), abi.encodeWithSignature("extsload(bytes32)"), abi.encode(uint256(10)));
        vm.prank(caller, caller);
        launcher.record();
        assertEq(launcher.cheapest(0), 10); // the current bucket counts as well
        vm.mockCall(address(pm), abi.encodeWithSignature("extsload(bytes32)"), abi.encode(uint256(2)));
        vm.prank(caller, caller);
        launcher.record();
        assertEq(launcher.cheapest(0), 10); // a dearer reading changes nothing
    }

    function test_fork_launcher_onlyWalletsRecord() public onFork {
        vm.expectRevert(KraterLauncher.OnlyWallets.selector);
        launcher.record();
    }

    /// @dev Far above this the new token's price after the launch's own buy says little about what was paid for it.
    function test_fork_launcher_refusesTooLargeSeeds() public onFork {
        KraterLauncher.Request memory r = _request(100 ether, 0);
        r.tokenBps = 5000;
        vm.prank(creator, creator);
        vm.expectPartialRevert(KraterLauncher.SeedTooLarge.selector);
        launcher.launch{value: r.seed}(r, code);
        uint256[3] memory seeds = [uint256(4 ether), 40 ether, 100 ether];
        uint256[3] memory bps = [uint256(5000), 3000, 2000];
        for (uint256 i; i < 3; ++i) {
            uint256 snap = vm.snapshotState();
            r = _request(seeds[i], 0);
            r.tokenBps = bps[i];
            _launch(r);
            console2.log("seed, shares that did not fit", seeds[i], IERC20Minimal(basket).balanceOf(address(pot)));
            assertLt(IERC20Minimal(basket).balanceOf(address(pot)), 0.14 ether);
            vm.revertToState(snap);
        }
    }

    /// @dev A listed token that turns hostile moves another token's pool while the basket is being made, and puts it back.
    function test_fork_launcher_attack_hostileTokenCannotChangeTheOpeningPrice() public onFork {
        address h = address(0x1111); // below the others, so its code runs first
        vm.etch(h, address(new HostileToken()).code);
        PoolKey memory hk = PoolKey(address(0), h, 3000, 60, address(0));
        IPoolSetup(address(pm)).initialize(hk, 2 ** 96);
        TokenLp lp = new TokenLp(address(pm));
        vm.deal(address(lp), 1000 ether);
        HostileToken(h).mint(address(lp), 1e24);
        lp.put(hk, h, -600, 600, 1e22);
        KraterLauncher.Listed[] memory l = new KraterLauncher.Listed[](2);
        l[0] = KraterLauncher.Listed(h, 3000, 60);
        l[1] = KraterLauncher.Listed(EQTSLA, 3000, 60);
        launcher = new KraterLauncher(IMontraRegistry(REGISTRY), keccak256(code), l);
        _readings(6);

        KraterLauncher.Request memory r = _request(50 ether, 2);
        (r.tokenBps, r.picks[0].bps, r.picks[1].bps) = (2000, 500, 6500);
        (, uint160 quiet,) = _foresee(r);
        HostileToken(h).arm(trader, EQTSLA, address(launcher));
        _launch(r);
        assertEq(HostileToken(h).stage(), 3); // it did push, and put back
        (uint160 p,,,) = IStateView(STATE_VIEW).getSlot0(keccak256(abi.encode(_shareKey(basket))));
        assertEq(p, quiet);
    }

    // ---------------------------------------------------------------- someone opened the basket's pool first

    /// @dev The basket's address can be worked out beforehand, and so can its price.
    function _foresee(KraterLauncher.Request memory r) internal returns (address b, uint160 price, int24 tick) {
        uint256 snap = vm.snapshotState();
        _launch(r);
        b = basket;
        (price, tick,,) = IStateView(STATE_VIEW).getSlot0(keccak256(abi.encode(_shareKey(b))));
        vm.revertToState(snap);
        assertEq(b.code.length, 0);
    }

    function test_fork_launcher_poolOpenedFirstAndEmpty() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 1);
        (address b, uint160 price,) = _foresee(r);
        uint160[2] memory bad = [price * 1000, price / 1000];
        for (uint256 i; i < 2; ++i) {
            uint256 snap = vm.snapshotState();
            IPoolSetup(address(pm)).initialize(_shareKey(b), bad[i]);
            _launch(r);
            assertEq(basket, b);
            _nothingLeft();
            (uint160 p,,,) = IStateView(STATE_VIEW).getSlot0(keccak256(abi.encode(_shareKey(b))));
            assertEq(p, price);
            _fillAndIgnite();
            _eruptSome(DEEPEN, 0);
            vm.revertToState(snap);
        }
    }

    /// @dev Opens the pool below the right price and puts `hype` just under that price, which then buys shares at launch.
    function _early(address b, uint160 price, int24 tick, uint256 hype) internal returns (EarlyBird bird) {
        IPoolSetup(address(pm)).initialize(_shareKey(b), price / 2);
        bird = new EarlyBird{value: hype + 1 ether}(address(pm));
        int24 upper = tick / 60 * 60 - 60;
        // HYPE in one 60-tick range at sqrt price p: about liquidity / p * 0.003.
        bird.put(_shareKey(b), upper - 60, upper, int256(hype * price / 2 ** 96 * 1000 / 3));
    }

    function test_fork_launcher_poolOpenedFirstWithALittleHype() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 1);
        (address b, uint160 price, int24 tick) = _foresee(r);
        uint256 creatorBefore = creator.balance;
        _early(b, price, tick, 0.1 ether);
        _launch(r);
        assertEq(basket, b);
        assertEq(creatorBefore - creator.balance, 4 ether); // the early HYPE does not go to the sender
        _nothingLeft();
        (uint160 p,,,) = IStateView(STATE_VIEW).getSlot0(keccak256(abi.encode(_shareKey(b))));
        assertEq(p, price);
        assertGt(IERC20Minimal(b).balanceOf(address(pm)), 0.9 ether);
    }

    /// @dev Otherwise a creator could buy most of the "locked" shares through a position of their own.
    function test_fork_launcher_attack_poolOpenedFirstWithALotOfHype() public onFork {
        KraterLauncher.Request memory r = _request(4 ether, 1);
        (address b, uint160 price, int24 tick) = _foresee(r);
        _early(b, price, tick, 0.5 ether); // a quarter of the shares
        uint256 before = creator.balance;
        _refused(r, abi.encodeWithSelector(KraterLauncher.PoolTaken.selector));
        assertEq(creator.balance, before);
        // Any new basket on Montra moves the next one to another address, so trying again works.
        uint256 snap = vm.snapshotState();
        _anotherBasket();
        _launch(r);
        assertTrue(basket != b);
        vm.revertToState(snap);
        // The launcher can do that itself, so that no one can act in between.
        r.skip = 1;
        _launch(r);
        assertTrue(basket != b);
        _nothingLeft();
        r.salt = "2";
        r.skip = 32;
        _launch(r);
        r.salt = "3";
        r.skip = 33;
        _refused(r, abi.encodeWithSelector(KraterLauncher.BadPicks.selector));
    }

    function _anotherBasket() internal {
        address[] memory a = new address[](1);
        uint256[] memory u = new uint256[](1);
        (a[0], u[0]) = (whype, 0.001 ether);
        vm.startPrank(creator);
        (bool ok,) = whype.call{value: 0.001 ether}(abi.encodeWithSignature("deposit()"));
        (ok,) = whype.call(abi.encodeWithSignature("approve(address,uint256)", address(factory), 0.001 ether));
        ICompositeCreate(address(factory)).create("Other", "O", a, u, 0);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- a frozen stock token

    function test_fork_launcher_frozenStockTokenDoesNotLockTheMoney() public onFork {
        _launch(_request(10 ether, 6));
        _fillAndIgnite();
        uint256 bit = _bit(WQQQ);
        vm.mockCallRevert(WQQQ, bytes(""), bytes("frozen"));
        vm.prank(caller, caller);
        vm.expectRevert(abi.encodeWithSelector(KraterPot.NotStuck.selector, WQQQ));
        pot.erupt(FEED, 0.01 ether, bit);
        vm.warp(block.timestamp + 14 days);
        _recordHour();
        assertGt(_eruptSome(FEED, bit), 0);
        vm.warp(block.timestamp + 16 days);
        pot.redirect();
        _recordHour();
        assertGt(_eruptSome(FEED, bit), 0);
    }
}
