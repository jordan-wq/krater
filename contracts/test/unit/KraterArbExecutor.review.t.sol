// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Base} from "./Base.sol";
import {KraterArbExecutor} from "../../src/KraterArbExecutor.sol";
import {ICompositeFactory, IMontraRegistry, IPoolManager} from "../../src/interfaces/IExternal.sol";
import {MockERC20, MockComposite} from "../mocks/Mocks.sol";

/// @notice Tests for the security review findings: roles, allowlist, skipMask, guards and hostile behaviour.
contract KraterArbExecutorReviewTest is Base {
    function _expectNothingMoved() internal view {
        assertEq(exec.hypeValue(), SEED_HYPE);
        _assertUntouched();
    }

    function _redeemFails(KraterArbExecutor.BuyRedeem memory p, bytes memory err) internal {
        vm.expectRevert(err);
        _redeem(p);
    }

    function _mintFails(KraterArbExecutor.MintSell memory p, bytes memory err) internal {
        vm.expectRevert(err);
        _mint(p);
    }

    function _sel(bytes4 s) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(s);
    }

    function _mismatch(address token, uint256 expected, uint256 got) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(KraterArbExecutor.BalanceMismatch.selector, token, expected, got);
    }

    function _cheap() internal returns (KraterArbExecutor.BuyRedeem memory) {
        _setSharePrice(2e18);
        return _redeemParams(10 ether);
    }

    function _rich() internal returns (KraterArbExecutor.MintSell memory) {
        _setSharePrice(3e18);
        return _mintParams(4 ether);
    }

    // ------------------------------------------------------------ H1: operator

    function test_operator_canRunBothRoutes() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        vm.prank(operator);
        assertEq(exec.buyAndRedeem(p), 2.5 ether);
        KraterArbExecutor.MintSell memory m = _rich();
        vm.prank(operator);
        assertEq(exec.mintAndSell(m), 2 ether);
    }

    function _asOperatorDenied(bytes memory call_, bytes4 err) internal {
        vm.prank(operator);
        (bool ok, bytes memory ret) = address(exec).call(call_);
        assertFalse(ok);
        assertEq(ret, abi.encodeWithSelector(err));
    }

    function test_operator_cannotWithdraw() public {
        _asOperatorDenied(abi.encodeCall(exec.withdraw, (1)), KraterArbExecutor.NotOwner.selector);
    }

    function test_operator_cannotRescue() public {
        _asOperatorDenied(abi.encodeCall(exec.rescue, (address(aaa), 1)), KraterArbExecutor.NotOwner.selector);
    }

    function test_operator_cannotSetCaps() public {
        _asOperatorDenied(abi.encodeCall(exec.setCaps, (1, 1)), KraterArbExecutor.NotOwner.selector);
    }

    function test_operator_cannotPauseOrUnpause() public {
        _asOperatorDenied(abi.encodeCall(exec.pause, ()), KraterArbExecutor.NotGuardian.selector);
        vm.prank(guardian);
        exec.pause();
        _asOperatorDenied(abi.encodeCall(exec.unpause, ()), KraterArbExecutor.NotOwner.selector);
        assertTrue(exec.paused());
    }

    function test_operator_cannotChangeRolesOrAllowlist() public {
        _asOperatorDenied(abi.encodeCall(exec.setOperator, (stranger)), KraterArbExecutor.NotOwner.selector);
        _asOperatorDenied(abi.encodeCall(exec.setGuardian, (stranger)), KraterArbExecutor.NotOwner.selector);
        _asOperatorDenied(abi.encodeCall(exec.revokeOperator, ()), KraterArbExecutor.NotGuardian.selector);
        _asOperatorDenied(abi.encodeCall(exec.setComposite, (stranger, true)), KraterArbExecutor.NotOwner.selector);
        assertEq(exec.operator(), operator);
        assertEq(exec.guardian(), guardian);
        assertFalse(exec.allowedComposite(stranger));
    }

    function test_operator_cannotSendHypeOrSpoofCallback() public {
        vm.deal(operator, 1 ether);
        vm.prank(operator);
        (bool ok,) = address(exec).call{value: 1 ether}("");
        assertFalse(ok);
        _asOperatorDenied(abi.encodeCall(exec.unlockCallback, (hex"00")), KraterArbExecutor.BadCallback.selector);
    }

    function test_guardian_canOnlyPauseAndRevoke() public {
        vm.startPrank(guardian);
        vm.expectRevert(KraterArbExecutor.NotOwner.selector);
        exec.setOperator(guardian);
        vm.expectRevert(KraterArbExecutor.NotOwner.selector);
        exec.setComposite(stranger, true);
        exec.revokeOperator();
        exec.pause();
        vm.stopPrank();
        assertEq(exec.operator(), address(0));
        assertTrue(exec.paused());
    }

    function test_revokedOperator_cannotTrade_ownerStillCan() public {
        for (uint256 i; i < 3; ++i) {
            vm.prank(owner);
            exec.setOperator(operator);
            if (i == 2) {
                vm.prank(owner);
                exec.setOperator(stranger); // replaced
            } else {
                vm.prank(i == 0 ? guardian : owner);
                exec.revokeOperator();
            }
            KraterArbExecutor.BuyRedeem memory p = _cheap();
            vm.prank(operator);
            vm.expectRevert(KraterArbExecutor.NotTrader.selector);
            exec.buyAndRedeem(p);
        }
        _redeem(_cheap());
    }

    function test_stranger_cannotRevoke() public {
        vm.prank(stranger);
        vm.expectRevert(KraterArbExecutor.NotGuardian.selector);
        exec.revokeOperator();
        assertEq(exec.operator(), operator);
    }

    // ------------------------------------------------------------ M1: allowlist

    function test_allowlist_emptyByDefault_andRemovable() public {
        exec = _deployRaw(owner, 100 ether, 1000 ether);
        assertFalse(exec.allowedComposite(address(comp)));
        assertEq(exec.operator(), address(0));
        vm.deal(address(exec), SEED_HYPE);
        bytes memory err = abi.encodeWithSelector(KraterArbExecutor.NotAllowed.selector, address(comp));
        _redeemFails(_cheap(), err);
        _mintFails(_rich(), err);
        vm.startPrank(owner);
        exec.setComposite(address(comp), true);
        exec.setComposite(address(comp), false);
        vm.stopPrank();
        _redeemFails(_cheap(), err);
    }

    /// @dev Both filters apply: allowing an address the factory does not know is not enough.
    function test_allowlist_doesNotReplaceFactoryCheck() public {
        factory.set(address(comp), false);
        _redeemFails(_cheap(), _sel(KraterArbExecutor.NotComposite.selector));
    }

    // ------------------------------------------------------------ L1: skipMask with a frozen asset

    function _skipAaa() internal returns (KraterArbExecutor.BuyRedeem memory p) {
        _setSharePrice(1e18);
        p = _redeemParams(10 ether);
        p.skipMask = 1;
        p.legs[1].assetLimit = 10 ether;
        p.legs[2].assetLimit = 5 ether;
    }

    function test_frozenBalanceOf_blocksFullRedeem_skipMaskGetsOut() public {
        aaa.setFrozen(true);
        _setSharePrice(1e18);
        _redeemFails(_redeemParams(10 ether), abi.encodeWithSignature("Error(string)", "frozen"));
        assertEq(_redeem(_skipAaa()), 5 ether);
        aaa.setFrozen(false);
        _assertUntouched();
    }

    function test_skipMask_needsLimitOnEveryUnskippedLeg() public {
        for (uint256 i = 1; i < 3; ++i) {
            KraterArbExecutor.BuyRedeem memory p = _skipAaa();
            p.legs[i].assetLimit = 0;
            address asset = i == 1 ? address(bbb) : address(whype);
            _redeemFails(p, abi.encodeWithSelector(KraterArbExecutor.MissingAssetLimit.selector, asset));
        }
    }

    function test_skipMask_assetLimitEnforcedByExecutor() public {
        comp.setQuirks(0, 0, 0, true);
        KraterArbExecutor.BuyRedeem memory p = _skipAaa();
        p.legs[1].assetLimit = 20 ether + 1;
        _redeemFails(
            p, abi.encodeWithSelector(KraterArbExecutor.AssetLimit.selector, address(bbb), 20 ether, 20 ether + 1)
        );
    }

    // ------------------------------------------------------------ L2, L3

    function test_revert_surchargeOnSell() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        aaa.setSurcharge(1, address(pm)); // pool receives the amount, we lose one wei of inventory on top
        _redeemFails(p, _mismatch(address(aaa), INVENTORY, INVENTORY - 1));
        _expectNothingMoved();
    }

    function test_revert_surchargeOnShareSale() public {
        KraterArbExecutor.MintSell memory m = _rich();
        comp.setSurcharge(1, address(pm));
        _mintFails(m, _mismatch(address(comp), INVENTORY, INVENTORY - 1));
    }

    function test_revert_zeroMinProfit() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        p.minProfit = 0;
        _redeemFails(p, _sel(KraterArbExecutor.ZeroMinProfit.selector));
        KraterArbExecutor.MintSell memory m = _rich();
        m.minProfit = 0;
        _mintFails(m, _sel(KraterArbExecutor.ZeroMinProfit.selector));
    }

    // ------------------------------------------------------------ constructor

    function deploy(address pm_, address factory_, address registry_) external {
        new KraterArbExecutor(
            owner, guardian, IPoolManager(pm_), ICompositeFactory(factory_), IMontraRegistry(registry_), 1, 1
        );
    }

    function test_constructor_chainId() public {
        vm.chainId(1);
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.WrongChain.selector, 1));
        this.deploy(address(pm), address(factory), address(registry));
        vm.chainId(99801);
        this.deploy(address(pm), address(factory), address(registry));
    }

    function test_constructor_dependenciesNeedCode() public {
        for (uint256 i; i < 3; ++i) {
            address[3] memory d = [address(pm), address(factory), address(registry)];
            d[i] = stranger;
            vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.NoCode.selector, stranger));
            this.deploy(d[0], d[1], d[2]);
        }
        vm.mockCall(address(factory), abi.encodeWithSignature("wrapped()"), abi.encode(stranger));
        vm.expectRevert(abi.encodeWithSelector(KraterArbExecutor.NoCode.selector, stranger));
        this.deploy(address(pm), address(factory), address(registry));
    }

    // ------------------------------------------------------------ T1: one test per guard

    function test_revert_sameTokenHop() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        p.legs[1].path[0].currency = address(bbb);
        _redeemFails(p, _sel(KraterArbExecutor.BadPath.selector));
    }

    function test_revert_positiveInputDelta() public {
        KraterArbExecutor.MintSell memory m = _rich(); // first swap is exact-output
        pm.setLies(1, false, address(0));
        _mintFails(m, _sel(KraterArbExecutor.PartialFill.selector));
    }

    function test_revert_negativeOutputDelta() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap(); // first swap is exact-input
        pm.setLies(2, false, address(0));
        _redeemFails(p, _sel(KraterArbExecutor.PartialFill.selector));
    }

    function test_revert_nativeSettleShort() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        pm.setLies(0, true, address(0));
        _redeemFails(p, _mismatch(address(0), 10 ether, 10 ether - 1));
    }

    function test_revert_previewLength_redeem() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        comp.setQuirks(0, 0, 1, false);
        _redeemFails(p, _sel(KraterArbExecutor.BadLegs.selector));
    }

    function test_revert_previewLength_mint() public {
        KraterArbExecutor.MintSell memory m = _rich();
        comp.setQuirks(0, 0, 1, false);
        _mintFails(m, _sel(KraterArbExecutor.BadLegs.selector));
    }

    function test_revert_assetLimit_whenCompositeIgnoresMinOut() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        comp.setQuirks(0, 0, 0, true);
        p.legs[0].assetLimit = 5 ether + 1;
        _redeemFails(
            p, abi.encodeWithSelector(KraterArbExecutor.AssetLimit.selector, address(aaa), 5 ether, 5 ether + 1)
        );
    }

    function test_revert_redeemLeavesShares() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        comp.setQuirks(0, 1, 0, false);
        _redeemFails(p, _mismatch(address(comp), INVENTORY, INVENTORY + 1));
    }

    function test_revert_mintShareCount_checkedAtMint() public {
        KraterArbExecutor.MintSell memory m = _rich();
        comp.setMintShortfall(1);
        _mintFails(m, _mismatch(address(comp), INVENTORY + 4 ether, INVENTORY + 4 ether - 1));
        comp.setMintShortfall(0);
        comp.setMintBonus(1);
        _mintFails(m, _mismatch(address(comp), INVENTORY + 4 ether, INVENTORY + 4 ether + 1));
    }

    function test_revert_shareBalanceAfterSale() public {
        KraterArbExecutor.MintSell memory m = _rich();
        pm.setLies(0, false, address(comp));
        _mintFails(m, _mismatch(address(comp), INVENTORY, INVENTORY + 1));
    }

    function test_revert_zeroSharesBought() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        p.minShares = 0;
        comp.setFee(10_000, address(pm), address(exec));
        _redeemFails(p, abi.encodeWithSelector(KraterArbExecutor.SharesTooFew.selector, 0, 0));
    }

    function test_approvalReset_whenCompositePullsLess() public {
        comp.setQuirks(1, 0, 0, false);
        _mint(_rich());
        assertEq(aaa.balanceOf(address(exec)), INVENTORY + 1, "composite did pull less");
        assertEq(aaa.allowance(address(exec), address(comp)), 0);
        assertEq(bbb.allowance(address(exec), address(comp)), 0);
        assertEq(whype.allowance(address(exec), address(comp)), 0);
    }

    function test_rescue_holdsTheReentrancyLock() public {
        exec = _deploy(address(aaa), 1, 1);
        vm.deal(address(exec), 1 ether);
        aaa.mint(address(exec), 1);
        aaa.setReenter(address(exec), abi.encodeCall(exec.withdraw, (1 ether)));
        vm.prank(address(aaa));
        exec.rescue(address(aaa), 1);
        assertTrue(aaa.reentered());
        assertFalse(aaa.reenterOk());
        assertEq(bytes4(aaa.reenterRet()), KraterArbExecutor.Reentrancy.selector);
        assertEq(address(exec).balance, 1 ether);
    }

    function test_revert_exactOutput_overfill() public {
        KraterArbExecutor.MintSell memory m = _rich();
        pm.setFill(_key(address(aaa), 3000, 60, address(0), address(0)), 10_001);
        _mintFails(m, _sel(KraterArbExecutor.PartialFill.selector));
    }

    function test_revert_exactInput_overfill() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        pm.setFill(_key(address(aaa), 3000, 60, address(0), address(0)), 10_001);
        _redeemFails(p, _sel(KraterArbExecutor.PartialFill.selector));
    }

    function test_revert_overDeliveryOnBuy() public {
        KraterArbExecutor.MintSell memory m = _rich();
        aaa.setBonus(1, address(pm));
        _mintFails(m, _mismatch(address(aaa), 4 ether, 4 ether + 1));
    }

    function test_revert_int128Bound_exactInput() public {
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(uint128(type(int128).max) + 1);
        _redeemFails(p, _sel(KraterArbExecutor.PartialFill.selector));
    }

    function test_revert_int128Bound_exactOutput() public {
        // leg 0 (1 AAA per share) is bought first, so its amount is over the int128 bound
        KraterArbExecutor.MintSell memory m = _mintParams(uint128(type(int128).max) + 1);
        _mintFails(m, _sel(KraterArbExecutor.PartialFill.selector));
    }

    /// @dev The right payload at the right moment from the wrong address: only the sender check stops it.
    function test_revert_callbackFromWrongSender() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        pm.setCallbackMode(4);
        _redeemFails(p, _sel(KraterArbExecutor.BadCallback.selector));
    }

    function test_approvalsAreExact() public {
        KraterArbExecutor.MintSell memory m = _rich();
        vm.expectCall(address(aaa), abi.encodeCall(aaa.approve, (address(comp), 4 ether)), 1);
        vm.expectCall(address(bbb), abi.encodeCall(bbb.approve, (address(comp), 8 ether)), 1);
        vm.expectCall(address(whype), abi.encodeCall(whype.approve, (address(comp), 2 ether)), 1);
        _mint(m);
    }

    function test_wrapsOnlyTheShortfall() public {
        whype.deposit{value: 0.5 ether}();
        whype.transfer(address(exec), 0.5 ether);
        KraterArbExecutor.MintSell memory m = _rich(); // needs 2 WHYPE
        vm.expectCall(address(whype), 1.5 ether, abi.encodeCall(whype.deposit, ()), 1);
        _mint(m);
        assertEq(whype.balanceOf(address(exec)), 0);
    }

    // ------------------------------------------------------------ hostile behaviour

    /// @dev A token being paid in can call sync() between our sync and settle: v4 does not restrict it.
    function test_hostileSync_midUnlock() public {
        address[2] memory currencies = [address(0), address(qqq)];
        for (uint256 i; i < 2; ++i) {
            KraterArbExecutor.BuyRedeem memory p = _cheap();
            aaa.setReenter(address(pm), abi.encodeCall(pm.sync, (currencies[i])));
            aaa.setReenterTo(address(pm));
            _redeemFails(p, _mismatch(address(aaa), 5 ether, 0));
            _expectNothingMoved();
        }
    }

    /// @dev A hostile take() leaves the token with an unsettled debt, so unlock() reverts the whole route.
    function test_hostileTake_midUnlock() public {
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        aaa.setReenter(address(pm), abi.encodeCall(pm.take, (address(qqq), stranger, 1)));
        aaa.setReenterTo(address(pm));
        _redeemFails(p, abi.encodeWithSignature("Error(string)", "CurrencyNotSettled"));
        assertEq(qqq.balanceOf(stranger), 0);
        _expectNothingMoved();
    }

    function test_revertingHarvest() public {
        comp.setPending(0, 0.1e18, 1);
        comp.setHarvestReverts(true);
        bytes memory err = abi.encodeWithSignature("Error(string)", "harvest leg");
        _mintFails(_rich(), err);
        KraterArbExecutor.BuyRedeem memory p = _cheap();
        p.harvest = true;
        _redeemFails(p, err);
        p.harvest = false;
        assertEq(_redeem(p), 2.5 ether, "redeem still works without harvest");
    }
}

/// @notice Montra's maximum recipe size: 16 assets (15 tokens and WHYPE). Gas is measured on the fork, not here.
contract KraterArbSixteenAssetsTest is Base {
    MockComposite big;
    address[] tokens;

    function setUp() public override {
        super.setUp();
        address[] memory assets = new address[](16);
        uint256[] memory units = new uint256[](16);
        for (uint256 i; i < 15; ++i) {
            MockERC20 t = new MockERC20();
            t.mint(address(pm), 1_000_000 ether);
            _price(address(t), 3000, 60, address(0), address(0), 1e18);
            assets[i] = address(t);
            units[i] = 0.1e18;
        }
        assets[15] = address(whype);
        units[15] = 0.5e18; // fair value 2 HYPE per share
        big = new MockComposite(assets, units);
        tokens = assets;
        factory.set(address(big), true);
        vm.prank(owner);
        exec.setComposite(address(big), true);
        big.mint(stranger, 100 ether);
        big.mint(address(pm), 1000 ether);
        for (uint256 i; i < 15; ++i) {
            MockERC20(assets[i]).mint(address(big), 100 ether);
        }
        whype.deposit{value: 500 ether}();
        whype.transfer(address(big), 500 ether);
    }

    function _bigLegs(bool buying) internal view returns (KraterArbExecutor.Leg[] memory legs) {
        legs = new KraterArbExecutor.Leg[](16);
        for (uint256 i; i < 16; ++i) {
            if (i < 15) {
                legs[i].path = new KraterArbExecutor.Hop[](1);
                legs[i].path[0] = KraterArbExecutor.Hop(tokens[i], 3000, 60, address(0), buying ? type(uint128).max : 0);
            }
            legs[i].assetLimit = buying ? type(uint256).max : 1;
        }
    }

    function test_sixteenAssets_redeem_includingTopSkipBit() public {
        _price(address(big), 3000, 60, address(0), address(0), 1e18);
        KraterArbExecutor.BuyRedeem memory p = _redeemParams(10 ether);
        p.composite = address(big);
        p.legs = _bigLegs(false);
        assertEq(_redeem(p), 10 ether);
        p.skipMask = 1 << 15;
        assertEq(_redeem(p), 5 ether);
        p.skipMask = 1 << 16;
        vm.expectRevert(KraterArbExecutor.BadLegs.selector);
        _redeem(p);
    }

    function test_sixteenAssets_mint() public {
        _price(address(big), 3000, 60, address(0), address(0), 3e18);
        KraterArbExecutor.MintSell memory m = _mintParams(4 ether);
        m.composite = address(big);
        m.legs = _bigLegs(true);
        assertEq(_mint(m), 4 ether);
        for (uint256 i; i < 15; ++i) {
            assertEq(MockERC20(tokens[i]).balanceOf(address(exec)), 0);
            assertEq(MockERC20(tokens[i]).allowance(address(exec), address(big)), 0);
        }
    }
}
