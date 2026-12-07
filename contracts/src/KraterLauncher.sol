// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {
    ICompositeFactory,
    IERC20Minimal,
    IMontraRegistry,
    IPoolManager,
    IWrappedNative,
    PoolKey,
    SwapParams
} from "./interfaces/IExternal.sol";
import {ILaunchFees, IPoolManagerLiquidity, ModifyLiquidityParams} from "./interfaces/IKrater.sol";
import {
    ICompositeCreate,
    ILaunchFactory,
    IRegistryNames,
    ISplitterShares,
    LaunchConfig,
    LaunchParams,
    Profile
} from "./interfaces/IMontraLaunch.sol";
import {KraterPot} from "./KraterPot.sol";

/// @title KraterLauncher
/// @notice In one transaction: launches a Montra token, makes a basket holding it and listed tokens, opens the basket's
///         pool with liquidity this contract cannot remove, and sets up the pot that receives part of the token's fees.
///         Unaudited. See docs/superpowers/specs/2026-12-06-krater-launcher-design.md.
/// @dev No owner, upgrade or pause, and the token list never changes. This contract is the launch's creator in Montra's
///      records and holds the locked liquidity, and it has no code that uses the creator's rights or removes liquidity.
///
///      Prices: sqrtPriceX96 is tokens per HYPE, so a HIGHER value means a CHEAPER token.
contract KraterLauncher {
    /// @dev A token a basket may hold, and its hookless pool against native HYPE.
    struct Listed {
        address token;
        uint24 fee;
        int24 tickSpacing;
    }

    struct Pick {
        uint256 index; // in the token list
        uint256 bps; // part of the basket
        uint256 minOut;
    }

    struct Request {
        string name;
        string symbol;
        string metadataURI;
        Profile profile;
        string basketName;
        string basketSymbol;
        uint256 configId; // Montra launch config: fee tier and anti-snipe window
        bytes32 salt;
        uint256 seed; // HYPE. Half fills the basket, half goes beside it in the pool
        uint256 tokenBps; // the new token's part of the basket
        uint256 tokenMinOut;
        Pick[] picks; // ascending by index. What is left is the HYPE part
        uint256 skip; // tiny baskets to make first, if someone blocked the next basket addresses. Normally 0
    }

    /// @dev The cheapest price of one listed token seen during one bucket.
    struct Reading {
        uint64 bucket;
        uint160 maxSqrt;
    }

    struct Launch {
        address token;
        address payable pot;
        int24 centerTick;
        uint128 liquidity;
    }

    /// @dev Working values of one launch.
    struct Work {
        address token;
        address basket;
        address payable pot;
        address hook;
        bytes32 launchId;
        uint256 value; // of the whole basket, in HYPE
        uint256 lockedHype;
        uint256 lockedShares;
        address[] assets;
        KraterPot.Pool[] pools;
    }

    uint8 private constant BUY = 1;
    uint8 private constant SEED = 2;
    uint8 private constant FEES = 3;

    uint256 public constant MIN_SEED = 4 ether;
    uint256 public constant MIN_TOKEN_BPS = 2000;
    uint256 public constant MAX_TOKEN_BPS = 5000;
    uint256 public constant MIN_HYPE_BPS = 1000;
    uint256 public constant MIN_PICK_BPS = 500;
    uint256 public constant MAX_PICKS = 6;
    uint256 public constant MAX_FEE_PIPS = 50_000;
    uint16 public constant HOLDER_SHARE = 6000;
    uint16 public constant POT_SHARE = 4000;
    uint16 public constant POT_FEED_BPS = 5000;
    uint256 public constant BUCKET = 10 minutes;
    uint256 public constant LOOKBACK = 6;
    uint256 public constant MIN_BUCKETS = 4;
    /// @notice A listed pool must be able to take a buy of this much HYPE (or the launch's own buy, if larger)...
    uint256 public constant DEPTH = 10 ether;
    /// @notice ...with its sqrt price staying above this part of the cheapest reading: at most about 5% dearer than the last hour.
    uint256 public constant MIN_SQRT_BPS = 9760;
    /// @notice Most the basket may count as worth, against what was spent on it. A large first buy pushes the new token's
    ///         price far above what was paid, and then most shares would not fit in the pool.
    uint256 public constant MAX_VALUE_BPS = 11_500;
    uint256 public constant MAX_SKIP = 32;
    /// @notice If someone opened the basket's pool first, at most this part of the shares may be sold to correct its price.
    uint256 public constant MAX_SOLD_BPS = 1000;
    uint24 public constant SHARE_POOL_FEE = 3000;
    int24 public constant SHARE_POOL_TICK_SPACING = 60;
    /// @notice As in the pot: not the full range, whose outer ticks anyone can block for almost nothing.
    int24 public constant HALF_RANGE = 230_400;

    uint256 private constant POOLS_SLOT = 6; // Uniswap v4 PoolManager storage slot of `_pools`
    uint256 private constant RING = 8; // length of each token's readings, above LOOKBACK
    uint256 private constant SKIP_UNITS = 1e6; // Montra's smallest amount per share
    uint256 private constant FIRST_SHARE = 1 ether; // what Montra mints when a basket is made, a small part of it locked
    uint256 private constant BPS = 10_000;
    uint256 private constant Q96 = 2 ** 96;

    IMontraRegistry public immutable registry;
    IPoolManager public immutable poolManager;
    ICompositeFactory public immutable baskets;
    ILaunchFactory public immutable launchpad;
    IWrappedNative public immutable whype;
    /// @notice keccak256 of KraterPot's creation code, without constructor arguments.
    bytes32 public immutable potCodeHash;

    Listed[] public list;
    /// @notice Launches made here, by basket. Only these pots were set up by these rules.
    mapping(address basket => Launch) public launches;

    mapping(uint256 index => Reading[8]) private readings;

    bool private locked;
    bytes32 private expectedCallback;

    event Launched(
        address indexed sender,
        address indexed token,
        address indexed basket,
        address pot,
        bytes32 launchPoolId,
        uint256 configId,
        uint256 seed,
        uint256 lockedHype,
        uint256 lockedShares
    );
    event FeesSent(address indexed basket, address indexed pot, uint256 hype, uint256 shares);

    error BadList();
    error OnlyWallets();
    error Reentrancy();
    error WrongPotCode();
    error PotFailed();
    error SeedTooSmall();
    error WrongValue(uint256 sent, uint256 needed);
    error BadConfig();
    error BadWeights();
    error BadPicks();
    error NoReadings(address token);
    error PoolTooThin(address token);
    error SeedTooLarge(uint256 value, uint256 limit);
    error TooLittle(address token, uint256 got, uint256 wanted);
    error BadSplit();
    error PoolTaken();
    error UnknownBasket();
    error BadCallback();
    error TokenCallFailed(address token);
    error SendFailed(address to);
    error Probed(bool deep);

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    /// @dev Keeps money borrowed for one transaction away from readings and launches. Wallets with EIP-7702 code are refused too.
    modifier onlyWallets() {
        if (msg.sender != tx.origin || msg.sender.code.length != 0) revert OnlyWallets();
        _;
    }

    /// @param registry_ Montra's registry. Everything else of Montra's is looked up there, once
    /// @param list_ ascending by token address. Nothing here can tell a good token from a worthless one
    constructor(IMontraRegistry registry_, bytes32 potCodeHash_, Listed[] memory list_) {
        registry = registry_;
        poolManager = IPoolManager(IRegistryNames(address(registry_)).get("poolManager"));
        baskets = ICompositeFactory(IRegistryNames(address(registry_)).get("compositeFactory"));
        launchpad = ILaunchFactory(IRegistryNames(address(registry_)).get("factory"));
        whype = IWrappedNative(baskets.wrapped());
        potCodeHash = potCodeHash_;
        address last;
        for (uint256 i; i < list_.length; ++i) {
            Listed memory l = list_[i];
            if (l.token <= last || l.token == address(whype)) revert BadList();
            last = l.token;
            if (_sqrtPrice(_listedKey(l)) == 0) revert BadList();
            list.push(l);
        }
    }

    function listLength() external view returns (uint256) {
        return list.length;
    }

    // ------------------------------------------------------------------ readings

    /// @notice Record the listed tokens' prices for the current 10 minutes. Only the cheapest is kept, so one honest reading
    ///         in a bucket beats any number of inflated ones. Plain wallets only.
    function record() external onlyWallets {
        uint256 bucket = block.timestamp / BUCKET;
        for (uint256 i; i < list.length; ++i) {
            Reading storage q = readings[i][bucket % RING];
            uint160 p = _sqrtPrice(_listedKey(list[i]));
            if (q.bucket != bucket || p > q.maxSqrt) (q.bucket, q.maxSqrt) = (uint64(bucket), p);
        }
    }

    /// @notice Cheapest price of a listed token recorded in the current bucket or the LOOKBACK full ones before it. Zero if
    ///         fewer than MIN_BUCKETS of the full ones have a reading.
    /// @dev Not a median: a launch made while the price is pushed up must fail if anyone recorded the real price in the last
    ///      hour. In return, one false cheap reading holds up launches with that token for about an hour.
    function cheapest(uint256 index) public view returns (uint256 sqrtP) {
        uint256 current = block.timestamp / BUCKET;
        uint256 full;
        for (uint256 b = current - LOOKBACK; b <= current; ++b) {
            Reading memory q = readings[index][b % RING];
            if (q.bucket != b) continue;
            if (b != current) ++full;
            if (q.maxSqrt > sqrtP) sqrtP = q.maxSqrt;
        }
        if (full < MIN_BUCKETS) return 0;
    }

    // ------------------------------------------------------------------ launching

    /// @notice Make everything, or nothing. The seed is spent: no code here gives it back to anyone,
    ///         but trading can recover part of it (see below).
    ///         Anything sent above the seed and Montra's launch fee is returned. Plain wallets only.
    /// @dev A sender can get part of the seed back by trading if the launch buys listed tokens from them at a price they
    ///      pushed up. The readings stop that only if someone honest recorded the real price in the last hour. Recorders
    ///      must be independent and their times hard to predict. With none, a sender can make all the readings, with
    ///      the price false for seconds at a time, and recover around 40% of a large seed.
    /// @param potCode KraterPot's creation code. It is too big to be kept in this contract
    function launch(Request calldata r, bytes calldata potCode)
        external
        payable
        nonReentrant
        onlyWallets
        returns (address token, address basket, address pot)
    {
        if (keccak256(potCode) != potCodeHash) revert WrongPotCode();
        if (r.seed < MIN_SEED) revert SeedTooSmall();
        uint256 fee = launchpad.launchFee();
        if (msg.value < r.seed + fee) revert WrongValue(msg.value, r.seed + fee);

        Work memory w;
        w.pot = _deployPot(potCode, r.seed / 2);
        _launchToken(r, w, fee);
        _fillBasket(r, w);
        KraterPot(w.pot).wire(w.hook, w.launchId, w.basket, w.pools);
        _seedPool(r, w);
        _announce(r, w);

        uint256 extra = msg.value - r.seed - fee;
        _sendNative(w.pot, address(this).balance - extra);
        _sendNative(msg.sender, extra);
        return (w.token, w.basket, w.pot);
    }

    function _deployPot(bytes calldata potCode, uint256 threshold) private returns (address payable pot) {
        bytes memory code = abi.encodePacked(
            potCode, abi.encode(address(this), poolManager, baskets, registry, threshold, uint256(POT_FEED_BPS))
        );
        assembly ("memory-safe") {
            pot := create(0, add(code, 32), mload(code))
        }
        if (pot == address(0)) revert PotFailed();
    }

    /// @dev Also buys the basket's part of the new token, as the launch's own first buy.
    function _launchToken(Request calldata r, Work memory w, uint256 fee) private {
        LaunchConfig memory c = launchpad.getConfig(r.configId);
        if (
            c.quote != address(0) || c.totalFeePips == 0 || c.totalFeePips > MAX_FEE_PIPS || c.earlyBuyFeeWindow == 0
                || c.earlyBuyFeeStartPips == 0
        ) revert BadConfig();
        if (r.tokenBps < MIN_TOKEN_BPS || r.tokenBps > MAX_TOKEN_BPS) revert BadWeights();

        LaunchParams memory p;
        (p.name, p.symbol, p.metadataURI, p.profile) = (r.name, r.symbol, r.metadataURI, r.profile);
        (p.configId, p.supply) = (r.configId, c.baseSupply);
        p.salt = keccak256(abi.encode(msg.sender, r.salt));
        (p.feeRecipients, p.feeShares) = (new address[](2), new uint16[](2));
        (p.feeRecipients[0], p.feeRecipients[1]) = (launchpad.HOLDERS(), w.pot);
        (p.feeShares[0], p.feeShares[1]) = (HOLDER_SHARE, POT_SHARE);
        p.firstBuyAmount = r.seed / 2 * r.tokenBps / BPS;
        p.firstBuyMinOut = r.tokenMinOut;
        (w.token, w.launchId) = launchpad.launch{value: fee + p.firstBuyAmount}(p);
        w.hook = launchpad.getModuleSet(c.moduleSetId).hook;
        // Valued now, before any listed token's code has run: it could move this price for a moment.
        uint256 got = IERC20Minimal(w.token).balanceOf(address(this));
        w.value = _valueAt(got, _sqrtPrice(ILaunchFees(w.hook).poolKey(w.launchId)));
        _checkSplit(w);
    }

    /// @dev Montra records the holders' part under the token's own address.
    function _checkSplit(Work memory w) private view {
        ISplitterShares splitter = ISplitterShares(ILaunchFees(w.hook).recipientOf(w.launchId));
        address[] memory to = splitter.recipients();
        uint16[] memory parts = splitter.shares();
        if (
            to.length != 2 || parts.length != 2 || to[0] != w.token || to[1] != w.pot || parts[0] != HOLDER_SHARE
                || parts[1] != POT_SHARE
        ) revert BadSplit();
    }

    /// @dev Buys the other tokens and makes the basket. Its first share is everything bought.
    function _fillBasket(Request calldata r, Work memory w) private {
        uint256 n = r.picks.length;
        if (n > MAX_PICKS) revert BadPicks();
        w.assets = new address[](n + 2);
        w.pools = new KraterPot.Pool[](n + 2);
        uint256 budget = r.seed / 2;
        uint256 hype = budget - budget * r.tokenBps / BPS;
        uint256 hypeBps = BPS - r.tokenBps;
        for (uint256 i; i < n; ++i) {
            Pick calldata k = r.picks[i];
            if (k.index >= list.length || (i != 0 && k.index <= r.picks[i - 1].index)) revert BadPicks();
            if (k.bps < MIN_PICK_BPS || k.bps + MIN_HYPE_BPS > hypeBps) revert BadWeights();
            hypeBps -= k.bps;
            Listed memory l = list[k.index];
            uint256 amount = budget * k.bps / BPS;
            hype -= amount;
            uint256 ref = cheapest(k.index);
            if (ref == 0) revert NoReadings(l.token);
            _pay(w, l, amount, ref * MIN_SQRT_BPS / BPS, k.minOut);
            _insert(w, i, l.token, KraterPot.Pool(l.fee, l.tickSpacing, address(0)));
        }
        whype.deposit{value: hype}();
        if (r.skip != 0) hype -= _skipBaskets(r.skip);
        w.value += hype;
        if (w.value * BPS > budget * MAX_VALUE_BPS) revert SeedTooLarge(w.value, budget * MAX_VALUE_BPS / BPS);
        KraterPot.Pool memory none;
        _insert(w, n, address(whype), none);
        PoolKey memory launched = ILaunchFees(w.hook).poolKey(w.launchId);
        _insert(w, n + 1, w.token, KraterPot.Pool(launched.fee, launched.tickSpacing, launched.hooks));

        uint256[] memory units = new uint256[](n + 2);
        uint256 rewards;
        for (uint256 i; i < units.length; ++i) {
            address a = w.assets[i];
            units[i] = IERC20Minimal(a).balanceOf(address(this));
            if (a == w.token) rewards = 1 << i;
            _tokenCall(a, abi.encodeWithSignature("approve(address,uint256)", address(baskets), units[i]));
        }
        w.basket = ICompositeCreate(address(baskets)).create(r.basketName, r.basketSymbol, w.assets, units, rewards);
    }

    function _pay(Work memory w, Listed memory l, uint256 amount, uint256 floor, uint256 minOut) private {
        bytes memory args = abi.encode(_listedKey(l), amount, uint160(floor));
        (uint256 got, uint256 value) = abi.decode(_unlock(abi.encode(BUY, args)), (uint256, uint256));
        if (got < minOut) revert TooLittle(l.token, got, minOut);
        w.value += value;
    }

    /// @dev Montra's next basket address depends only on how many baskets there are, so someone can open the pools of the
    ///      next few with HYPE in them (see PoolTaken). Making tiny baskets in the same transaction steps past those.
    ///      Their shares, worth next to nothing, stay here.
    function _skipBaskets(uint256 count) private returns (uint256 used) {
        if (count > MAX_SKIP) revert BadPicks();
        address[] memory a = new address[](1);
        uint256[] memory u = new uint256[](1);
        (a[0], u[0], used) = (address(whype), SKIP_UNITS, count * SKIP_UNITS);
        _tokenCall(a[0], abi.encodeWithSignature("approve(address,uint256)", address(baskets), used));
        for (uint256 i; i < count; ++i) {
            ICompositeCreate(address(baskets)).create("Skipped", "SKIP", a, u, 0);
        }
    }

    /// @dev Keeps the first `count` assets sorted by address, as Montra wants them.
    function _insert(Work memory w, uint256 count, address asset, KraterPot.Pool memory pool) private pure {
        uint256 j = count;
        for (; j != 0 && w.assets[j - 1] > asset; --j) {
            (w.assets[j], w.pools[j]) = (w.assets[j - 1], w.pools[j - 1]);
        }
        (w.assets[j], w.pools[j]) = (asset, pool);
    }

    /// @dev Puts the shares and the other half of the seed in the basket's pool at the basket's value. What does not fit
    ///      goes to the pot, never to the sender.
    function _seedPool(Request calldata r, Work memory w) private {
        PoolKey memory key = _shareKey(w.basket);
        uint160 target = uint160(_sqrt((FIRST_SHARE << 128) / w.value) << 32);
        uint256 shares = IERC20Minimal(w.basket).balanceOf(address(this));
        if (_sqrtPrice(key) == 0) IPoolManagerLiquidity(address(poolManager)).initialize(key, target);
        bytes memory args = abi.encode(key, target, r.seed - r.seed / 2, shares, w.pot);
        int24 center;
        uint128 liquidity;
        (w.lockedHype, w.lockedShares, center, liquidity) =
            abi.decode(_unlock(abi.encode(SEED, args)), (uint256, uint256, int24, uint128));
        launches[w.basket] = Launch(w.token, w.pot, center, liquidity);
        uint256 left = IERC20Minimal(w.basket).balanceOf(address(this));
        if (left != 0) _tokenCall(w.basket, abi.encodeWithSignature("transfer(address,uint256)", w.pot, left));
    }

    function _announce(Request calldata r, Work memory w) private {
        emit Launched(
            msg.sender, w.token, w.basket, w.pot, w.launchId, r.configId, r.seed, w.lockedHype, w.lockedShares
        );
    }

    // ------------------------------------------------------------------ locked liquidity

    /// @notice Send the trading fees earned by a launch's locked liquidity to its pot. Anyone may call.
    function sendFees(address basket) external nonReentrant returns (uint256 hype, uint256 shares) {
        Launch memory l = launches[basket];
        if (l.pot == address(0)) revert UnknownBasket();
        (hype, shares) = abi.decode(
            _unlock(abi.encode(FEES, abi.encode(_shareKey(basket), l.centerTick, l.pot))), (uint256, uint256)
        );
        emit FeesSent(basket, l.pot, hype, shares);
    }

    function _unlock(bytes memory data) private returns (bytes memory) {
        expectedCallback = keccak256(data);
        return poolManager.unlock(data);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager) || expectedCallback != keccak256(data)) revert BadCallback();
        expectedCallback = bytes32(0);
        (uint8 action, bytes memory args) = abi.decode(data, (uint8, bytes));
        if (action == BUY) return _buy(args);
        if (action == SEED) return _seed(args);
        return _fees(args);
    }

    function _buy(bytes memory args) private returns (bytes memory) {
        (PoolKey memory key, uint256 amount, uint160 floor) = abi.decode(args, (PoolKey, uint256, uint160));
        // Try a large buy and undo it. Reading the pool's current liquidity would say little: it can end one tick away.
        try this.probe(key, amount > DEPTH ? amount : DEPTH, floor) {}
        catch (bytes memory why) {
            if (keccak256(why) != keccak256(abi.encodeWithSelector(Probed.selector, true))) {
                revert PoolTooThin(key.currency1);
            }
        }
        (, int256 out) = _swap(key, true, amount, floor);
        _payNative(amount);
        // Valued before `take`, which runs the token's code.
        uint256 value = _valueAt(uint256(out), _sqrtPrice(key));
        poolManager.take(key.currency1, address(this), uint256(out));
        return abi.encode(uint256(out), value);
    }

    /// @notice Only for this contract, and it always reverts: that undoes the swap.
    function probe(PoolKey calldata key, uint256 amount, uint160 floor) external {
        if (msg.sender != address(this)) revert BadCallback();
        (int256 paid,) = _swap(key, true, amount, floor);
        revert Probed(paid == -int256(amount));
    }

    /// @dev The only place that changes liquidity apart from `_fees`, and it can only add.
    function _seed(bytes memory args) private returns (bytes memory) {
        (PoolKey memory key, uint160 target, uint256 hype, uint256 shares, address pot) =
            abi.decode(args, (PoolKey, uint160, uint256, uint256, address));
        int256 d0;
        int256 d1;
        uint160 current = _sqrtPrice(key);
        if (current != target) {
            // Someone opened the pool before the basket existed. They can only have put HYPE in it, so moving the price
            // costs at most some shares, sold for at least their value.
            bool down = current > target;
            (d0, d1) = _swap(key, down, down ? hype : shares * MAX_SOLD_BPS / BPS, target);
            if (_sqrtPrice(key) != target) revert PoolTaken();
        }
        uint256 fromHype = hype * target / Q96;
        uint256 fromShares = uint256(int256(shares) + d1) * Q96 / target;
        // The full-range formula. This range needs slightly less of both.
        uint256 liquidity = fromHype < fromShares ? fromHype : fromShares;
        int24 center = int24(uint24(uint256(_slot0(key)) >> 160)) / SHARE_POOL_TICK_SPACING * SHARE_POOL_TICK_SPACING;
        (int256 a0, int256 a1) = _modify(key, center, liquidity);
        _settle(address(0), d0 + a0, pot);
        _settle(key.currency1, d1 + a1, pot);
        return abi.encode(uint256(-a0), uint256(-a1), center, uint128(liquidity));
    }

    function _fees(bytes memory args) private returns (bytes memory) {
        (PoolKey memory key, int24 center, address pot) = abi.decode(args, (PoolKey, int24, address));
        (int256 d0, int256 d1) = _modify(key, center, 0);
        _settle(address(0), d0, pot);
        _settle(key.currency1, d1, pot);
        return abi.encode(uint256(d0), uint256(d1));
    }

    function _modify(PoolKey memory key, int24 center, uint256 liquidity) private returns (int256, int256) {
        (int256 delta,) = IPoolManagerLiquidity(address(poolManager))
            .modifyLiquidity(
                key,
                ModifyLiquidityParams(
                    center - HALF_RANGE, center + HALF_RANGE, int256(uint256(uint128(liquidity))), bytes32(0)
                ),
                ""
            );
        return (int128(delta >> 128), int128(delta));
    }

    /// @dev Exact input, up to a price limit.
    function _swap(PoolKey memory key, bool hypeIn, uint256 amount, uint160 limit)
        private
        returns (int256 d0, int256 d1)
    {
        int256 delta = poolManager.swap(key, SwapParams(hypeIn, -int256(amount), limit), "");
        return (int128(delta >> 128), int128(delta));
    }

    /// @dev Pay what this contract owes, or send what it is owed to `to`.
    function _settle(address currency, int256 delta, address to) private {
        if (delta > 0) {
            poolManager.take(currency, to, uint256(delta));
        } else if (delta < 0 && currency == address(0)) {
            _payNative(uint256(-delta));
        } else if (delta < 0) {
            poolManager.sync(currency);
            _tokenCall(
                currency, abi.encodeWithSignature("transfer(address,uint256)", address(poolManager), uint256(-delta))
            );
            poolManager.settle();
        }
    }

    // ------------------------------------------------------------------ helpers

    function _payNative(uint256 amount) private {
        poolManager.sync(address(0));
        poolManager.settle{value: amount}();
    }

    function _sendNative(address to, uint256 amount) private {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert SendFailed(to);
    }

    function _listedKey(Listed memory l) private pure returns (PoolKey memory) {
        return PoolKey(address(0), l.token, l.fee, l.tickSpacing, address(0));
    }

    /// @dev HYPE value of `amount` tokens at a sqrt price, without fees.
    function _valueAt(uint256 amount, uint256 sqrtP) private pure returns (uint256) {
        return amount * Q96 / sqrtP * Q96 / sqrtP;
    }

    function _shareKey(address basket) private pure returns (PoolKey memory) {
        return PoolKey(address(0), basket, SHARE_POOL_FEE, SHARE_POOL_TICK_SPACING, address(0));
    }

    /// @dev Low 160 bits of the pool's slot0. Zero: the pool does not exist.
    function _sqrtPrice(PoolKey memory key) private view returns (uint160) {
        return uint160(uint256(_slot0(key)));
    }

    function _slot0(PoolKey memory key) private view returns (bytes32) {
        bytes32 slot = keccak256(abi.encode(keccak256(abi.encode(key)), POOLS_SLOT));
        return IPoolManagerLiquidity(address(poolManager)).extsload(slot);
    }

    function _sqrt(uint256 x) private pure returns (uint256 y) {
        y = x;
        for (uint256 z = x / 2 + 1; z < y; z = (x / z + z) / 2) {
            y = z;
        }
    }

    /// @dev Accepts tokens that return nothing; rejects false, reverts and addresses without code.
    function _tokenCall(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length == 0 ? token.code.length == 0 : !abi.decode(ret, (bool)))) {
            revert TokenCallFailed(token);
        }
    }
}
