// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {KraterPot} from "../../src/KraterPot.sol";
import {PoolKey} from "../../src/interfaces/IExternal.sol";
import {MockComposite} from "../mocks/Mocks.sol";
import {MockLaunchHook, PotPoolManager} from "../mocks/PotMocks.sol";
import {Mover, PotBase} from "./PotBase.sol";

/// @dev Random trading, gifts, readings and payouts by an outsider who wants the pot's money.
contract PotHandler is PotBase {
    uint256 public tips;
    uint256 public fees;
    uint256 public eruptions;
    uint256 public deepens;
    uint256 public ignitions;
    uint256 public spentTotal;
    uint128 public lastLiquidity;
    bool public liquidityFell;
    bool public overSlice;
    bool public tipTooBig;
    uint256 public due;
    uint256 public surplus; // swap fees that came back as HYPE
    bool public surplusTooBig;
    uint256 public redirects;
    bool public reservesLost;

    function setUp() public override {}

    constructor() {
        super.setUp();
        vm.deal(address(this), 1e30);
    }

    receive() external payable {}

    function thePot() external view returns (KraterPot) {
        return pot;
    }

    function reserves() external view returns (uint256) {
        return _reserve(FEED) + _reserve(DEEPEN);
    }

    function accrue(uint256 amount) external {
        amount = bound(amount, 0, 30 ether);
        hook.accrue{value: amount}(launchId);
        pot.collect();
        fees += amount;
    }

    function ignite() external {
        try pot.ignite() {
            ++ignitions;
        } catch {}
    }

    function wait_(uint256 t) external {
        skip(bound(t, 0, 2 hours));
    }

    function quietHour() external {
        _resetPools();
        _recordHour();
    }

    function redirect(uint256 t) external {
        skip(bound(t, 0, 40 days));
        uint256 before = _reserve(FEED) + _reserve(DEEPEN);
        try pot.redirect() {
            ++redirects;
        } catch {}
        if (_reserve(FEED) + _reserve(DEEPEN) != before) reservesLost = true;
    }

    function freeze(bool on) external {
        if (on) vm.mockCallRevert(address(plain), abi.encodeWithSignature("transfer(address,uint256)"), "frozen");
        else vm.clearMockedCalls();
    }

    function record() external {
        _record();
    }

    function push(uint256 amount, bool buy, bool launch) external {
        PoolKey memory k = launch ? tokenKey : plainKey;
        amount = buy ? bound(amount, 1e15, 20 ether) : bound(amount, 1e15, launch ? 10_000_000 ether : 20 ether);
        mover.trade(k, buy, amount);
    }

    function mintShares(uint256 amount) external {
        basket.mint(stranger, bound(amount, 0, 3000 ether));
    }

    function redeemShares(uint256 amount) external {
        uint256 held = basket.balanceOf(stranger);
        amount = bound(amount, 0, held / 4);
        vm.store(address(basket), bytes32(uint256(2)), bytes32(basket.totalSupply() - amount));
    }

    /// @dev Swap fees the pot's position has earned and not yet been paid.
    function swapFees(uint256 amount) external {
        if (_liquidity() == 0) return;
        due = bound(amount, 0, 0.5 ether);
        pm.setDue(shareKey, int128(int256(due)), 0);
    }

    function giftShares(uint256 amount) external {
        basket.mint(address(pot), bound(amount, 0, 300 ether));
    }

    function erupt(uint256 shares, bool feed, uint256 skip_) external {
        KraterPot.Side side = feed ? FEED : DEEPEN;
        shares = bound(shares, 0.3 ether, 300 ether);
        uint256 allowed = pot.available(side);
        uint256 before = caller.balance;
        uint256 potBefore = address(pot).balance;
        skip_ = feed && skip_ % 3 == 0 ? skip_ % 8 : 0;
        vm.prank(caller, caller);
        try pot.erupt(side, shares, skip_) returns (uint256 spent) {
            ++eruptions;
            if (!feed) ++deepens;
            uint256 tip = caller.balance - before;
            tips += tip;
            spentTotal += spent;
            uint256 back = address(pot).balance + spent - potBefore;
            if (back > due || (feed && back != 0)) surplusTooBig = true;
            surplus += back;
            if (!feed) due = 0;
            if (spent > allowed) overSlice = true;
            if (tip > 0.005 ether || tip * 200 > spent) tipTooBig = true;
        } catch {}
        uint128 l = _liquidity();
        if (l < lastLiquidity) liquidityFell = true;
        lastLiquidity = l;
    }
}

contract KraterPotInvariantTest is PotBase {
    PotHandler h;

    function setUp() public override {
        h = new PotHandler();
        bytes4[] memory s = new bytes4[](14);
        s[0] = PotHandler.accrue.selector;
        s[1] = PotHandler.ignite.selector;
        s[2] = PotHandler.wait_.selector;
        s[3] = PotHandler.quietHour.selector;
        s[4] = PotHandler.record.selector;
        s[5] = PotHandler.push.selector;
        s[6] = PotHandler.mintShares.selector;
        s[7] = PotHandler.giftShares.selector;
        s[8] = PotHandler.erupt.selector;
        s[9] = PotHandler.quietHour.selector;
        s[10] = PotHandler.redeemShares.selector;
        s[11] = PotHandler.swapFees.selector;
        s[12] = PotHandler.redirect.selector;
        s[13] = PotHandler.freeze.selector;
        targetSelector(FuzzSelector(address(h), s));
        targetContract(address(h));
    }

    function invariant_hypeCoversReserves() public view {
        assertGe(address(h.thePot()).balance, h.reserves());
    }

    /// @dev Every HYPE that came in is still there or was counted as spent.
    function invariant_everyHypeIsAccountedFor() public view {
        assertFalse(h.surplusTooBig());
        assertFalse(h.reservesLost());
        assertEq(address(h.thePot()).balance + h.spentTotal(), h.fees() + h.surplus());
    }

    function invariant_liquidityNeverFalls() public view {
        assertFalse(h.liquidityFell());
    }

    function invariant_slicesAndTipsStayWithinLimits() public view {
        assertFalse(h.overSlice());
        assertFalse(h.tipTooBig());
    }

    /// @dev Guards against a handler that never gets anything done.
    function test_handlerReachesBothSides() public {
        for (uint256 i; i < 3; ++i) {
            h.accrue(30 ether);
        }
        h.ignite();
        h.quietHour();
        h.erupt(100 ether, true, 1);
        h.erupt(50 ether, false, 1);
        assertEq(h.ignitions(), 1);
        assertEq(h.eruptions(), 2);
        assertEq(h.deepens(), 1);
        h.redirect(31 days);
        assertEq(h.redirects(), 1);
    }
}
