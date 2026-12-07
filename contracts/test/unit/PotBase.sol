// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {KraterPot} from "../../src/KraterPot.sol";
import {
    ICompositeFactory,
    IMontraRegistry,
    IPoolManager,
    PoolKey,
    SwapParams
} from "../../src/interfaces/IExternal.sol";
import {MockComposite, MockERC20, MockFactory, MockRegistry, MockWHYPE} from "../mocks/Mocks.sol";
import {MockLaunchHook, PotPoolManager} from "../mocks/PotMocks.sol";

/// @dev One trader that can push prices around, like an attacker or the market.
contract Mover {
    PotPoolManager immutable pm;

    constructor(PotPoolManager pm_) {
        pm = pm_;
    }

    receive() external payable {}

    /// @dev buy: spend `amount` HYPE. Otherwise sell `amount` tokens.
    function trade(PoolKey memory key, bool buy, uint256 amount) external {
        pm.unlock(abi.encode(key, buy, amount));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, bool buy, uint256 amount) = abi.decode(data, (PoolKey, bool, uint256));
        int256 d = pm.swap(key, SwapParams(buy, -int256(amount), 0), "");
        if (buy) {
            pm.sync(address(0));
            pm.settle{value: amount}();
            pm.take(key.currency1, address(this), uint256(int256(int128(d))));
        } else {
            pm.sync(key.currency1);
            MockERC20(key.currency1).transfer(address(pm), amount);
            pm.settle();
            pm.take(address(0), address(this), uint256(int256(int128(d >> 128))));
        }
        return "";
    }
}

/// @dev Basket of a launch token, a plain token and WHYPE. One share is worth about 0.004 HYPE; 20,000 exist.
///      A full pot is 48 HYPE, so each side's hourly slice is 1 HYPE at a 50/50 split.
abstract contract PotBase is Test {
    uint256 constant Q96 = 2 ** 96;
    uint160 constant SQRT_2 = 112_045_541_949_572_279_837_463_876_454; // 2 tokens per HYPE
    uint128 constant THRESHOLD = 48 ether;
    KraterPot.Side constant FEED = KraterPot.Side.Feed;
    KraterPot.Side constant DEEPEN = KraterPot.Side.Deepen;

    PotPoolManager pm;
    MockWHYPE whype;
    MockERC20 token;
    MockERC20 plain;
    MockComposite basket;
    MockFactory factory;
    MockRegistry registry;
    MockLaunchHook hook;
    Mover mover;
    KraterPot pot;
    bytes32 launchId;
    PoolKey tokenKey;
    PoolKey plainKey;
    PoolKey shareKey;
    address caller = makeAddr("caller");
    address stranger = makeAddr("stranger");

    function setUp() public virtual {
        vm.chainId(99901);
        vm.warp(1_800_000_000);
        pm = new PotPoolManager();
        whype = new MockWHYPE();
        (token, plain) = (new MockERC20(), new MockERC20());
        factory = new MockFactory(address(whype));
        registry = new MockRegistry();
        hook = new MockLaunchHook();
        registry.set(address(hook), true);
        mover = new Mover(pm);

        address[] memory assets = new address[](3);
        uint256[] memory units = new uint256[](3);
        (assets[0], assets[1], assets[2]) = (address(token), address(plain), address(whype));
        (units[0], units[1], units[2]) = (1000 ether, 0.002 ether, 0.002 ether);
        basket = new MockComposite(assets, units);
        basket.mint(stranger, 20_000 ether);
        factory.set(address(basket), true);

        tokenKey = PoolKey(address(0), address(token), 0x800000, 200, address(hook));
        plainKey = PoolKey(address(0), address(plain), 3000, 60, address(0));
        shareKey = PoolKey(address(0), address(basket), 3000, 60, address(0));
        launchId = keccak256(abi.encode(tokenKey));
        pm.setHookFee(tokenKey, 200);
        _resetPools();
        token.mint(address(pm), 1e27);
        plain.mint(address(pm), 1e24);
        token.mint(address(mover), 1e27);
        plain.mint(address(mover), 1e24);
        // What 20,000 shares hold.
        token.mint(address(basket), 20_000_000 ether);
        plain.mint(address(basket), 40 ether);
        vm.deal(address(this), address(this).balance + 40 ether);
        whype.deposit{value: 40 ether}();
        whype.transfer(address(basket), 40 ether);
        vm.deal(address(pm), 1e24);
        vm.deal(address(mover), 1e24);

        pot = _newPot(THRESHOLD, 5000);
        hook.set(launchId, tokenKey, address(pot), address(0));
        pot.wire(address(hook), launchId, address(basket), _pools());
    }

    /// @dev Both asset pools 100 HYPE deep: 1,000,000 launch tokens per HYPE, 2 plain tokens per HYPE.
    function _resetPools() internal {
        pm.setPool(tokenKey, uint160(1000 * Q96), 1e23);
        pm.setPool(plainKey, SQRT_2, 141_421_356_237_309_504_880);
    }

    function _newPot(uint128 threshold, uint16 feedBps) internal returns (KraterPot) {
        return new KraterPot(
            address(this),
            IPoolManager(address(pm)),
            ICompositeFactory(address(factory)),
            IMontraRegistry(address(registry)),
            threshold,
            feedBps
        );
    }

    function _pools() internal view returns (KraterPot.Pool[] memory p) {
        p = new KraterPot.Pool[](3);
        p[0] = KraterPot.Pool(0x800000, 200, address(hook));
        p[1] = KraterPot.Pool(3000, 60, address(0));
    }

    /// @dev Readings and payouts come from a plain wallet: sender and transaction origin are the same.
    function _record() internal {
        vm.prank(caller, caller);
        pot.record();
    }

    function _recordHour() internal {
        for (uint256 i; i < 6; ++i) {
            _record();
            skip(10 minutes);
        }
    }

    /// @dev Full pot, ignited, with six good readings.
    function _ready() internal {
        vm.deal(address(pot), THRESHOLD);
        pot.ignite();
        _recordHour();
    }

    function _erupt(KraterPot.Side side, uint256 shares) internal returns (uint256) {
        vm.prank(caller, caller);
        return pot.erupt(side, shares, 0);
    }

    /// @dev Each feed makes a share worth more. Gives the shares that cost what `shares` did at the start.
    function _sized(uint256 shares) internal view returns (uint256) {
        return shares * basket.totalSupply() / (500 * whype.balanceOf(address(basket)));
    }

    function _reserve(KraterPot.Side s) internal view returns (uint256 r) {
        (r,,,,) = pot.sides(uint256(s));
    }

    function _liquidity() internal view returns (uint128) {
        return pm.positions(address(pot), keccak256(abi.encode(shareKey)));
    }
}
