// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {PoolKey} from "../../src/interfaces/IExternal.sol";

// Minimal launch interfaces written from the signatures in Montra's published ABI file (montramarkets.xyz/docs/abis.json).

struct Socials {
    string telegram;
    string twitter;
    string discord;
    string website;
    string extra;
}

struct Profile {
    string logo;
    string description;
    Socials socials;
}

struct LaunchPermit {
    uint256 deadline;
    uint8 v;
    bytes32 r;
    bytes32 s;
}

struct LaunchParams {
    string name;
    string symbol;
    string metadataURI;
    Profile profile;
    uint256 configId;
    uint256 supply;
    bytes32 salt;
    address[] feeRecipients;
    uint16[] feeShares;
    uint256 firstBuyAmount;
    uint256 firstBuyMinOut;
    LaunchPermit permit;
}

struct LaunchConfig {
    uint256 moduleSetId;
    address quote;
    uint256 baseSupply;
    int24 tickSpacing;
    int24 startTick;
    uint24 graduationTicks;
    uint24 lpLineTicks;
    uint24 totalFeePips;
    uint24 totalFeeMinPips;
    uint24 protocolFeePips;
    uint24 lpFeePips;
    uint24 earlyBuyFeeStartPips;
    uint32 earlyBuyFeeWindow;
    address liquidityPolicy;
    bool liquiditySealed;
    uint32 streamDuration;
    uint16 pushBountyBps;
    uint128 pushFloor;
    bool enabled;
    bool exists;
}

struct ModuleSet {
    address hook;
    address tokenMaster;
    address splitterMaster;
    bool exists;
}

interface IMontraLaunchFactory {
    function launch(LaunchParams calldata p) external payable returns (address token, bytes32 poolId);
    function getConfig(uint256 id) external view returns (LaunchConfig memory);
    function getModuleSet(uint256 id) external view returns (ModuleSet memory);
    function configCount() external view returns (uint256);
    function launchEnabled() external view returns (bool);
    function launchFee() external view returns (uint256);
    function owner() external view returns (address);
    function HOLDERS() external view returns (address);
}

interface IMontraHook {
    function claim(bytes32 poolId, address to) external returns (uint256 amount);
    function sweep(bytes32 poolId) external returns (uint256 creatorAmount, uint256 protocolAmount);
    function recipientOf(bytes32 poolId) external view returns (address);
    function updateRecipient(bytes32 poolId, address newRecipient) external;
    function lowerTotalFee(bytes32 poolId, uint24 totalFee) external;
    function lockFee(bytes32 poolId) external;
    function pendingCreator(bytes32 poolId) external view returns (uint256);
    function owner() external view returns (address);
    function poolKey(bytes32 poolId) external view returns (PoolKey memory);
    function quoteOf(bytes32 poolId) external view returns (address);
}

interface IMontraSplitter {
    function distribute() external returns (uint256);
    function collect(address to, uint256 amount) external returns (uint256);
    function owed(address who) external view returns (uint256);
    function rotate(address to) external;
    function recipients() external view returns (address[] memory);
    function shares() external view returns (uint16[] memory);
    function quote() external view returns (address);
}

interface IMontraToken {
    function earned(address holder) external view returns (uint256);
    function claimRewards() external returns (uint256);
    function distribute() external returns (uint256 received);
}

interface ICompositeCreate {
    function create(
        string calldata name,
        string calldata symbol,
        address[] calldata assets,
        uint256[] calldata units,
        uint256 claimMask
    ) external returns (address);
}
