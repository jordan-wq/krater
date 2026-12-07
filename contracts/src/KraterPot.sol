// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {
    IComposite,
    ICompositeFactory,
    IERC20Minimal,
    IMontraRegistry,
    IPoolManager,
    IWrappedNative,
    PoolKey,
    SwapParams
} from "./interfaces/IExternal.sol";
import {
    IFeeSplitter,
    ILaunchFees,
    IPoolManagerLiquidity,
    ITotalSupply,
    ModifyLiquidityParams
} from "./interfaces/IKrater.sol";

/// @title KraterPot
/// @notice Collects one launched token's creator fees in HYPE and pays them out slowly: part buys the basket's tokens and
///         sends them into the basket (feed), part becomes liquidity in the basket's own pool (deepen).
///         Unaudited. See docs/adr/0006-krater-eruption-direction.md for the design and its limits.
/// @dev No owner, upgrade, pause or withdraw, and no code that removes liquidity or redirects fees. HYPE leaves only to
///      the PoolManager, to WHYPE and as a capped tip. A basket token that can no longer be bought
///      delays payouts for weeks (see SKIP_AFTER). If no token can be bought, the money stays here for good.
///
///      The deployer (intended: a launcher contract, in the same transaction) calls `wire` once. It chooses the basket
///      and its pools, and nothing here can tell a good token from a worthless one: only trust pots whose wiring you trust.
///
///      Prices: sqrtPriceX96 is tokens per HYPE, so a HIGHER value means a CHEAPER token.
contract KraterPot {
    enum Side {
        Feed,
        Deepen
    }

    /// @dev Pool of native HYPE (currency0) and an asset (currency1). All zero for WHYPE, which is wrapped, not bought.
    struct Pool {
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }

    struct SideState {
        uint256 reserve; // HYPE set aside and not yet spent
        uint256 slice; // most HYPE that can be in use; given back evenly over a SLOT
        uint256 lastSpend;
        uint256 used; // HYPE in use at `lastSpend`
        uint256 usedShares; // the same for shares' worth of tokens
    }

    /// @dev Extremes seen during one bucket.
    struct Reading {
        uint64 bucket;
        uint192 minSupply;
        uint160[8] maxSqrt; // cheapest; length is MAX_ASSETS
        uint160[8] minSqrt; // dearest
    }

    struct Buy {
        uint256 index;
        uint256 amount;
        uint256 floor; // lowest sqrt price allowed after the swap
        uint256 ceiling; // highest sqrt price allowed after the swap
    }

    uint8 private constant BUY = 1;
    uint8 private constant ADD = 2;

    uint256 public constant SLICES = 24;
    uint256 public constant SLOT = 1 hours;
    uint256 public constant IGNITION_GAP = 24 hours;
    uint256 public constant BUCKET = 10 minutes;
    uint256 public constant LOOKBACK = 6;
    uint256 public constant MIN_BUCKETS = 4;
    /// @notice Sqrt price after a buy, against the cheapest-price reference: a token at most about 5% dearer.
    uint256 public constant MIN_SQRT_BPS = 9760;
    /// @notice Deepen only, against the dearest-price reference: a token at most about 10% cheaper.
    uint256 public constant MAX_SQRT_BPS = 10500;
    /// @notice Most paid above the pool price, for pool and launch fees together.
    uint256 public constant MAX_FEE_BPS = 1200;
    uint256 public constant MAX_SUPPLY_JUMP_BPS = 1000;
    /// @notice Most shares' worth of tokens fed at once, as a part of all shares. Given back evenly over a SLOT.
    uint256 public constant MAX_FEED_BPS = 200;
    uint256 public constant MAX_SHARE_PRICE_GAP_BPS = 1200;
    uint256 public constant TIP_BPS = 50;
    uint256 public constant MAX_TIP = 0.005 ether;
    uint256 public constant MIN_SPEND = 0.001 ether;
    uint256 public constant MIN_THRESHOLD = 1 ether;
    /// @notice A token that could not be bought for the basket this long may be left out of feeds.
    uint256 public constant SKIP_AFTER = 14 days;
    /// @notice A deepen side that paid nothing this long may hand its reserve to the feed side.
    uint256 public constant REDIRECT_AFTER = 30 days;
    uint256 public constant MAX_ASSETS = 8;
    uint24 public constant SHARE_POOL_FEE = 3000;
    int24 public constant SHARE_POOL_TICK_SPACING = 60;
    /// @notice The pot's liquidity covers prices about ten billion times above and below the first one. Not the full range:
    ///         at the extreme ticks anyone can use up Uniswap's per-tick limit for almost nothing and block the pot for good.
    int24 public constant HALF_RANGE = 230_400;

    uint160 private constant MIN_SQRT_PRICE_LIMIT = 4295128739 + 1;
    uint256 private constant POOLS_SLOT = 6; // Uniswap v4 PoolManager storage slot of `_pools`
    uint256 private constant RING = 8; // length of `readings`, above LOOKBACK
    uint256 private constant BPS = 10_000;
    uint256 private constant Q96 = 2 ** 96;
    uint256 private constant ELYSIUM_MAINNET = 99901;
    uint256 private constant ELYSIUM_TESTNET = 99801;

    address public immutable deployer;
    IPoolManager public immutable poolManager;
    ICompositeFactory public immutable factory;
    IMontraRegistry public immutable registry;
    IWrappedNative public immutable whype;
    /// @notice HYPE needed to ignite.
    uint256 public immutable threshold;
    /// @notice Part of each ignition that goes to the feed side.
    uint256 public immutable feedBps;

    ILaunchFees public hook;
    bytes32 public launchPoolId;
    address public basket;
    address[] public assets;
    Pool[] public pools;

    SideState[2] public sides;
    uint256 public lastIgnition;
    /// @notice When most of each side's money started waiting.
    uint256[2] public waitingSince;
    /// @notice When a feed last bought each asset, in `assets` order.
    uint256[8] public lastFed;
    /// @notice Assets the last feed left out, as a bit mask. The next one may leave them out without a new wait.
    uint256 public stuck;
    Reading[8] private readings;
    /// @notice Middle of the pot's liquidity range. Set by the first deepen and never changed.
    int24 public centerTick;
    bool private centered;
    /// @notice All liquidity the pot has added to the share pool. It can only grow.
    uint256 public positionLiquidity;

    bool private locked;
    bytes32 private expectedCallback;

    event Wired(address indexed basket, address indexed hook, bytes32 indexed launchPoolId);
    event Collected(uint256 amount);
    event Ignited(uint256 toFeed, uint256 toDeepen);
    event Redirected(uint256 amount);
    event Erupted(Side indexed side, address indexed caller, uint256 shares, uint256 spent, uint256 tip);

    error WrongChain(uint256 chainId);
    error BadSettings();
    error NotDeployer();
    error AlreadyWired();
    error NotWired();
    error UnknownHook(address hook);
    error BadLaunch();
    error BadBasket();
    error BadPools();
    error Reentrancy();
    error TooSoon();
    error NotFull(uint256 has, uint256 needs);
    error OnlyWallets();
    error NoReadings();
    error SharesJumped(uint256 supply, uint256 refSupply);
    error FeedOnly();
    error NotStuck(address asset);
    error FeedTooLarge(uint256 shares, uint256 cap);
    error PriceMoved(address asset, uint256 sqrtPrice, uint256 limit);
    error FeeTooHigh(address asset, uint256 paid, uint256 limit);
    error SharePoolOff(uint256 poolValue, uint256 shareValue);
    error OverBudget(uint256 spent, uint256 budget);
    error TooSmall(uint256 spent);
    error BadFill();
    error ShortDelivery(address token);
    error TokenCallFailed(address token);
    error TipFailed();
    error BadCallback();

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    modifier whenWired() {
        if (basket == address(0)) revert NotWired();
        _;
    }

    /// @dev Borrowed money lasts one transaction, so a call made from inside a contract could show the pot prices and share
    ///      counts that nobody paid for. Wallets with EIP-7702 code can do the same and are refused too.
    modifier onlyWallets() {
        if (msg.sender != tx.origin || msg.sender.code.length != 0) revert OnlyWallets();
        _;
    }

    constructor(
        address deployer_,
        IPoolManager poolManager_,
        ICompositeFactory factory_,
        IMontraRegistry registry_,
        uint128 threshold_,
        uint16 feedBps_
    ) {
        if (block.chainid != ELYSIUM_MAINNET && block.chainid != ELYSIUM_TESTNET) {
            revert WrongChain(block.chainid);
        }
        if (threshold_ < MIN_THRESHOLD || feedBps_ > BPS) revert BadSettings();
        // A side that gets money must be able to spend it: its slice has to reach MIN_SPEND.
        uint256 toFeed = uint256(threshold_) * feedBps_ / BPS;
        uint256 toDeepen = threshold_ - toFeed;
        if ((toFeed != 0 && toFeed / SLICES < MIN_SPEND) || (toDeepen != 0 && toDeepen / SLICES < MIN_SPEND)) {
            revert BadSettings();
        }
        deployer = deployer_;
        poolManager = poolManager_;
        factory = factory_;
        registry = registry_;
        whype = IWrappedNative(factory_.wrapped());
        threshold = threshold_;
        feedBps = feedBps_;
    }

    /// @notice Fees, swap fees and gifts all count towards filling the pot.
    receive() external payable {}

    // ------------------------------------------------------------------ wiring

    /// @notice Set the launch, the basket and one pool per basket asset, in `assets()` order. Once, by the deployer.
    function wire(address hook_, bytes32 launchPoolId_, address basket_, Pool[] calldata pools_) external nonReentrant {
        if (msg.sender != deployer) revert NotDeployer();
        if (basket != address(0)) revert AlreadyWired();
        if (!registry.isKnownHook(hook_)) revert UnknownHook(hook_);
        if (!factory.isComposite(basket_)) revert BadBasket();

        PoolKey memory launch = ILaunchFees(hook_).poolKey(launchPoolId_);
        if (
            ILaunchFees(hook_).quoteOf(launchPoolId_) != address(0) || launch.currency0 != address(0)
                || launch.hooks != hook_ || !_receivesFees(ILaunchFees(hook_).recipientOf(launchPoolId_))
        ) revert BadLaunch();

        address[] memory list = IComposite(basket_).assets();
        if (list.length != pools_.length || list.length > MAX_ASSETS) revert BadPools();
        bool hasLaunched;
        for (uint256 i; i < list.length; ++i) {
            Pool calldata p = pools_[i];
            if (list[i] == address(whype)) {
                if (p.fee != 0 || p.tickSpacing != 0 || p.hooks != address(0)) revert BadPools();
            } else {
                if (p.hooks != address(0) && !registry.isKnownHook(p.hooks)) revert UnknownHook(p.hooks);
                if (list[i] == launch.currency1) {
                    hasLaunched = true;
                    if (p.fee != launch.fee || p.tickSpacing != launch.tickSpacing || p.hooks != launch.hooks) {
                        revert BadPools();
                    }
                }
                if (_sqrtPrice(_key(list[i], p)) == 0) revert BadPools();
            }
            assets.push(list[i]);
            pools.push(p);
        }
        if (!hasLaunched) revert BadBasket();

        hook = ILaunchFees(hook_);
        launchPoolId = launchPoolId_;
        basket = basket_;
        emit Wired(basket_, hook_, launchPoolId_);
    }

    function _receivesFees(address recipient) private view returns (bool) {
        if (recipient == address(this)) return true;
        if (recipient.code.length == 0) return false;
        address[] memory to = IFeeSplitter(recipient).recipients();
        for (uint256 i; i < to.length; ++i) {
            if (to[i] == address(this)) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ filling

    /// @notice Bring waiting creator fees into the pot.
    function collect() external nonReentrant whenWired returns (uint256 amount) {
        uint256 before = address(this).balance;
        address recipient = hook.recipientOf(launchPoolId);
        if (recipient == address(this)) {
            hook.claim(launchPoolId, address(this));
        } else {
            IFeeSplitter(recipient).distribute();
            uint256 owed = IFeeSplitter(recipient).owed(address(this));
            if (owed != 0) IFeeSplitter(recipient).collect(address(this), owed);
        }
        amount = address(this).balance - before;
        emit Collected(amount);
    }

    /// @notice HYPE counting towards the next ignition.
    function filling() public view returns (uint256) {
        return address(this).balance - sides[0].reserve - sides[1].reserve;
    }

    /// @notice Set everything in a full pot aside for paying out. Anything a side has not spent yet is added to its new reserve.
    function ignite() external nonReentrant whenWired {
        if (lastIgnition != 0 && block.timestamp < lastIgnition + IGNITION_GAP) revert TooSoon();
        uint256 has = filling();
        if (has < threshold) revert NotFull(has, threshold);
        lastIgnition = block.timestamp;
        uint256 toFeed = has * feedBps / BPS;
        _addReserve(0, toFeed);
        _addReserve(1, has - toFeed);
        emit Ignited(toFeed, has - toFeed);
    }

    function _addReserve(uint256 side, uint256 amount) private {
        SideState storage s = sides[side];
        // The wait goes on only if at least half of the new reserve was already waiting. Leftovers do not count.
        if (s.reserve < amount) waitingSince[side] = block.timestamp;
        s.reserve += amount;
        s.slice = s.reserve / SLICES;
        if (s.slice < 2 * MIN_SPEND) s.slice = 2 * MIN_SPEND; // keeps a small reserve spendable
    }

    /// @notice Give the feed side a deepen reserve that has been stuck for REDIRECT_AFTER, for example because a basket token
    ///         is frozen and no shares can be minted. The money still only goes to the basket.
    function redirect() external nonReentrant whenWired {
        SideState storage s = sides[1];
        uint256 amount = s.reserve;
        if (amount == 0 || !_waited(1, s.lastSpend, REDIRECT_AFTER)) revert TooSoon();
        s.reserve = 0;
        _addReserve(0, amount);
        emit Redirected(amount);
    }

    function _waited(uint256 side, uint256 last, uint256 time) private view returns (bool) {
        uint256 since = waitingSince[side];
        return block.timestamp >= (last > since ? last : since) + time;
    }

    // ------------------------------------------------------------------ readings

    /// @notice Record prices and the share count for the current bucket. Only the extremes are kept, so extra readings
    ///         in a bucket can make payouts wait but cannot make the pot accept a dearer price. Plain wallets only.
    function record() external nonReentrant whenWired onlyWallets {
        uint256 bucket = block.timestamp / BUCKET;
        Reading storage r = readings[bucket % RING];
        bool fresh = r.bucket != bucket;
        uint256 supply = ITotalSupply(basket).totalSupply();
        if (supply > type(uint192).max) supply = type(uint192).max;
        if (fresh) r.bucket = uint64(bucket);
        if (fresh || supply < r.minSupply) r.minSupply = uint192(supply);
        uint256 n = assets.length;
        for (uint256 i; i < n; ++i) {
            if (assets[i] == address(whype)) continue;
            uint160 p = _sqrtPrice(_key(assets[i], pools[i]));
            if (fresh || p > r.maxSqrt[i]) r.maxSqrt[i] = p;
            if (fresh || p < r.minSqrt[i]) r.minSqrt[i] = p;
        }
    }

    /// @notice Medians over the last full buckets. With an even count each leans to the side that makes the pot wait.
    /// @return ready false if fewer than MIN_BUCKETS of the last LOOKBACK full buckets have a reading
    /// @return cheapest median of each bucket's highest sqrt price, per asset (0 for WHYPE), or that of the newest full
    ///         bucket with a reading or of the current bucket if higher. After a fall the old, dearer price then stops
    ///         counting at the next reading. In return, one false low price makes payouts wait for up to two buckets,
    ///         or longer if no one records after it
    /// @return dearest median of each bucket's lowest sqrt price, per asset (0 for WHYPE)
    /// @return supply median of each bucket's lowest share count
    function references()
        public
        view
        returns (bool ready, uint160[] memory cheapest, uint160[] memory dearest, uint256 supply)
    {
        uint256 n = assets.length;
        cheapest = new uint160[](n);
        dearest = new uint160[](n);
        uint256 current = block.timestamp / BUCKET;
        uint256[] memory found = new uint256[](LOOKBACK);
        uint256 k;
        for (uint256 b = current - LOOKBACK; b < current; ++b) {
            if (readings[b % RING].bucket == b) found[k++] = b % RING;
        }
        if (k < MIN_BUCKETS) return (false, cheapest, dearest, 0);
        ready = true;

        uint256[] memory v = new uint256[](k);
        for (uint256 j; j < k; ++j) {
            v[j] = readings[found[j]].minSupply;
        }
        supply = _sorted(v)[(k - 1) / 2];
        for (uint256 i; i < n; ++i) {
            for (uint256 j; j < k; ++j) {
                v[j] = readings[found[j]].maxSqrt[i];
            }
            uint256 floor = v[k - 1]; // the newest, read before sorting
            Reading storage open = readings[current % RING];
            if (open.bucket == current && open.maxSqrt[i] > floor) floor = open.maxSqrt[i];
            uint256 median = _sorted(v)[k / 2];
            cheapest[i] = uint160(floor > median ? floor : median);
            for (uint256 j; j < k; ++j) {
                v[j] = readings[found[j]].minSqrt[i];
            }
            dearest[i] = uint160(_sorted(v)[(k - 1) / 2]);
        }
    }

    function _sorted(uint256[] memory v) private pure returns (uint256[] memory) {
        for (uint256 i = 1; i < v.length; ++i) {
            for (uint256 j = i; j > 0 && v[j - 1] > v[j]; --j) {
                (v[j - 1], v[j]) = (v[j], v[j - 1]);
            }
        }
        return v;
    }

    // ------------------------------------------------------------------ paying out

    /// @notice HYPE a side may spend now.
    function available(Side side) public view returns (uint256) {
        SideState storage s = sides[uint256(side)];
        uint256 used = _stillUsed(s.used, s.slice, s.lastSpend);
        uint256 left = used < s.slice ? s.slice - used : 0;
        return left < s.reserve ? left : s.reserve;
    }

    /// @dev `limit` is given back evenly over a SLOT, and everything once a whole SLOT has passed.
    function _stillUsed(uint256 used, uint256 limit, uint256 since) private view returns (uint256) {
        uint256 elapsed = block.timestamp - since;
        uint256 back = limit * elapsed / SLOT;
        return elapsed >= SLOT || back >= used ? 0 : used - back;
    }

    /// @notice Pay out part or all of a slice. The caller picks a size in shares and gets a small tip. Reverts, so the
    ///         slice waits, when readings are missing or a price, fee or share count looks wrong. Plain wallets only.
    /// @param shares how many shares' worth of the basket's tokens to buy
    /// @param skip feed only: assets to leave out, as a bit mask. Each must have gone unbought for SKIP_AFTER, or have been
    ///        left out before and not bought since
    /// @return total HYPE spent, tip included
    function erupt(Side side, uint256 shares, uint256 skip)
        external
        nonReentrant
        whenWired
        onlyWallets
        returns (uint256 total)
    {
        (bool ready, uint160[] memory cheapest, uint160[] memory dearest, uint256 refSupply) = references();
        if (!ready) revert NoReadings();

        SideState storage s = sides[uint256(side)];
        uint256 budget = available(side);
        s.used = _stillUsed(s.used, s.slice, s.lastSpend);

        uint256 spent;
        if (side == Side.Feed) {
            uint256 supply = ITotalSupply(basket).totalSupply();
            if (supply * BPS > refSupply * (BPS + MAX_SUPPLY_JUMP_BPS)) revert SharesJumped(supply, refSupply);
            uint256 cap = supply * MAX_FEED_BPS / BPS;
            uint256 usedShares = _stillUsed(s.usedShares, cap, s.lastSpend) + shares;
            if (usedShares > cap) revert FeedTooLarge(usedShares, cap);
            s.usedShares = usedShares;
            spent = _feed(shares, skip, cheapest);
        } else {
            if (skip != 0) revert FeedOnly();
            spent = _deepen(shares, cheapest, dearest);
        }

        uint256 tip = spent * TIP_BPS / BPS;
        if (tip > MAX_TIP) tip = MAX_TIP;
        total = spent + tip;
        if (total > budget) revert OverBudget(total, budget);
        if (total < MIN_SPEND) revert TooSmall(total);
        s.lastSpend = block.timestamp;
        s.used += total;
        s.reserve -= total;
        emit Erupted(side, msg.sender, shares, total, tip);
        (bool ok,) = msg.sender.call{value: tip}("");
        if (!ok) revert TipFailed();
    }

    /// @dev Works out the amounts itself, as previewMint does, because previewMint fails when any one asset is broken.
    function _feed(uint256 shares, uint256 skip, uint160[] memory cheapest) private returns (uint256 spent) {
        uint256 n = assets.length;
        uint256 supply = ITotalSupply(basket).totalSupply();
        uint256[] memory amounts = new uint256[](n);
        uint256[] memory before = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            if (skip >> i & 1 != 0) {
                if (stuck >> i & 1 == 0 && !_waited(0, lastFed[i], SKIP_AFTER)) revert NotStuck(assets[i]);
            } else {
                before[i] = IERC20Minimal(assets[i]).balanceOf(basket);
                amounts[i] = (before[i] * shares + supply - 1) / supply;
            }
        }
        stuck = skip;
        (spent,) = _acquire(amounts, basket, cheapest, new uint160[](0));
        for (uint256 i; i < n; ++i) {
            if (amounts[i] == 0) continue;
            lastFed[i] = block.timestamp;
            if (assets[i] == address(whype)) {
                _tokenCall(assets[i], abi.encodeWithSignature("transfer(address,uint256)", basket, amounts[i]));
            }
            if (IERC20Minimal(assets[i]).balanceOf(basket) < before[i] + amounts[i]) revert ShortDelivery(assets[i]);
        }
    }

    function _deepen(uint256 shares, uint160[] memory cheapest, uint160[] memory dearest)
        private
        returns (uint256 spent)
    {
        // mint() harvests first, which raises the amounts per share: harvest here so previewMint is current.
        uint256 mask = IComposite(basket).claimMask();
        if (mask != 0) IComposite(basket).harvest(mask);
        uint256[] memory amounts = _amounts(shares);
        uint256 value;
        (spent, value) = _acquire(amounts, address(this), cheapest, dearest);
        _mint(shares, amounts);

        PoolKey memory key = PoolKey(address(0), basket, SHARE_POOL_FEE, SHARE_POOL_TICK_SPACING, address(0));
        uint256 sqrtP = _sqrtPrice(key);
        if (sqrtP == 0) {
            sqrtP = _sqrt((shares << 128) / value) << 32;
            IPoolManagerLiquidity(address(poolManager)).initialize(key, uint160(sqrtP));
        }
        uint256 poolValue = _valueAt(shares, sqrtP);
        uint256 gap = poolValue > value ? poolValue - value : value - poolValue;
        if (gap * BPS > value * MAX_SHARE_PRICE_GAP_BPS) revert SharePoolOff(poolValue, value);
        if (!centered) {
            centered = true;
            // The tick sits right above the price in slot0.
            centerTick = int24(uint24(uint256(_slot0(key)) >> 160)) / SHARE_POOL_TICK_SPACING * SHARE_POOL_TICK_SPACING;
        }

        // Shares from swap fees or gifts are used too, but never more than were just minted, so that a large gift
        // cannot push every call over its budget.
        uint256 held = IERC20Minimal(basket).balanceOf(address(this));
        uint256 use = held < 2 * shares ? held : 2 * shares;
        // The full-range formula. The pot's range needs slightly less of both, and the rest stays in the pot.
        uint256 liquidity = use * Q96 / sqrtP;
        spent += abi.decode(_unlock(abi.encode(ADD, abi.encode(key, liquidity))), (uint256));
    }

    function _amounts(uint256 shares) private view returns (uint256[] memory amounts) {
        amounts = IComposite(basket).previewMint(shares);
        if (amounts.length != assets.length) revert BadBasket();
    }

    /// @dev Buys `amounts` from the fixed pools, delivered to `to`. WHYPE is wrapped and stays here.
    /// @return spent HYPE paid, fees included
    /// @return value the same tokens at the pools' prices after the buys, without fees
    function _acquire(uint256[] memory amounts, address to, uint160[] memory cheapest, uint160[] memory dearest)
        private
        returns (uint256 spent, uint256 value)
    {
        uint256 n = amounts.length;
        Buy[] memory buys = new Buy[](n);
        uint256 count;
        uint256 wrap;
        for (uint256 i; i < n; ++i) {
            if (amounts[i] == 0) continue;
            if (assets[i] == address(whype)) {
                wrap = amounts[i];
                continue;
            }
            buys[count++] = Buy(
                i,
                amounts[i],
                uint256(cheapest[i]) * MIN_SQRT_BPS / BPS,
                dearest.length == 0 ? type(uint256).max : uint256(dearest[i]) * MAX_SQRT_BPS / BPS
            );
        }
        assembly {
            mstore(buys, count)
        }
        (spent, value) = abi.decode(_unlock(abi.encode(BUY, abi.encode(to, buys))), (uint256, uint256));
        if (wrap != 0) {
            whype.deposit{value: wrap}();
            spent += wrap;
            value += wrap;
        }
    }

    /// @dev Exact approvals, reset to zero straight after.
    function _mint(uint256 shares, uint256[] memory amounts) private {
        uint256 before = IERC20Minimal(basket).balanceOf(address(this));
        for (uint256 i; i < amounts.length; ++i) {
            if (amounts[i] != 0) _approve(assets[i], amounts[i]);
        }
        IComposite(basket).mint(shares, address(this), amounts);
        for (uint256 i; i < amounts.length; ++i) {
            if (amounts[i] != 0) _approve(assets[i], 0);
        }
        if (IERC20Minimal(basket).balanceOf(address(this)) < before + shares) revert ShortDelivery(basket);
    }

    // ------------------------------------------------------------------ v4 callback

    function _unlock(bytes memory data) private returns (bytes memory ret) {
        expectedCallback = keccak256(data);
        ret = poolManager.unlock(data);
        // A PoolManager that returns without calling back would leave this set.
        if (expectedCallback != bytes32(0)) revert BadCallback();
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        // Only the PoolManager, and only for the exact payload this contract just handed to unlock().
        if (msg.sender != address(poolManager) || expectedCallback != keccak256(data)) revert BadCallback();
        expectedCallback = bytes32(0);
        (uint8 kind, bytes memory payload) = abi.decode(data, (uint8, bytes));
        if (kind == BUY) {
            (address to, Buy[] memory buys) = abi.decode(payload, (address, Buy[]));
            uint256 spent;
            uint256 value;
            for (uint256 i; i < buys.length; ++i) {
                (uint256 paid, uint256 worth) = _buy(buys[i], to);
                spent += paid;
                value += worth;
            }
            _payNative(spent);
            return abi.encode(spent, value);
        }
        (PoolKey memory key, uint256 liquidity) = abi.decode(payload, (PoolKey, uint256));
        return abi.encode(_add(key, liquidity));
    }

    function _buy(Buy memory b, address to) private returns (uint256 paid, uint256 worth) {
        address asset = assets[b.index];
        PoolKey memory key = _key(asset, pools[b.index]);
        if (b.amount > uint128(type(int128).max)) revert BadFill();
        int256 delta = poolManager.swap(key, SwapParams(true, int256(b.amount), MIN_SQRT_PRICE_LIMIT), "");
        int256 in0 = int128(delta >> 128);
        int256 out1 = int128(delta);
        if (in0 >= 0 || out1 != int256(b.amount)) revert BadFill();
        paid = uint256(-in0);

        uint256 sqrtP = _sqrtPrice(key);
        if (sqrtP < b.floor) revert PriceMoved(asset, sqrtP, b.floor);
        if (sqrtP > b.ceiling) revert PriceMoved(asset, sqrtP, b.ceiling);
        // Launch fees are charged outside the pool price, so the price alone does not show what was paid.
        worth = _valueAt(b.amount, sqrtP);
        uint256 limit = worth * (BPS + MAX_FEE_BPS) / BPS + 1000; // 1000 wei for rounding on dust amounts
        if (paid > limit) revert FeeTooHigh(asset, paid, limit);
        poolManager.take(asset, to, b.amount);
    }

    /// @dev The only liquidity change in this contract, and it can only add.
    function _add(PoolKey memory key, uint256 liquidity) private returns (uint256 hypePaid) {
        if (liquidity == 0 || liquidity > uint128(type(int128).max)) revert BadFill();
        (int256 delta,) = IPoolManagerLiquidity(address(poolManager))
            .modifyLiquidity(
                key,
                ModifyLiquidityParams(centerTick - HALF_RANGE, centerTick + HALF_RANGE, int256(liquidity), bytes32(0)),
                ""
            );
        positionLiquidity += liquidity;
        // Swap fees earned so far are netted into the delta, so either side can be owed to the pot.
        int256 d0 = int128(delta >> 128);
        int256 d1 = int128(delta);
        if (d0 < 0) {
            hypePaid = uint256(-d0);
            _payNative(hypePaid);
        } else if (d0 > 0) {
            poolManager.take(address(0), address(this), uint256(d0));
        }
        if (d1 < 0) {
            poolManager.sync(key.currency1);
            _tokenCall(
                key.currency1, abi.encodeWithSignature("transfer(address,uint256)", address(poolManager), uint256(-d1))
            );
            poolManager.settle();
        } else if (d1 > 0) {
            poolManager.take(key.currency1, address(this), uint256(d1));
        }
    }

    // ------------------------------------------------------------------ helpers

    function _payNative(uint256 amount) private {
        poolManager.sync(address(0));
        poolManager.settle{value: amount}();
    }

    function _key(address asset, Pool memory p) private pure returns (PoolKey memory) {
        return PoolKey(address(0), asset, p.fee, p.tickSpacing, p.hooks);
    }

    /// @dev Low 160 bits of the pool's slot0. Zero: the pool does not exist.
    function _sqrtPrice(PoolKey memory key) private view returns (uint160) {
        return uint160(uint256(_slot0(key)));
    }

    function _slot0(PoolKey memory key) private view returns (bytes32) {
        bytes32 slot = keccak256(abi.encode(keccak256(abi.encode(key)), POOLS_SLOT));
        return IPoolManagerLiquidity(address(poolManager)).extsload(slot);
    }

    /// @dev HYPE value of `amount` tokens at a sqrt price, without fees.
    function _valueAt(uint256 amount, uint256 sqrtP) private pure returns (uint256) {
        return amount * Q96 / sqrtP * Q96 / sqrtP;
    }

    function _sqrt(uint256 x) private pure returns (uint256 y) {
        y = x;
        for (uint256 z = x / 2 + 1; z < y; z = (x / z + z) / 2) {
            y = z;
        }
    }

    function _approve(address token, uint256 amount) private {
        _tokenCall(token, abi.encodeWithSignature("approve(address,uint256)", basket, amount));
    }

    /// @dev Accepts tokens that return nothing; rejects false, reverts and addresses without code.
    function _tokenCall(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length == 0 ? token.code.length == 0 : !abi.decode(ret, (bool)))) {
            revert TokenCallFailed(token);
        }
    }
}
