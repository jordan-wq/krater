// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {KraterPour} from "../../src/KraterPour.sol";
import {MockERC20} from "../mocks/Mocks.sol";
import {PourBase} from "./PourBase.sol";

/// @dev Random order of everything anyone can do, with the books kept outside the contract. Baskets change too.
contract PourHandler is PourBase {
    uint256 public funded;
    uint256 public paidToSellers;
    uint256 public sends;
    uint256 public switches;
    MockERC20[] internal baskets;

    constructor() {
        setUp();
        baskets.push(basket);
        for (uint256 i; i < 2; ++i) {
            MockERC20 b = new MockERC20();
            factory.set(address(b), true);
            b.mint(seller, type(uint128).max);
            vm.prank(seller);
            b.approve(address(pour), type(uint256).max);
            baskets.push(b);
        }
    }

    function fund(uint96 a) external {
        uint256 amount = bound(a, 1, 1000 ether);
        _fund(amount);
        funded += amount;
    }

    function start() external {
        uint32 s = pour.season();
        vm.prank(stranger, stranger);
        try pour.startSale() {} catch {}
        switches += pour.season() - s;
    }

    function open() external {
        try this.openIt() {} catch {}
    }

    function openIt() external {
        _open();
    }

    function cancel() external {
        uint256 n = pour.rounds();
        if (n == 0) return;
        vm.prank(admin);
        try pour.cancel(n - 1) {} catch {}
    }

    function propose(uint256 which) external {
        uint256 price = pour.lastPrice();
        vm.prank(admin);
        try pour.proposeBasket(address(baskets[which % 3]), price) {} catch {}
    }

    function useNext() external {
        try pour.useNextBasket() {
            ++switches;
        } catch {}
    }

    function sell(uint128 shares) external {
        uint256 n = pour.sales();
        if (n == 0) return;
        vm.prank(seller);
        try pour.sell(n - 1, bound(shares, 1, 5000 ether)) returns (uint256, uint256 paid) {
            paidToSellers += paid;
        } catch {}
    }

    function send(uint256 seed, uint256 who) external {
        uint256 n = pour.rounds();
        if (n == 0) return;
        try this.sendIt(seed % n, who % 4) {
            ++sends;
        } catch {}
    }

    function sendIt(uint256 id, uint256 who) external {
        _sendOne(id, people[who], parts[who], _proof(id, who));
    }

    function idle() external {
        vm.prank(stranger, stranger);
        try pour.giveIdle() {} catch {}
    }

    function passMinutes(uint32 t) external {
        _skip(bound(t, 1 minutes, 1 hours));
    }

    function passDays(uint32 t) external {
        _skip(bound(t, 6 hours, 3 days));
    }

    function roundCount() external view returns (uint256) {
        return pour.rounds();
    }

    function check() external view {
        assertEq(funded, address(pour).balance + paidToSellers + address(krater).balance, "HYPE went elsewhere");
        assertGe(address(pour).balance, pour.sale().left, "a sale's HYPE is missing");
        for (uint256 i; i < baskets.length; ++i) {
            uint256 owed = pour.basket() == address(baskets[i]) ? pour.bought().shares : 0;
            for (uint256 id; id < pour.rounds(); ++id) {
                KraterPour.Round memory r = pour.round(id);
                if (r.basket != address(baskets[i])) continue;
                owed += uint256(r.shares) * (r.totalWeight - r.sentWeight) / r.totalWeight;
            }
            uint256 has = baskets[i].balanceOf(address(pour));
            assertGe(has, owed, "holders' shares are missing");
            assertLe(has, owed + 8 * pour.rounds(), "shares on no book");
        }
    }
}

contract KraterPourInvariantTest is Test {
    PourHandler handler;

    function setUp() public {
        handler = new PourHandler();
        bytes4[] memory s = new bytes4[](13);
        s[0] = PourHandler.fund.selector;
        s[1] = PourHandler.start.selector;
        s[2] = PourHandler.start.selector;
        s[3] = PourHandler.sell.selector;
        s[4] = PourHandler.sell.selector;
        s[5] = PourHandler.open.selector;
        s[6] = PourHandler.cancel.selector;
        s[7] = PourHandler.propose.selector;
        s[8] = PourHandler.useNext.selector;
        s[9] = PourHandler.send.selector;
        s[10] = PourHandler.idle.selector;
        s[11] = PourHandler.passMinutes.selector;
        s[12] = PourHandler.passDays.selector;
        targetContract(address(handler));
        targetSelector(FuzzSelector(address(handler), s));
    }

    function afterInvariant() public view {
        console2.log(
            "rounds / HYPE paid to sellers / sends", handler.roundCount(), handler.paidToSellers(), handler.sends()
        );
        console2.log("season changes", handler.switches());
    }

    /// @dev The random runs are only worth something if sales, sends and season changes really happen in them.
    function test_theRandomHandlerReallySellsSendsAndSwitches() public {
        for (uint256 i; i < 5; ++i) {
            handler.propose(i + 1);
            handler.fund(10 ether);
            handler.start();
            handler.sell(4001 ether + 1);
            handler.passDays(uint32(2 days));
            handler.open();
            for (uint256 j; j < 3; ++j) {
                handler.passDays(uint32(2 days));
            }
            handler.send(i, i);
            handler.useNext();
            handler.check();
        }
        assertEq(handler.roundCount(), 5);
        assertGt(handler.paidToSellers(), 0);
        assertEq(handler.sends(), 5);
        assertGt(handler.switches(), 2);
    }

    function invariant_moneyOnlyGoesToSellersAndHolders() public view {
        handler.check();
    }
}
