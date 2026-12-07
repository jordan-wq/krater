// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {PoolKey, SwapParams} from "../../src/interfaces/IExternal.sol";
import {ModifyLiquidityParams} from "../../src/interfaces/IKrater.sol";
import {MockPoolManager} from "./Mocks.sol";

// Test doubles written for Krater. Prices move with trades. Liquidity is treated as full range whatever ticks are given,
// and Uniswap's per-tick liquidity cap is not modelled: the fork tests cover both.

contract PotPoolManager is MockPoolManager {
    uint256 constant Q96 = 2 ** 96;

    struct Cpmm {
        uint160 sqrtP;
        uint128 liquidity;
        uint256 hookFeeBps; // share of the buyer's payment, charged outside the pool price like a launch fee
        int128 due0; // swap fees owed to the next liquidity change
        int128 due1;
    }

    mapping(bytes32 => Cpmm) public pools;
    mapping(bytes32 => bytes32) internal slots;
    mapping(address => mapping(bytes32 => uint128)) public positions;
    int24 public tick = 55217; // reported for every pool
    int24 public lastLower;
    int24 public lastUpper;

    function setTick(PoolKey memory key, int24 t) external {
        tick = t;
        _sync(keccak256(abi.encode(key)));
    }

    function setPool(PoolKey memory key, uint160 sqrtP, uint128 liquidity) public {
        bytes32 id = keccak256(abi.encode(key));
        (pools[id].sqrtP, pools[id].liquidity) = (sqrtP, liquidity);
        _sync(id);
    }

    function setHookFee(PoolKey memory key, uint256 bps) external {
        pools[keccak256(abi.encode(key))].hookFeeBps = bps;
    }

    function setDue(PoolKey memory key, int128 d0, int128 d1) external {
        Cpmm storage p = pools[keccak256(abi.encode(key))];
        (p.due0, p.due1) = (d0, d1);
    }

    function _sync(bytes32 id) internal {
        // Like the real slot0: price, then tick, then fees. The fee bits are filled so the reader has to mask.
        slots[keccak256(abi.encode(id, uint256(6)))] =
            bytes32(uint256(pools[id].sqrtP) | (uint256(uint24(tick)) << 160) | (uint256(0xABCDEF) << 184));
    }

    function extsload(bytes32 slot) external view returns (bytes32) {
        return slots[slot];
    }

    function initialize(PoolKey calldata key, uint160 sqrtP) external returns (int24) {
        bytes32 id = keccak256(abi.encode(key));
        require(pools[id].sqrtP == 0, "initialized");
        pools[id].sqrtP = sqrtP;
        _sync(id);
        return 0;
    }

    function modifyLiquidity(PoolKey calldata key, ModifyLiquidityParams calldata p, bytes calldata)
        external
        returns (int256, int256)
    {
        require(unlocked, "locked");
        require(p.tickLower % 60 == 0 && p.tickUpper % 60 == 0 && p.tickLower < p.tickUpper, "ticks");
        (lastLower, lastUpper) = (p.tickLower, p.tickUpper);
        require(p.liquidityDelta > 0, "removal not modelled");
        bytes32 id = keccak256(abi.encode(key));
        Cpmm storage c = pools[id];
        require(c.sqrtP != 0, "no pool");
        uint256 l = uint256(p.liquidityDelta);
        positions[msg.sender][id] += uint128(l);
        c.liquidity += uint128(l);
        int256 a0 = c.due0 - int256((l * Q96 + c.sqrtP - 1) / c.sqrtP);
        int256 a1 = c.due1 - int256((l * c.sqrtP + Q96 - 1) / Q96);
        (c.due0, c.due1) = (0, 0);
        _account(msg.sender, key.currency0, a0);
        _account(msg.sender, key.currency1, a1);
        return (_pack(a0, a1), 0);
    }

    function swap(PoolKey calldata key, SwapParams calldata p, bytes calldata) external override returns (int256) {
        require(unlocked, "locked");
        bytes32 id = keccak256(abi.encode(key));
        Cpmm storage c = pools[id];
        require(c.sqrtP != 0 && c.liquidity != 0, "no pool");
        uint256 l = c.liquidity;
        uint256 old = c.sqrtP;
        uint256 lp = key.fee == 0x800000 ? 0 : key.fee;
        int256 a0;
        int256 a1;
        if (p.zeroForOne && p.amountSpecified > 0) {
            uint256 out = uint256(p.amountSpecified) * _fill(id) / 10_000;
            uint256 next = old - (out * Q96 + l - 1) / l;
            uint256 paid = (l * Q96 / next - l * Q96 / old + 1) * 1e6 / (1e6 - lp) + 1;
            paid = paid * 10_000 / (10_000 - c.hookFeeBps) + 1;
            c.sqrtP = uint160(next);
            (a0, a1) = (-int256(paid), int256(out));
        } else if (p.zeroForOne) {
            uint256 paid = uint256(-p.amountSpecified);
            uint256 net = paid * (10_000 - c.hookFeeBps) / 10_000 * (1e6 - lp) / 1e6;
            uint256 next = l * Q96 / (l * Q96 / old + net) + 1;
            c.sqrtP = uint160(next);
            (a0, a1) = (-int256(paid), int256(l * (old - next) / Q96));
        } else {
            require(p.amountSpecified < 0, "not modelled");
            uint256 paid = uint256(-p.amountSpecified);
            uint256 next = old + paid * (1e6 - lp) / 1e6 * Q96 / l;
            c.sqrtP = uint160(next);
            (a0, a1) = (int256(l * Q96 / old - l * Q96 / next), -int256(paid));
        }
        _sync(id);
        _account(msg.sender, key.currency0, a0);
        _account(msg.sender, key.currency1, a1);
        return _pack(a0, a1);
    }

    function _fill(bytes32 id) internal view returns (uint256 f) {
        f = prices[id].fillBps;
        if (f == 0) f = 10_000;
    }

    function _pack(int256 a0, int256 a1) internal pure returns (int256) {
        return int256((uint256(uint128(int128(a0))) << 128) | uint256(uint128(int128(a1))));
    }
}

contract MockLaunchHook {
    mapping(bytes32 => address) public recipientOf;
    mapping(bytes32 => address) public quoteOf;
    mapping(bytes32 => PoolKey) internal keys;
    mapping(bytes32 => uint256) public pending;

    function set(bytes32 id, PoolKey memory key, address recipient, address quote) external {
        (keys[id], recipientOf[id], quoteOf[id]) = (key, recipient, quote);
    }

    function poolKey(bytes32 id) external view returns (PoolKey memory) {
        return keys[id];
    }

    function accrue(bytes32 id) external payable {
        pending[id] += msg.value;
    }

    function claim(bytes32 id, address to) external returns (uint256 amount) {
        require(msg.sender == recipientOf[id], "not recipient");
        amount = pending[id];
        pending[id] = 0;
        (bool ok,) = to.call{value: amount}("");
        require(ok, "send");
    }
}

contract MockSplitter {
    MockLaunchHook immutable hook;
    bytes32 immutable id;
    address[] internal to;
    mapping(address => uint256) public owed;

    constructor(MockLaunchHook hook_, bytes32 id_, address a, address b) {
        (hook, id) = (hook_, id_);
        to.push(a);
        to.push(b);
    }

    receive() external payable {}

    function recipients() external view returns (address[] memory) {
        return to;
    }

    function distribute() external returns (uint256 amount) {
        amount = hook.claim(id, address(this));
        owed[to[0]] += amount * 3 / 10;
        owed[to[1]] += amount * 7 / 10;
    }

    function collect(address dst, uint256 amount) external returns (uint256) {
        require(amount != 0, "zero");
        owed[msg.sender] -= amount;
        (bool ok,) = dst.call{value: amount}("");
        require(ok, "send");
        return amount;
    }
}
