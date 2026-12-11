// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {IComposite, IERC20Minimal, IPoolManager, IWrappedNative, PoolKey} from "../../src/interfaces/IExternal.sol";
import {ForkBase, IRegistryGet, IStateView} from "./ForkBase.sol";
import {Hop, IERC20Like, IPoolSetup, LiquidityParams} from "./ForkTrader.sol";
import {
    ICompositeCreate,
    IMontraHook,
    IMontraLaunchFactory,
    IMontraSplitter,
    IMontraToken,
    LaunchConfig,
    LaunchParams
} from "./MontraLaunch.sol";

/// @dev The smallest thing that can play the pot: it can claim, collect and add liquidity. It cannot name a new fee
///      recipient, rotate a splitter slot or remove liquidity, because it has no code that does.
contract PotProbe {
    IPoolManager immutable pm;

    constructor(IPoolManager pm_) {
        pm = pm_;
    }

    receive() external payable {}

    function claim(IMontraHook hook, bytes32 id) external returns (uint256) {
        return hook.claim(id, address(this));
    }

    function collect(IMontraSplitter s) external returns (uint256) {
        s.distribute();
        return s.collect(address(this), s.owed(address(this)));
    }

    function addLiquidity(PoolKey calldata key, uint160 initPrice, int256 liquidity) external {
        if (initPrice != 0) IPoolSetup(address(pm)).initialize(key, initPrice);
        pm.unlock(abi.encode(key, liquidity));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(pm));
        (PoolKey memory key, int256 liquidity) = abi.decode(data, (PoolKey, int256));
        require(liquidity > 0, "add only");
        (int256 d,) =
            IPoolSetup(address(pm)).modifyLiquidity(key, LiquidityParams(-887220, 887220, liquidity, bytes32(0)), "");
        pm.sync(address(0));
        pm.settle{value: uint256(-int256(int128(d >> 128)))}();
        pm.sync(key.currency1);
        IERC20Like(key.currency1).transfer(address(pm), uint256(-int256(int128(d))));
        pm.settle();
        return "";
    }
}

/// @dev Attacker that asks the PoolManager to take liquidity out of the same range and salt and keep the proceeds.
contract LiquidityThief {
    IPoolManager immutable pm;

    constructor(IPoolManager pm_) {
        pm = pm_;
    }

    receive() external payable {}

    function steal(PoolKey calldata key, int256 liquidity) external {
        pm.unlock(abi.encode(key, liquidity));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, int256 liquidity) = abi.decode(data, (PoolKey, int256));
        (int256 d,) =
            IPoolSetup(address(pm)).modifyLiquidity(key, LiquidityParams(-887220, 887220, -liquidity, bytes32(0)), "");
        pm.take(address(0), address(this), uint256(int256(int128(d >> 128))));
        pm.take(key.currency1, address(this), uint256(int256(int128(d))));
        return "";
    }
}

/// @dev Launch, first buy and basket creation in a single call.
contract OneTxLauncher {
    IMontraLaunchFactory immutable launches;
    ICompositeCreate immutable composites;
    address immutable whype;

    constructor(IMontraLaunchFactory l, ICompositeCreate c, address w) {
        (launches, composites, whype) = (l, c, w);
    }

    receive() external payable {}

    function go(LaunchParams calldata p, uint256 tokenUnits, uint256 whypeUnits)
        external
        returns (address token, address basket)
    {
        (token,) = launches.launch{value: launches.launchFee() + p.firstBuyAmount}(p);
        IWrappedNative(whype).deposit{value: whypeUnits}();
        bool first = token < whype;
        address[] memory assets = new address[](2);
        uint256[] memory units = new uint256[](2);
        (assets[0], assets[1]) = first ? (token, whype) : (whype, token);
        (units[0], units[1]) = first ? (tokenUnits, whypeUnits) : (whypeUnits, tokenUnits);
        IApprove(token).approve(address(composites), tokenUnits);
        IApprove(whype).approve(address(composites), whypeUnits);
        basket = composites.create("One", "ONEX", assets, units, first ? 1 : 2);
    }
}

interface IApprove {
    function approve(address, uint256) external returns (bool);
}

/// @notice Step 1 of Krater Eruption (docs/REFERENCE.md): each test fails if its assumption about Montra or Uniswap v4 is
///         false at the fork block. Behaviour of the live contracts, not of Krater code.
contract KraterFeasibilityForkTest is ForkBase {
    uint256 constant CONFIG = 1; // HYPE-paired, checked in _launch
    bytes32 constant IMPL_SLOT = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;

    IMontraLaunchFactory launches;
    IMontraHook hook;
    PotProbe pot;
    address creator = makeAddr("creator");
    address stranger = makeAddr("stranger");

    function setUp() public override {
        super.setUp();
        if (!enabled) return;
        launches = IMontraLaunchFactory(IRegistryGet(REGISTRY).get("factory"));
        hook = IMontraHook(launches.getModuleSet(launches.getConfig(CONFIG).moduleSetId).hook);
        pot = new PotProbe(pm);
        vm.deal(creator, 1000 ether);
    }

    // ---------- helpers ----------

    function _launch(address[] memory to, uint16[] memory bps) internal returns (address token, bytes32 id) {
        LaunchConfig memory cfg = launches.getConfig(CONFIG);
        assertTrue(cfg.enabled && cfg.quote == address(0), "config is not an enabled HYPE config");
        LaunchParams memory p;
        p.name = "Krater Feasibility";
        p.symbol = "KFEAS";
        p.configId = CONFIG;
        p.supply = cfg.baseSupply;
        p.salt = keccak256("krater-feasibility");
        p.feeRecipients = to;
        p.feeShares = bps;
        p.firstBuyAmount = 1 ether;
        uint256 value = launches.launchFee() + p.firstBuyAmount;
        vm.prank(creator);
        (token, id) = launches.launch{value: value}(p);
        assertGt(IERC20Minimal(token).balanceOf(creator), 0, "first buy gave the creator nothing");
    }

    function _launchToPot() internal returns (address token, bytes32 id) {
        address[] memory to = new address[](1);
        uint16[] memory bps = new uint16[](1);
        to[0] = address(pot);
        bps[0] = 10000;
        return _launch(to, bps);
    }

    function _launchSplit() internal returns (address token, bytes32 id, IMontraSplitter splitter) {
        address[] memory to = new address[](2);
        uint16[] memory bps = new uint16[](2);
        (to[0], to[1]) = (launches.HOLDERS(), address(pot));
        (bps[0], bps[1]) = (3000, 7000);
        (token, id) = _launch(to, bps);
        splitter = IMontraSplitter(hook.recipientOf(id));
    }

    function _launchPath(address token) internal view returns (Hop[] memory path) {
        (bool ok, PoolKey memory k) = _launchKey(token);
        assertTrue(ok, "launch pool not found");
        path = new Hop[](1);
        path[0] = Hop(token, k.fee, k.tickSpacing, k.hooks);
    }

    function _buy(address token, uint256 hypeIn) internal returns (uint256) {
        return trader.swap(_launchPath(token), true, false, hypeIn);
    }

    /// @dev Basket of the new token and WHYPE, created by the trader. One share = 1000 tokens + 0.01 WHYPE.
    function _createBasket(address token, uint256 tokenUnits, uint256 claimBits) internal returns (address c) {
        address[] memory assets = new address[](2);
        uint256[] memory units = new uint256[](2);
        bool first = token < whype;
        (assets[0], assets[1]) = first ? (token, whype) : (whype, token);
        (units[0], units[1]) = first ? (tokenUnits, uint256(0.01 ether)) : (uint256(0.01 ether), tokenUnits);
        trader.call(whype, abi.encodeCall(IWrappedNative.deposit, ()), 0.01 ether);
        for (uint256 i; i < 2; ++i) {
            trader.call(assets[i], abi.encodeWithSignature("approve(address,uint256)", address(factory), units[i]), 0);
        }
        uint256 mask = claimBits == 0 ? 0 : (first ? 1 : 2);
        c = abi.decode(
            trader.call(
                address(factory), abi.encodeCall(ICompositeCreate.create, ("Feasible", "FEAS", assets, units, mask)), 0
            ),
            (address)
        );
    }

    function _mintShares(address c, uint256 shares, address to) internal {
        address[] memory assets = IComposite(c).assets();
        uint256[] memory amounts = IComposite(c).previewMint(shares);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == whype) trader.call(whype, abi.encodeCall(IWrappedNative.deposit, ()), amounts[i]);
            trader.call(assets[i], abi.encodeWithSignature("approve(address,uint256)", c, amounts[i]), 0);
        }
        trader.call(c, abi.encodeCall(IComposite.mint, (shares, to, amounts)), 0);
    }

    // ---------- 1. a contract as fee recipient ----------

    function test_fork_1_contractClaimsCreatorFeesInNativeHype() public onFork {
        (address token, bytes32 id) = _launchToPot();
        assertEq(hook.recipientOf(id), address(pot), "pot is not the recipient");
        assertEq(hook.quoteOf(id), address(0), "fees are not in native HYPE");
        _buy(token, 10 ether);

        uint256 nativeBefore = address(pot).balance;
        uint256 got = pot.claim(hook, id);
        assertGt(got, 0, "nothing to claim");
        assertEq(address(pot).balance - nativeBefore, got, "fees did not arrive as native HYPE");
        assertEq(IERC20Minimal(whype).balanceOf(address(pot)), 0, "fees arrived as WHYPE");
        // 11 HYPE bought at 2% total less 0.4% protocol and the LP share: creator side is at most 1.6%.
        assertLe(got, 11 ether * 16 / 1000);
        assertGe(got, 11 ether * 10 / 1000);
        console2.log("creator fees on 11 HYPE of buys (wei)", got);
    }

    // ---------- 2. split between holders and the pot ----------

    function test_fork_2_feesSplitBetweenHoldersAndPot() public onFork {
        (address token,, IMontraSplitter s) = _launchSplit();
        assertGt(address(s).code.length, 0, "no splitter");
        assertEq(s.recipients()[0], token, "the holders slot is stored as the token itself");
        assertEq(s.recipients()[1], address(pot));
        assertEq(s.quote(), address(0));
        _buy(token, 10 ether);

        uint256 before = address(pot).balance;
        uint256 got = pot.collect(s);
        assertEq(address(pot).balance - before, got, "pot share did not arrive as native HYPE");
        assertGt(got, 0);
        // splitter.distribute() only books the holders' share; the token's own distribute() (open) starts the stream.
        assertEq(IMontraToken(token).earned(creator), 0);
        vm.prank(stranger);
        uint256 toHolders = IMontraToken(token).distribute();
        vm.warp(block.timestamp + 1 hours);
        uint256 earned = IMontraToken(token).earned(creator);
        assertGt(earned, 0, "holders earned nothing");
        assertApproxEqRel(toHolders * 7, got * 3, 0.001e18, "split is not 30/70");
        vm.prank(creator);
        assertGt(IMontraToken(token).claimRewards(), 0);
        console2.log("pot / holders (wei)", got, toHolders);
    }

    // ---------- 3. donations raise what a share holds ----------

    function test_fork_3_tokensSentToBasketRaiseEveryShare() public onFork {
        (address token,) = _launchToPot();
        _buy(token, 5 ether);
        address c = _createBasket(token, 1000 ether, 0);
        uint256[] memory before = IComposite(c).previewRedeem(1 ether);

        trader.call(token, abi.encodeWithSignature("transfer(address,uint256)", c, 100 ether), 0);
        trader.call(whype, abi.encodeCall(IWrappedNative.deposit, ()), 0.002 ether);
        trader.call(whype, abi.encodeWithSignature("transfer(address,uint256)", c, 0.002 ether), 0);

        uint256[] memory afterSend = IComposite(c).previewRedeem(1 ether);
        address[] memory assets = IComposite(c).assets();
        for (uint256 i; i < 2; ++i) {
            uint256 sent = assets[i] == token ? 100 ether : 0.002 ether;
            assertApproxEqRel(afterSend[i] - before[i], sent, 0.001e18, "one share, so it gains all of it");
        }
        // Not only the preview: a real redemption pays the higher amount.
        uint256 held = IERC20Minimal(token).balanceOf(address(trader));
        uint256 shares = IERC20Minimal(c).balanceOf(address(trader));
        uint256[] memory expected = IComposite(c).previewRedeem(shares);
        trader.call(c, abi.encodeCall(IComposite.redeem, (shares, address(trader), 0, new uint256[](2))), 0);
        uint256 paid = IERC20Minimal(token).balanceOf(address(trader)) - held;
        assertEq(paid, expected[assets[0] == token ? 0 : 1]);
        assertGt(paid, 1090 ether);
    }

    // ---------- 4. a basket of a brand-new token ----------

    function test_fork_4_basketWithBrandNewToken() public onFork {
        (address token,, IMontraSplitter s) = _launchSplit();
        _buy(token, 5 ether);
        // Same block as the launch, with the new token's holder rewards marked as a claim leg.
        address c = _createBasket(token, 1000 ether, 1);
        assertTrue(factory.isComposite(c));
        assertEq(IERC20Minimal(token).balanceOf(c), 1000 ether);
        assertGt(IComposite(c).claimMask(), 0);
        _mintShares(c, 2 ether, stranger);
        assertEq(IERC20Minimal(c).balanceOf(stranger), 2 ether);

        // Its holder rewards reach the basket as WHYPE.
        _buy(token, 20 ether);
        s.distribute();
        IMontraToken(token).distribute();
        vm.warp(block.timestamp + 1 hours);
        uint256 w = IERC20Minimal(whype).balanceOf(c);
        IComposite(c).harvest(IComposite(c).claimMask());
        assertGt(IERC20Minimal(whype).balanceOf(c), w, "basket harvested nothing");
    }

    /// @dev A launcher contract would do all of this in one transaction: launch, buy, create.
    function test_fork_4_launchAndBasketInOneTransaction() public onFork {
        OneTxLauncher l = new OneTxLauncher(launches, ICompositeCreate(address(factory)), whype);
        vm.deal(address(l), 10 ether);
        LaunchParams memory p;
        (p.name, p.symbol, p.configId, p.supply) = ("One", "ONE", CONFIG, launches.getConfig(CONFIG).baseSupply);
        p.salt = keccak256("one-tx");
        p.feeRecipients = new address[](2);
        p.feeShares = new uint16[](2);
        (p.feeRecipients[0], p.feeRecipients[1]) = (launches.HOLDERS(), address(pot));
        (p.feeShares[0], p.feeShares[1]) = (3000, 7000);
        p.firstBuyAmount = 1 ether;
        (address token, address c) = l.go(p, 1000 ether, 0.01 ether);
        assertTrue(factory.isComposite(c));
        assertEq(IERC20Minimal(token).balanceOf(c), 1000 ether);
        assertGt(IERC20Minimal(c).balanceOf(address(l)), 0);
    }

    // ---------- 5. liquidity only the pot's own code could touch ----------

    function test_fork_5_potAddsLiquidityNobodyElseCanRemove() public onFork {
        (address token,) = _launchToPot();
        _buy(token, 20 ether);
        address c = _createBasket(token, 1000 ether, 0);
        _mintShares(c, 20 ether, address(pot));
        vm.deal(address(pot), 5 ether);

        PoolKey memory key = PoolKey(address(0), c, 3000, 60, address(0));
        bytes32 id = keccak256(abi.encode(key));
        (uint160 price,,,) = IStateView(STATE_VIEW).getSlot0(id);
        assertEq(price, 0, "pool should not exist yet");
        pot.addLiquidity(key, uint160(10 * (1 << 96)), 1 ether); // 100 shares per HYPE
        assertEq(IStateView(STATE_VIEW).getLiquidity(id), 1 ether);
        pot.addLiquidity(key, 0, 0.5 ether); // a second slice, pool already open
        assertEq(IStateView(STATE_VIEW).getLiquidity(id), 1.5 ether);

        LiquidityThief thief = new LiquidityThief(pm);
        vm.expectRevert(abi.encodeWithSignature("SafeCastOverflow()")); // it owns no liquidity: 0 - 1 ether
        thief.steal(key, 1 ether);
        vm.expectRevert(bytes("add only"));
        pot.addLiquidity(key, 0, -1 ether);
        assertEq(IStateView(STATE_VIEW).getLiquidity(id), 1.5 ether);

        // Control: the same call made as the pot would work, so the pot must never contain it.
        vm.etch(address(pot), address(thief).code);
        uint256 hype = address(pot).balance;
        LiquidityThief(payable(address(pot))).steal(key, 1 ether);
        assertGt(address(pot).balance, hype);

        uint256 shares = trader.swap(_sharePath(c), true, false, 0.01 ether);
        assertGt(shares, 0, "pool does not trade");
    }

    // ---------- who can redirect the fees ----------

    function _expectNoRedirect(bytes32 id, address who) internal {
        vm.startPrank(who);
        vm.expectRevert();
        hook.updateRecipient(id, stranger);
        vm.expectRevert();
        hook.claim(id, stranger);
        vm.expectRevert();
        hook.lowerTotalFee(id, 11000);
        vm.stopPrank();
    }

    function test_fork_6_onlyThePotCanRedirect_directRecipient() public onFork {
        (address token, bytes32 id) = _launchToPot();
        _buy(token, 10 ether);
        _expectNoRedirect(id, creator);
        _expectNoRedirect(id, stranger);
        _expectNoRedirect(id, hook.owner());
        _expectNoRedirect(id, launches.owner());
        _expectNoRedirect(id, address(launches));
        assertEq(hook.recipientOf(id), address(pot));
        // Control: the recipient itself can, so the pot must never have a way to make this call.
        vm.startPrank(address(pot));
        hook.lowerTotalFee(id, 11000);
        hook.updateRecipient(id, stranger);
        vm.stopPrank();
        assertEq(hook.recipientOf(id), stranger);
    }

    function test_fork_6_onlyThePotCanRedirect_splitter() public onFork {
        (address token, bytes32 id, IMontraSplitter s) = _launchSplit();
        _buy(token, 10 ether);
        s.distribute();
        address[5] memory who = [creator, stranger, hook.owner(), launches.owner(), address(launches)];
        for (uint256 i; i < who.length; ++i) {
            _expectNoRedirect(id, who[i]);
            vm.startPrank(who[i]);
            vm.expectRevert();
            s.rotate(stranger);
            vm.expectRevert();
            s.collect(who[i], 1);
            vm.stopPrank();
        }
        assertEq(s.recipients()[1], address(pot));
        assertEq(hook.recipientOf(id), address(s));
        vm.prank(address(pot)); // control
        s.rotate(stranger);
        assertEq(s.recipients()[1], stranger);
    }

    /// @dev The factory is an upgradeable proxy; the parts that hold a launched token's fees are not EIP-1967 proxies.
    function test_fork_6_feePathIsNotAnUpgradeableProxy() public onFork {
        (address token,, IMontraSplitter s) = _launchSplit();
        assertNotEq(vm.load(address(launches), IMPL_SLOT), bytes32(0), "control: factory should be a proxy");
        assertEq(vm.load(address(hook), IMPL_SLOT), bytes32(0), "hook is a proxy");
        assertEq(vm.load(address(s), IMPL_SLOT), bytes32(0), "splitter is a proxy");
        assertEq(vm.load(token, IMPL_SLOT), bytes32(0), "token is a proxy");
    }

    // ---------- HYPE-paired configs ----------

    function test_fork_7_hypeConfigsEnabled() public onFork {
        assertTrue(launches.launchEnabled());
        uint256 n;
        for (uint256 i; i < 40; ++i) {
            LaunchConfig memory c = launches.getConfig(i);
            assertTrue(c.exists && c.enabled && c.quote == address(0), "not an enabled HYPE config");
            ++n;
            console2.log(i, c.totalFeePips, c.earlyBuyFeeStartPips, c.earlyBuyFeeWindow);
        }
        console2.log("launch fee (wei)", launches.launchFee());
        assertEq(n, 40);
    }

    // ---------- facts the pot's guards are built on ----------

    /// @dev Why the pot cannot simply send tokens whenever asked: whoever mints just before and redeems just after
    ///      takes nearly all of it, at no cost if they already hold the assets.
    function test_fork_8_unguardedFeedIsCapturedByLastSecondMint() public onFork {
        (address token,) = _launchToPot();
        _buy(token, 50 ether);
        address c = _createBasket(token, 1000 ether, 0); // one share exists
        uint256 held = IERC20Minimal(token).balanceOf(address(trader));
        _mintShares(c, 99 ether, address(trader));
        // The feed: 10,000 tokens from someone else.
        vm.prank(creator);
        IERC20Like(token).transfer(c, 10_000 ether);
        trader.call(c, abi.encodeCall(IComposite.redeem, (99 ether, address(trader), 0, new uint256[](2))), 0);
        uint256 gained = IERC20Minimal(token).balanceOf(address(trader)) - held;
        assertGt(gained, 9_800 ether, "expected the last-second minter to take about 99%");
    }

    /// @dev Why the pot checks the fee it pays as well as the pool price: the launch buy fee is charged outside the
    ///      pool price and starts at 99% in an anti-snipe window.
    function test_fork_8_antiSnipeFeeDoesNotShowInThePoolPrice() public onFork {
        LaunchConfig memory cfg = launches.getConfig(36); // 2%, 99% falling over 1800 s
        LaunchParams memory p;
        (p.name, p.symbol, p.configId, p.supply) = ("Snipe", "SNP", 36, cfg.baseSupply);
        p.feeRecipients = new address[](1);
        p.feeShares = new uint16[](1);
        (p.feeRecipients[0], p.feeShares[0]) = (address(pot), 10000);
        uint256 fee = launches.launchFee();
        vm.prank(creator);
        (address token, bytes32 id) = launches.launch{value: fee}(p);
        uint256 snap = vm.snapshotState();
        uint256 early = _buy(token, 1 ether);
        (, int24 earlyTick,,) = IStateView(STATE_VIEW).getSlot0(id);
        vm.revertToState(snap);
        vm.warp(block.timestamp + 1801);
        uint256 late = _buy(token, 1 ether);
        (, int24 lateTick,,) = IStateView(STATE_VIEW).getSlot0(id);
        assertGt(late, early * 50, "early buy should get a tiny fraction");
        assertGt(earlyTick, lateTick, "yet the pool price moved less, so a price check alone would pass it");
    }

    // ---------- who the trading fees reach ----------

    /// @dev 100 HYPE of trading on a 2% launch, split 30/70 between holders and the pot.
    function test_fork_9_whereOneHundredHypeOfTradingGoes() public onFork {
        (address token,, IMontraSplitter s) = _launchSplit(); // includes a 1 HYPE first buy
        uint256 volume = 1 ether;
        while (volume < 100 ether) {
            uint256 hypeIn = 100 ether - volume < 10 ether ? 100 ether - volume : 10 ether;
            _buy(token, hypeIn);
            volume += hypeIn;
        }
        uint256 toPot = pot.collect(s);
        uint256 toHolders = IMontraToken(token).distribute();
        assertApproxEqRel(toPot + toHolders, 1.6 ether, 0.001e18);
        assertApproxEqRel(toHolders, 0.48 ether, 0.001e18);
        console2.log("holders / pot (wei)", toHolders, toPot);
    }

    /// @dev Montra streams holder rewards over an hour by time held, so showing up at the last second earns nothing, and
    ///      someone who arrives halfway gets about half of what their tokens would have earned.
    function test_fork_9_holderRewardsFollowTimeHeld() public onFork {
        (address token,, IMontraSplitter s) = _launchSplit();
        _buy(token, 50 ether);
        s.distribute();
        IMontraToken(token).distribute();
        uint256 amount = IERC20Minimal(token).balanceOf(creator);

        // Same size as the creator, arriving now and leaving in the same block.
        address flash = makeAddr("flash");
        trader.call(token, abi.encodeWithSignature("transfer(address,uint256)", flash, amount), 0);
        vm.prank(flash);
        IERC20Like(token).transfer(address(trader), amount);

        vm.warp(block.timestamp + 30 minutes);
        uint256 creatorHalf = IMontraToken(token).earned(creator);
        address late = makeAddr("late");
        trader.call(token, abi.encodeWithSignature("transfer(address,uint256)", late, amount), 0);
        vm.warp(block.timestamp + 30 minutes);

        assertEq(IMontraToken(token).earned(flash), 0, "last-second holder earned something");
        uint256 full = IMontraToken(token).earned(creator);
        assertGt(creatorHalf, 0);
        assertApproxEqRel(IMontraToken(token).earned(late) * 2, full, 0.01e18);
    }
}
