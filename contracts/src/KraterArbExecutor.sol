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

/// @title KraterArbExecutor
/// @notice Atomic mint/redeem arbitrage for Montra Composites with the team's own capital. It is not for user funds.
///         Unaudited. See docs/adr/0005-atomic-executor.md for trust assumptions and limits.
/// @dev Swaps go only to the immutable PoolManager. Pool hooks must be zero or known to Montra's registry.
///      The only other calls are to a factory-confirmed composite, its assets (balanceOf, transfer, approve) and WHYPE.
///      No delegatecall, no upgrade path, no caller-supplied call target or calldata.
///
///      Roles. `owner` (intended: a Safe; immutable, rotate signers inside the Safe) does everything. `operator` (the
///      keeper's hot key) can only call the two routes. `guardian` can only pause and revoke the operator.
///
///      WHYPE TRUST. WHYPE is an upgradeable (EIP-1967) proxy that this contract does not control. The profit check
///      and the caps read WHYPE.balanceOf, so a hostile implementation can report a false balance, defeat the profit
///      check and let a losing trade pass. Nothing on-chain here detects that. The keeper must watch WHYPE for
///      `Upgraded` events, stop trading and have the guardian or owner pause.
contract KraterArbExecutor {
    /// @dev One pool step. A path is ordered from native HYPE towards the token.
    struct Hop {
        address currency; // the currency on the far side from HYPE
        uint24 fee;
        int24 tickSpacing;
        address hooks;
        uint128 limit; // selling: minimum output of this hop. Buying: maximum input of this hop.
    }

    struct Leg {
        Hop[] path; // empty only for the WHYPE asset
        uint256 assetLimit; // redeem: minimum asset received. Mint: maximum asset paid in.
    }

    /// @dev Buy shares in the composite pool, redeem them, sell the assets.
    struct BuyRedeem {
        address composite;
        uint128 hypeIn;
        uint128 minShares;
        uint256 skipMask; // 0 unless an asset is frozen; a skipped slice is forfeited
        bool harvest; // harvest the composite's claim legs before redeeming
        Leg[] legs; // one per composite asset, in assets() order
        uint256 minProfit;
        uint256 deadline; // block.timestamp
    }

    /// @dev Buy the assets, mint shares, sell the shares in the composite pool.
    struct MintSell {
        address composite;
        uint128 shares;
        uint128 minHypeOut;
        Leg[] legs;
        uint256 minProfit;
        uint256 deadline;
    }

    struct Sale {
        Hop[] path;
        uint256 amount;
    }

    struct Purchase {
        Hop[] path;
        uint256 amount;
    }

    uint8 private constant BUY_SHARES = 1;
    uint8 private constant SELL = 2;
    uint8 private constant BUY_ASSETS = 3;

    uint24 public constant SHARE_POOL_FEE = 3000;
    int24 public constant SHARE_POOL_TICK_SPACING = 60;
    uint256 public constant MAX_HOPS = 3;
    uint256 private constant ELYSIUM_MAINNET = 99901;
    uint256 private constant ELYSIUM_TESTNET = 99801;

    uint160 private constant MIN_SQRT_PRICE_LIMIT = 4295128739 + 1;
    uint160 private constant MAX_SQRT_PRICE_LIMIT = 1461446703485210103287273052203988822378723970342 - 1;

    address public immutable owner;
    IPoolManager public immutable poolManager;
    ICompositeFactory public immutable factory;
    IMontraRegistry public immutable registry;
    IWrappedNative public immutable whype;

    address public guardian;
    bool public paused;
    /// @notice May call the two routes and nothing else. Zero: no operator.
    address public operator;
    /// @notice Composites the routes accept. Empty at deployment. The factory is permissionless, so a composite can
    ///         hold hostile assets: the owner reviews a recipe before allowing it.
    mapping(address => bool) public allowedComposite;
    /// @notice Most HYPE-equivalent one call may spend acquiring shares or assets.
    uint256 public perTradeCap;
    /// @notice Most HYPE-equivalent all calls may spend per fixed UTC day (by block.timestamp).
    uint256 public dailyCap;
    uint256 public capDay;
    uint256 public spentToday;

    bool private locked;
    bytes32 private expectedCallback;

    event Executed(address indexed composite, bool indexed mintSide, uint256 shares, uint256 spent, uint256 profit);
    event PauseSet(bool paused);
    event GuardianSet(address guardian);
    event OperatorSet(address operator);
    event CompositeSet(address indexed composite, bool allowed);
    event CapsSet(uint256 perTradeCap, uint256 dailyCap);

    error NotOwner();
    error NotGuardian();
    error NotTrader();
    error NotAllowed(address composite);
    error ZeroMinProfit();
    error MissingAssetLimit(address asset);
    error WrongChain(uint256 chainId);
    error NoCode(address dependency);
    error IsPaused();
    error Reentrancy();
    error Expired();
    error NotComposite();
    error BadLegs();
    error BadPath();
    error UnknownHook(address hook);
    error BadCallback();
    error PartialFill();
    error HopLimit(address currency, uint256 got, uint256 limit);
    error AssetLimit(address asset, uint256 got, uint256 limit);
    error BalanceMismatch(address token, uint256 expected, uint256 got);
    error SharesTooFew(uint256 got, uint256 minimum);
    error PerTradeCap(uint256 spent, uint256 cap);
    error DailyCap(uint256 spent, uint256 cap);
    error ProfitTooSmall(uint256 startValue, uint256 endValue, uint256 minProfit);
    error TokenCallFailed(address token);
    error NativeSendFailed();
    error UnexpectedSender();
    error ZeroAddress();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyOwnerOrGuardian() {
        if (msg.sender != owner && msg.sender != guardian) revert NotGuardian();
        _;
    }

    modifier onlyTrader() {
        if (msg.sender != owner && msg.sender != operator) revert NotTrader();
        _;
    }

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    modifier trading(uint256 deadline, uint256 minProfit) {
        if (paused) revert IsPaused();
        if (block.timestamp > deadline) revert Expired();
        if (minProfit == 0) revert ZeroMinProfit();
        _;
    }

    constructor(
        address owner_,
        address guardian_,
        IPoolManager poolManager_,
        ICompositeFactory factory_,
        IMontraRegistry registry_,
        uint256 perTradeCap_,
        uint256 dailyCap_
    ) {
        if (block.chainid != ELYSIUM_MAINNET && block.chainid != ELYSIUM_TESTNET) {
            revert WrongChain(block.chainid);
        }
        if (owner_ == address(0)) revert ZeroAddress();
        _requireCode(address(poolManager_));
        _requireCode(address(factory_));
        _requireCode(address(registry_));
        address wrapped = factory_.wrapped();
        _requireCode(wrapped);
        owner = owner_;
        guardian = guardian_;
        poolManager = poolManager_;
        factory = factory_;
        registry = registry_;
        whype = IWrappedNative(wrapped);
        perTradeCap = perTradeCap_;
        dailyCap = dailyCap_;
    }

    /// @dev Kept to immutable comparisons so it stays cheap for senders that forward little gas.
    receive() external payable {
        if (msg.sender != address(poolManager) && msg.sender != address(whype) && msg.sender != owner) {
            revert UnexpectedSender();
        }
    }

    // ------------------------------------------------------------------ routes

    /// @notice Buy shares below value, redeem, sell the assets. Reverts unless HYPE + WHYPE grows by `minProfit`.
    function buyAndRedeem(BuyRedeem calldata p)
        external
        onlyTrader
        nonReentrant
        trading(p.deadline, p.minProfit)
        returns (uint256 profit)
    {
        address[] memory assets = _assetsOf(p.composite, p.legs);
        if (p.skipMask >> assets.length != 0) revert BadLegs();
        uint256 startValue = hypeValue();

        if (p.harvest) _harvest(p.composite);

        uint256 sharesBefore = _balance(p.composite);
        _unlock(abi.encode(BUY_SHARES, abi.encode(p.composite, p.hypeIn, p.minShares)));
        uint256 shares = _balance(p.composite) - sharesBefore;
        if (shares < p.minShares || shares == 0) revert SharesTooFew(shares, p.minShares);
        uint256 spent = _charge(startValue);

        Sale[] memory sales = _redeem(p, assets, shares);
        _expectBalance(p.composite, sharesBefore);
        _unlock(abi.encode(SELL, abi.encode(sales)));

        profit = _requireProfit(startValue, p.minProfit);
        emit Executed(p.composite, false, shares, spent, profit);
    }

    /// @notice Buy the assets, mint, sell shares above cost. Reverts unless HYPE + WHYPE grows by `minProfit`.
    function mintAndSell(MintSell calldata p)
        external
        onlyTrader
        nonReentrant
        trading(p.deadline, p.minProfit)
        returns (uint256 profit)
    {
        address[] memory assets = _assetsOf(p.composite, p.legs);
        uint256 startValue = hypeValue();

        // mint() harvests first, which changes the amounts per share: harvest here so previewMint is current.
        _harvest(p.composite);
        uint256[] memory amounts = IComposite(p.composite).previewMint(p.shares);
        if (amounts.length != assets.length) revert BadLegs();

        _buyAssets(p.legs, assets, amounts);

        uint256 sharesBefore = _balance(p.composite);
        _mint(p.composite, p.shares, assets, amounts);
        _expectBalance(p.composite, sharesBefore + p.shares);
        uint256 spent = _charge(startValue);

        Sale[] memory sales = new Sale[](1);
        sales[0].path = new Hop[](1);
        sales[0].path[0] = Hop(p.composite, SHARE_POOL_FEE, SHARE_POOL_TICK_SPACING, address(0), p.minHypeOut);
        sales[0].amount = p.shares;
        _unlock(abi.encode(SELL, abi.encode(sales)));
        _expectBalance(p.composite, sharesBefore);

        profit = _requireProfit(startValue, p.minProfit);
        emit Executed(p.composite, true, p.shares, spent, profit);
    }

    /// @notice Native HYPE plus WHYPE held. Other tokens count as zero.
    function hypeValue() public view returns (uint256) {
        return address(this).balance + whype.balanceOf(address(this));
    }

    // ------------------------------------------------------------------ admin

    function pause() external onlyOwnerOrGuardian {
        paused = true;
        emit PauseSet(true);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit PauseSet(false);
    }

    function setGuardian(address guardian_) external onlyOwner {
        guardian = guardian_;
        emit GuardianSet(guardian_);
    }

    function setOperator(address operator_) external onlyOwner {
        operator = operator_;
        emit OperatorSet(operator_);
    }

    function revokeOperator() external onlyOwnerOrGuardian {
        operator = address(0);
        emit OperatorSet(address(0));
    }

    function setComposite(address composite, bool allowed) external onlyOwner {
        allowedComposite[composite] = allowed;
        emit CompositeSet(composite, allowed);
    }

    function setCaps(uint256 perTradeCap_, uint256 dailyCap_) external onlyOwner {
        perTradeCap = perTradeCap_;
        dailyCap = dailyCap_;
        emit CapsSet(perTradeCap_, dailyCap_);
    }

    /// @notice Send native HYPE to the owner. Works while paused.
    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        (bool ok,) = owner.call{value: amount}("");
        if (!ok) revert NativeSendFailed();
    }

    /// @notice Send any ERC-20 (WHYPE, shares, dust) to the owner. Works while paused.
    function rescue(address token, uint256 amount) external onlyOwner nonReentrant {
        _tokenCall(token, abi.encodeWithSignature("transfer(address,uint256)", owner, amount));
    }

    // ------------------------------------------------------------------ v4 callback

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        // Only the PoolManager, and only for the exact payload this contract just handed to unlock().
        if (msg.sender != address(poolManager) || expectedCallback != keccak256(data)) revert BadCallback();
        expectedCallback = bytes32(0);

        (uint8 kind, bytes memory payload) = abi.decode(data, (uint8, bytes));
        if (kind == BUY_SHARES) {
            (address composite, uint128 hypeIn, uint128 minShares) = abi.decode(payload, (address, uint128, uint128));
            Hop memory hop = Hop(composite, SHARE_POOL_FEE, SHARE_POOL_TICK_SPACING, address(0), minShares);
            uint256 out = _swapExactIn(address(0), composite, hop, hypeIn);
            _payNative(hypeIn);
            poolManager.take(composite, address(this), out);
        } else if (kind == SELL) {
            _sell(abi.decode(payload, (Sale[])));
        } else {
            _buy(abi.decode(payload, (Purchase[])));
        }
        return "";
    }

    // ------------------------------------------------------------------ internals

    function _unlock(bytes memory data) private {
        expectedCallback = keccak256(data);
        poolManager.unlock(data);
        // A PoolManager that returns without calling back would leave this set.
        if (expectedCallback != bytes32(0)) revert BadCallback();
    }

    function _assetsOf(address composite, Leg[] calldata legs) private view returns (address[] memory assets) {
        if (!allowedComposite[composite]) revert NotAllowed(composite);
        if (!factory.isComposite(composite)) revert NotComposite();
        assets = IComposite(composite).assets();
        if (assets.length != legs.length) revert BadLegs();
        for (uint256 i; i < assets.length; ++i) {
            Hop[] calldata path = legs[i].path;
            if (assets[i] == address(whype)) {
                if (path.length != 0) revert BadPath();
            } else if (path.length == 0 || path.length > MAX_HOPS || path[path.length - 1].currency != assets[i]) {
                revert BadPath();
            }
        }
    }

    function _harvest(address composite) private {
        uint256 mask = IComposite(composite).claimMask();
        if (mask != 0) IComposite(composite).harvest(mask);
    }

    /// @dev Redeems and returns the sales to make. Only what redeem delivered is sold, never earlier inventory.
    ///      With a skipMask, previewRedeem is not called (a frozen asset's balanceOf can revert inside it), so every
    ///      unskipped leg needs a nonzero assetLimit: it is then the only check on what redeem delivers.
    function _redeem(BuyRedeem calldata p, address[] memory assets, uint256 shares)
        private
        returns (Sale[] memory sales)
    {
        uint256 n = assets.length;
        uint256[] memory expected;
        if (p.skipMask == 0) {
            expected = IComposite(p.composite).previewRedeem(shares);
            if (expected.length != n) revert BadLegs();
        }
        uint256[] memory before = new uint256[](n);
        uint256[] memory minOut = new uint256[](n);
        uint256 count;
        for (uint256 i; i < n; ++i) {
            minOut[i] = p.legs[i].assetLimit;
            // A skipped (frozen) asset is not touched at all.
            if (_skipped(p.skipMask, i)) continue;
            if (p.skipMask != 0 && minOut[i] == 0) revert MissingAssetLimit(assets[i]);
            before[i] = _balance(assets[i]);
        }

        IComposite(p.composite).redeem(shares, address(this), p.skipMask, minOut);

        sales = new Sale[](n);
        for (uint256 i; i < n; ++i) {
            if (_skipped(p.skipMask, i)) continue;
            uint256 got = _balance(assets[i]) - before[i];
            // Fee-on-transfer or otherwise short delivery.
            if (p.skipMask == 0 && got < expected[i]) revert BalanceMismatch(assets[i], expected[i], got);
            if (got < minOut[i]) revert AssetLimit(assets[i], got, minOut[i]);
            if (got == 0) continue;
            if (assets[i] == address(whype)) {
                whype.withdraw(got);
            } else {
                sales[count].path = p.legs[i].path;
                sales[count].amount = got;
                ++count;
            }
        }
        assembly {
            mstore(sales, count)
        }
    }

    function _buyAssets(Leg[] calldata legs, address[] memory assets, uint256[] memory amounts) private {
        uint256 n = assets.length;
        Purchase[] memory buys = new Purchase[](n);
        uint256[] memory before = new uint256[](n);
        uint256 count;
        for (uint256 i; i < n; ++i) {
            if (amounts[i] > legs[i].assetLimit) revert AssetLimit(assets[i], amounts[i], legs[i].assetLimit);
            if (assets[i] == address(whype) || amounts[i] == 0) continue;
            before[i] = _balance(assets[i]);
            buys[count].path = legs[i].path;
            buys[count].amount = amounts[i];
            ++count;
        }
        assembly {
            mstore(buys, count)
        }
        _unlock(abi.encode(BUY_ASSETS, abi.encode(buys)));

        for (uint256 i; i < n; ++i) {
            if (amounts[i] == 0) continue;
            if (assets[i] == address(whype)) {
                uint256 held = whype.balanceOf(address(this));
                if (held < amounts[i]) whype.deposit{value: amounts[i] - held}();
            } else {
                uint256 got = _balance(assets[i]) - before[i];
                if (got != amounts[i]) revert BalanceMismatch(assets[i], amounts[i], got);
            }
        }
    }

    /// @dev Exact approvals, reset to zero straight after.
    function _mint(address composite, uint256 shares, address[] memory assets, uint256[] memory amounts) private {
        for (uint256 i; i < assets.length; ++i) {
            if (amounts[i] != 0) _approve(assets[i], composite, amounts[i]);
        }
        IComposite(composite).mint(shares, address(this), amounts);
        for (uint256 i; i < assets.length; ++i) {
            if (amounts[i] != 0) _approve(assets[i], composite, 0);
        }
    }

    function _sell(Sale[] memory sales) private {
        uint256 hypeOut;
        for (uint256 i; i < sales.length; ++i) {
            Hop[] memory path = sales[i].path;
            uint256 amount = sales[i].amount;
            for (uint256 j = path.length; j != 0; --j) {
                address next = j == 1 ? address(0) : path[j - 2].currency;
                amount = _swapExactIn(path[j - 1].currency, next, path[j - 1], amount);
            }
            hypeOut += amount;
            _payToken(path[path.length - 1].currency, sales[i].amount);
        }
        if (hypeOut != 0) poolManager.take(address(0), address(this), hypeOut);
    }

    function _buy(Purchase[] memory buys) private {
        uint256 hypeIn;
        for (uint256 i; i < buys.length; ++i) {
            Hop[] memory path = buys[i].path;
            uint256 amount = buys[i].amount;
            for (uint256 j = path.length; j != 0; --j) {
                address prev = j == 1 ? address(0) : path[j - 2].currency;
                amount = _swapExactOut(prev, path[j - 1].currency, path[j - 1], amount);
            }
            hypeIn += amount;
            poolManager.take(path[path.length - 1].currency, address(this), buys[i].amount);
        }
        if (hypeIn != 0) _payNative(hypeIn);
    }

    function _swapExactIn(address tokenIn, address tokenOut, Hop memory hop, uint256 amountIn)
        private
        returns (uint256 amountOut)
    {
        if (amountIn > uint128(type(int128).max)) revert PartialFill();
        (uint256 paid, uint256 received) = _swap(tokenIn, tokenOut, hop, -int256(amountIn));
        if (paid != amountIn) revert PartialFill();
        if (received < hop.limit) revert HopLimit(tokenOut, received, hop.limit);
        return received;
    }

    function _swapExactOut(address tokenIn, address tokenOut, Hop memory hop, uint256 amountOut)
        private
        returns (uint256 amountIn)
    {
        if (amountOut > uint128(type(int128).max)) revert PartialFill();
        (uint256 paid, uint256 received) = _swap(tokenIn, tokenOut, hop, int256(amountOut));
        if (received != amountOut) revert PartialFill();
        if (paid > hop.limit) revert HopLimit(tokenIn, paid, hop.limit);
        return paid;
    }

    function _swap(address tokenIn, address tokenOut, Hop memory hop, int256 amountSpecified)
        private
        returns (uint256 paid, uint256 received)
    {
        if (tokenIn == tokenOut) revert BadPath();
        if (hop.hooks != address(0) && !registry.isKnownHook(hop.hooks)) revert UnknownHook(hop.hooks);
        bool zeroForOne = tokenIn < tokenOut;
        PoolKey memory key = PoolKey(
            zeroForOne ? tokenIn : tokenOut, zeroForOne ? tokenOut : tokenIn, hop.fee, hop.tickSpacing, hop.hooks
        );
        int256 delta = poolManager.swap(
            key, SwapParams(zeroForOne, amountSpecified, zeroForOne ? MIN_SQRT_PRICE_LIMIT : MAX_SQRT_PRICE_LIMIT), ""
        );
        int128 amount0 = int128(delta >> 128);
        int128 amount1 = int128(delta);
        (int128 inDelta, int128 outDelta) = zeroForOne ? (amount0, amount1) : (amount1, amount0);
        if (inDelta > 0 || outDelta < 0) revert PartialFill();
        paid = uint256(-int256(inDelta));
        received = uint256(int256(outDelta));
    }

    function _payNative(uint256 amount) private {
        poolManager.sync(address(0));
        uint256 paid = poolManager.settle{value: amount}();
        if (paid != amount) revert BalanceMismatch(address(0), amount, paid);
    }

    function _payToken(address token, uint256 amount) private {
        uint256 before = _balance(token);
        poolManager.sync(token);
        _tokenCall(token, abi.encodeWithSignature("transfer(address,uint256)", address(poolManager), amount));
        // Exactly the amount sold leaves this contract: a surcharge would eat into earlier inventory.
        _expectBalance(token, before - amount);
        uint256 paid = poolManager.settle();
        if (paid != amount) revert BalanceMismatch(token, amount, paid);
    }

    function _approve(address token, address spender, uint256 amount) private {
        _tokenCall(token, abi.encodeWithSignature("approve(address,uint256)", spender, amount));
    }

    /// @dev Accepts tokens that return nothing; rejects false, reverts and addresses without code.
    function _tokenCall(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length == 0 ? token.code.length == 0 : !abi.decode(ret, (bool)))) {
            revert TokenCallFailed(token);
        }
    }

    function _balance(address token) private view returns (uint256) {
        return IERC20Minimal(token).balanceOf(address(this));
    }

    function _expectBalance(address token, uint256 expected) private view {
        uint256 got = _balance(token);
        if (got != expected) revert BalanceMismatch(token, expected, got);
    }

    function _requireCode(address dependency) private view {
        if (dependency.code.length == 0) revert NoCode(dependency);
    }

    function _skipped(uint256 mask, uint256 i) private pure returns (bool) {
        return (mask >> i) & 1 != 0;
    }

    function _charge(uint256 startValue) private returns (uint256 spent) {
        uint256 nowValue = hypeValue();
        spent = startValue > nowValue ? startValue - nowValue : 0;
        if (spent > perTradeCap) revert PerTradeCap(spent, perTradeCap);
        uint256 day = block.timestamp / 1 days;
        if (day != capDay) {
            capDay = day;
            spentToday = 0;
        }
        spentToday += spent;
        if (spentToday > dailyCap) revert DailyCap(spentToday, dailyCap);
    }

    function _requireProfit(uint256 startValue, uint256 minProfit) private view returns (uint256) {
        uint256 endValue = hypeValue();
        if (endValue < startValue + minProfit) revert ProfitTooSmall(startValue, endValue, minProfit);
        return endValue - startValue;
    }
}
