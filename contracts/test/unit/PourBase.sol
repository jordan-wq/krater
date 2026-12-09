// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {KraterPour} from "../../src/KraterPour.sol";
import {ICompositeFactory, IMontraRegistry, PoolKey} from "../../src/interfaces/IExternal.sol";
import {MockERC20, MockFactory, MockRegistry} from "../mocks/Mocks.sol";
import {MockLaunchHook} from "../mocks/PotMocks.sol";

/// @dev Montra's splitter with any number of parts.
contract PartSplitter {
    MockLaunchHook immutable hook;
    bytes32 immutable id;
    address[] internal to;
    uint16[] internal part;
    mapping(address => uint256) public owed;

    constructor(MockLaunchHook hook_, bytes32 id_, address[] memory to_, uint16[] memory part_) {
        (hook, id) = (hook_, id_);
        to = to_;
        part = part_;
    }

    receive() external payable {}

    function recipients() external view returns (address[] memory) {
        return to;
    }

    function shares() external view returns (uint16[] memory) {
        return part;
    }

    function distribute() external returns (uint256 amount) {
        amount = hook.claim(id, address(this));
        for (uint256 i; i < to.length; ++i) {
            owed[to[i]] += amount * part[i] / 10_000;
        }
    }

    function collect(address dst, uint256 amount) external returns (uint256) {
        require(amount != 0, "zero");
        owed[msg.sender] -= amount;
        (bool ok,) = dst.call{value: amount}("");
        require(ok, "send");
        return amount;
    }
}

/// @dev Stands in for KraterBurn or KraterGas.
contract Part {
    address public pour;

    constructor(address pour_) {
        pour = pour_;
    }
}

/// @dev Plays KRATER: takes HYPE, or refuses it, and can be burned.
contract HypeTaker is MockERC20 {
    bool public refuse;
    bool public fakeBurn;

    function setSupply(uint256 s) external {
        totalSupply = s;
    }

    function setRefuse(bool r) external {
        refuse = r;
    }

    function setFakeBurn(bool f) external {
        fakeBurn = f;
    }

    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
        if (fakeBurn) totalSupply += amount;
    }

    receive() external payable {
        require(!refuse, "refused");
    }
}

abstract contract PourBase is Test {
    uint256 constant WAIT = 12 hours;
    uint256 constant SALE = 25 minutes;
    uint256 constant PRICE = 1 ether;
    uint256 constant MIN = 0.1 ether;
    // The price goes from 0.25 to 1.5. These are the moments it is 0.5 and 1.
    uint256 constant AT_HALF = SALE / 5;
    uint256 constant AT_ONE = SALE * 3 / 5;

    KraterPour pour;
    MockFactory factory;
    MockRegistry registry;
    MockLaunchHook hook;
    MockERC20 basket;
    HypeTaker krater;
    bytes32 constant POOL = keccak256("krater pool");
    address admin = makeAddr("admin");
    address operator = makeAddr("operator");
    address seller = makeAddr("seller");
    address stranger = makeAddr("stranger");
    address team = makeAddr("team");
    address burner;
    address gasTank;
    address[4] people = [makeAddr("a"), makeAddr("b"), makeAddr("c"), makeAddr("d")];
    uint256[4] parts = [uint256(50), 30, 15, 5];

    function setUp() public virtual {
        vm.chainId(99901);
        vm.warp(1_800_000_000);
        factory = new MockFactory(address(1));
        registry = new MockRegistry();
        hook = new MockLaunchHook();
        registry.set(address(hook), true);
        krater = new HypeTaker();
        krater.setSupply(1e27);
        basket = new MockERC20();
        factory.set(address(basket), true);
        pour = _new(WAIT, SALE);
        (burner, gasTank) = _parts();
        hook.set(POOL, _key(address(krater)), _splitter(pour), address(0));
        vm.startPrank(admin);
        pour.wire(address(hook), POOL, address(krater), burner, gasTank);
        pour.proposeBasket(address(basket), PRICE);
        vm.stopPrank();
        basket.mint(seller, type(uint128).max);
        vm.prank(seller);
        basket.approve(address(pour), type(uint256).max);
        _skip(1 days);
    }

    function _new(uint256 wait_, uint256 sale_) internal returns (KraterPour) {
        return new KraterPour(
            admin,
            operator,
            ICompositeFactory(address(factory)),
            IMontraRegistry(address(registry)),
            wait_,
            sale_,
            MIN,
            10_000 ether
        );
    }

    /// @dev Before the pour is wired.
    function _parts() internal virtual returns (address, address) {
        return (address(new Part(address(pour))), address(new Part(address(pour))));
    }

    function _splitter(KraterPour p) internal returns (address) {
        address[] memory to = new address[](4);
        uint16[] memory part = new uint16[](4);
        (to[0], to[1], to[2], to[3]) = (address(p), burner, team, gasTank);
        (part[0], part[1], part[2], part[3]) = (8000, 1000, 900, 100);
        return address(new PartSplitter(hook, POOL, to, part));
    }

    function _key(address token) internal view returns (PoolKey memory) {
        return PoolKey(address(0), token, 0, 60, address(hook));
    }

    function _skip(uint256 t) internal {
        vm.warp(vm.getBlockTimestamp() + t);
    }

    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(bytes.concat(a, b)) : keccak256(bytes.concat(b, a));
    }

    function _leaves(uint256 id) internal view returns (bytes32[4] memory l) {
        for (uint256 i; i < 4; ++i) {
            l[i] = pour.leaf(id, people[i], parts[i]);
        }
    }

    function _root(uint256 id) internal view returns (bytes32) {
        bytes32[4] memory l = _leaves(id);
        return _pair(_pair(l[0], l[1]), _pair(l[2], l[3]));
    }

    function _proof(uint256 id, uint256 i) internal view returns (bytes32[] memory p) {
        bytes32[4] memory l = _leaves(id);
        p = new bytes32[](2);
        p[0] = l[i ^ 1];
        p[1] = i < 2 ? _pair(l[2], l[3]) : _pair(l[0], l[1]);
    }

    /// @dev Creator fees that still wait at Montra.
    function _accrue(uint256 amount) internal {
        vm.deal(address(this), amount);
        hook.accrue{value: amount}(POOL);
    }

    /// @dev HYPE that is already in the pour.
    function _fund(uint256 amount) internal {
        vm.deal(address(pour), address(pour).balance + amount);
    }

    function _start() internal returns (uint256) {
        vm.prank(stranger, stranger);
        return pour.startSale();
    }

    /// @dev A whole sale: `hype` is offered, and taken when the price is 1 (as long as `PRICE` holds).
    function _buy(uint256 hype) internal returns (uint256 id) {
        _fund(hype);
        id = _start();
        _skip(AT_ONE);
        _sell(id, type(uint128).max);
        _skip(SALE - AT_ONE);
    }

    function _open() internal returns (uint256 id) {
        id = pour.rounds();
        uint64 from = pour.paidUntil();
        bytes32 root = _root(id);
        uint128 least = pour.minHolding();
        vm.prank(operator, operator);
        pour.open(id, from, uint64(vm.getBlockTimestamp()), root, 100, least, string("ipfs://list"));
    }

    function _sell(uint256 id, uint256 shares) internal returns (uint256 taken, uint256 paid) {
        vm.prank(seller);
        return pour.sell(id, shares);
    }

    function _batch(uint256 id) internal view returns (address[] memory h, uint256[] memory w, bytes32[][] memory p) {
        (h, w, p) = (new address[](4), new uint256[](4), new bytes32[][](4));
        for (uint256 i; i < 4; ++i) {
            (h[i], w[i], p[i]) = (people[i], parts[i], _proof(id, i));
        }
    }

    function _sendAll(uint256 id) internal returns (uint256) {
        (address[] memory h, uint256[] memory w, bytes32[][] memory p) = _batch(id);
        return pour.send(id, h, w, p);
    }

    /// @dev Its own call, so `expectRevert` covers all of it.
    function sendAll(uint256 id) external {
        _sendAll(id);
    }

    function _sendOne(uint256 id, address who, uint256 weight, bytes32[] memory proof) internal {
        address[] memory h = new address[](1);
        uint256[] memory w = new uint256[](1);
        bytes32[][] memory p = new bytes32[][](1);
        (h[0], w[0], p[0]) = (who, weight, proof);
        pour.send(id, h, w, p);
    }
}
