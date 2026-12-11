// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {KraterSteps} from "../../script/KraterSteps.sol";
import {KraterBurn} from "../../src/KraterBurn.sol";
import {KraterPour} from "../../src/KraterPour.sol";
import {IMontraRegistryGet} from "../../src/interfaces/IExternal.sol";

contract SafeStandIn {
    uint256 public getThreshold;
    address[] private owners;

    constructor(uint256 threshold, uint256 count) {
        getThreshold = threshold;
        for (uint256 i; i < count; ++i) {
            owners.push(address(uint160(1000 + i)));
        }
    }

    function getOwners() external view returns (address[] memory) {
        return owners;
    }
}

/// @dev The scripts' own steps, opened up for the tests. It is also KRATER's creator here.
contract Steps is KraterSteps {
    function roles(Settings memory s) external view {
        _checkRoles(s);
    }

    function launchable(Settings memory s) external view {
        _checkLaunch(s);
    }

    function basket(address b, uint256 price) external view {
        _checkBasket(b, price);
    }

    function deploy(Settings memory s) external returns (Parts memory) {
        return _newParts(s);
    }

    function checkParts(Settings memory s, Parts memory p) external {
        _checkParts(s, p);
    }

    function launch(Settings memory s, Parts memory p) external returns (address) {
        return _launchToken(s, p);
    }

    function checkToken(Settings memory s, Parts memory p, address token) external view returns (address, bytes32) {
        return _checkToken(s, p, token);
    }

    receive() external payable {}
}

/// @notice The KRATER deploy steps against Montra's live contracts at the fork block, with what must stop them.
contract KraterDeployForkTest is Test {
    address constant REGISTRY = 0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7;
    /// @dev ELON at the fork block (deployments/ snapshot); the test asks Montra's factory that it is a basket.
    Steps steps;
    bool enabled;

    function setUp() public {
        enabled = vm.envOr("ELYSIUM_FORK", false);
        if (!enabled) return;
        vm.createSelectFork(vm.envOr("ELYSIUM_FORK_URL", string("http://127.0.0.1:8546")));
        steps = new Steps();
        vm.deal(address(steps), 10 ether);
    }

    modifier onFork() {
        if (!enabled) {
            vm.skip(true);
            return;
        }
        _;
    }

    function _settings() internal returns (KraterSteps.Settings memory s) {
        s.admin = address(new SafeStandIn(2, 3));
        s.operator = makeAddr("operator");
        s.team = makeAddr("team");
        (s.configId, s.totalFeePips, s.antiSnipeSeconds) = (1, 20_000, 0);
        (s.firstBuy, s.firstBuyMinOut) = (1 ether, 1);
        s.salt = keccak256("deploy-test");
        (s.name, s.symbol) = ("Stand-in", "STANDIN");
    }

    function _bad(string memory what) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(KraterSteps.Bad.selector, what);
    }

    function test_fork_deploy_launch_and_connect() public onFork {
        KraterSteps.Settings memory s = _settings();
        steps.roles(s);
        steps.launchable(s);
        KraterSteps.Parts memory p = steps.deploy(s);
        steps.checkParts(s, p);
        address token = steps.launch(s, p);
        (address hook, bytes32 id) = steps.checkToken(s, p, token);

        // What the Safe would send.
        vm.prank(s.admin);
        p.pour.wire(hook, id, token, address(p.burn), address(p.gas));
        assertEq(p.pour.krater(), token);
        assertEq(p.pour.burner(), address(p.burn));

        // Once connected, the launch step refuses to run again.
        s.salt = keccak256("second");
        vm.expectRevert(_bad("KRATER is already connected"));
        steps.launch(s, p);
    }

    function test_fork_same_launch_twice_reverts_before_connecting() public onFork {
        KraterSteps.Settings memory s = _settings();
        KraterSteps.Parts memory p = steps.deploy(s);
        steps.launch(s, p);
        vm.expectRevert();
        steps.launch(s, p);
    }

    function test_fork_refuses_weak_or_wrong_roles() public onFork {
        KraterSteps.Settings memory s = _settings();
        s.admin = address(new SafeStandIn(1, 1));
        vm.expectRevert(_bad("Safe is weaker than 2 of 3"));
        steps.roles(s);
        s.allowOneSigner = true;
        steps.roles(s);

        s = _settings();
        s.admin = makeAddr("plain");
        vm.expectRevert(_bad("admin must be a Safe, not a plain wallet"));
        steps.roles(s);

        s = _settings();
        s.operator = address(steps);
        vm.expectRevert(_bad("operator must be a plain wallet"));
        steps.roles(s);

        s = _settings();
        s.team = address(0);
        vm.expectRevert(_bad("team wallet missing"));
        steps.roles(s);
    }

    function test_fork_refuses_other_launch_terms() public onFork {
        KraterSteps.Settings memory s = _settings();
        s.totalFeePips = 30_000;
        vm.expectRevert(_bad("config has another trading fee"));
        steps.launchable(s);

        s = _settings();
        s.antiSnipeSeconds = 60;
        vm.expectRevert(_bad("config has another anti-snipe window"));
        steps.launchable(s);

        s = _settings();
        s.firstBuyMinOut = 0;
        vm.expectRevert(_bad("a first buy needs a least amount out"));
        steps.launchable(s);
    }

    function test_fork_refuses_a_bad_basket() public onFork {
        vm.expectRevert(_bad("not a Montra basket"));
        steps.basket(makeAddr("nothing"), 1 ether);
    }

    function test_fork_refuses_other_contracts_or_settings() public onFork {
        KraterSteps.Settings memory s = _settings();
        KraterSteps.Parts memory p = steps.deploy(s);

        // A burner with another purchase limit.
        KraterBurn right = p.burn;
        p.burn = new KraterBurn(p.pour, 0.1 ether);
        vm.expectRevert(_bad("KraterBurn is not this code"));
        steps.checkParts(s, p);
        p.burn = right;

        // A pour with other settings.
        KraterSteps.Parts memory other = p;
        KraterPour kept = p.pour;
        other.pour = new KraterPour(
            s.admin,
            s.operator,
            p.pour.factory(),
            p.pour.registry(),
            1 hours,
            25 minutes,
            0.1 ether,
            100_000 ether
        );
        vm.expectRevert(_bad("KraterPour is not this code"));
        steps.checkParts(s, other);
        p.pour = kept;

        // Another operator than the settings name.
        s.operator = makeAddr("someone else");
        vm.expectRevert(_bad("wrong operator"));
        steps.checkParts(s, p);
    }

    function test_fork_refuses_a_token_with_another_split() public onFork {
        KraterSteps.Settings memory s = _settings();
        KraterSteps.Parts memory p = steps.deploy(s);
        address token = steps.launch(s, p);
        s.team = makeAddr("another team");
        vm.expectRevert(_bad("fee split differs"));
        steps.checkToken(s, p, token);
    }
}
