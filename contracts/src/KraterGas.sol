// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {FeeSlot} from "./FeeSlot.sol";
import {KraterPour} from "./KraterPour.sol";
import {ILaunchFees} from "./interfaces/IKrater.sol";

/// @title KraterGas
/// @notice Takes 1% of KRATER's creator fees in HYPE and pays back the gas of whoever sends holders their shares, so holders pay
///         nothing. Anyone can send. It has no owner and no settings. What it does not need goes to KraterPour, for holders.
///         Unaudited. Design and limits: docs/adr/0008-split-and-fast-buying.md.
/// @dev It only touches its own HYPE: the shares stay in KraterPour, and sending works without this contract too.
///      It must never pay back more than the gas cost, or people would send for the profit. That holds while a transaction pays
///      gas times base fee, as on Elysium in December 2026. So the fixed 21,000 gas of a
///      transaction is left out: about as much comes back to the sender when KraterPour's lock is reset.
contract KraterGas is FeeSlot {
    /// @notice Most gas paid back for each holder that was not paid before.
    uint256 public constant GAS_PER_HOLDER = 100_000;
    /// @dev The cheapest a byte of a transaction can be.
    uint256 private constant GAS_PER_BYTE = 4;

    KraterPour public immutable pour;
    /// @notice Above this gas price (wei) only this much is paid back.
    uint256 public immutable maxGasPrice;
    /// @notice HYPE kept here. More is passed on to KraterPour.
    uint256 public immutable reserve;

    event PaidBack(address indexed caller, uint256 indexed id, uint256 holders, uint256 amount);
    event PassedOn(uint256 amount);

    error BadSettings();

    constructor(KraterPour pour_, uint256 maxGasPrice_, uint256 reserve_) {
        if (maxGasPrice_ < 0.1 gwei || maxGasPrice_ > 100 gwei || reserve_ < 0.1 ether || reserve_ > 100 ether) {
            revert BadSettings();
        }
        pour = pour_;
        maxGasPrice = maxGasPrice_;
        reserve = reserve_;
        pour_.minBudget(); // a wrong address fails here
    }

    function _launch() internal view override returns (ILaunchFees, bytes32) {
        if (pour.krater() == address(0)) revert NotReady();
        return (pour.hook(), pour.launchPoolId());
    }

    /// @notice Bring this contract's part of the fees in, and pass on what is above `reserve`.
    function collect() external nonReentrant returns (uint256 amount) {
        amount = _collect();
        if (address(this).balance <= reserve) return amount;
        uint256 rest = address(this).balance - reserve;
        (bool ok,) = address(pour).call{value: rest}("");
        if (!ok) revert PaymentFailed();
        emit PassedOn(rest);
    }

    /// @notice `KraterPour.send`, with the gas paid back. If this contract is empty it still sends.
    function send(uint256 id, address[] calldata holders, uint256[] calldata weights, bytes32[][] calldata proofs)
        external
        onlyWallets
        returns (uint256 paid, uint256 back)
    {
        uint256 start = gasleft();
        paid = pour.send(id, holders, weights, proofs);
        uint256 most = paid * GAS_PER_HOLDER;
        uint256 used = start - gasleft() + msg.data.length * GAS_PER_BYTE;
        // The base fee is the least anyone pays. A tip is not paid back.
        back = (used < most ? used : most) * (block.basefee < maxGasPrice ? block.basefee : maxGasPrice);
        if (back > address(this).balance) back = address(this).balance;
        emit PaidBack(msg.sender, id, paid, back);
        if (back == 0) return (paid, 0);
        (bool ok,) = msg.sender.call{value: back}("");
        if (!ok) revert PaymentFailed();
    }
}
