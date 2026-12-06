// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {KraterArbExecutor} from "../../src/KraterArbExecutor.sol";
import {
    IComposite,
    ICompositeFactory,
    IERC20Minimal,
    IMontraRegistry,
    IPoolManager,
    IWrappedNative,
    PoolKey
} from "../../src/interfaces/IExternal.sol";
import {ForkTrader} from "./ForkTrader.sol";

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
    KraterArbExecutor exec;
    ForkTrader trader;
    address owner = makeAddr("krater-team");
    address operator = makeAddr("krater-operator");
    address guardian = makeAddr("krater-guardian");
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
        exec = new KraterArbExecutor(owner, guardian, pm, factory, IMontraRegistry(REGISTRY), 100 ether, 1000 ether);
        vm.prank(owner);
        exec.setOperator(operator);
        trader = new ForkTrader(pm);
        vm.deal(address(exec), 50 ether);
        vm.deal(address(trader), 1_000_000 ether);
    }

    function _allow(address composite) internal {
        vm.prank(owner);
        exec.setComposite(composite, true);
    }

    modifier onFork() {
        if (!enabled) {
            vm.skip(true);
            return;
        }
        _;
    }

    // ---------- route discovery (test-side mirror of the keeper's rules) ----------

    function _hooklessHop(address token) internal view returns (bool found, KraterArbExecutor.Hop memory hop) {
        uint24[4] memory fees = [uint24(100), 500, 3000, 10000];
        int24[4] memory spacings = [int24(1), 10, 60, 200];
        uint128 best;
        for (uint256 i; i < 4; ++i) {
            bytes32 id = keccak256(abi.encode(address(0), token, fees[i], spacings[i], address(0)));
            (uint160 sqrtP,,,) = IStateView(STATE_VIEW).getSlot0(id);
            if (sqrtP == 0) continue;
            uint128 liq = IStateView(STATE_VIEW).getLiquidity(id);
            if (liq > best) {
                best = liq;
                found = true;
                hop = KraterArbExecutor.Hop(token, fees[i], spacings[i], address(0), 0);
            }
        }
    }

    function _launchKey(address token) internal view returns (bool found, PoolKey memory key) {
        if (token.code.length == 0) return (false, key);
        try ILaunchToken(token).hook() returns (address hook) {
            if (!IMontraRegistry(REGISTRY).isKnownHook(hook)) return (false, key);
            key = ILaunchHook(hook).poolKey(ILaunchToken(token).poolId());
            found = true;
        } catch {}
    }

    /// @dev Path from native HYPE to `token`. `preferHook` takes Montra pools wherever one exists.
    function _path(address token, bool preferHook, uint256 depth)
        internal
        view
        returns (bool ok, KraterArbExecutor.Hop[] memory path)
    {
        if (token == address(0)) return (true, path);
        if (depth == 0 || token == whype) return (false, path);
        (bool hasPlain, KraterArbExecutor.Hop memory plain) = _hooklessHop(token);
        (bool isLaunch, PoolKey memory key) = _launchKey(token);
        if (isLaunch && (preferHook || !hasPlain)) {
            address quote = key.currency0 == token ? key.currency1 : key.currency0;
            (bool leadOk, KraterArbExecutor.Hop[] memory lead) = _path(quote, preferHook, depth - 1);
            if (leadOk) {
                path = new KraterArbExecutor.Hop[](lead.length + 1);
                for (uint256 i; i < lead.length; ++i) {
                    path[i] = lead[i];
                }
                path[lead.length] = KraterArbExecutor.Hop(token, key.fee, key.tickSpacing, key.hooks, 0);
                return (true, path);
            }
        }
        if (hasPlain) {
            path = new KraterArbExecutor.Hop[](1);
            path[0] = plain;
            return (true, path);
        }
    }

    function _sharePath(address composite) internal pure returns (KraterArbExecutor.Hop[] memory path) {
        path = new KraterArbExecutor.Hop[](1);
        path[0] = KraterArbExecutor.Hop(composite, 3000, 60, address(0), 0);
    }

    function _legs(address composite, bool preferHook, bool buying)
        internal
        view
        returns (KraterArbExecutor.Leg[] memory legs, uint256 hookHops, uint256 maxHops)
    {
        address[] memory assets = IComposite(composite).assets();
        legs = new KraterArbExecutor.Leg[](assets.length);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] != whype) {
                (bool ok, KraterArbExecutor.Hop[] memory path) = _path(assets[i], preferHook, 3);
                require(ok, "no route");
                for (uint256 j; j < path.length; ++j) {
                    if (path[j].hooks != address(0)) ++hookHops;
                    if (buying) path[j].limit = type(uint128).max;
                }
                if (path.length > maxHops) maxHops = path.length;
                legs[i].path = path;
            }
            if (buying) legs[i].assetLimit = type(uint256).max;
        }
    }

    // ---------- gap creation ----------

    /// @dev Push the share price up by buying shares with `hypeIn`.
    function _pumpShares(address composite, uint256 hypeIn) internal {
        trader.swap(_sharePath(composite), true, false, hypeIn);
    }

    /// @dev Mint real shares (buying every asset first, which also lifts asset prices), then dump them in the pool.
    function _dumpShares(address composite, uint256 shares, bool preferHook) internal {
        uint256 mask = IComposite(composite).claimMask();
        if (mask != 0) IComposite(composite).harvest(mask);
        address[] memory assets = IComposite(composite).assets();
        uint256[] memory amounts = IComposite(composite).previewMint(shares);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == whype) {
                trader.call(whype, abi.encodeCall(IWrappedNative.deposit, ()), amounts[i]);
            } else {
                (, KraterArbExecutor.Hop[] memory path) = _path(assets[i], preferHook, 3);
                trader.swap(path, true, true, amounts[i]);
            }
            trader.call(assets[i], abi.encodeWithSignature("approve(address,uint256)", composite, amounts[i]), 0);
        }
        trader.call(composite, abi.encodeCall(IComposite.mint, (shares, address(trader), amounts)), 0);
        trader.swap(_sharePath(composite), false, false, shares);
    }

    function _snapshotBalances(address composite) internal view returns (uint256[] memory b) {
        address[] memory assets = IComposite(composite).assets();
        b = new uint256[](assets.length + 1);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] != whype) b[i] = IERC20Minimal(assets[i]).balanceOf(address(exec));
        }
        b[assets.length] = IERC20Minimal(composite).balanceOf(address(exec));
    }

    /// @dev Balances only. Real tokens consume allowance as mint() pulls, so reading zero allowance would pass even
    ///      without the reset: _expectApprovalResets asserts the reset call itself.
    function _assertClean(address composite) internal view {
        address[] memory assets = IComposite(composite).assets();
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] != whype) assertEq(IERC20Minimal(assets[i]).balanceOf(address(exec)), 0, "asset dust");
        }
        assertEq(IERC20Minimal(composite).balanceOf(address(exec)), 0, "share dust");
    }

    function _expectApprovalResets(address composite) internal {
        address[] memory assets = IComposite(composite).assets();
        for (uint256 i; i < assets.length; ++i) {
            // The executor is the only caller that can send approve(composite, 0) during the route.
            vm.expectCall(assets[i], abi.encodeWithSignature("approve(address,uint256)", composite, 0), 1);
        }
    }
}
