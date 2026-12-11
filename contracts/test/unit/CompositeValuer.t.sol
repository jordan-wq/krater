// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {CompositeValuer} from "../../src/CompositeValuer.sol";
import {ICompositeFactory} from "../../src/interfaces/IExternal.sol";
import {ITokenPrices} from "../../src/prices/ITokenPrices.sol";

contract Coin {
    uint8 public decimals;

    constructor(uint8 d) {
        decimals = d;
    }

    function setDecimals(uint8 d) external {
        decimals = d;
    }
}

contract Basket {
    address[] internal _assets;
    uint256[] internal _amounts;
    bool public midCall;
    bool public shortList;

    function add(address a, uint256 amount) external {
        _assets.push(a);
        _amounts.push(amount);
    }

    function set(uint256 i, uint256 amount) external {
        _amounts[i] = amount;
    }

    function setMidCall(bool v) external {
        midCall = v;
    }

    function setShortList(bool v) external {
        shortList = v;
    }

    function assets() external view returns (address[] memory) {
        return _assets;
    }

    function previewRedeem(uint256 shares) external view returns (uint256[] memory a) {
        require(!midCall, "reentrancy");
        require(shares == 1e18, "one share");
        a = new uint256[](_amounts.length - (shortList ? 1 : 0));
        for (uint256 i; i < a.length; ++i) {
            a[i] = _amounts[i];
        }
    }
}

contract Factory {
    mapping(address => bool) public isComposite;

    function add(address c) external {
        isComposite[c] = true;
    }
}

contract Prices is ITokenPrices {
    mapping(address => uint256) public usdPrice;

    function set(address t, uint256 p) external {
        usdPrice[t] = p;
    }
}

contract CompositeValuerTest is Test {
    Factory factory = new Factory();
    Prices prices = new Prices();
    Basket basket = new Basket();
    Coin stock = new Coin(8);
    Coin hype = new Coin(18);
    CompositeValuer valuer;

    function setUp() public {
        vm.warp(1_800_000_000);
        basket.add(address(stock), 5e7); // half a token
        basket.add(address(hype), 2e18);
        factory.add(address(basket));
        prices.set(address(stock), 300e18);
        prices.set(address(hype), 50e18);
        valuer = _make(1 hours);
    }

    function _list(address a) internal pure returns (address[] memory l) {
        l = new address[](1);
        l[0] = a;
    }

    function _make(uint256 spacing) internal returns (CompositeValuer) {
        return new CompositeValuer(
            ICompositeFactory(address(factory)), ITokenPrices(address(prices)), spacing, _list(address(basket))
        );
    }

    // 0.5 * $300 + 2 * $50
    uint256 constant VALUE = 250e18;

    function _read() internal {
        valuer.poke(address(basket));
        vm.warp(block.timestamp + 1 hours);
    }

    function _threeReadings() internal {
        _read();
        _read();
        _read();
    }

    function _steady() internal view returns (uint256) {
        return valuer.steadyValuePerShare(address(basket));
    }

    function test_a_share_is_worth_what_it_holds() public {
        assertEq(valuer.valuePerShare(address(basket)), VALUE);
        _threeReadings();
        assertEq(_steady(), VALUE);
    }

    function test_nothing_to_lend_against_before_three_readings() public {
        for (uint256 i; i < 3; ++i) {
            vm.expectRevert(CompositeValuer.NotEnoughReadings.selector);
            _steady();
            _read();
        }
        assertEq(_steady(), VALUE);
    }

    function test_readings_must_be_spaced() public {
        valuer.poke(address(basket));
        vm.warp(block.timestamp + 1 hours - 1);
        vm.expectRevert(CompositeValuer.TooSoon.selector);
        valuer.poke(address(basket));
    }

    function test_rounds_down() public {
        basket.set(0, 1); // 1e-8 of a token at 1 wei of a dollar rounds to nothing
        prices.set(address(stock), 1);
        assertEq(valuer.valuePerShare(address(basket)), 100e18);
    }

    function test_one_part_without_a_price_means_no_value() public {
        prices.set(address(stock), 0);
        vm.expectRevert(abi.encodeWithSelector(CompositeValuer.NoPrice.selector, address(stock)));
        valuer.valuePerShare(address(basket));
        vm.expectRevert(abi.encodeWithSelector(CompositeValuer.NoPrice.selector, address(stock)));
        valuer.poke(address(basket));
    }

    function test_only_baskets_on_the_reviewed_list() public {
        Basket other = new Basket();
        factory.add(address(other));
        vm.expectRevert(CompositeValuer.NotReviewed.selector);
        valuer.valuePerShare(address(other));
        vm.expectRevert(CompositeValuer.NotReviewed.selector);
        valuer.poke(address(other));
    }

    function test_the_list_takes_only_real_baskets() public {
        vm.expectRevert(CompositeValuer.NotAComposite.selector);
        new CompositeValuer(ICompositeFactory(address(factory)), prices, 1 hours, _list(address(0xBAD)));
    }

    function test_cannot_be_made_while_a_part_has_no_price() public {
        prices.set(address(hype), 0);
        vm.expectRevert(abi.encodeWithSelector(CompositeValuer.NoPrice.selector, address(hype)));
        _make(1 hours);
    }

    function test_a_mid_call_basket_gives_no_value() public {
        basket.setMidCall(true);
        vm.expectRevert(bytes("reentrancy"));
        valuer.valuePerShare(address(basket));
    }

    function test_a_short_list_of_amounts_is_refused() public {
        basket.setShortList(true);
        vm.expectRevert(CompositeValuer.BadAmounts.selector);
        valuer.valuePerShare(address(basket));
    }

    function test_a_gift_counts_only_after_it_has_lasted_two_readings() public {
        _threeReadings();
        basket.set(1, 200e18); // someone sends HYPE into the basket
        assertEq(valuer.valuePerShare(address(basket)), 10_150e18);
        assertEq(_steady(), VALUE);
        _read();
        assertEq(_steady(), VALUE);
        _read();
        assertEq(_steady(), 10_150e18);
    }

    function test_a_fall_counts_at_once() public {
        _threeReadings();
        prices.set(address(stock), 100e18);
        assertEq(_steady(), 150e18);
    }

    function test_one_reading_in_a_momentary_dip_does_not_stick() public {
        _threeReadings();
        prices.set(address(stock), 1e18);
        _read();
        prices.set(address(stock), 300e18);
        assertEq(_steady(), VALUE);
    }

    function test_old_readings_expire_so_an_old_high_cannot_come_back() public {
        _threeReadings();
        vm.warp(block.timestamp + 2 hours + 1); // the oldest is now over four spacings old
        vm.expectRevert(CompositeValuer.NotEnoughReadings.selector);
        _steady();
    }

    function test_one_reading_after_a_long_gap_is_not_enough() public {
        _threeReadings();
        vm.warp(block.timestamp + 30 days);
        valuer.poke(address(basket));
        vm.expectRevert(CompositeValuer.NotEnoughReadings.selector);
        _steady();
    }

    function test_takes_the_middle_reading_whatever_the_order() public {
        uint256[3][6] memory orders = [
            [uint256(100), 200, 300],
            [uint256(100), 300, 200],
            [uint256(200), 100, 300],
            [uint256(200), 300, 100],
            [uint256(300), 100, 200],
            [uint256(300), 200, 100]
        ];
        for (uint256 i; i < 6; ++i) {
            for (uint256 j; j < 3; ++j) {
                prices.set(address(stock), orders[i][j] * 1e18);
                _read();
            }
            prices.set(address(stock), 1000e18);
            assertEq(_steady(), 200e18, "middle"); // half a token at $200, plus $100 of HYPE
        }
    }

    function test_a_token_changing_its_decimals_later_changes_nothing() public {
        stock.setDecimals(18);
        assertEq(valuer.valuePerShare(address(basket)), VALUE);
    }

    function test_refuses_a_useless_spacing() public {
        vm.expectRevert(CompositeValuer.BadLimit.selector);
        _make(1 minutes - 1);
        vm.expectRevert(CompositeValuer.BadLimit.selector);
        _make(1 days + 1);
    }
}
