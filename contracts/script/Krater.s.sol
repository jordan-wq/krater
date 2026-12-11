// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {console2} from "forge-std/console2.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {KraterBurn} from "../src/KraterBurn.sol";
import {KraterGas} from "../src/KraterGas.sol";
import {KraterPour} from "../src/KraterPour.sol";
import {PourFiller} from "../src/PourFiller.sol";
import {LaunchConfig, Socials} from "../src/interfaces/IMontraLaunch.sol";
import {ILaunchFactoryState, KraterSteps} from "./KraterSteps.sol";

// How to run, in order: contracts/script/README.md. Without --broadcast nothing is sent.
// No private key is ever read here: sign with a Foundry account or a hardware wallet.

abstract contract KraterEnv is KraterSteps {
    /// @dev A real send needs KRATER_CONFIRM=yes on top of --broadcast.
    modifier confirmed() {
        if (
            vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) || vm.isContext(VmSafe.ForgeContext.ScriptResume)
        ) {
            if (keccak256(bytes(vm.envOr("KRATER_CONFIRM", string("")))) != keccak256("yes")) {
                revert Bad("set KRATER_CONFIRM=yes to send");
            }
        }
        _;
    }

    function _settings() internal view returns (Settings memory s) {
        s.admin = vm.envAddress("KRATER_ADMIN");
        s.operator = vm.envAddress("KRATER_OPERATOR");
        s.team = vm.envAddress("KRATER_TEAM");
        s.creator = vm.envAddress("KRATER_CREATOR");
        s.configId = vm.envUint("KRATER_CONFIG_ID");
        s.totalFeePips = vm.envUint("KRATER_TOTAL_FEE_PIPS");
        s.antiSnipeSeconds = vm.envUint("KRATER_ANTI_SNIPE_SECONDS");
        s.launchFee = vm.envOr("KRATER_LAUNCH_FEE_WEI", uint256(0));
        s.firstBuy = vm.envUint("KRATER_FIRST_BUY_WEI");
        s.firstBuyMinOut = vm.envOr("KRATER_FIRST_BUY_MIN_OUT", uint256(0));
        // No default: a known salt lets anyone see the address coming. Montra ties it to the creator.
        s.salt = vm.envBytes32("KRATER_SALT");
        s.allowOneSigner = vm.envOr("KRATER_ALLOW_ONE_SIGNER", false);
        s.oneSignerSafe = vm.envOr("KRATER_ONE_SIGNER_SAFE", address(0));
        if (s.allowOneSigner) console2.log("WARNING: a Safe with fewer than 2 of 3 signers is allowed for", s.oneSignerSafe);
        s.name = vm.envString("KRATER_NAME");
        s.symbol = vm.envString("KRATER_SYMBOL");
        s.metadataURI = vm.envOr("KRATER_METADATA_URI", string(""));
        s.logo = vm.envOr("KRATER_LOGO", string(""));
        s.description = vm.envOr("KRATER_DESCRIPTION", string(""));
        s.socials = Socials(
            vm.envOr("KRATER_TELEGRAM", string("")),
            vm.envOr("KRATER_TWITTER", string("")),
            vm.envOr("KRATER_DISCORD", string("")),
            vm.envOr("KRATER_WEBSITE", string("")),
            ""
        );
    }

    function _parts() internal view returns (Parts memory p) {
        p.pour = KraterPour(payable(vm.envAddress("KRATER_POUR")));
        p.burn = KraterBurn(payable(vm.envAddress("KRATER_BURN")));
        p.gas = KraterGas(payable(vm.envAddress("KRATER_GAS")));
        p.filler = PourFiller(payable(vm.envAddress("KRATER_FILLER")));
    }
}

/// @notice Step 1: create KraterPour, KraterBurn, KraterGas and PourFiller.
contract DeployKrater is KraterEnv {
    function run() external confirmed returns (Parts memory p) {
        _checkChain();
        Settings memory s = _settings();
        _checkRoles(s);
        _checkLaunch(s); // fail before spending gas if the launch could not follow
        vm.startBroadcast();
        p = _newParts(s);
        vm.stopBroadcast();
        console2.log("Put these in your settings file, but only once they are on the chain:");
        console2.log("KRATER_POUR=%s", address(p.pour));
        console2.log("KRATER_BURN=%s", address(p.burn));
        console2.log("KRATER_GAS=%s", address(p.gas));
        console2.log("KRATER_FILLER=%s", address(p.filler));
    }

    /// @notice Read only: the launch configs `from` .. `to - 1` that are enabled and paired with HYPE, to pick the fee and
    ///         anti-snipe window. Montra had 646 configs on the pinned fork, so look at a part at a time.
    function configs(uint256 from, uint256 to) external view {
        _checkChain();
        ILaunchFactoryState launches = ILaunchFactoryState(_get("factory"));
        uint256 count = launches.configCount();
        console2.log("launch fee (wei):", launches.launchFee());
        console2.log("configs on Montra:", count);
        for (uint256 i = from; i < to && i <= count; ++i) {
            try launches.getConfig(i) returns (LaunchConfig memory c) {
                if (!c.exists || !c.enabled || c.quote != address(0)) continue;
                console2.log("config / total fee pips / anti-snipe seconds:", i, c.totalFeePips, c.earlyBuyFeeWindow);
                console2.log("   supply:", c.baseSupply);
            } catch {}
        }
    }
}

/// @notice Step 2: launch KRATER on Montra with the 80/10/9/1 split. The sender becomes its creator. RUN ONCE.
contract LaunchKrater is KraterEnv {
    function run() external confirmed returns (address token) {
        _checkChain();
        Settings memory s = _settings();
        Parts memory p = _parts();
        _checkRoles(s);
        _checkParts(s, p);
        // The basket is only connected later, but a bad one should stop the launch now.
        _checkBasket(vm.envAddress("KRATER_BASKET"), vm.envUint("KRATER_BASKET_PRICE_WEI"));
        if (vm.envOr("KRATER_TOKEN", address(0)) != address(0)) revert Bad("KRATER_TOKEN is set: KRATER was launched");
        vm.startBroadcast(s.creator);
        token = _launchToken(s, p);
        vm.stopBroadcast();
        _checkToken(s, p, token);
        console2.log("Check the sent transaction succeeded and its TokenLaunched event names this token, then set:");
        console2.log("KRATER_TOKEN=%s", token);
    }
}

/// @notice Step 3, read only: checks the launched token, rehearses the two Safe transactions and prints them.
contract SafeCallsKrater is KraterEnv {
    function run() external {
        _checkChain();
        Settings memory s = _settings();
        Parts memory p = _parts();
        _checkRoles(s);
        _checkParts(s, p);
        address token = vm.envAddress("KRATER_TOKEN");
        address basket = vm.envAddress("KRATER_BASKET");
        uint256 price = vm.envUint("KRATER_BASKET_PRICE_WEI");
        _checkBasket(basket, price);
        (address hook, bytes32 poolId) = _checkToken(s, p, token);

        bytes memory wire =
            abi.encodeCall(KraterPour.wire, (hook, poolId, token, address(p.burn), address(p.gas)));
        bytes memory name = abi.encodeCall(KraterPour.proposeBasket, (basket, price));
        // Rehearsal only: nothing here is sent.
        vm.startPrank(s.admin);
        p.pour.wire(hook, poolId, token, address(p.burn), address(p.gas));
        p.pour.proposeBasket(basket, price);
        vm.stopPrank();

        console2.log("In the Safe, send these two, in this order, to KraterPour with value 0:");
        console2.log("to:", address(p.pour));
        console2.log("1. wire, data:");
        console2.logBytes(wire);
        console2.log("2. proposeBasket (the first basket is used at once), data:");
        console2.logBytes(name);
    }
}

/// @notice Step 4, read only: is everything connected as planned?
contract CheckKrater is KraterEnv {
    function run() external {
        _checkChain();
        Settings memory s = _settings();
        Parts memory p = _parts();
        _checkRoles(s);
        _checkParts(s, p);
        address token = vm.envAddress("KRATER_TOKEN");
        (address hook, bytes32 poolId) = _checkToken(s, p, token);
        if (p.pour.krater() != token || address(p.pour.hook()) != hook || p.pour.launchPoolId() != poolId) {
            revert Bad("KraterPour is not connected to this token");
        }
        if (p.pour.burner() != address(p.burn) || p.pour.gasTank() != address(p.gas)) revert Bad("wrong helpers");
        if (address(p.filler.pour()) != address(p.pour)) revert Bad("filler belongs to another contract");
        if (p.pour.basket() != vm.envAddress("KRATER_BASKET")) revert Bad("wrong basket");
        if (p.pour.nextBasket() != address(0)) revert Bad("a basket change is waiting");
        if (p.pour.lastPrice() != vm.envUint("KRATER_BASKET_PRICE_WEI") && p.pour.sales() == 0) {
            revert Bad("wrong basket price");
        }
        console2.log("All connections match.");
        console2.log("Put KraterPour's address where the bot reads KRATER_POUR, and the token in web/src/site.js.");
    }
}
