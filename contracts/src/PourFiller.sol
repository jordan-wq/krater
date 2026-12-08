// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {IERC20Minimal, IMontraRegistryGet, IMontraZap, PoolKey} from "./interfaces/IExternal.sol";
import {KraterPour} from "./KraterPour.sol";

/// @title PourFiller
/// @notice Makes basket shares with the caller's HYPE and sells them to a running KraterPour round, in one transaction. The
///         caller gets back at least what they sent plus `minGain`, or nothing happens. Anyone can use it.
///         Unaudited. Why: docs/adr/0007-krater-pour.md.
/// @dev It has no owner and is meant to hold nothing between calls: whatever is left in it goes to the next caller.
contract PourFiller {
    uint256 private constant ONE = 1e18;

    KraterPour public immutable pour;

    bool private locked;

    event Filled(uint256 indexed id, address indexed caller, uint256 shares, uint256 spent, uint256 paid);

    error Reentrancy();
    error NotOnSale();
    error TooLittleGain(uint256 got, uint256 needs);
    error TokenCallFailed(address token);
    error PaymentFailed();

    constructor(KraterPour pour_) {
        pour = pour_;
        pour_.minBudget(); // a wrong address fails here
    }

    /// @notice Montra's zap gives back HYPE it did not need, and the round pays in HYPE.
    receive() external payable {}

    /// @param id The running round.
    /// @param shares Most shares to make. Fewer if the round needs fewer by now.
    /// @param routes For each of the basket's assets, the pools from HYPE to it. Empty for wrapped HYPE.
    /// @param maxSpend For each asset, the most HYPE to spend on it.
    /// @param minGain HYPE the caller must end up with on top of what they sent, for example what the gas costs.
    function fill(
        uint256 id,
        uint256 shares,
        PoolKey[][] calldata routes,
        uint256[] calldata maxSpend,
        uint256 minGain,
        uint256 deadline
    ) external payable returns (uint256 gain) {
        if (locked) revert Reentrancy();
        locked = true;
        uint256 needs = address(this).balance + minGain;

        address basket;
        (basket, shares) = _wanted(id, shares);
        uint256 spent = address(this).balance;
        IMontraZap(IMontraRegistryGet(address(pour.registry())).get("compositeZap")).zapIn{value: msg.value}(
            IMontraZap.Buy(basket, shares, routes, maxSpend, address(this), deadline)
        );
        spent -= address(this).balance;
        uint256 paid = _sell(id, basket, shares);

        uint256 got = address(this).balance;
        if (got < needs) revert TooLittleGain(got, needs);
        gain = got - (needs - minGain);
        emit Filled(id, msg.sender, shares, spent, paid);
        // The zap may make a crumb more than asked for.
        uint256 rest = IERC20Minimal(basket).balanceOf(address(this));
        if (rest != 0) _tokenCall(basket, abi.encodeWithSignature("transfer(address,uint256)", msg.sender, rest));
        locked = false;
        (bool ok,) = msg.sender.call{value: got}("");
        if (!ok) revert PaymentFailed();
    }

    /// @dev The price rises all the time, so the same HYPE takes fewer shares than when the caller looked.
    function _wanted(uint256 id, uint256 shares) private view returns (address, uint256) {
        uint256 price = pour.priceOf(id);
        if (price == 0) revert NotOnSale();
        KraterPour.Round memory r = pour.round(id);
        uint256 wanted = (uint256(r.left) * ONE + price - 1) / price;
        return (r.basket, shares < wanted ? shares : wanted);
    }

    function _sell(uint256 id, address basket, uint256 shares) private returns (uint256 paid) {
        _tokenCall(basket, abi.encodeWithSignature("approve(address,uint256)", address(pour), shares));
        (, paid) = pour.sell(id, shares);
    }

    function _tokenCall(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length == 0 ? token.code.length == 0 : !abi.decode(ret, (bool)))) {
            revert TokenCallFailed(token);
        }
    }
}
