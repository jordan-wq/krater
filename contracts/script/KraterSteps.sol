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

// Montra signatures follow montramarkets.xyz/docs/abis.json; see docs/REFERENCE.md, "Montra".

interface ILaunchFactoryState is ILaunchFactory {
    function launchEnabled() external view returns (bool);
    function configCount() external view returns (uint256);
}

interface ILaunched {
    function hook() external view returns (address);
    function poolId() external view returns (bytes32);
}

/// @dev Safe 1.3.0.
interface ISafeSigners {
    function getThreshold() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
}

/// @title KraterSteps
/// @notice Everything the KRATER deploy scripts do, so tests can run the same code. Settings come from ADR 0007 and 0008;
///         what the founder has not fixed is a setting with no default. Unaudited. The mainnet run needs the founder's
///         approval in chat for each step.
abstract contract KraterSteps is Script {
    /// @dev The one pinned Montra address (CLAUDE.md). Everything else is read from it by name.
    address internal constant REGISTRY = 0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7;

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
        address team; // gets 9%
        uint256 configId; // Montra launch config
        uint256 totalFeePips; // 20000 = 2%, 30000 = 3%
        uint256 antiSnipeSeconds;
        uint256 firstBuy; // team's first buy, wei
        uint256 firstBuyMinOut;
        bytes32 salt;
        bool allowOneSigner;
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
        if (s.team == address(0)) revert Bad("team wallet missing");
        if (s.admin.code.length == 0) revert Bad("admin must be a Safe, not a plain wallet");
        uint256 threshold = ISafeSigners(s.admin).getThreshold();
        uint256 owners = ISafeSigners(s.admin).getOwners().length;
        if (!s.allowOneSigner && (threshold < 2 || owners < 3)) revert Bad("Safe is weaker than 2 of 3");
    }

    function _checkLaunch(Settings memory s)
        internal
        view
        returns (ILaunchFactoryState launches, LaunchConfig memory cfg)
    {
        launches = ILaunchFactoryState(_get("factory"));
        if (!launches.launchEnabled()) revert Bad("Montra launches are paused");
        cfg = launches.getConfig(s.configId);
        if (!cfg.exists || !cfg.enabled) revert Bad("launch config not usable");
        if (cfg.quote != address(0)) revert Bad("launch config is not paired with HYPE");
        if (cfg.totalFeePips != s.totalFeePips) revert Bad("config has another trading fee");
        if (cfg.earlyBuyFeeWindow != s.antiSnipeSeconds) revert Bad("config has another anti-snipe window");
        if (!IMontraRegistry(REGISTRY).isKnownHook(launches.getModuleSet(cfg.moduleSetId).hook)) {
            revert Bad("unknown hook");
        }
        if (bytes(s.name).length == 0 || bytes(s.symbol).length == 0) revert Bad("name or symbol missing");
        if (s.firstBuy != 0 && s.firstBuyMinOut == 0) revert Bad("a first buy needs a least amount out");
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

    /// @dev The addresses given to a later step must be these contracts, with these settings. Each is compared with a fresh
    ///      copy built from this repository. Must not run while broadcasting: the copies are only for comparing.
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
    }

    // ------------------------------------------------------------------ step 2: launch KRATER on Montra

    function _split(Settings memory s, Parts memory p)
        internal
        view
        returns (address[] memory to, uint16[] memory part)
    {
        if (s.team == address(p.pour) || s.team == address(p.burn) || s.team == address(p.gas)) {
            revert Bad("team wallet is one of the contracts");
        }
        (to, part) = (new address[](4), new uint16[](4));
        (to[0], to[1], to[2], to[3]) = (address(p.pour), address(p.burn), s.team, address(p.gas));
        part[0] = uint16(p.pour.POUR_SHARE());
        part[1] = uint16(p.pour.BURN_SHARE());
        part[2] = uint16(p.pour.TEAM_SHARE());
        part[3] = uint16(p.pour.GAS_SHARE());
    }

    /// @dev One transaction. Run `_checkParts` first. The sender becomes KRATER's creator.
    function _launchToken(Settings memory s, Parts memory p) internal returns (address token) {
        (ILaunchFactoryState launches, LaunchConfig memory cfg) = _checkLaunch(s);
        if (p.pour.krater() != address(0)) revert Bad("KRATER is already connected");
        LaunchParams memory lp;
        (lp.name, lp.symbol, lp.metadataURI) = (s.name, s.symbol, s.metadataURI);
        (lp.profile.logo, lp.profile.description, lp.profile.socials) = (s.logo, s.description, s.socials);
        (lp.configId, lp.supply, lp.salt) = (s.configId, cfg.baseSupply, s.salt);
        (lp.feeRecipients, lp.feeShares) = _split(s, p);
        (lp.firstBuyAmount, lp.firstBuyMinOut) = (s.firstBuy, s.firstBuyMinOut);
        (token,) = launches.launch{value: launches.launchFee() + s.firstBuy}(lp);
    }

    // ------------------------------------------------------------------ steps 3 and 4: the launched token

    /// @dev Reads the launch back from the chain and checks it is the one wanted.
    function _checkToken(Settings memory s, Parts memory p, address token)
        internal
        view
        returns (address hook, bytes32 poolId)
    {
        if (token.code.length == 0) revert Bad("token has no code");
        (hook, poolId) = (ILaunched(token).hook(), ILaunched(token).poolId());
        if (!IMontraRegistry(REGISTRY).isKnownHook(hook)) revert Bad("unknown hook");
        if (ILaunchFees(hook).poolKey(poolId).currency1 != token) revert Bad("pool is for another token");
        if (ILaunchFees(hook).quoteOf(poolId) != address(0)) revert Bad("token is not paired with HYPE");
        if (IERC20Minimal(token).totalSupply() > MAX_SUPPLY) revert Bad("supply too large");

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
