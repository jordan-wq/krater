// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {FeeSlot} from "./FeeSlot.sol";
import {ICompositeFactory, IERC20Minimal, IMontraRegistry, PoolKey} from "./interfaces/IExternal.sol";
import {IFeeSplitter, ILaunchFees, IPourPart} from "./interfaces/IKrater.sol";

/// @title KraterPour
/// @notice Takes 80% of KRATER's creator fees in HYPE, buys shares of the season's basket with it every 20 to 30 minutes, and
///         sends those shares to the people who held KRATER, about once a day. Holders only hold: nothing to deposit, swap,
///         claim or sign. The rest: 10% buys and burns KRATER (KraterBurn), 9% team, 1% gas (KraterGas).
///         Unaudited. Design and limits: docs/adr/0008-split-and-fast-buying.md.
/// @dev Two clocks.
///      Buying: anyone can `startSale` once per `saleTime`. Then anyone can `sell` basket shares to this contract. The price
///      offered starts low and rises, so sellers compete and no price feed, pool or route is needed here. HYPE that bought
///      nothing is offered again in the next sale.
///      Paying out: the operator `open`s a round with a list of holders and weights. It gets all shares bought since the last
///      one. After a waiting time, in which anyone can recompute the list and the admin can `cancel` it, anyone can `send`
///      each holder their part.
///
///      HYPE leaves only to people who sold shares, or (if buying stands still for two weeks) to the KRATER token, which pays
///      its holders. Shares leave only to addresses on a list.
///      What must be trusted: the list, the basket and its first price. No code here can tell a right one from a wrong one.
///      The admin alone can name itself operator (after a public wait) and post a list that pays itself. The operator alone
///      can do so if the admin does not cancel in time. The admin alone can pick a bad basket or price (after a public wait).
///      If both are gone for good, shares already bought but not on a list stay here.
contract KraterPour is FeeSlot {
    struct Round {
        address basket;
        uint64 periodStart; // the list covers holding from here
        uint64 periodEnd; // to here
        uint64 readyAt; // shares can be sent from here on
        bool cancelled;
        bytes32 root;
        uint128 totalWeight;
        uint128 sentWeight;
        uint128 shares; // to send
        uint128 spent; // HYPE they cost
        uint128 minHolding; // the rule its list was made with
    }

    struct Sale {
        uint64 start;
        uint64 end;
        uint128 left; // HYPE not spent yet
        uint128 startPrice; // HYPE wei per 1e18 shares
        uint128 endPrice;
    }

    /// @dev Shares of `basket` that are on no list yet.
    struct Bought {
        uint128 shares;
        uint128 spent;
        uint64 since; // the first of them
    }

    /// @dev What sales did since the price was last looked at.
    struct Day {
        uint64 start;
        uint128 spent;
        uint128 shares;
    }

    /// @notice Who gets the creator fees, in 1/100 %. Set for good at the launch. `wire` accepts no other split.
    uint256 public constant POUR_SHARE = 8000;
    uint256 public constant BURN_SHARE = 1000;
    uint256 public constant TEAM_SHARE = 900;
    uint256 public constant GAS_SHARE = 100;

    /// @notice Public wait before a new season's basket can be used.
    uint256 public constant BASKET_DELAY = 7 days;
    /// @notice A proposed basket or operator that nobody switched to this long after its wait is dropped, so a public wait cannot
    ///         be used up long before.
    uint256 public constant PROPOSAL_EXPIRY = 7 days;
    /// @notice Public wait before a new operator can post lists. Removing one works at once.
    uint256 public constant OPERATOR_DELAY = 3 days;
    /// @notice After this long without a day on which most HYPE bought shares, anyone can give the waiting HYPE to holders.
    uint256 public constant IDLE_AFTER = 14 days;
    /// @notice Buying stops when bought shares have waited this long for a list, so they do not pile up if the operator is gone.
    uint256 public constant LIST_OVERDUE = 3 days;
    /// @notice A list must run up to at most this long before it is posted.
    uint256 public constant MAX_LIST_AGE = 2 hours;
    /// @notice The price sales start from changes at most this often. With many sales a day, one uncontested seller could
    ///         otherwise carry it far from the market in hours.
    uint256 public constant PRICE_DAY = 1 days;
    /// @notice After a day on which less than half the HYPE bought shares, sales may go up to twice as high, at most this many times.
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
    /// @notice Time between posting a list and sending.
    uint256 public immutable listWait;
    /// @notice How long a sale lasts, and the least time between the starts of two.
    uint256 public immutable saleTime;
    /// @notice Least HYPE in a sale, and least HYPE spent on a round's shares. Otherwise worthless ones could be made.
    uint256 public immutable minBudget;

    /// @notice Cancels lists, names the operator and proposes baskets. Meant to be a wallet with several signers.
    address public admin;
    address public pendingAdmin;
    /// @notice Posts lists. Meant to be the bot.
    address public operator;
    address public nextOperator;
    uint256 public nextOperatorAt;

    /// @notice Average KRATER an address must hold over a round's period to be on its list. It can only go down. The list tool
    ///         applies it: the contract cannot see who held what.
    uint128 public minHolding;

    ILaunchFees public hook;
    bytes32 public launchPoolId;
    address public krater;
    /// @notice The contracts that get `BURN_SHARE` and `GAS_SHARE`.
    address public burner;
    address public gasTank;

    address public basket;
    /// @notice Goes up each time a basket or its price is set.
    uint32 public season;
    /// @notice About what sales paid on the last good day, in HYPE wei per 1e18 shares of `basket`.
    uint256 public lastPrice;
    uint256 public misses;
    address public nextBasket;
    uint256 public nextPrice;
    uint256 public nextBasketAt;

    /// @notice Number of sales so far. The newest one's id is one less.
    uint256 public sales;
    Sale private _sale;
    Bought private _bought;
    Day private _day;
    /// @notice When a day last ended on which most HYPE bought shares, or idle HYPE was given away.
    uint256 public lastFilled;

    Round[] private _rounds;
    mapping(uint256 => mapping(address => bool)) public sent;
    /// @notice Holding up to here is on a list.
    uint64 public paidUntil;

    event Wired(address indexed krater, address indexed hook, bytes32 indexed launchPoolId);
    event AdminProposed(address indexed admin);
    event AdminChanged(address indexed admin);
    event OperatorProposed(address indexed operator, uint256 usableAt);
    event OperatorChanged(address indexed operator);
    event MinHoldingLowered(uint256 minHolding);
    event BasketProposed(address indexed basket, uint256 price, uint256 usableAt);
    event BasketProposalDropped(address indexed basket);
    event BasketChanged(address indexed basket, uint256 price);
    event SaleStarted(uint256 indexed id, address indexed basket, uint256 budget, uint256 startPrice, uint256 endPrice);
    event Sold(uint256 indexed id, address indexed seller, uint256 shares, uint256 hype);
    event PriceSet(uint256 lastPrice, uint256 misses);
    event Opened(
        uint256 indexed id,
        address indexed basket,
        uint256 shares,
        bytes32 root,
        uint256 totalWeight,
        uint256 periodStart,
        uint256 periodEnd,
        string list
    );
    event Cancelled(uint256 indexed id);
    event Sent(uint256 indexed id, address indexed holder, uint256 shares);
    event GivenToHolders(uint256 amount);

    error WrongChain(uint256 chainId);
    error BadSettings();
    error NotAdmin();
    error NotOperator();
    error AlreadyWired();
    error UnknownHook(address hook);
    error BadLaunch();
    error BadSplit();
    error BadBasket();
    error TooSoon();
    error TooOld();
    error SaleRunning();
    error ListFirst();
    error RoundWaiting();
    error BadList();
    error NotNext(uint256 id, uint256 periodStart);
    error TooLittle(uint256 has, uint256 needs);
    error NothingToShare();
    error TooLate();
    error NotOnSale();
    error TooSmall();
    error WrongProof(address holder);
    error OverTotal();
    error LengthMismatch();
    error ShortDelivery();
    error TokenCallFailed(address token);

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
                || listWait_ < 1 hours || listWait_ > 7 days || saleTime_ < 20 minutes || saleTime_ > 30 minutes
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

    // ------------------------------------------------------------------ setup and roles

    /// @notice Connect this contract to KRATER. Once, right after the launch that names it as a fee recipient: holding is
    ///         counted from here.
    /// @param token KRATER. Anyone can launch something that pays this contract, so the right one is named.
    /// @param burner_ KraterBurn of this contract
    /// @param gasTank_ KraterGas of this contract
    function wire(address hook_, bytes32 launchPoolId_, address token, address burner_, address gasTank_)
        external
        onlyAdmin
    {
        if (krater != address(0)) revert AlreadyWired();
        if (!registry.isKnownHook(hook_)) revert UnknownHook(hook_);
        PoolKey memory key = ILaunchFees(hook_).poolKey(launchPoolId_);
        if (
            ILaunchFees(hook_).quoteOf(launchPoolId_) != address(0) || key.currency0 != address(0)
                || token == address(0) || key.currency1 != token || key.hooks != hook_
                || IERC20Minimal(token).totalSupply() > MAX_SUPPLY
        ) revert BadLaunch();
        _checkSplit(ILaunchFees(hook_).recipientOf(launchPoolId_), burner_, gasTank_);
        hook = ILaunchFees(hook_);
        launchPoolId = launchPoolId_;
        krater = token;
        burner = burner_;
        gasTank = gasTank_;
        paidUntil = uint64(block.timestamp);
        lastFilled = block.timestamp;
        emit Wired(token, hook_, launchPoolId_);
    }

    /// @dev Exactly four parts: this contract, the burner, the gas tank, and one other, the team.
    function _checkSplit(address splitter, address burner_, address gasTank_) private view {
        if (splitter.code.length == 0) revert BadSplit();
        if (IPourPart(burner_).pour() != address(this) || IPourPart(gasTank_).pour() != address(this)) {
            revert BadSplit();
        }
        address[] memory to = IFeeSplitter(splitter).recipients();
        uint16[] memory part = IFeeSplitter(splitter).shares();
        if (to.length != 4 || part.length != 4) revert BadSplit();
        uint256 seen;
        for (uint256 i; i < 4; ++i) {
            (uint256 want, uint256 bit) = to[i] == address(this)
                ? (POUR_SHARE, 1)
                : to[i] == burner_ ? (BURN_SHARE, 2) : to[i] == gasTank_ ? (GAS_SHARE, 4) : (TEAM_SHARE, 8);
            if (part[i] != want) revert BadSplit();
            seen |= bit;
        }
        if (seen != 15) revert BadSplit();
    }

    function _launch() internal view override returns (ILaunchFees, bytes32) {
        if (krater == address(0)) revert NotReady();
        return (hook, launchPoolId);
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
    ///         once. Rounds already opened keep their basket. From then on buying stops until the old shares are on a list that
    ///         can no longer be cancelled, so one list never has two baskets.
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

    /// @notice Anyone can switch to the proposed basket once its wait is over, no sale runs, and every share of the old one is on
    ///         a list that can no longer be cancelled. `startSale` does it too.
    function useNextBasket() external {
        if (nextBasket == address(0)) revert NotReady();
        if (block.timestamp < nextBasketAt) revert TooSoon();
        if (block.timestamp > nextBasketAt + PROPOSAL_EXPIRY) revert TooOld();
        if (block.timestamp < _sale.end) revert SaleRunning();
        _checkAllListed();
        _checkCorrection(nextBasket, nextPrice);
        _useNextBasket();
    }

    /// @notice The proposed basket's wait is over and it has not expired.
    function switchDue() public view returns (bool) {
        return nextBasket != address(0) && block.timestamp >= nextBasketAt
            && block.timestamp <= nextBasketAt + PROPOSAL_EXPIRY;
    }

    function _checkAllListed() private view {
        if (_bought.shares != 0) revert ListFirst();
        if (_roundWaiting()) revert RoundWaiting();
    }

    function _outOfRange(address basket_, uint256 price) private view returns (bool) {
        return basket_ == basket && (price > lastPrice * 4 || price < lastPrice / 4);
    }

    function _checkCorrection(address basket_, uint256 price) private view {
        if (_outOfRange(basket_, price)) revert BadSettings();
    }

    function _useNextBasket() private {
        basket = nextBasket;
        lastPrice = nextPrice;
        misses = 0;
        delete _day;
        ++season;
        nextBasket = address(0);
        emit BasketChanged(basket, lastPrice);
    }

    // ------------------------------------------------------------------ buying

    /// @notice Bring waiting creator fees in. Anyone can call it. `startSale` and `giveIdle` do it too.
    function collect() external nonReentrant returns (uint256 amount) {
        return _collect();
    }

    /// @notice HYPE that is not in a running sale.
    function waiting() external view returns (uint256) {
        return address(this).balance - (block.timestamp < _sale.end ? _sale.left : 0);
    }

    /// @notice Offer all waiting HYPE for basket shares. Anyone can call it, once per `saleTime`.
    function startSale() external onlyWallets nonReentrant returns (uint256 id) {
        if (krater == address(0) || basket == address(0)) revert NotReady();
        if (block.timestamp < _sale.end) revert SaleRunning();
        // Only for shares `open` would accept: a rest too small for a list must not stop buying for good.
        if (_bought.spent >= minBudget && block.timestamp > _bought.since + LIST_OVERDUE) revert ListFirst();
        if (switchDue()) {
            _checkAllListed();
            if (_outOfRange(nextBasket, nextPrice)) {
                // A correction that no longer fits must not stop buying.
                emit BasketProposalDropped(nextBasket);
                nextBasket = address(0);
            } else {
                _useNextBasket();
            }
        }
        _setPrice();
        _tryCollect();
        uint256 budget = address(this).balance;
        if (budget < minBudget) revert TooLittle(budget, minBudget);
        if (budget > type(uint128).max) budget = type(uint128).max;

        id = sales++;
        _sale = Sale({
            start: uint64(block.timestamp),
            end: uint64(block.timestamp + saleTime),
            left: uint128(budget),
            startPrice: uint128(lastPrice / 4),
            endPrice: uint128((lastPrice * 3 / 2) << misses)
        });
        emit SaleStarted(id, basket, budget, _sale.startPrice, _sale.endPrice);
    }

    /// @dev At least half of the HYPE bought shares. `_sale.left` is what the last sale could not spend, or not yet.
    function _goodDay() private view returns (bool) {
        return _day.spent >= _sale.left && _day.spent >= minBudget;
    }

    /// @dev Once a day, from what that day's sales paid.
    function _setPrice() private {
        if (_day.start == 0) {
            _day.start = uint64(block.timestamp);
            return;
        }
        if (block.timestamp < _day.start + PRICE_DAY) return;
        if (_goodDay()) {
            uint256 price = uint256(_day.spent) * ONE / _day.shares;
            // At most double, so one uncontested day cannot carry the next ones far from the market.
            if (price > lastPrice * 2) price = lastPrice * 2;
            // Never so low that the next sale has no price, never so high that it cannot be stored.
            lastPrice = price < 1e6 ? 1e6 : price > type(uint96).max ? type(uint96).max : price;
            misses = 0;
            lastFilled = block.timestamp;
        } else if (misses < MAX_MISSES) {
            ++misses;
        }
        _day = Day(uint64(block.timestamp), 0, 0);
        emit PriceSet(lastPrice, misses);
    }

    /// @notice HYPE wei the sale pays for 1e18 shares right now. Zero when it is not running or has nothing left.
    function priceOf(uint256 id) public view returns (uint256) {
        Sale storage s = _sale;
        if (id + 1 != sales || s.left == 0 || block.timestamp >= s.end) return 0;
        return s.startPrice + uint256(s.endPrice - s.startPrice) * (block.timestamp - s.start) / (s.end - s.start);
    }

    /// @notice Sell basket shares for HYPE, at `priceOf`. Takes fewer shares if less HYPE is left.
    /// @param id The sale. The price never falls during one, so the seller gets at least the price they saw.
    function sell(uint256 id, uint256 shares) external nonReentrant returns (uint256 taken, uint256 paid) {
        uint256 price = priceOf(id);
        if (price == 0) revert NotOnSale();
        if (shares > type(uint128).max) shares = type(uint128).max;
        uint256 left = _sale.left;
        taken = shares;
        paid = shares * price / ONE;
        if (paid >= left) {
            paid = left;
            taken = (paid * ONE + price - 1) / price;
        }
        if (paid == 0 || taken > type(uint128).max - _bought.shares) revert TooSmall();

        _sale.left = uint128(left - paid);
        if (_bought.shares == 0) _bought.since = uint64(block.timestamp);
        _bought.shares += uint128(taken);
        _bought.spent += uint128(paid);
        _day.shares += uint128(taken);
        _day.spent += uint128(paid);
        uint256 had = IERC20Minimal(basket).balanceOf(address(this));
        _tokenCall(
            basket, abi.encodeWithSignature("transferFrom(address,address,uint256)", msg.sender, address(this), taken)
        );
        if (IERC20Minimal(basket).balanceOf(address(this)) != had + taken) revert ShortDelivery();
        emit Sold(id, msg.sender, taken, paid);
        (bool ok,) = msg.sender.call{value: paid}("");
        if (!ok) revert PaymentFailed();
    }

    /// @notice If buying stood still for `IDLE_AFTER`, anyone can give all waiting HYPE to KRATER holders, through Montra's own
    ///         rewards.
    function giveIdle() external onlyWallets nonReentrant {
        if (krater == address(0)) revert NotReady();
        // After three bad days in a row a running sale is ended too, or starting one after the other would block this for good.
        if (block.timestamp < _sale.end && misses < MAX_MISSES) revert SaleRunning();
        if (block.timestamp < lastFilled + IDLE_AFTER) revert TooSoon();
        // Buying works again, only the day is not over yet.
        if (_goodDay() && block.timestamp < _day.start + IDLE_AFTER) revert TooSoon();
        _tryCollect();
        uint256 amount = address(this).balance;
        if (amount == 0) revert NothingToShare();
        lastFilled = block.timestamp;
        _sale.left = 0;
        // HYPE sent straight to a Montra launch token is paid to its holders (fork test).
        (bool ok,) = krater.call{value: amount}("");
        if (!ok) revert PaymentFailed();
        emit GivenToHolders(amount);
    }

    // ------------------------------------------------------------------ lists

    /// @dev The newest list can still be cancelled.
    function _roundWaiting() private view returns (bool) {
        uint256 n = _rounds.length;
        return n != 0 && !_rounds[n - 1].cancelled && block.timestamp < _rounds[n - 1].readyAt;
    }

    /// @notice Post a list: how much and how long each address held KRATER from `paidUntil` to `periodEnd`. It gets all shares
    ///         bought since the last one.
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
    ) external nonReentrant {
        if (msg.sender != operator) revert NotOperator();
        if (krater == address(0)) revert NotReady();
        if (id != _rounds.length || periodStart != paidUntil) revert NotNext(_rounds.length, paidUntil);
        if (_roundWaiting()) revert RoundWaiting();
        if (
            root == bytes32(0) || totalWeight == 0 || bytes(list).length == 0 || periodEnd <= periodStart
                || minHolding_ != minHolding || periodEnd > block.timestamp
                || periodEnd + MAX_LIST_AGE < block.timestamp
        ) revert BadList();
        Bought memory b = _bought;
        // Before a season change even a small rest must go out, or buying could not go on.
        uint256 least = switchDue() ? 1 : minBudget;
        if (b.spent < least) revert TooLittle(b.spent, least);

        Round storage r = _rounds.push();
        r.basket = basket;
        r.periodStart = periodStart;
        r.periodEnd = periodEnd;
        r.readyAt = uint64(block.timestamp + listWait);
        r.root = root;
        r.totalWeight = totalWeight;
        r.minHolding = minHolding;
        r.shares = b.shares;
        r.spent = b.spent;
        delete _bought;
        paidUntil = periodEnd;
        emit Opened(id, basket, b.shares, root, totalWeight, periodStart, periodEnd, list);
    }

    /// @notice Drop a wrong list before anything is sent. Its shares go to the next one, which covers the same time again.
    /// @dev The basket cannot have changed since: that needs a list that is past its wait.
    function cancel(uint256 id) external onlyAdmin nonReentrant {
        Round storage r = _rounds[id];
        if (r.cancelled) revert NotReady();
        if (block.timestamp >= r.readyAt) revert TooLate();
        r.cancelled = true;
        _bought.shares += r.shares;
        _bought.spent += r.spent;
        _bought.since = uint64(block.timestamp);
        (r.shares, r.spent) = (0, 0);
        paidUntil = r.periodStart;
        emit Cancelled(id);
    }

    // ------------------------------------------------------------------ sending

    function leaf(uint256 id, address holder, uint256 weight) public view returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(block.chainid, address(this), id, holder, weight))));
    }

    /// @notice Send holders their shares. Anyone can call it, at any time from `readyAt` on. KraterGas pays the gas back. Holders
    ///         already paid are skipped, so a batch cannot be spoiled by paying one of them first.
    /// @return paid How many holders were not paid before
    function send(uint256 id, address[] calldata holders, uint256[] calldata weights, bytes32[][] calldata proofs)
        external
        nonReentrant
        returns (uint256 paid)
    {
        if (holders.length != weights.length || holders.length != proofs.length) revert LengthMismatch();
        Round storage r = _rounds[id];
        if (r.cancelled || block.timestamp < r.readyAt) revert TooSoon();
        for (uint256 i; i < holders.length; ++i) {
            if (sent[id][holders[i]]) continue;
            _sendOne(id, r, holders[i], weights[i], proofs[i]);
            ++paid;
        }
    }

    function _sendOne(uint256 id, Round storage r, address to, uint256 weight, bytes32[] calldata proof) private {
        if (!_proven(proof, r.root, leaf(id, to, weight))) revert WrongProof(to);
        if (weight > r.totalWeight - r.sentWeight) revert OverTotal();
        sent[id][to] = true;
        r.sentWeight += uint128(weight);
        uint256 amount = uint256(r.shares) * weight / r.totalWeight;
        if (amount != 0) _tokenCall(r.basket, abi.encodeWithSignature("transfer(address,uint256)", to, amount));
        emit Sent(id, to, amount);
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

    /// @notice The newest sale. It may be over.
    function sale() external view returns (Sale memory) {
        return _sale;
    }

    /// @notice Shares that are on no list yet.
    function bought() external view returns (Bought memory) {
        return _bought;
    }

    /// @dev Accepts tokens that return nothing; rejects false, reverts and addresses without code.
    function _tokenCall(address token, bytes memory data) private {
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length == 0 ? token.code.length == 0 : !abi.decode(ret, (bool)))) {
            revert TokenCallFailed(token);
        }
    }
}
