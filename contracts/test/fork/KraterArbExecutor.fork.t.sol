// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {KraterArbExecutor} from "../../src/KraterArbExecutor.sol";
import {IComposite, IERC20Minimal, PoolKey} from "../../src/interfaces/IExternal.sol";
import {ForkBase} from "./ForkBase.sol";
import {ForkSeeder} from "./ForkTrader.sol";

interface IFactoryCreate {
    function create(string calldata, string calldata, address[] calldata, uint256[] calldata, uint256)
        external
        returns (address);
}

/// @notice Both routes against the real composites, Montra pools and factory on an Elysium fork.
///         The price gap is manufactured on the fork; these show mechanics, not that any profit exists live.
contract KraterArbExecutorForkTest is ForkBase {
    address constant BEDROCK = 0x78688be7F30A2c57614eA3ac62ad48bCc8C69806; // #1: MONTRA, WHYPE, KNTQ; claim leg
    address constant MEGACAP = 0xC76051eC06D24F434D8CcA2929c90af32fEE3a66; // #3: stock tokens
    address constant BROS = 0x096404fEA55281C33F9bA244B1Cacb8E8Fdc4a91; // #27: launch tokens; claim legs
    address constant TLB = 0x85577b6662f2c84975e9F5F8b7c1Bf8063cdCE18; // #12: 12 assets
    bytes4 constant COMPOSITE_MIN_OUT_ERROR = 0x061b8951; // observed on the deployed composite

    function setUp() public override {
        super.setUp();
        if (!enabled) return;
        _allow(BEDROCK);
        _allow(MEGACAP);
        _allow(BROS);
        _allow(TLB);
    }

    function _redeemParams(address c, uint128 hypeIn, bool preferHook)
        internal
        view
        returns (KraterArbExecutor.BuyRedeem memory p, uint256 hookHops, uint256 maxHops)
    {
        KraterArbExecutor.Leg[] memory legs;
        (legs, hookHops, maxHops) = _legs(c, preferHook, false);
        p = KraterArbExecutor.BuyRedeem({
            composite: c,
            hypeIn: hypeIn,
            minShares: 1,
            skipMask: 0,
            harvest: true,
            legs: legs,
            minProfit: 1,
            deadline: block.timestamp
        });
    }

    function _mintParams(address c, uint128 shares, bool preferHook)
        internal
        view
        returns (KraterArbExecutor.MintSell memory p, uint256 hookHops, uint256 maxHops)
    {
        KraterArbExecutor.Leg[] memory legs;
        (legs, hookHops, maxHops) = _legs(c, preferHook, true);
        p = KraterArbExecutor.MintSell({
            composite: c, shares: shares, minHypeOut: 0, legs: legs, minProfit: 1, deadline: block.timestamp
        });
    }

    function _runRedeem(address c, uint256 dumpShares, uint128 hypeIn, bool preferHook, string memory label) internal {
        _dumpShares(c, dumpShares, preferHook);
        vm.warp(block.timestamp + 30 minutes); // past any anti-snipe window; lets reward streams move
        (KraterArbExecutor.BuyRedeem memory p, uint256 hookHops, uint256 maxHops) = _redeemParams(c, hypeIn, preferHook);
        uint256 before = exec.hypeValue();
        vm.prank(operator);
        uint256 profit = exec.buyAndRedeem(p);
        uint256 g = vm.lastCallGas().gasTotalUsed;
        assertGt(profit, 0);
        assertEq(exec.hypeValue(), before + profit);
        assertEq(exec.spentToday(), hypeIn);
        _assertClean(c);
        console2.log(label);
        console2.log("  buyAndRedeem gas", g);
        console2.log("  profit wei (manufactured gap)", profit);
        console2.log("  montra-hook hops / longest path", hookHops, maxHops);
    }

    function _runMint(address c, uint256 pumpHype, uint128 shares, bool preferHook, string memory label) internal {
        _pumpShares(c, pumpHype);
        vm.warp(block.timestamp + 30 minutes); // past any anti-snipe window; lets reward streams move
        (KraterArbExecutor.MintSell memory p, uint256 hookHops, uint256 maxHops) = _mintParams(c, shares, preferHook);
        uint256 before = exec.hypeValue();
        _expectApprovalResets(c);
        vm.prank(operator);
        uint256 profit = exec.mintAndSell(p);
        uint256 g = vm.lastCallGas().gasTotalUsed;
        assertGt(profit, 0);
        assertEq(exec.hypeValue(), before + profit);
        _assertClean(c);
        console2.log(label);
        console2.log("  mintAndSell gas", g);
        console2.log("  profit wei (manufactured gap)", profit);
        console2.log("  montra-hook hops / longest path", hookHops, maxHops);
    }

    // ---------- route A ----------

    function test_fork_buyAndRedeem_bedrock_montraPools() public onFork {
        _runRedeem(BEDROCK, 60 ether, 1 ether, true, "BEDROCK via Montra pools");
    }

    function test_fork_buyAndRedeem_megacap() public onFork {
        _runRedeem(MEGACAP, 60 ether, 1 ether, false, "MEGACAP");
    }

    function test_fork_buyAndRedeem_bros() public onFork {
        _runRedeem(BROS, 12 ether, 0.2 ether, true, "BROS");
    }

    function test_fork_buyAndRedeem_tlb_12assets() public onFork {
        _runRedeem(TLB, 1.5 ether, 0.03 ether, true, "TLB");
    }

    // ---------- route B ----------

    function test_fork_mintAndSell_bedrock_montraPools() public onFork {
        _runMint(BEDROCK, 30 ether, 6 ether, true, "BEDROCK via Montra pools");
    }

    function test_fork_mintAndSell_megacap() public onFork {
        _runMint(MEGACAP, 30 ether, 6 ether, false, "MEGACAP");
    }

    function test_fork_mintAndSell_bros() public onFork {
        _runMint(BROS, 3 ether, 1 ether, true, "BROS");
    }

    function test_fork_mintAndSell_tlb_12assets() public onFork {
        _runMint(TLB, 0.5 ether, 0.1 ether, true, "TLB");
    }

    /// @dev Why the executor harvests before previewMint: pending rewards change the amounts mint() pulls.
    function test_fork_harvestChangesMintAmounts() public onFork {
        // TLB has unharvested holder rewards at the fork block used here.
        uint256[] memory stale = IComposite(TLB).previewMint(100 ether);
        IComposite(TLB).harvest(IComposite(TLB).claimMask());
        uint256[] memory fresh = IComposite(TLB).previewMint(100 ether);
        bool changed;
        for (uint256 i; i < stale.length; ++i) {
            assertGe(fresh[i], stale[i]);
            if (fresh[i] > stale[i]) changed = true;
        }
        assertTrue(changed, "no pending rewards at this fork block");
    }

    // ---------- failure paths on real contracts ----------

    /// @dev The smallest allowed minProfit, with the share price pushed the wrong way for each route.
    function test_fork_revert_wrongWayGapIsNoTrade_redeem() public onFork {
        _pumpShares(BEDROCK, 30 ether); // shares now dear: buying them to redeem must lose
        vm.warp(block.timestamp + 30 minutes);
        (KraterArbExecutor.BuyRedeem memory p,,) = _redeemParams(BEDROCK, 1 ether, true);
        uint256 before = exec.hypeValue();
        vm.prank(operator);
        vm.expectPartialRevert(KraterArbExecutor.ProfitTooSmall.selector);
        exec.buyAndRedeem(p);
        assertEq(exec.hypeValue(), before);
    }

    function test_fork_revert_wrongWayGapIsNoTrade_mint() public onFork {
        _dumpShares(BEDROCK, 60 ether, true); // shares now cheap: minting to sell them must lose
        vm.warp(block.timestamp + 30 minutes);
        (KraterArbExecutor.MintSell memory p,,) = _mintParams(BEDROCK, 1 ether, true);
        uint256 before = exec.hypeValue();
        vm.prank(operator);
        vm.expectPartialRevert(KraterArbExecutor.ProfitTooSmall.selector);
        exec.mintAndSell(p);
        assertEq(exec.hypeValue(), before);
    }

    function test_fork_revert_hopLimitAndAssetLimit() public onFork {
        _dumpShares(BEDROCK, 60 ether, true);
        (KraterArbExecutor.BuyRedeem memory p,,) = _redeemParams(BEDROCK, 1 ether, true);
        p.legs[0].path[0].limit = type(uint128).max;
        vm.prank(owner);
        vm.expectPartialRevert(KraterArbExecutor.HopLimit.selector);
        exec.buyAndRedeem(p);

        (p,,) = _redeemParams(BEDROCK, 1 ether, true);
        p.legs[0].assetLimit = type(uint128).max; // the composite's own minOut check trips first
        vm.prank(owner);
        vm.expectPartialRevert(COMPOSITE_MIN_OUT_ERROR);
        exec.buyAndRedeem(p);
    }

    function test_fork_revert_notAllowlisted() public onFork {
        (KraterArbExecutor.BuyRedeem memory p,,) = _redeemParams(BEDROCK, 1 ether, true);
        vm.prank(owner);
        exec.setComposite(BEDROCK, false);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.NotAllowed.selector, BEDROCK));
        exec.buyAndRedeem(p);
    }

    /// @dev A real composite with one asset's balanceOf reverting: previewRedeem and a full redeem fail, and the
    ///      skipMask route (which must not call previewRedeem) still gets the other assets out.
    function test_fork_skipMask_frozenAsset() public onFork {
        address[] memory assets = IComposite(TLB).assets();
        uint256 frozen = assets[0] == whype ? 1 : 0;
        _dumpShares(TLB, 1.5 ether, true); // a gap wide enough to pay for the forfeited slice
        vm.warp(block.timestamp + 30 minutes);
        (KraterArbExecutor.BuyRedeem memory p,,) = _redeemParams(TLB, 0.03 ether, true);
        p.harvest = false;
        vm.mockCallRevert(assets[frozen], abi.encodeWithSelector(IERC20Minimal.balanceOf.selector), "frozen");

        vm.expectRevert();
        this.preview(TLB);

        p.skipMask = 1 << frozen;
        for (uint256 i; i < assets.length; ++i) {
            if (i != frozen) p.legs[i].assetLimit = 1;
        }
        vm.prank(operator);
        assertGt(exec.buyAndRedeem(p), 0);
    }

    function preview(address c) external view returns (uint256[] memory) {
        return IComposite(c).previewRedeem(1 ether);
    }

    // ---------- 16 assets (Montra's maximum), created on the fork ----------

    function _has(address[] memory list, uint256 n, address a) internal pure returns (bool) {
        for (uint256 i; i < n; ++i) {
            if (list[i] == a) return true;
        }
        return false;
    }

    /// @dev TLB's 12 assets plus 4 routable ones from other composites, with their units and TLB's claim legs.
    function _create16() internal returns (address c) {
        address[4] memory sources = [TLB, BEDROCK, MEGACAP, BROS];
        address[] memory assets = new address[](16);
        uint256[] memory units = new uint256[](16);
        uint256 n;
        for (uint256 s; s < 4; ++s) {
            address[] memory a = IComposite(sources[s]).assets();
            uint256[] memory u = IComposite(sources[s]).previewMint(0.1 ether);
            for (uint256 i; i < a.length && n < 16; ++i) {
                if (_has(assets, n, a[i])) continue;
                if (a[i] != whype) {
                    (bool ok,) = _path(a[i], true, 3);
                    if (!ok) continue;
                }
                assets[n] = a[i];
                units[n] = u[i];
                ++n;
            }
        }
        assertEq(n, 16, "not enough routable assets");
        for (uint256 i = 1; i < 16; ++i) {
            for (uint256 j = i; j > 0 && assets[j - 1] > assets[j]; --j) {
                (assets[j - 1], assets[j]) = (assets[j], assets[j - 1]);
                (units[j - 1], units[j]) = (units[j], units[j - 1]);
            }
        }
        address[] memory tlb = IComposite(TLB).assets();
        uint256 tlbMask = IComposite(TLB).claimMask();
        uint256 mask;
        for (uint256 i; i < tlb.length; ++i) {
            if ((tlbMask >> i) & 1 == 0) continue;
            for (uint256 j; j < 16; ++j) {
                if (assets[j] == tlb[i]) mask |= 1 << j;
            }
        }
        // create() pulls one whole share's worth of assets from its caller (1e15 share-wei of it stays locked)
        for (uint256 i; i < 16; ++i) {
            uint256 seed = units[i];
            if (assets[i] == whype) {
                trader.call(whype, abi.encodeWithSignature("deposit()"), seed);
            } else {
                (, KraterArbExecutor.Hop[] memory path) = _path(assets[i], true, 3);
                trader.swap(path, true, true, seed);
            }
            trader.call(assets[i], abi.encodeWithSignature("approve(address,uint256)", address(factory), seed), 0);
        }
        bytes memory ret = trader.call(
            address(factory), abi.encodeCall(IFactoryCreate.create, ("Fork16", "F16", assets, units, mask)), 0
        );
        c = abi.decode(ret, (address));
    }

    /// @dev Mints `shares` for the trader and opens the share pool at 60% of what they cost, so redeeming pays.
    function _seedSharePool(address c, uint256 shares) internal returns (uint256 hypeSide) {
        uint256 had = address(trader).balance;
        address[] memory assets = IComposite(c).assets();
        uint256[] memory amounts = IComposite(c).previewMint(shares);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == whype) {
                trader.call(whype, abi.encodeWithSignature("deposit()"), amounts[i]);
            } else {
                (, KraterArbExecutor.Hop[] memory path) = _path(assets[i], true, 3);
                trader.swap(path, true, true, amounts[i]);
            }
            trader.call(assets[i], abi.encodeWithSignature("approve(address,uint256)", c, amounts[i]), 0);
        }
        trader.call(c, abi.encodeCall(IComposite.mint, (shares, address(trader), amounts)), 0);
        uint256 cost = had - address(trader).balance;

        ForkSeeder seeder = new ForkSeeder(pm);
        trader.call(c, abi.encodeWithSignature("transfer(address,uint256)", address(seeder), shares), 0);
        vm.deal(address(seeder), cost * 2);
        hypeSide = cost * 3 / 10; // half the shares at 60% of cost
        uint256 sharesPerHype = (shares / 2) * 1e18 / hypeSide;
        uint256 sqrtPrice = _sqrt(sharesPerHype) * (1 << 96) / 1e9;
        uint256 liquidity = (shares / 2) * (1 << 96) / sqrtPrice;
        seeder.seed(PoolKey(address(0), c, 3000, 60, address(0)), uint160(sqrtPrice), int256(liquidity));
    }

    function _sqrt(uint256 x) internal pure returns (uint256 y) {
        y = x;
        for (uint256 z = x / 2 + 1; z < y; z = (x / z + z) / 2) {
            y = z;
        }
    }

    function test_fork_sixteenAssets_bothRoutes() public onFork {
        address c = _create16();
        _allow(c);
        uint256 hypeSide = _seedSharePool(c, 1 ether);
        vm.warp(block.timestamp + 30 minutes);
        assertEq(IComposite(c).assets().length, 16);

        (KraterArbExecutor.BuyRedeem memory p, uint256 hookHops, uint256 maxHops) =
            _redeemParams(c, uint128(hypeSide / 20), true);
        vm.prank(operator);
        uint256 profit = exec.buyAndRedeem(p);
        uint256 g = vm.lastCallGas().gasTotalUsed;
        assertGt(profit, 0);
        _assertClean(c);
        console2.log("16 assets  buyAndRedeem gas", g);
        console2.log("  montra-hook hops / longest path", hookHops, maxHops);

        _pumpShares(c, hypeSide);
        (KraterArbExecutor.MintSell memory m,,) = _mintParams(c, 0.02 ether, true);
        _expectApprovalResets(c);
        vm.prank(operator);
        profit = exec.mintAndSell(m);
        g = vm.lastCallGas().gasTotalUsed;
        assertGt(profit, 0);
        _assertClean(c);
        console2.log("16 assets  mintAndSell gas", g);
    }

    function test_fork_revert_notAComposite() public onFork {
        (KraterArbExecutor.BuyRedeem memory p,,) = _redeemParams(BEDROCK, 1 ether, true);
        p.composite = address(trader);
        _allow(address(trader)); // allowlisted by mistake: the factory check still refuses it
        vm.prank(owner);
        vm.expectRevert(KraterArbExecutor.NotComposite.selector);
        exec.buyAndRedeem(p);
    }

    function test_fork_revert_unknownHook() public onFork {
        _dumpShares(BEDROCK, 60 ether, true);
        (KraterArbExecutor.BuyRedeem memory p,,) = _redeemParams(BEDROCK, 1 ether, true);
        p.legs[0].path[0].hooks = address(0xBEEF);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.UnknownHook.selector, address(0xBEEF)));
        exec.buyAndRedeem(p);
    }

    /// @dev MONTRA's hookless 1% pool is thin at the fork block: it cannot fill a 6-share mint. No partial fills.
    function test_fork_revert_thinPoolPartialFill() public onFork {
        _pumpShares(BEDROCK, 30 ether);
        (KraterArbExecutor.MintSell memory p,,) = _mintParams(BEDROCK, 600 ether, false);
        uint256 before = exec.hypeValue();
        vm.prank(owner);
        vm.expectRevert(KraterArbExecutor.PartialFill.selector);
        exec.mintAndSell(p);
        assertEq(exec.hypeValue(), before);
    }

    function test_fork_revert_perTradeCap() public onFork {
        _dumpShares(BEDROCK, 60 ether, true);
        (KraterArbExecutor.BuyRedeem memory p,,) = _redeemParams(BEDROCK, 1 ether, true);
        vm.startPrank(owner);
        exec.setCaps(1 ether - 1, 1000 ether);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.PerTradeCap.selector, 1 ether, 1 ether - 1));
        exec.buyAndRedeem(p);
        vm.stopPrank();
    }
}
