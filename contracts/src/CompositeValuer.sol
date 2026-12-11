// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IComposite, ICompositeFactory} from "./interfaces/IExternal.sol";
import {ITokenPrices} from "./prices/ITokenPrices.sol";

interface IDecimals {
    function decimals() external view returns (uint8);
}

/// @notice Dollars for one whole basket share, from what it holds: amounts from `previewRedeem(1e18)`, a price for each
///         part from `prices`. Never priced from the share's own pool. Written from scratch after the idea on
///         composites.montramarkets.xyz/docs/lending (Montra publishes no code licence).
///
///         NOT AUDITED. Anyone relying on it must know:
///         - It is only as good as `prices`; it cannot tell a wrong price from a right one.
///         - A frozen part is still counted, although a holder cannot get it out.
///         - If any part has no price, or its basket or price source reverts, there is no value at all. A market that
///           can only liquidate with a value would then be stuck.
///         - Someone who moves a price at two reading times and again when borrowing can still raise the steady value.
///         - A FALL COUNTS AT ONCE, even one lasting one transaction. Never liquidate on this value alone: someone could
///           push a price down and liquidate in the same transaction. Two readings taken in dips also keep it low after.
///         - It believes the amounts the basket reports. A basket that could be made to report false ones would fool it.
///         - Keep readings at most about 1.3 spacings apart on average, or the oldest expires and there is no value.
/// @dev Holds no funds and has no owner: the reviewed list, price source and reading spacing are fixed at creation.
contract CompositeValuer {
    uint256 private constant ONE_SHARE = 1e18;
    /// @dev A reading older than this many spacings no longer counts.
    uint256 private constant MAX_AGE_SPACINGS = 4;

    ICompositeFactory public immutable factory;
    ITokenPrices public immutable prices;
    /// @notice The least time between two readings of a basket, in seconds.
    uint256 public immutable spacing;

    struct Reading {
        uint192 value;
        uint64 at;
    }

    mapping(address => bool) public reviewed;
    mapping(address => Reading[3]) private _readings;
    /// @dev Where the next reading goes: the oldest one.
    mapping(address => uint256) private _next;
    /// @dev 10 ** decimals, read once, so a token that is upgraded later cannot shift the value by powers of ten.
    mapping(address => uint256) private _scale;

    event Read(address indexed composite, uint256 value);

    error NotAComposite();
    error NotReviewed();
    error NoPrice(address token);
    error BadAmounts();
    error BadLimit();
    error TooSoon();
    error NotEnoughReadings();

    constructor(ICompositeFactory factory_, ITokenPrices prices_, uint256 spacing_, address[] memory composites) {
        if (spacing_ < 1 minutes || spacing_ > 1 days) revert BadLimit();
        factory = factory_;
        prices = prices_;
        spacing = spacing_;
        for (uint256 i; i < composites.length; ++i) {
            address composite = composites[i];
            if (!factory_.isComposite(composite)) revert NotAComposite();
            address[] memory assets = IComposite(composite).assets();
            for (uint256 j; j < assets.length; ++j) {
                _scale[assets[j]] = 10 ** IDecimals(assets[j]).decimals();
            }
            reviewed[composite] = true;
            _value(composite); // every part must have a price from the start
        }
    }

    /// @notice The value now. It jumps the moment anyone sends tokens into the basket: do not lend against it.
    ///         Reverts if any part has no price, or while the basket is in the middle of a call.
    function valuePerShare(address composite) public view returns (uint256) {
        if (!reviewed[composite]) revert NotReviewed();
        return _value(composite);
    }

    /// @notice The value to lend against: the middle one of the last three readings, and never above the value now.
    ///         So a fall counts at once, and a rise only after it was there at two readings. Reverts unless all three
    ///         readings are recent: someone has to keep calling `poke`.
    function steadyValuePerShare(address composite) external view returns (uint256) {
        uint256 value = valuePerShare(composite);
        Reading[3] storage r = _readings[composite];
        for (uint256 i; i < 3; ++i) {
            if (r[i].at == 0 || block.timestamp - r[i].at > MAX_AGE_SPACINGS * spacing) revert NotEnoughReadings();
        }
        (uint256 a, uint256 b, uint256 c) = (r[0].value, r[1].value, r[2].value);
        (uint256 low, uint256 high) = a < b ? (a, b) : (b, a);
        uint256 middle = c < low ? low : c > high ? high : c;
        return value < middle ? value : middle;
    }

    /// @notice Records the value now. Anyone can call it, once per `spacing` for each basket.
    function poke(address composite) external {
        uint256 value = valuePerShare(composite);
        if (value > type(uint192).max) revert BadAmounts();
        uint256 slot = _next[composite];
        Reading[3] storage r = _readings[composite];
        uint256 newest = r[(slot + 2) % 3].at;
        if (newest != 0 && block.timestamp - newest < spacing) revert TooSoon();
        r[slot] = Reading(uint192(value), uint64(block.timestamp));
        _next[composite] = (slot + 1) % 3;
        emit Read(composite, value);
    }

    /// @dev Rounds down. `previewRedeem` reverts while the basket is mid-call.
    function _value(address composite) private view returns (uint256 usd) {
        address[] memory assets = IComposite(composite).assets();
        uint256[] memory amounts = IComposite(composite).previewRedeem(ONE_SHARE);
        if (assets.length == 0 || amounts.length != assets.length) revert BadAmounts();
        for (uint256 i; i < assets.length; ++i) {
            uint256 price = prices.usdPrice(assets[i]);
            if (price == 0) revert NoPrice(assets[i]);
            uint256 scale = _scale[assets[i]];
            if (scale == 0) revert BadAmounts();
            usd += amounts[i] * price / scale;
        }
    }
}
