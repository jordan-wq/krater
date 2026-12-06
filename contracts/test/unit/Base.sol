// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {KraterArbExecutor} from "../../src/KraterArbExecutor.sol";
import {ICompositeFactory, IMontraRegistry, IPoolManager, PoolKey} from "../../src/interfaces/IExternal.sol";
import {MockERC20, MockWHYPE, MockComposite, MockFactory, MockRegistry, MockPoolManager} from "../mocks/Mocks.sol";

/// @dev Composite of 1 AAA + 2 BBB + 0.5 WHYPE per share. AAA = 1 HYPE; BBB is reached through a quote token QQQ
///      behind a known hook (BBB = 0.5 QQQ, QQQ = 1 HYPE). Fair share value is therefore 2.5 HYPE.
abstract contract Base is Test {
    uint256 constant FAIR = 2.5e18;
    address constant HOOK = address(0x38EC);

    MockWHYPE whype;
    MockERC20 aaa;
    MockERC20 bbb;
    MockERC20 qqq;
    MockComposite comp;
    MockFactory factory;
    MockRegistry registry;
    MockPoolManager pm;
    KraterArbExecutor exec;

    address owner = makeAddr("team");
    address guardian = makeAddr("guardian");
    address operator = makeAddr("operator");
    address stranger = makeAddr("stranger");

    uint256 constant SEED_HYPE = 1000 ether;
    uint256 constant INVENTORY = 7 ether; // pre-existing token balances that a route must never touch

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        vm.chainId(99901);
        whype = new MockWHYPE();
        aaa = new MockERC20();
        bbb = new MockERC20();
        qqq = new MockERC20();

        address[] memory assets = new address[](3);
        assets[0] = address(aaa);
        assets[1] = address(bbb);
        assets[2] = address(whype);
        uint256[] memory units = new uint256[](3);
        units[0] = 1e18;
        units[1] = 2e18;
        units[2] = 0.5e18;
        comp = new MockComposite(assets, units);

        factory = new MockFactory(address(whype));
        factory.set(address(comp), true);
        registry = new MockRegistry();
        registry.set(HOOK, true);
        pm = new MockPoolManager();
        exec = _deploy(owner, 100 ether, 1000 ether);
        vm.prank(owner);
        exec.setOperator(operator);

        // composite backing and supply
        comp.mint(stranger, 1000 ether);
        aaa.mint(address(comp), 1000 ether);
        bbb.mint(address(comp), 2000 ether);
        vm.deal(address(this), 10_000_000 ether);
        whype.deposit{value: 500 ether}();
        whype.transfer(address(comp), 500 ether);

        // pool reserves
        vm.deal(address(pm), 1_000_000 ether);
        aaa.mint(address(pm), 1_000_000 ether);
        bbb.mint(address(pm), 1_000_000 ether);
        qqq.mint(address(pm), 1_000_000 ether);
        comp.mint(address(pm), 1_000_000 ether);

        _price(address(aaa), 3000, 60, address(0), address(0), 1e18);
        _price(address(qqq), 3000, 60, address(0), address(0), 1e18);
        _price(address(bbb), 0x800000, 200, HOOK, address(qqq), 0.5e18);
        _setSharePrice(FAIR);

        vm.deal(address(exec), SEED_HYPE);
        aaa.mint(address(exec), INVENTORY);
        bbb.mint(address(exec), INVENTORY);
        comp.mint(address(exec), INVENTORY);
    }

    function _deploy(address owner_, uint256 perTrade, uint256 daily) internal returns (KraterArbExecutor e) {
        e = _deployRaw(owner_, perTrade, daily);
        vm.prank(owner_);
        e.setComposite(address(comp), true);
    }

    /// @dev As deployed: empty allowlist, no operator.
    function _deployRaw(address owner_, uint256 perTrade, uint256 daily) internal returns (KraterArbExecutor) {
        return new KraterArbExecutor(
            owner_,
            guardian,
            IPoolManager(address(pm)),
            ICompositeFactory(address(factory)),
            IMontraRegistry(address(registry)),
            perTrade,
            daily
        );
    }

    function _key(address token, uint24 fee, int24 ts, address hooks, address quote)
        internal
        pure
        returns (PoolKey memory)
    {
        (address c0, address c1) = token < quote ? (token, quote) : (quote, token);
        return PoolKey(c0, c1, fee, ts, hooks);
    }

    /// @dev `quotePerToken` is 1e18-scaled.
    function _price(address token, uint24 fee, int24 ts, address hooks, address quote, uint256 quotePerToken) internal {
        PoolKey memory k = _key(token, fee, ts, hooks, quote);
        if (k.currency0 == token) pm.setPrice(k, quotePerToken, 1e18);
        else pm.setPrice(k, 1e18, quotePerToken);
    }

    function _setSharePrice(uint256 hypePerShare) internal {
        _price(address(comp), 3000, 60, address(0), address(0), hypePerShare);
    }

    function _legs(bool buying) internal view returns (KraterArbExecutor.Leg[] memory legs) {
        uint128 hopLimit = buying ? type(uint128).max : 0;
        legs = new KraterArbExecutor.Leg[](3);
        legs[0].path = new KraterArbExecutor.Hop[](1);
        legs[0].path[0] = KraterArbExecutor.Hop(address(aaa), 3000, 60, address(0), hopLimit);
        legs[1].path = new KraterArbExecutor.Hop[](2);
        legs[1].path[0] = KraterArbExecutor.Hop(address(qqq), 3000, 60, address(0), hopLimit);
        legs[1].path[1] = KraterArbExecutor.Hop(address(bbb), 0x800000, 200, HOOK, hopLimit);
        if (buying) {
            for (uint256 i; i < 3; ++i) {
                legs[i].assetLimit = type(uint256).max;
            }
        }
    }

    function _redeemParams(uint128 hypeIn) internal view returns (KraterArbExecutor.BuyRedeem memory) {
        return KraterArbExecutor.BuyRedeem({
            composite: address(comp),
            hypeIn: hypeIn,
            minShares: 1,
            skipMask: 0,
            harvest: false,
            legs: _legs(false),
            minProfit: 1,
            deadline: block.timestamp
        });
    }

    function _mintParams(uint128 shares) internal view returns (KraterArbExecutor.MintSell memory) {
        return KraterArbExecutor.MintSell({
            composite: address(comp),
            shares: shares,
            minHypeOut: 0,
            legs: _legs(true),
            minProfit: 1,
            deadline: block.timestamp
        });
    }

    function _redeem(KraterArbExecutor.BuyRedeem memory p) internal returns (uint256) {
        vm.prank(owner);
        return exec.buyAndRedeem(p);
    }

    function _mint(KraterArbExecutor.MintSell memory p) internal returns (uint256) {
        vm.prank(owner);
        return exec.mintAndSell(p);
    }

    function _assertUntouched() internal view {
        assertEq(aaa.balanceOf(address(exec)), INVENTORY, "aaa inventory");
        assertEq(bbb.balanceOf(address(exec)), INVENTORY, "bbb inventory");
        assertEq(comp.balanceOf(address(exec)), INVENTORY, "share inventory");
        assertEq(qqq.balanceOf(address(exec)), 0, "intermediate");
        assertEq(aaa.allowance(address(exec), address(comp)), 0);
        assertEq(bbb.allowance(address(exec), address(comp)), 0);
        assertEq(whype.allowance(address(exec), address(comp)), 0);
    }
}
