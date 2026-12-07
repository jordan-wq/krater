// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

// Launch interfaces written from the signatures in Montra's published ABI file (montramarkets.xyz/docs/abis.json).
// No third-party source is copied.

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

/// @dev Montra LaunchFactory.
interface ILaunchFactory {
    function launch(LaunchParams calldata p) external payable returns (address token, bytes32 poolId);
    function getConfig(uint256 id) external view returns (LaunchConfig memory);
    function getModuleSet(uint256 id) external view returns (ModuleSet memory);
    function launchFee() external view returns (uint256);
    function HOLDERS() external view returns (address);
}

interface ISplitterShares {
    function recipients() external view returns (address[] memory);
    function shares() external view returns (uint16[] memory);
}

interface IRegistryNames {
    function get(bytes32 name) external view returns (address);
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
