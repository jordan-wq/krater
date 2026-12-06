// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Base} from "./Base.sol";
import {KraterArbExecutor} from "../../src/KraterArbExecutor.sol";

contract ReentrantOwner {
    KraterArbExecutor public exec;
    bytes4 public seen;

    function set(KraterArbExecutor e) external {
        exec = e;
    }

    function pull() external {
        exec.withdraw(1 ether);
    }

    receive() external payable {
        try exec.withdraw(1 ether) {}
        catch (bytes memory r) {
            seen = bytes4(r);
        }
    }
}

contract KraterArbExecutorTest is Base {
    // ------------------------------------------------------------ happy paths

    function test_buyAndRedeem_profit() public {
        _setSharePrice(2e18);
        // 10 HYPE -> 5 shares -> 5 AAA (5) + 10 BBB (5) + 2.5 WHYPE = 12.5
        uint256 profit = _redeem(_redeemParams(10 ether));
        assertEq(profit, 2.5 ether);
        assertEq(exec.hypeValue(), SEED_HYPE + 2.5 ether);
        assertEq(address(exec).balance, SEED_HYPE + 2.5 ether, "whype unwrapped");
        assertEq(exec.spentToday(), 10 ether);
        _assertUntouched();
    }

    function test_mintAndSell_profit() public {
        _setSharePrice(3e18);
        uint256 profit = _mint(_mintParams(4 ether));
        assertEq(profit, 2 ether);
        assertEq(exec.hypeValue(), SEED_HYPE + 2 ether);
        assertEq(exec.spentToday(), 10 ether);
        _assertUntouched();
    }

    function test_mintAndSell_usesHeldWhypeFirst() public {
        whype.deposit{value: 100 ether}();
        whype.transfer(address(exec), 100 ether);
        _setSharePrice(3e18);
        _mint(_mintParams(4 ether));
        assertEq(whype.balanceOf(address(exec)), 98 ether);
        assertEq(exec.hypeValue(), SEED_HYPE + 102 ether);
    }

    function test_mintAndSell_harvestsBeforeSizing() public {
        comp.setPending(0, 0.1e18, 1);
        aaa.mint(address(comp), 100 ether);
        _setSharePrice(3e18);
        // after harvest 1 share costs 2.6: 4 shares cost 10.4, sell for 12
        assertEq(_mint(_mintParams(4 ether)), 1.6 ether);
        _assertUntouched();
    }

    function test_buyAndRedeem_optionalHarvest() public {
        comp.setPending(0, 0.1e18, 1);
        aaa.mint(address(comp), 100 ether);
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        p.harvest = true;
        assertEq(_redeem(p), 3 ether);
    }

    // ------------------------------------------------------------ profit and limits

    function test_revert_profitTooSmall_redeem() public {
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        p.minProfit = 2.5 ether + 1;
        vm.expectRevert(
            abi.encodeWithSelector(
                KraterArbExecutor.ProfitTooSmall.selector, SEED_HYPE, SEED_HYPE + 2.5 ether, p.minProfit
            )
        );
        _redeem(p);
        assertEq(exec.hypeValue(), SEED_HYPE);
    }

    function test_revert_profitTooSmall_mint() public {
        _setSharePrice(3e18);
        KraterArbExecutor.MintSell memory p = _mintParams(4 ether);
        p.minProfit = 2 ether + 1;
        vm.expectPartialRevert(KraterArbExecutor.ProfitTooSmall.selector);
        _mint(p);
        assertEq(exec.hypeValue(), SEED_HYPE);
    }

    function test_revert_losingTrade_withSmallestMinProfit() public {
        _setSharePrice(3e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        vm.expectPartialRevert(KraterArbExecutor.ProfitTooSmall.selector);
        _redeem(p);
        _setSharePrice(2e18);
        KraterArbExecutor.MintSell memory m = _mintParams(4 ether);
        vm.expectPartialRevert(KraterArbExecutor.ProfitTooSmall.selector);
        _mint(m);
        assertEq(exec.hypeValue(), SEED_HYPE);
    }

    function test_revert_minShares() public {
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        p.minShares = 5 ether + 1;
        vm.expectPartialRevert(KraterArbExecutor.HopLimit.selector);
        _redeem(p);
    }

    function test_revert_hopMinOut_eachHop() public {
        _setSharePrice(2e18);
        for (uint256 hop; hop < 2; ++hop) {
            KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
            p.legs[1].path[hop].limit = 5 ether + 1; // both hops output 5e18
            vm.expectPartialRevert(KraterArbExecutor.HopLimit.selector);
            _redeem(p);
        }
    }

    function test_revert_hopMaxIn_eachHop() public {
        _setSharePrice(3e18);
        for (uint256 hop; hop < 2; ++hop) {
            KraterArbExecutor.MintSell memory p = _mintParams(4 ether);
            p.legs[1].path[hop].limit = 4 ether - 1; // both hops take 4e18
            vm.expectPartialRevert(KraterArbExecutor.HopLimit.selector);
            _mint(p);
        }
    }

    function test_revert_minHypeOut() public {
        _setSharePrice(3e18);
        KraterArbExecutor.MintSell memory p = _mintParams(4 ether);
        p.minHypeOut = 12 ether + 1;
        vm.expectPartialRevert(KraterArbExecutor.HopLimit.selector);
        _mint(p);
    }

    function test_revert_assetMaxIn_includingWhypeLeg() public {
        _setSharePrice(3e18);
        for (uint256 i; i < 3; ++i) {
            KraterArbExecutor.MintSell memory p = _mintParams(4 ether);
            p.legs[i].assetLimit = comp.previewMint(4 ether)[i] - 1;
            vm.expectPartialRevert(KraterArbExecutor.AssetLimit.selector);
            _mint(p);
        }
    }

    function test_revert_assetMinOut_onRedeem() public {
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory r = _redeemParams(10 ether);
        r.legs[0].assetLimit = 5 ether + 1;
        vm.expectRevert("minOut");
        _redeem(r);
    }

    function test_revert_partialFill_exactIn() public {
        _setSharePrice(2e18);
        pm.setFill(_key(address(aaa), 3000, 60, address(0), address(0)), 9_999);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        vm.expectRevert(KraterArbExecutor.PartialFill.selector);
        _redeem(p);
    }

    function test_revert_partialFill_exactOut() public {
        _setSharePrice(3e18);
        pm.setFill(_key(address(aaa), 3000, 60, address(0), address(0)), 9_999);
        KraterArbExecutor.MintSell memory p = _mintParams(4 ether);
        vm.expectRevert(KraterArbExecutor.PartialFill.selector);
        _mint(p);
    }

    // ------------------------------------------------------------ access, pause, deadline, caps

    function test_revert_deadline() public {
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        p.deadline = block.timestamp - 1;
        vm.expectRevert(KraterArbExecutor.Expired.selector);
        _redeem(p);
        KraterArbExecutor.MintSell memory m = _mintParams(1 ether);
        m.deadline = block.timestamp - 1;
        vm.expectRevert(KraterArbExecutor.Expired.selector);
        _mint(m);
    }

    function test_revert_unauthorized() public {
        address[2] memory callers = [stranger, guardian];
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        KraterArbExecutor.MintSell memory m = _mintParams(1 ether);
        for (uint256 i; i < 2; ++i) {
            vm.startPrank(callers[i]);
            vm.expectRevert(KraterArbExecutor.NotTrader.selector);
            exec.buyAndRedeem(p);
            vm.expectRevert(KraterArbExecutor.NotTrader.selector);
            exec.mintAndSell(m);
            vm.expectRevert(KraterArbExecutor.NotOwner.selector);
            exec.unpause();
            vm.expectRevert(KraterArbExecutor.NotOwner.selector);
            exec.setGuardian(callers[i]);
            vm.expectRevert(KraterArbExecutor.NotOwner.selector);
            exec.setCaps(type(uint256).max, type(uint256).max);
            vm.expectRevert(KraterArbExecutor.NotOwner.selector);
            exec.withdraw(1);
            vm.expectRevert(KraterArbExecutor.NotOwner.selector);
            exec.rescue(address(aaa), 1);
            vm.stopPrank();
        }
        vm.prank(stranger);
        vm.expectRevert(KraterArbExecutor.NotGuardian.selector);
        exec.pause();
    }

    function test_pause_blocksTradingButNotWithdrawal() public {
        vm.prank(guardian);
        exec.pause();
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        KraterArbExecutor.MintSell memory m = _mintParams(1 ether);
        vm.expectRevert(KraterArbExecutor.IsPaused.selector);
        _redeem(p);
        vm.expectRevert(KraterArbExecutor.IsPaused.selector);
        _mint(m);
        vm.startPrank(owner);
        exec.withdraw(1 ether);
        exec.rescue(address(aaa), INVENTORY);
        exec.unpause();
        vm.stopPrank();
        assertEq(owner.balance, 1 ether);
        assertEq(aaa.balanceOf(owner), INVENTORY);
        _redeem(p);
    }

    function test_revert_perTradeCap_bothRoutes() public {
        vm.prank(owner);
        exec.setCaps(10 ether - 1, 1000 ether);
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.PerTradeCap.selector, 10 ether, 10 ether - 1));
        _redeem(p);
        _setSharePrice(3e18);
        KraterArbExecutor.MintSell memory m = _mintParams(4 ether);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.PerTradeCap.selector, 10 ether, 10 ether - 1));
        _mint(m);
    }

    function test_dailyCap_accumulatesAndResets() public {
        vm.prank(owner);
        exec.setCaps(10 ether, 25 ether);
        _setSharePrice(2e18);
        _redeem(_redeemParams(10 ether));
        _redeem(_redeemParams(10 ether));
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.DailyCap.selector, 30 ether, 25 ether));
        _redeem(p);
        vm.warp((block.timestamp / 1 days + 1) * 1 days);
        _redeem(_redeemParams(10 ether));
        assertEq(exec.spentToday(), 10 ether);
    }

    function test_zeroCapsMeanNoTrading() public {
        vm.prank(owner);
        exec.setCaps(0, 0);
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(1 ether);
        vm.expectPartialRevert(KraterArbExecutor.PerTradeCap.selector);
        _redeem(p);
    }

    // ------------------------------------------------------------ input validation

    function test_revert_fakeComposite() public {
        factory.set(address(comp), false);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        KraterArbExecutor.MintSell memory m = _mintParams(1 ether);
        vm.expectRevert(KraterArbExecutor.NotComposite.selector);
        _redeem(p);
        vm.expectRevert(KraterArbExecutor.NotComposite.selector);
        _mint(m);
    }

    function _expectRedeemRevert(KraterArbExecutor.BuyRedeem memory p, bytes4 selector) internal {
        vm.expectRevert(selector);
        _redeem(p);
    }

    function test_revert_badLegsAndPaths() public {
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        p.legs = new KraterArbExecutor.Leg[](2);
        _expectRedeemRevert(p, KraterArbExecutor.BadLegs.selector);

        p = _redeemParams(10 ether);
        p.skipMask = 8;
        _expectRedeemRevert(p, KraterArbExecutor.BadLegs.selector);

        p = _redeemParams(10 ether);
        p.legs[0].path[0].currency = address(qqq); // does not end at the asset
        _expectRedeemRevert(p, KraterArbExecutor.BadPath.selector);

        p = _redeemParams(10 ether);
        p.legs[0].path = new KraterArbExecutor.Hop[](0);
        _expectRedeemRevert(p, KraterArbExecutor.BadPath.selector);

        p = _redeemParams(10 ether);
        p.legs[2].path = p.legs[0].path; // the WHYPE leg takes no pools
        _expectRedeemRevert(p, KraterArbExecutor.BadPath.selector);

        p = _redeemParams(10 ether);
        p.legs[0].path = new KraterArbExecutor.Hop[](4);
        p.legs[0].path[3].currency = address(aaa);
        _expectRedeemRevert(p, KraterArbExecutor.BadPath.selector);
    }

    function test_revert_unknownHook() public {
        _setSharePrice(2e18);
        registry.set(HOOK, false);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.UnknownHook.selector, HOOK));
        _redeem(p);
    }

    // ------------------------------------------------------------ hostile tokens

    function test_revert_feeOnTransfer_onRedeem() public {
        _setSharePrice(1e18);
        aaa.setFee(100, address(comp), address(0));
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        vm.expectPartialRevert(KraterArbExecutor.BalanceMismatch.selector);
        _redeem(p);
    }

    function test_revert_feeOnTransfer_onSellSettle() public {
        _setSharePrice(1e18);
        aaa.setFee(100, address(exec), address(pm));
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        vm.expectPartialRevert(KraterArbExecutor.BalanceMismatch.selector);
        _redeem(p);
    }

    function test_revert_feeOnTransfer_onBuyTake() public {
        _setSharePrice(4e18);
        aaa.setFee(100, address(pm), address(exec));
        KraterArbExecutor.MintSell memory p = _mintParams(4 ether);
        vm.expectPartialRevert(KraterArbExecutor.BalanceMismatch.selector);
        _mint(p);
    }

    function test_revert_feeOnTransfer_sharesFromPool() public {
        _setSharePrice(1e18);
        comp.setFee(100, address(pm), address(exec));
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        p.minShares = 10 ether;
        vm.expectPartialRevert(KraterArbExecutor.SharesTooFew.selector);
        _redeem(p);
    }

    function test_revert_falseReturn_transfer() public {
        _setSharePrice(2e18);
        aaa.setReturnFalse(true, false);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        vm.expectPartialRevert(KraterArbExecutor.BalanceMismatch.selector);
        _redeem(p);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.TokenCallFailed.selector, address(aaa)));
        exec.rescue(address(aaa), 1);
    }

    function test_revert_falseReturn_approve() public {
        _setSharePrice(3e18);
        aaa.setReturnFalse(false, true);
        KraterArbExecutor.MintSell memory p = _mintParams(4 ether);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.TokenCallFailed.selector, address(aaa)));
        _mint(p);
    }

    function test_revert_rescueNoCode() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.TokenCallFailed.selector, stranger));
        exec.rescue(stranger, 1);
    }

    function test_blocklist_reverts_thenSkipMaskNeverTouchesIt() public {
        _setSharePrice(1e18);
        aaa.setBlocked(address(exec), true);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        vm.expectRevert("blocked");
        _redeem(p);
        assertEq(exec.hypeValue(), SEED_HYPE);

        p.skipMask = 1;
        p.legs[1].assetLimit = 1;
        p.legs[2].assetLimit = 1;
        // 10 shares: BBB 10 + WHYPE 5 = 15 for 10 paid; the AAA slice is forfeited
        assertEq(_redeem(p), 5 ether);
        _assertUntouched();
    }

    function test_skipMask_forfeitCountsAgainstProfit() public {
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        p.skipMask = 1;
        p.legs[1].assetLimit = 1;
        p.legs[2].assetLimit = 1;
        vm.expectPartialRevert(KraterArbExecutor.ProfitTooSmall.selector);
        _redeem(p);
    }

    function test_revert_mintDeliversFewerShares() public {
        _setSharePrice(4e18);
        comp.setMintShortfall(1);
        KraterArbExecutor.MintSell memory p = _mintParams(4 ether);
        vm.expectPartialRevert(KraterArbExecutor.BalanceMismatch.selector);
        _mint(p);
    }

    // ------------------------------------------------------------ reentrancy and callbacks

    function _expectReentryRefused(bytes memory call_, bytes4 expected) internal {
        _setSharePrice(2e18);
        aaa.setReenter(address(exec), call_);
        _redeem(_redeemParams(10 ether));
        assertTrue(aaa.reentered(), "never reentered");
        assertFalse(aaa.reenterOk());
        assertEq(bytes4(aaa.reenterRet()), expected);
        _assertUntouched();
    }

    function test_hostileToken_cannotUseOwnerFunctions() public {
        _expectReentryRefused(abi.encodeCall(exec.rescue, (address(whype), 1)), KraterArbExecutor.NotOwner.selector);
    }

    function test_hostileToken_cannotSpoofCallbackMidRoute() public {
        _expectReentryRefused(abi.encodeCall(exec.unlockCallback, (hex"00")), KraterArbExecutor.BadCallback.selector);
    }

    /// @dev The strongest form: the hostile token IS the owner, so only the guard stands in the way.
    function test_reentrancyGuard_evenForOwner() public {
        exec = _deploy(address(aaa), 100 ether, 1000 ether);
        vm.deal(address(exec), 100 ether);
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);

        aaa.setReenter(address(exec), abi.encodeCall(exec.withdraw, (1 ether)));
        vm.prank(address(aaa));
        exec.buyAndRedeem(p);
        assertFalse(aaa.reenterOk());
        assertEq(bytes4(aaa.reenterRet()), KraterArbExecutor.Reentrancy.selector);

        aaa.setReenter(address(exec), abi.encodeCall(exec.buyAndRedeem, (p)));
        vm.prank(address(aaa));
        exec.buyAndRedeem(p);
        assertEq(bytes4(aaa.reenterRet()), KraterArbExecutor.Reentrancy.selector);
    }

    function test_reentrancy_onNativeWithdraw() public {
        ReentrantOwner o = new ReentrantOwner();
        KraterArbExecutor e2 = _deploy(address(o), 1, 1);
        o.set(e2);
        vm.deal(address(e2), 5 ether);
        o.pull();
        assertEq(o.seen(), KraterArbExecutor.Reentrancy.selector);
        assertEq(address(e2).balance, 4 ether);
    }

    function test_revert_callbackSpoofing() public {
        bytes memory data = abi.encode(uint8(1), abi.encode(address(comp), uint128(1 ether), uint128(0)));
        address[3] memory callers = [stranger, owner, address(pm)];
        // even the PoolManager cannot call in when this contract did not ask
        for (uint256 i; i < 3; ++i) {
            vm.prank(callers[i]);
            vm.expectRevert(KraterArbExecutor.BadCallback.selector);
            exec.unlockCallback(data);
        }
    }

    function test_revert_misbehavingPoolManager() public {
        _setSharePrice(2e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        for (uint8 mode = 1; mode <= 3; ++mode) {
            pm.setCallbackMode(mode); // none, altered payload, twice
            vm.expectRevert(KraterArbExecutor.BadCallback.selector);
            _redeem(p);
        }
    }

    // ------------------------------------------------------------ native handling and construction

    function test_receive_onlyKnownSenders() public {
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(exec).call{value: 1 ether}("");
        assertFalse(ok);
        vm.deal(owner, 1 ether);
        vm.prank(owner);
        (ok,) = address(exec).call{value: 1 ether}("");
        assertTrue(ok);
    }

    function test_revert_constructorZeroAddress() public {
        vm.expectRevert(KraterArbExecutor.ZeroAddress.selector);
        this.deployExternal(address(0));
    }

    function deployExternal(address owner_) external returns (KraterArbExecutor) {
        return _deployRaw(owner_, 0, 0);
    }
}
