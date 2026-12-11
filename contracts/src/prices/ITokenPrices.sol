// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice A price for one token: dollars for a whole token, 18 decimals, 0 where there is none.
/// @dev The shape of the sample interface on composites.montramarkets.xyz/docs/lending (checked 2026-12-11).
///      Montra deploys no such contract: whoever integrates writes and runs it.
interface ITokenPrices {
    function usdPrice(address token) external view returns (uint256);
}
