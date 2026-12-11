// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {CompositeValuer} from "../../src/CompositeValuer.sol";
import {IComposite, IERC20Minimal, IWrappedNative} from "../../src/interfaces/IExternal.sol";
import {ITokenPrices} from "../../src/prices/ITokenPrices.sol";
import {ICompositeCreate} from "../../src/interfaces/IMontraLaunch.sol";
import {MockERC20} from "../mocks/Mocks.sol";
import {ForkBase, IRegistryGet} from "./ForkBase.sol";

interface IDecimals {
    function decimals() external view returns (uint8);
}

/// @dev A dollar for every whole token, so the value is simply the number of tokens in one share.
contract OneDollar is ITokenPrices {
    function usdPrice(address) external pure returns (uint256) {
        return 1e18;
    }
}

contract HookCoin is MockERC20 {
    function decimals() external pure returns (uint8) {
        return 18;
    }
}

/// @dev Against Montra's live factory and its real BEDROCK basket (address from deployments/ snapshot, re-checked
///      against the factory on the fork). Prices are stand-ins: there is no on-chain price feed on Elysium.
contract CompositeValuerForkTest is ForkBase {
    address constant BEDROCK = 0x78688be7F30A2c57614eA3ac62ad48bCc8C69806;

    function _valuer(address basket) internal returns (CompositeValuer) {
        address[] memory list = new address[](1);
        list[0] = basket;
        return new CompositeValuer(factory, new OneDollar(), 1 hours, list);
    }

    function testFork_values_a_real_basket_from_what_it_holds() public onFork {
        CompositeValuer v = _valuer(BEDROCK);
        address[] memory assets = IComposite(BEDROCK).assets();
        uint256[] memory amounts = IComposite(BEDROCK).previewRedeem(1e18);
        uint256 expected;
        for (uint256 i; i < assets.length; ++i) {
            expected += amounts[i] * 1e18 / 10 ** IDecimals(assets[i]).decimals();
        }
        assertGt(expected, 0);
        assertEq(v.valuePerShare(BEDROCK), expected);
    }

    function testFork_a_real_gift_raises_the_raw_value_not_the_steady_one() public onFork {
        CompositeValuer v = _valuer(BEDROCK);
        uint256 t = block.timestamp;
        for (uint256 i; i < 3; ++i) {
            vm.warp(t + i * 1 hours);
            v.poke(BEDROCK);
        }
        uint256 before = v.valuePerShare(BEDROCK);
        uint256 gift = IERC20Minimal(BEDROCK).totalSupply() * 10;
        vm.deal(address(this), gift);
        IWrappedNative(whype).deposit{value: gift}();
        (bool sent,) = whype.call(abi.encodeWithSignature("transfer(address,uint256)", BEDROCK, gift));
        assertTrue(sent);
        assertApproxEqAbs(v.valuePerShare(BEDROCK), before + 10e18, 100); // 10 wrapped HYPE more in every share
        assertEq(v.steadyValuePerShare(BEDROCK), before);
    }

    /// @dev A real Montra basket holding a token that calls the valuer in the middle of a redeem.
    function testFork_no_value_in_the_middle_of_a_call_on_the_basket() public onFork {
        HookCoin coin = new HookCoin();
        coin.mint(address(this), 1e18);
        coin.approve(IRegistryGet(REGISTRY).get("compositeFactory"), type(uint256).max);
        address[] memory assets = new address[](1);
        assets[0] = address(coin);
        uint256[] memory units = new uint256[](1);
        units[0] = 1e9;
        address basket = ICompositeCreate(address(factory)).create("Hook", "HOOK", assets, units, 0);
        CompositeValuer v = _valuer(basket);
        coin.setReenter(address(v), abi.encodeCall(v.valuePerShare, (basket)));
        IComposite(basket)
            .redeem(IERC20Minimal(basket).balanceOf(address(this)) / 2, address(this), 0, new uint256[](1));
        assertTrue(coin.reentered(), "the hook did not run");
        assertFalse(coin.reenterOk(), "a value was given mid-call");
    }

    function testFork_refuses_something_montra_did_not_make() public onFork {
        vm.expectRevert(CompositeValuer.NotAComposite.selector);
        this.make(whype);
    }

    function make(address basket) external returns (CompositeValuer) {
        return _valuer(basket);
    }
}
