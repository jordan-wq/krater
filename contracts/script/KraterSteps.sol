// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Script} from "forge-std/Script.sol";
import {KraterBurn} from "../src/KraterBurn.sol";
import {KraterGas} from "../src/KraterGas.sol";
import {KraterPour} from "../src/KraterPour.sol";
import {PourFiller} from "../src/PourFiller.sol";
import {ICompositeFactory, IERC20Minimal, IMontraRegistry, IMontraRegistryGet} from "../src/interfaces/IExternal.sol";
import {IFeeSplitter, ILaunchFees} from "../src/interfaces/IKrater.sol";
import {ILaunchFactory, LaunchConfig, LaunchParams, Socials} from "../src/interfaces/IMontraLaunch.sol";

// Montra signatures: montramarkets.xyz/docs/abis.json, read 2026-12-11 (LaunchFactory, LaunchToken, LaunchLens,
// FeeSplitter). Safe signatures: Safe 1.3.0, at the addresses on Kinetiq's contract-addresses page (docs/REFERENCE.md,
// "Elysium"); its storage layout (singleton in slot 0, guard slot) is Safe's own and was checked on the fork, not in
// Kinetiq's docs.

interface ILaunchFactoryState is ILaunchFactory {
    function launchEnabled() external view returns (bool);
    function configCount() external view returns (uint256);
    function predictTokenAddress(address sender, bytes32 salt, uint256 configId) external view returns (address);
}

interface ILaunched {
    function hook() external view returns (address);
    function poolId() external view returns (bytes32);
    function creator() external view returns (address);
    function name() external view returns (string memory);
    function symbol() external view returns (string memory);
}

interface ILaunchLens {
    function feeBreakdown(address hook, bytes32 poolId)
        external
        view
        returns (uint24 total, uint24 lp, uint24 protocol, uint24 creator, uint256 effectiveTotal);
}

interface ISafe {
    function getThreshold() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
    function getModulesPaginated(address start, uint256 pageSize)
        external
        view
        returns (address[] memory array, address next);
}

interface ISafeProxyFactory {
    function proxyRuntimeCode() external pure returns (bytes memory);
}

/// @title KraterSteps
/// @notice Everything the KRATER deploy scripts do, so tests can run the same code. Settings come from ADR 0007 and 0008;
///         what the founder has not fixed is a setting with no default. Unaudited; reviewed once inside the project. The
///         mainnet run needs the founder's approval in chat for each step.
abstract contract KraterSteps is Script {
    /// @dev The one pinned Montra address (CLAUDE.md). Everything else Montra is read from it by name.
    address internal constant REGISTRY = 0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7;
    /// @dev Safe 1.3.0 on Elysium, from Kinetiq's contract-addresses page (docs/REFERENCE.md).
    address internal constant SAFE_L2 = 0x3E5c63644E683549055b9Be8653de26E0B4CD36E;
    address internal constant SAFE_SINGLETON = 0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552;
    address internal constant SAFE_PROXY_FACTORY = 0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2;
    /// @dev keccak256("guard_manager.guard.address"), Safe 1.3.0.
    bytes32 internal constant SAFE_GUARD_SLOT = 0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8;
    address internal constant SAFE_SENTINEL = address(0x1);
    /// @dev Montra's "pay holders" recipient. Never the team.
    address internal constant MONTRA_HOLDERS = address(0x1);

    uint256 internal constant LIST_WAIT = 12 hours;
    uint256 internal constant SALE_TIME = 25 minutes;
    uint256 internal constant MIN_BUDGET = 0.1 ether;
    uint128 internal constant MIN_HOLDING = 100_000 ether;
    uint256 internal constant MAX_BUY = 0.25 ether;
    uint256 internal constant MAX_GAS_PRICE = 5 gwei;
    uint256 internal constant GAS_RESERVE = 1 ether;
    uint256 internal constant MAX_SUPPLY = 1_000_000_000 ether;

    struct Settings {
        address admin; // the Safe
        address operator; // the bot's plain wallet
        address team; // gets 9%; must be the creator when there is a first buy
        address creator; // the wallet that sends the launch
        uint256 configId; // Montra launch config
        uint256 totalFeePips; // 30000 = 3%
        uint256 antiSnipeSeconds;
        uint256 launchFee; // what Montra's launch fee must be, wei
        uint256 firstBuy; // team's first buy, wei
        uint256 firstBuyMinOut;
        bytes32 salt;
        bool allowOneSigner;
        address oneSignerSafe; // must equal admin when allowOneSigner
        string name;
        string symbol;
        string metadataURI;
        string logo;
        string description;
        Socials socials;
    }

    struct Parts {
        KraterPour pour;
        KraterBurn burn;
        KraterGas gas;
        PourFiller filler;
    }

    error WrongChain(uint256 chainId);
    error Bad(string what);

    // ------------------------------------------------------------------ checks

    function _checkChain() internal view {
        if (block.chainid != 99901) revert WrongChain(block.chainid);
        if (REGISTRY.code.length == 0) revert Bad("registry has no code");
    }

    function _get(bytes32 key) internal view returns (address a) {
        a = IMontraRegistryGet(REGISTRY).get(key);
        if (a.code.length == 0) revert Bad("registry entry has no code");
    }

    function _checkRoles(Settings memory s) internal view {
        if (s.operator == address(0) || s.operator.code.length != 0) revert Bad("operator must be a plain wallet");
        if (s.operator == s.admin) revert Bad("operator and admin must differ");
        if (s.team == address(0) || s.team == MONTRA_HOLDERS) revert Bad("team wallet missing");
        if (s.team == s.operator) revert Bad("team and operator must differ");
        if (s.creator == address(0) || s.creator.code.length != 0) revert Bad("creator must be a plain wallet");
        // Montra sends the first buy to the creator: it must be the declared team wallet, which lists leave out.
        if (s.firstBuy != 0 && s.team != s.creator) revert Bad("with a first buy, team must be the creator");
        _checkSafe(s);
    }

    /// @dev A real Safe 1.3.0 from the official factory, no modules, no guard, and at least 2 of 3 unless named.
    function _checkSafe(Settings memory s) internal view {
        address safe = s.admin;
        if (safe.codehash != keccak256(ISafeProxyFactory(SAFE_PROXY_FACTORY).proxyRuntimeCode())) {
            revert Bad("admin is not a Safe proxy");
        }
        address singleton = address(uint160(uint256(vm.load(safe, bytes32(0)))));
        if (singleton != SAFE_L2 && singleton != SAFE_SINGLETON) revert Bad("admin runs other Safe code");
        (address[] memory modules,) = ISafe(safe).getModulesPaginated(SAFE_SENTINEL, 10);
        if (modules.length != 0) revert Bad("Safe has a module");
        if (vm.load(safe, SAFE_GUARD_SLOT) != bytes32(0)) revert Bad("Safe has a guard");
        uint256 threshold = ISafe(safe).getThreshold();
        uint256 owners = ISafe(safe).getOwners().length;
        if (threshold >= 2 && owners >= 3) return;
        if (!s.allowOneSigner) revert Bad("Safe is weaker than 2 of 3");
        if (s.oneSignerSafe != safe) revert Bad("KRATER_ONE_SIGNER_SAFE must name this Safe");
    }

    function _checkLaunch(Settings memory s)
        internal
        view
        returns (ILaunchFactoryState launches, LaunchConfig memory cfg)
    {
        launches = ILaunchFactoryState(_get("factory"));
        if (!launches.launchEnabled()) revert Bad("Montra launches are paused");
        if (launches.launchFee() != s.launchFee) revert Bad("Montra's launch fee changed");
        cfg = launches.getConfig(s.configId);
        if (!cfg.exists || !cfg.enabled) revert Bad("launch config not usable");
        if (cfg.quote != address(0)) revert Bad("launch config is not paired with HYPE");
        if (cfg.totalFeePips != s.totalFeePips) revert Bad("config has another trading fee");
        if (cfg.earlyBuyFeeWindow != s.antiSnipeSeconds) revert Bad("config has another anti-snipe window");
        if (!IMontraRegistry(REGISTRY).isKnownHook(launches.getModuleSet(cfg.moduleSetId).hook)) {
            revert Bad("unknown hook");
        }
        if (bytes(s.name).length == 0 || bytes(s.symbol).length == 0) revert Bad("name or symbol missing");
        if (s.salt == bytes32(0)) revert Bad("salt missing");
        if (s.firstBuy != 0 && s.firstBuyMinOut == 0) revert Bad("a first buy needs a least amount out");
    }

    function _predicted(Settings memory s) internal view returns (address) {
        return ILaunchFactoryState(_get("factory")).predictTokenAddress(s.creator, s.salt, s.configId);
    }

    function _checkBasket(address basket, uint256 price) internal view {
        if (!ICompositeFactory(_get("compositeFactory")).isComposite(basket)) revert Bad("not a Montra basket");
        if (price < 1e6 || price > type(uint96).max) revert Bad("basket price out of range");
    }

    // ------------------------------------------------------------------ step 1: the four contracts

    function _newParts(Settings memory s) internal returns (Parts memory p) {
        p.pour = new KraterPour(
            s.admin,
            s.operator,
            ICompositeFactory(_get("compositeFactory")),
            IMontraRegistry(REGISTRY),
            LIST_WAIT,
            SALE_TIME,
            MIN_BUDGET,
            MIN_HOLDING
        );
        p.burn = new KraterBurn(p.pour, MAX_BUY);
        p.gas = new KraterGas(p.pour, MAX_GAS_PRICE, GAS_RESERVE);
        p.filler = new PourFiller(p.pour);
    }

    /// @dev The addresses given to a later step must be these contracts, with these settings and no role change waiting.
    ///      Each is compared with a fresh copy built from this repository. Never run while broadcasting.
    function _checkParts(Settings memory s, Parts memory p) internal {
        if (
            address(p.pour).code.length == 0 || address(p.burn).code.length == 0 || address(p.gas).code.length == 0
                || address(p.filler).code.length == 0
        ) revert Bad("a contract address has no code");
        KraterPour pourCopy = new KraterPour(
            s.admin,
            s.operator,
            ICompositeFactory(_get("compositeFactory")),
            IMontraRegistry(REGISTRY),
            LIST_WAIT,
            SALE_TIME,
            MIN_BUDGET,
            MIN_HOLDING
        );
        if (address(p.pour).codehash != address(pourCopy).codehash) revert Bad("KraterPour is not this code");
        if (address(p.burn).codehash != address(new KraterBurn(p.pour, MAX_BUY)).codehash) {
            revert Bad("KraterBurn is not this code");
        }
        if (address(p.gas).codehash != address(new KraterGas(p.pour, MAX_GAS_PRICE, GAS_RESERVE)).codehash) {
            revert Bad("KraterGas is not this code");
        }
        if (address(p.filler).codehash != address(new PourFiller(p.pour)).codehash) {
            revert Bad("PourFiller is not this code");
        }
        if (p.pour.admin() != s.admin || p.pour.pendingAdmin() != address(0)) revert Bad("wrong admin");
        if (p.pour.operator() != s.operator || p.pour.nextOperator() != address(0)) revert Bad("wrong operator");
        if (p.pour.minHolding() != MIN_HOLDING) revert Bad("minimum holding changed");
        if (s.team == address(p.filler)) revert Bad("team wallet is one of the contracts");
    }

    // ------------------------------------------------------------------ step 2: launch KRATER on Montra

    function _split(Settings memory s, Parts memory p)
        internal
        view
        returns (address[] memory to, uint16[] memory part)
    {
        if (
            s.team == address(p.pour) || s.team == address(p.burn) || s.team == address(p.gas)
                || s.team == address(p.filler)
        ) revert Bad("team wallet is one of the contracts");
        (to, part) = (new address[](4), new uint16[](4));
        (to[0], to[1], to[2], to[3]) = (address(p.pour), address(p.burn), s.team, address(p.gas));
        part[0] = uint16(p.pour.POUR_SHARE());
        part[1] = uint16(p.pour.BURN_SHARE());
        part[2] = uint16(p.pour.TEAM_SHARE());
        part[3] = uint16(p.pour.GAS_SHARE());
    }

    /// @dev One transaction, sent by `s.creator`. Run `_checkParts` first.
    function _launchToken(Settings memory s, Parts memory p) internal returns (address token) {
        (ILaunchFactoryState launches, LaunchConfig memory cfg) = _checkLaunch(s);
        if (p.pour.krater() != address(0)) revert Bad("KRATER is already connected");
        address predicted = launches.predictTokenAddress(s.creator, s.salt, s.configId);
        if (predicted.code.length != 0) revert Bad("this salt was already used");
        LaunchParams memory lp;
        (lp.name, lp.symbol, lp.metadataURI) = (s.name, s.symbol, s.metadataURI);
        (lp.profile.logo, lp.profile.description, lp.profile.socials) = (s.logo, s.description, s.socials);
        (lp.configId, lp.supply, lp.salt) = (s.configId, cfg.baseSupply, s.salt);
        (lp.feeRecipients, lp.feeShares) = _split(s, p);
        (lp.firstBuyAmount, lp.firstBuyMinOut) = (s.firstBuy, s.firstBuyMinOut);
        (token,) = launches.launch{value: s.launchFee + s.firstBuy}(lp);
        if (token != predicted) revert Bad("token is not at the predicted address");
    }

    // ------------------------------------------------------------------ steps 3 and 4: the launched token

    /// @dev Reads the launch back from the chain and checks it is the one wanted, made by our creator, with our terms.
    function _checkToken(Settings memory s, Parts memory p, address token)
        internal
        view
        returns (address hook, bytes32 poolId)
    {
        if (token.code.length == 0) revert Bad("token has no code");
        if (token != _predicted(s)) revert Bad("token is not the one our creator and salt make");
        if (ILaunched(token).creator() != s.creator) revert Bad("token has another creator");
        if (
            keccak256(bytes(ILaunched(token).name())) != keccak256(bytes(s.name))
                || keccak256(bytes(ILaunched(token).symbol())) != keccak256(bytes(s.symbol))
        ) revert Bad("token has another name or symbol");
        (hook, poolId) = (ILaunched(token).hook(), ILaunched(token).poolId());
        if (!IMontraRegistry(REGISTRY).isKnownHook(hook)) revert Bad("unknown hook");
        if (ILaunchFees(hook).poolKey(poolId).currency1 != token) revert Bad("pool is for another token");
        if (ILaunchFees(hook).quoteOf(poolId) != address(0)) revert Bad("token is not paired with HYPE");
        if (IERC20Minimal(token).totalSupply() > MAX_SUPPLY) revert Bad("supply too large");
        (uint24 total,,,,) = ILaunchLens(_get("lens")).feeBreakdown(hook, poolId);
        if (total != s.totalFeePips) revert Bad("token has another trading fee");

        (address[] memory wantTo, uint16[] memory wantPart) = _split(s, p);
        address splitter = ILaunchFees(hook).recipientOf(poolId);
        address[] memory to = IFeeSplitter(splitter).recipients();
        uint16[] memory part = IFeeSplitter(splitter).shares();
        if (to.length != 4 || part.length != 4) revert Bad("fee split has other parts");
        for (uint256 i; i < 4; ++i) {
            bool found;
            for (uint256 j; j < 4; ++j) {
                if (to[j] == wantTo[i] && part[j] == wantPart[i]) found = true;
            }
            if (!found) revert Bad("fee split differs");
        }
    }
}
