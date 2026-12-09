// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {FeeSlot} from "./FeeSlot.sol";
import {KraterPour} from "./KraterPour.sol";
import {IERC20Minimal, IMontraRegistryGet, IPoolManager, PoolKey, SwapParams} from "./interfaces/IExternal.sol";
import {IBurnable, ILaunchFees, IPoolManagerLiquidity} from "./interfaces/IKrater.sol";

/// @title KraterBurn
/// @notice Takes 10% of KRATER's creator fees in HYPE, buys KRATER from its own pool with it, and burns what it bought.
///         Anyone can make it do so, about every 25 minutes. It has no owner and no settings, and nothing else can leave it.
///         Unaudited. Design and limits: docs/adr/0008-split-and-fast-buying.md.
/// @dev Why a purchase is small: someone can push KRATER's price up right before it and sell right after. Pushing the price up
///      by x costs the pool's fees twice on everything used for it, and earns at most x on the HYPE spent here. It pays from
///      about `maxBuy / fee` HYPE of depth downwards: 12.5 for 0.25 HYPE at Montra's 2%. A launch starts at about 43. A limit
///      that only looks at the price move of the purchase itself would not do: liquidity added at a pushed-up price hides
///      any size. This is about one purchase. Whoever buys ahead of many that wait in line can gain from them, at the risk
///      that the price falls meanwhile. So it should be called every time it can be.
contract KraterBurn is FeeSlot {
    uint256 public constant INTERVAL = 25 minutes;
    uint256 public constant MIN_BUY = 0.01 ether;
    uint256 public constant MAX_BUY = 0.25 ether;
    /// @notice Most the square root of the price may move in one purchase, in 1/100 %. About 2% of the price.
    uint256 public constant MAX_MOVE_BPS = 100;
    /// @notice Most paid above the pool's price after the purchase. Montra's fee is 2%. During the first minutes of a launch it can
    ///         be far higher, and then this contract waits.
    uint256 public constant MAX_FEE_BPS = 500;
    uint160 private constant MIN_SQRT_PRICE_LIMIT = 4295128739 + 1;
    uint256 private constant POOLS_SLOT = 6; // Uniswap v4 PoolManager storage slot of `_pools`
    uint256 private constant BPS = 10_000;
    uint256 private constant Q96 = 2 ** 96;

    KraterPour public immutable pour;
    IPoolManager public immutable poolManager;
    /// @notice Most HYPE for one purchase.
    uint256 public immutable maxBuy;

    uint256 public lastBuy;
    uint256 public totalSpent;
    uint256 public totalBurned;

    bytes32 private expectedCallback;

    event Burned(address indexed caller, uint256 hype, uint256 krater);

    error BadSettings();
    error TooSoon();
    error TooLittle(uint256 has, uint256 needs);
    error BadCallback();
    error BadFill();
    error PriceMoved();
    error FeeTooHigh();
    error CannotBuy();

    constructor(KraterPour pour_, uint256 maxBuy_) {
        if (maxBuy_ < MIN_BUY || maxBuy_ > MAX_BUY) revert BadSettings();
        pour = pour_;
        maxBuy = maxBuy_;
        poolManager = IPoolManager(IMontraRegistryGet(address(pour_.registry())).get("poolManager"));
        if (address(poolManager).code.length == 0) revert BadSettings();
    }

    function _launch() internal view override returns (ILaunchFees, bytes32) {
        if (pour.krater() == address(0)) revert NotReady();
        return (pour.hook(), pour.launchPoolId());
    }

    function collect() external nonReentrant returns (uint256) {
        return _collect();
    }

    /// @notice Buy KRATER with the waiting HYPE, at most `maxBuy` of it, and burn it.
    function buyAndBurn() external onlyWallets nonReentrant returns (uint256 spent, uint256 burned) {
        address krater = pour.krater();
        if (krater == address(0)) revert NotReady();
        if (block.timestamp < lastBuy + INTERVAL) revert TooSoon();
        _tryCollect();
        spent = address(this).balance;
        if (spent > maxBuy) spent = maxBuy;
        // The pool may be thin right above the price: then buy less. Never so little that it only uses up the interval.
        for (;; spent /= 2) {
            if (spent < MIN_BUY) {
                if (address(this).balance < MIN_BUY) revert TooLittle(address(this).balance, MIN_BUY);
                revert CannotBuy();
            }
            try this.buyForSelf(spent) {
                break;
            } catch {}
        }
        lastBuy = block.timestamp;
        // Also what someone sent here.
        burned = IERC20Minimal(krater).balanceOf(address(this));
        uint256 supply = IERC20Minimal(krater).totalSupply();
        IBurnable(krater).burn(burned);
        if (IERC20Minimal(krater).totalSupply() + burned != supply) revert BadFill();
        totalSpent += spent;
        totalBurned += burned;
        emit Burned(msg.sender, spent, burned);
    }

    /// @dev Only for this contract: a purchase that does not work out is undone as a whole.
    function buyForSelf(uint256 amount) external {
        if (msg.sender != address(this)) revert NotReady();
        (ILaunchFees hook, bytes32 id) = _launch();
        bytes memory data = abi.encode(hook.poolKey(id), amount);
        expectedCallback = keccak256(data);
        poolManager.unlock(data);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        // Only the PoolManager, and only for the exact payload this contract just handed to unlock().
        if (msg.sender != address(poolManager) || expectedCallback != keccak256(data)) revert BadCallback();
        expectedCallback = bytes32(0);
        (PoolKey memory key, uint256 amount) = abi.decode(data, (PoolKey, uint256));
        uint256 before = _sqrtPrice(key);
        int256 delta = poolManager.swap(key, SwapParams(true, -int256(amount), MIN_SQRT_PRICE_LIMIT), "");
        int256 in0 = int128(delta >> 128);
        int256 out1 = int128(delta);
        if (in0 != -int256(amount) || out1 <= 0) revert BadFill();
        // The price is KRATER per HYPE, so it falls when KRATER gets dearer.
        uint256 sqrtP = _sqrtPrice(key);
        if (sqrtP * BPS < before * (BPS - MAX_MOVE_BPS)) revert PriceMoved();
        uint256 worth = uint256(out1) * Q96 / sqrtP * Q96 / sqrtP;
        if (worth * BPS < amount * (BPS - MAX_FEE_BPS)) revert FeeTooHigh();
        poolManager.sync(address(0));
        poolManager.settle{value: amount}();
        poolManager.take(key.currency1, address(this), uint256(out1));
        return "";
    }

    function _sqrtPrice(PoolKey memory key) private view returns (uint256) {
        bytes32 slot = keccak256(abi.encode(keccak256(abi.encode(key)), POOLS_SLOT));
        return uint160(uint256(IPoolManagerLiquidity(address(poolManager)).extsload(slot)));
    }
}
