// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {IFeeSplitter, ILaunchFees} from "./interfaces/IKrater.sol";

/// @notice What the contracts that receive part of KRATER's creator fees share: bringing their part in.
abstract contract FeeSlot {
    bool private locked;

    event Collected(uint256 amount);

    error NotReady();
    error OnlyWallets();
    error Reentrancy();
    error PaymentFailed();

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    /// @dev Inside a Uniswap PoolManager callback Montra's collecting quietly brings in nothing, so a contract could start a small
    ///      sale, or give idle HYPE away, with the real fees left behind. Wallets with EIP-7702 code could too.
    modifier onlyWallets() {
        if (msg.sender != tx.origin || msg.sender.code.length != 0) revert OnlyWallets();
        _;
    }

    /// @notice Fees and gifts.
    receive() external payable {}

    /// @dev KRATER's launch at Montra. Reverts before it is known.
    function _launch() internal view virtual returns (ILaunchFees hook, bytes32 poolId);

    /// @dev Only for this contract: lets a caller inside it go on if collecting fails.
    function collectForSelf() external {
        if (msg.sender != address(this)) revert NotReady();
        _collect();
    }

    function _tryCollect() internal {
        try this.collectForSelf() {} catch {}
    }

    function _collect() internal returns (uint256 amount) {
        (ILaunchFees hook, bytes32 poolId) = _launch();
        uint256 before = address(this).balance;
        IFeeSplitter splitter = IFeeSplitter(hook.recipientOf(poolId));
        splitter.distribute();
        uint256 owed = splitter.owed(address(this));
        if (owed != 0) splitter.collect(address(this), owed);
        amount = address(this).balance - before;
        emit Collected(amount);
    }
}
