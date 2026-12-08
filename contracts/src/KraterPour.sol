// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {ICompositeFactory, IERC20Minimal, IMontraRegistry, PoolKey} from "./interfaces/IExternal.sol";
import {IFeeSplitter, ILaunchFees} from "./interfaces/IKrater.sol";

/// @title KraterPour
/// @notice Takes part of KRATER's creator fees in HYPE, buys shares of the current season basket with it, and sends those
///         shares to the people who held KRATER. Holders only hold: nothing to deposit, swap, claim or sign.
///         Unaudited. Design and limits: docs/adr/0007-krater-pour.md.
/// @dev One round at a time:
///      1. `open`: the operator posts a list of holders and weights. All waiting HYPE is set aside for it.
///      2. A waiting time, in which anyone can recompute the list and the admin can `cancel` it.
///      3. A sale: anyone can `sell` basket shares to the round. The price offered starts low and rises, so sellers compete
///         and no price feed, pool or route is needed here.
///      4. `send`: anyone can send each holder their part. The bot does it for everyone.
///      HYPE that buys no shares goes to all KRATER holders through Montra's own rewards.
///
///      HYPE leaves only to people who sold shares, or to the KRATER token. Shares leave only to addresses on a list.
///      What must be trusted: the list, the basket and its first price. No code here can tell a right one from a wrong one.
///      The admin alone can name itself operator (after a public wait) and post a list that pays itself. The operator alone
///      can do so if the admin does not cancel in time. The admin alone can pick a bad basket or price (after a public wait).
contract KraterPour {
    struct Round {
        address basket;
        uint64 periodStart; // the list covers holding from here
        uint64 periodEnd; // to here
        uint64 saleStart;
        uint64 saleEnd;
        uint32 season;
        bool settled; // sale over, shares can be sent
        bool cancelled;
        bytes32 root;
        uint128 totalWeight;
        uint128 sentWeight;
        uint128 budget; // HYPE set aside
        uint128 left; // HYPE not spent yet
        uint128 shares; // bought
        uint128 startPrice; // HYPE wei per 1e18 shares
        uint128 endPrice;
        uint128 minHolding; // the rule its list was made with
    }

    /// @notice Public wait before a new season's basket can be used.
    uint256 public constant BASKET_DELAY = 7 days;
    /// @notice A proposed basket or operator that nobody switched to this long after its wait is dropped, so a public wait cannot
    ///         be used up long before.
    uint256 public constant PROPOSAL_EXPIRY = 7 days;
    /// @notice Public wait before a new operator can post lists. Removing one works at once.
    uint256 public constant OPERATOR_DELAY = 3 days;
    /// @notice With no round finished for this long, anyone can give the waiting HYPE to KRATER holders.
    uint256 public constant IDLE_AFTER = 14 days;
    /// @notice A list must run up to at most this long before it is posted.
    uint256 public constant MAX_LIST_AGE = 2 hours;
    /// @notice After a sale that did not fill, the next one may go up to twice as high, at most this many times.
    uint256 public constant MAX_MISSES = 3;
    /// @notice `minHolding` can never be lower, so nobody can flood a list with dust wallets.
    uint256 public constant LOWEST_MIN_HOLDING = 1000 ether;
    /// @notice Montra allows launches with far more tokens. `minHolding` would mean nothing there, and weights would not fit.
    uint256 public constant MAX_SUPPLY = 1_000_000_000 ether;
    uint256 private constant ONE = 1e18;
    uint256 private constant ELYSIUM_MAINNET = 99901;
    uint256 private constant ELYSIUM_TESTNET = 99801;

    ICompositeFactory public immutable factory;
    IMontraRegistry public immutable registry;
    /// @notice Time between posting a list and the sale.
    uint256 public immutable listWait;
    uint256 public immutable saleTime;
    /// @notice Least HYPE in a round. Without it, rounds worth nothing could move the price and use up holding time.
    uint256 public immutable minBudget;

    /// @notice Cancels lists, names the operator and proposes baskets. Meant to be a wallet with several signers.
    address public admin;
    address public pendingAdmin;
    /// @notice Posts lists. Meant to be the bot. Must be a plain wallet.
    address public operator;
    address public nextOperator;
    uint256 public nextOperatorAt;

    /// @notice Average KRATER an address must hold over a round's period to be on its list. It can only go down. The list tool
    ///         applies it: the contract cannot see who held what.
    uint128 public minHolding;

    ILaunchFees public hook;
    bytes32 public launchPoolId;
    address public krater;

    address public basket;
    /// @notice Goes up each time a basket or its price is set.
    uint32 public season;
    /// @notice About what the last filled sale paid, in HYPE wei per 1e18 shares of `basket`.
    uint256 public lastPrice;
    uint256 public misses;
    address public nextBasket;
    uint256 public nextPrice;
    uint256 public nextBasketAt;

    Round[] private _rounds;
    mapping(uint256 => mapping(address => bool)) public sent;
    /// @notice Holding up to here has been paid for.
    uint64 public paidUntil;
    /// @notice When the last round was settled or idle HYPE was given away. Opening and cancelling lists does not move it.
    uint256 public lastSettled;

    bool private locked;

    event Wired(address indexed krater, address indexed hook, bytes32 indexed launchPoolId);
    event AdminProposed(address indexed admin);
    event AdminChanged(address indexed admin);
    event OperatorProposed(address indexed operator, uint256 usableAt);
    event OperatorChanged(address indexed operator);
    event MinHoldingLowered(uint256 minHolding);
    event BasketProposed(address indexed basket, uint256 price, uint256 usableAt);
    event BasketProposalDropped(address indexed basket);
    event BasketChanged(address indexed basket, uint256 price);
    event Collected(uint256 amount);
    event Opened(
        uint256 indexed id,
        address indexed basket,
        uint256 budget,
        bytes32 root,
        uint256 totalWeight,
        uint256 periodStart,
        uint256 periodEnd,
        string list
    );
    event Cancelled(uint256 indexed id);
    event Sold(uint256 indexed id, address indexed seller, uint256 shares, uint256 hype);
    event Settled(uint256 indexed id, uint256 shares, uint256 spent, uint256 unspent);
    event Sent(uint256 indexed id, address indexed holder, uint256 shares);
    event GivenToHolders(uint256 amount);

    error WrongChain(uint256 chainId);
    error BadSettings();
    error NotAdmin();
    error NotOperator();
    error OnlyWallets();
    error AlreadyWired();
    error NotReady();
    error UnknownHook(address hook);
    error BadLaunch();
    error BadBasket();
    error TooSoon();
    error TooOld();
    error RoundRunning();
    error BadList();
    error NotNext(uint256 id, uint256 periodStart);
    error TooLittle(uint256 has, uint256 needs);
    error NothingToShare();
    error TooLate();
    error NotOnSale();
    error NotSettled();
    error TooSmall();
    error WrongProof(address holder);
    error OverTotal();
    error LengthMismatch();
    error ShortDelivery();
    error TokenCallFailed(address token);
    error PaymentFailed();
    error Reentrancy();

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    /// @dev Inside a Uniswap PoolManager callback Montra's collecting quietly brings in nothing, so a contract could open a small
    ///      round, or give idle HYPE away, with the real fees left behind. Wallets with EIP-7702 code could too.
    modifier onlyWallets() {
        if (msg.sender != tx.origin || msg.sender.code.length != 0) revert OnlyWallets();
        _;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    constructor(
        address admin_,
        address operator_,
        ICompositeFactory factory_,
        IMontraRegistry registry_,
        uint256 listWait_,
        uint256 saleTime_,
        uint256 minBudget_,
        uint128 minHolding_
    ) {
        if (block.chainid != ELYSIUM_MAINNET && block.chainid != ELYSIUM_TESTNET) {
            revert WrongChain(block.chainid);
        }
        if (
            admin_ == address(0) || admin_ == operator_ || minHolding_ < LOWEST_MIN_HOLDING
                || minHolding_ > 10_000_000 ether || minBudget_ < 0.01 ether || minBudget_ > 100 ether
                || listWait_ < 1 hours || listWait_ > 7 days || saleTime_ < 1 hours || saleTime_ > 7 days
        ) revert BadSettings();
        admin = admin_;
        operator = operator_;
        factory = factory_;
        registry = registry_;
        listWait = listWait_;
        saleTime = saleTime_;
        minBudget = minBudget_;
        minHolding = minHolding_;
    }

    /// @notice Fees and gifts. Everything that arrives is for holders.
    receive() external payable {}

    // ------------------------------------------------------------------ setup and roles

    /// @notice Connect this contract to KRATER. Once, right after the launch that names it as a fee recipient: holding is
    ///         counted from here.
    /// @param token KRATER. Anyone can launch something that pays this contract, so the right one is named.
    function wire(address hook_, bytes32 launchPoolId_, address token) external onlyAdmin {
        if (krater != address(0)) revert AlreadyWired();
        if (!registry.isKnownHook(hook_)) revert UnknownHook(hook_);
        PoolKey memory key = ILaunchFees(hook_).poolKey(launchPoolId_);
        if (
            ILaunchFees(hook_).quoteOf(launchPoolId_) != address(0) || key.currency0 != address(0)
                || token == address(0) || key.currency1 != token || key.hooks != hook_
                || !_receivesFees(ILaunchFees(hook_).recipientOf(launchPoolId_))
                || IERC20Minimal(token).totalSupply() > MAX_SUPPLY
        ) revert BadLaunch();
        hook = ILaunchFees(hook_);
        launchPoolId = launchPoolId_;
        krater = key.currency1;
        paidUntil = uint64(block.timestamp);
        lastSettled = block.timestamp;
        emit Wired(key.currency1, hook_, launchPoolId_);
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

    function proposeAdmin(address to) external onlyAdmin {
        pendingAdmin = to;
        emit AdminProposed(to);
    }

    function acceptAdmin() external {
        if (msg.sender != pendingAdmin) revert NotAdmin();
        admin = msg.sender;
        pendingAdmin = address(0);
        emit AdminChanged(msg.sender);
    }

    /// @notice Name a new operator, usable after `OPERATOR_DELAY`. Zero removes the operator at once.
    function proposeOperator(address to) external onlyAdmin {
        if (to == address(0)) {
            (operator, nextOperator) = (address(0), address(0));
            emit OperatorChanged(address(0));
            return;
        }
        nextOperator = to;
        nextOperatorAt = block.timestamp + OPERATOR_DELAY;
        emit OperatorProposed(to, nextOperatorAt);
    }

    function useNextOperator() external {
        if (nextOperator == address(0)) revert NotReady();
        if (block.timestamp < nextOperatorAt) revert TooSoon();
        if (block.timestamp > nextOperatorAt + PROPOSAL_EXPIRY) revert TooOld();
        operator = nextOperator;
        nextOperator = address(0);
        emit OperatorChanged(operator);
    }

    /// @notice Let smaller holders in, from the next list on. It can never be raised.
    function lowerMinHolding(uint128 to) external onlyAdmin {
        if (to >= minHolding || to < LOWEST_MIN_HOLDING) revert BadSettings();
        minHolding = to;
        emit MinHoldingLowered(to);
    }

    /// @notice Name the next season's basket and about what one share costs. Usable after `BASKET_DELAY`, the first one at
    ///         once. Rounds already opened keep their basket.
    function proposeBasket(address basket_, uint256 price) external onlyAdmin {
        // The factory's word is the only check: a real Montra basket can still hold worthless tokens.
        if (!factory.isComposite(basket_)) revert BadBasket();
        if (price < 1e6 || price > type(uint96).max) revert BadSettings();
        // A correction for the basket in use stays near what sales paid.
        _checkCorrection(basket_, price);
        nextBasket = basket_;
        nextPrice = price;
        nextBasketAt = basket == address(0) ? block.timestamp : block.timestamp + BASKET_DELAY;
        emit BasketProposed(basket_, price, nextBasketAt);
        if (basket == address(0)) _useNextBasket();
    }

    function dropBasketProposal() external onlyAdmin {
        emit BasketProposalDropped(nextBasket);
        nextBasket = address(0);
    }

    /// @notice Anyone can switch to the proposed basket once its wait is over.
    function useNextBasket() external {
        if (nextBasket == address(0)) revert NotReady();
        if (block.timestamp < nextBasketAt) revert TooSoon();
        if (block.timestamp > nextBasketAt + PROPOSAL_EXPIRY) revert TooOld();
        _checkCorrection(nextBasket, nextPrice);
        _useNextBasket();
    }

    function _checkCorrection(address basket_, uint256 price) private view {
        if (basket_ == basket && (price > lastPrice * 4 || price < lastPrice / 4)) revert BadSettings();
    }

    function _useNextBasket() private {
        basket = nextBasket;
        lastPrice = nextPrice;
        misses = 0;
        ++season;
        nextBasket = address(0);
        emit BasketChanged(basket, lastPrice);
    }

    // ------------------------------------------------------------------ rounds

    /// @notice Bring waiting creator fees in. Anyone can call it. `open` and `giveIdle` do it too.
    function collect() external nonReentrant returns (uint256 amount) {
        if (krater == address(0)) revert NotReady();
        return _collect();
    }

    /// @dev Only for this contract: lets `open` and `giveIdle` go on if collecting fails.
    function collectForSelf() external {
        if (msg.sender != address(this)) revert NotReady();
        _collect();
    }

    function _collect() private returns (uint256 amount) {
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

    function _tryCollect() private {
        try this.collectForSelf() {} catch {}
    }

    /// @notice HYPE that is not set aside for a round.
    function waiting() public view returns (uint256) {
        uint256 n = _rounds.length;
        if (n == 0 || !_running(_rounds[n - 1])) return address(this).balance;
        return address(this).balance - _rounds[n - 1].left;
    }

    function _running(Round storage r) private view returns (bool) {
        return !r.settled && !r.cancelled;
    }

    /// @notice Post a list: how much and how long each address held KRATER from `paidUntil` to `periodEnd`.
    /// @param id The round the list was made for. Its leaves contain it.
    /// @param periodStart Must be `paidUntil`. With `id`, it stops a list made before something changed.
    /// @param root Merkle root of the leaves made by `leaf`.
    /// @param totalWeight Sum of all weights. If it is higher than the real sum, part of the shares is never sent.
    /// @param minHolding_ The rule the list was made with. Must be `minHolding`, which may have been lowered since.
    /// @param list Where the full list can be read.
    function open(
        uint256 id,
        uint64 periodStart,
        uint64 periodEnd,
        bytes32 root,
        uint128 totalWeight,
        uint128 minHolding_,
        string calldata list
    ) external onlyWallets nonReentrant {
        if (msg.sender != operator) revert NotOperator();
        if (krater == address(0) || basket == address(0)) revert NotReady();
        if (id != _rounds.length || periodStart != paidUntil) revert NotNext(_rounds.length, paidUntil);
        if (id != 0 && _running(_rounds[id - 1])) {
            if (block.timestamp < _rounds[id - 1].saleEnd) revert RoundRunning();
            _settle(id - 1);
        }
        if (
            root == bytes32(0) || totalWeight == 0 || bytes(list).length == 0 || periodEnd <= periodStart
                || minHolding_ != minHolding || periodEnd > block.timestamp
                || periodEnd + MAX_LIST_AGE < block.timestamp
        ) revert BadList();
        _tryCollect();
        uint256 budget = address(this).balance;
        if (budget < minBudget) revert TooLittle(budget, minBudget);
        if (budget > type(uint128).max) budget = type(uint128).max;

        Round storage r = _rounds.push();
        r.basket = basket;
        r.season = season;
        r.periodStart = periodStart;
        r.periodEnd = periodEnd;
        r.saleStart = uint64(block.timestamp + listWait);
        r.saleEnd = uint64(block.timestamp + listWait + saleTime);
        r.root = root;
        r.totalWeight = totalWeight;
        r.minHolding = minHolding;
        r.budget = uint128(budget);
        r.left = uint128(budget);
        r.startPrice = uint128(lastPrice / 4);
        r.endPrice = uint128((lastPrice * 3 / 2) << misses);
        emit Opened(id, basket, budget, root, totalWeight, periodStart, periodEnd, list);
        paidUntil = periodEnd;
    }

    /// @notice Drop a wrong list before its sale starts. The HYPE waits for the next one, which covers the same time again.
    function cancel(uint256 id) external onlyAdmin nonReentrant {
        Round storage r = _rounds[id];
        if (!_running(r)) revert NotReady();
        if (block.timestamp >= r.saleStart) revert TooLate();
        r.cancelled = true;
        r.left = 0;
        paidUntil = r.periodStart;
        emit Cancelled(id);
    }

    /// @notice HYPE wei the round pays for 1e18 shares right now. Zero when nothing is on sale.
    function priceOf(uint256 id) public view returns (uint256) {
        Round storage r = _rounds[id];
        if (!_running(r) || block.timestamp < r.saleStart || block.timestamp >= r.saleEnd) return 0;
        return
            r.startPrice + uint256(r.endPrice - r.startPrice) * (block.timestamp - r.saleStart)
                / (r.saleEnd - r.saleStart);
    }

    /// @notice Sell basket shares to a round for HYPE, at `priceOf`. Takes fewer shares if less HYPE is left.
    /// @dev The price never falls during a sale, so the seller gets at least the price they saw.
    function sell(uint256 id, uint256 shares) external nonReentrant returns (uint256 taken, uint256 paid) {
        uint256 price = priceOf(id);
        if (price == 0) revert NotOnSale();
        if (shares > type(uint128).max) shares = type(uint128).max;
        Round storage r = _rounds[id];
        taken = shares;
        paid = shares * price / ONE;
        if (paid >= r.left) {
            paid = r.left;
            taken = (paid * ONE + price - 1) / price;
        }
        if (paid == 0) revert TooSmall();

        r.left -= uint128(paid);
        if (taken > type(uint128).max - r.shares) revert TooSmall();
        r.shares += uint128(taken);
        uint256 had = IERC20Minimal(r.basket).balanceOf(address(this));
        _tokenCall(
            r.basket, abi.encodeWithSignature("transferFrom(address,address,uint256)", msg.sender, address(this), taken)
        );
        if (IERC20Minimal(r.basket).balanceOf(address(this)) != had + taken) revert ShortDelivery();
        emit Sold(id, msg.sender, taken, paid);
        if (r.left == 0) _settle(id);
        (bool ok,) = msg.sender.call{value: paid}("");
        if (!ok) revert PaymentFailed();
    }

    /// @notice End a round whose sale time is over. Anyone can call it.
    function settle(uint256 id) external nonReentrant {
        Round storage r = _rounds[id];
        if (!_running(r)) revert NotReady();
        if (block.timestamp < r.saleEnd) revert TooSoon();
        _settle(id);
    }

    /// @dev At most 1% unspent counts as filled, so leaving a crumb cannot raise the next sale's top price.
    function _settle(uint256 id) private {
        Round storage r = _rounds[id];
        uint256 unspent = r.left;
        uint256 spent = r.budget - unspent;
        r.left = 0;
        r.settled = true;
        lastSettled = block.timestamp;
        bool filled = unspent * 100 <= r.budget;
        if (r.season == season) {
            if (filled) {
                uint256 price = spent * ONE / r.shares;
                // At most double, so one uncontested sale cannot carry the next ones far from the market.
                if (price > lastPrice * 2) price = lastPrice * 2;
                // Never so low that the next sale has no price, never so high that it cannot be stored.
                lastPrice = price < 1e6 ? 1e6 : price > type(uint96).max ? type(uint96).max : price;
                misses = 0;
            } else if (misses < MAX_MISSES) {
                ++misses;
            }
        }
        emit Settled(id, r.shares, spent, unspent);
        // If the token does not take it, it simply waits for the next round: this must never block one.
        if (!filled) _giveToHolders(unspent);
    }

    /// @notice If no round finished for `IDLE_AFTER` and none is running, anyone can give all waiting HYPE to KRATER holders.
    function giveIdle() external onlyWallets nonReentrant {
        if (krater == address(0)) revert NotReady();
        uint256 n = _rounds.length;
        if (n != 0 && _running(_rounds[n - 1])) revert RoundRunning();
        if (block.timestamp < lastSettled + IDLE_AFTER) revert TooSoon();
        _tryCollect();
        if (address(this).balance == 0) revert NothingToShare();
        paidUntil = uint64(block.timestamp);
        lastSettled = block.timestamp;
        if (!_giveToHolders(address(this).balance)) revert PaymentFailed();
    }

    /// @dev HYPE sent straight to a Montra launch token is paid to its holders (fork test).
    function _giveToHolders(uint256 amount) private returns (bool ok) {
        (ok,) = krater.call{value: amount}("");
        if (ok) emit GivenToHolders(amount);
    }

    // ------------------------------------------------------------------ sending

    function leaf(uint256 id, address holder, uint256 weight) public view returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(block.chainid, address(this), id, holder, weight))));
    }

    /// @notice Send holders their shares. Anyone can call it, at any time after the round is settled. Holders already paid
    ///         are skipped, so a batch cannot be spoiled by paying one of them first.
    function send(uint256 id, address[] calldata holders, uint256[] calldata weights, bytes32[][] calldata proofs)
        external
        nonReentrant
    {
        if (holders.length != weights.length || holders.length != proofs.length) revert LengthMismatch();
        Round storage r = _rounds[id];
        if (!r.settled) revert NotSettled();
        for (uint256 i; i < holders.length; ++i) {
            address to = holders[i];
            if (sent[id][to]) continue;
            uint256 weight = weights[i];
            if (!_proven(proofs[i], r.root, leaf(id, to, weight))) revert WrongProof(to);
            if (weight > r.totalWeight - r.sentWeight) revert OverTotal();
            sent[id][to] = true;
            r.sentWeight += uint128(weight);
            uint256 amount = uint256(r.shares) * weight / r.totalWeight;
            if (amount != 0) _tokenCall(r.basket, abi.encodeWithSignature("transfer(address,uint256)", to, amount));
            emit Sent(id, to, amount);
        }
    }

    function _proven(bytes32[] calldata proof, bytes32 root, bytes32 node) private pure returns (bool) {
        for (uint256 i; i < proof.length; ++i) {
            bytes32 p = proof[i];
            node = node < p ? keccak256(bytes.concat(node, p)) : keccak256(bytes.concat(p, node));
        }
        return node == root;
    }

    // ------------------------------------------------------------------ views and helpers

    function rounds() external view returns (uint256) {
        return _rounds.length;
    }

    function round(uint256 id) external view returns (Round memory) {
        return _rounds[id];
    }

    /// @dev Accepts tokens that return nothing; rejects false, reverts and addresses without code.
    function _tokenCall(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length == 0 ? token.code.length == 0 : !abi.decode(ret, (bool)))) {
            revert TokenCallFailed(token);
        }
    }
}
