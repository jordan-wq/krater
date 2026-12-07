// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {ICompositeFactory, IMontraRegistry, IPoolManager, PoolKey} from "../../src/interfaces/IExternal.sol";
import {ForkTrader, Hop} from "./ForkTrader.sol";

interface IRegistryGet {
    function get(bytes32 key) external view returns (address);
}

interface IStateView {
    function getSlot0(bytes32 id) external view returns (uint160, int24, uint24, uint24);
    function getLiquidity(bytes32 id) external view returns (uint128);
}

interface ILaunchToken {
    function hook() external view returns (address);
    function poolId() external view returns (bytes32);
}

interface ILaunchHook {
    function poolKey(bytes32 id) external view returns (PoolKey memory);
}

abstract contract ForkBase is Test {
    // The one pinned Montra address; everything Montra is resolved from it by name.
    address constant REGISTRY = 0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7;
    // Kinetiq contract-addresses page via docs/ELYSIUM_BRIEF.md (not in Montra's registry).
    address constant STATE_VIEW = 0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE;

    IPoolManager pm;
    ICompositeFactory factory;
    address whype;
    ForkTrader trader;
    bool enabled;

    function setUp() public virtual {
        enabled = vm.envOr("ELYSIUM_FORK", false);
        if (!enabled) return;
        vm.createSelectFork(vm.envOr("ELYSIUM_FORK_URL", string("http://127.0.0.1:8546")));
        assertEq(block.chainid, 99901, "not an Elysium mainnet fork");
        assertGt(REGISTRY.code.length, 0, "registry has no code");
        pm = IPoolManager(IRegistryGet(REGISTRY).get("poolManager"));
        factory = ICompositeFactory(IRegistryGet(REGISTRY).get("compositeFactory"));
        whype = factory.wrapped();
        trader = new ForkTrader(pm);
        vm.deal(address(trader), 1_000_000 ether);
    }

    modifier onFork() {
        if (!enabled) {
            vm.skip(true);
            return;
        }
        _;
    }

    function _launchKey(address token) internal view returns (bool found, PoolKey memory key) {
        if (token.code.length == 0) return (false, key);
        try ILaunchToken(token).hook() returns (address hook) {
            if (!IMontraRegistry(REGISTRY).isKnownHook(hook)) return (false, key);
            key = ILaunchHook(hook).poolKey(ILaunchToken(token).poolId());
            found = true;
        } catch {}
    }

    function _sharePath(address composite) internal pure returns (Hop[] memory path) {
        path = new Hop[](1);
        path[0] = Hop(composite, 3000, 60, address(0));
    }
}
