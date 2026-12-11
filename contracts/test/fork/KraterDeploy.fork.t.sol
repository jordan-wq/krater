// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {KraterSteps} from "../../script/KraterSteps.sol";
import {KraterBurn} from "../../src/KraterBurn.sol";
import {KraterPour} from "../../src/KraterPour.sol";
import {IMontraHook} from "./MontraLaunch.sol";

interface IERC20Like {
    function balanceOf(address) external view returns (uint256);
}

interface ISafeFactory {
    function createProxyWithNonce(address singleton, bytes memory initializer, uint256 saltNonce)
        external
        returns (address proxy);
}

interface ISafeAdmin {
    function enableModule(address module) external;
}

/// @dev Answers like a 2-of-3 Safe without being one.
contract FakeSafe {
    function getThreshold() external pure returns (uint256) {
        return 2;
    }

    function getOwners() external pure returns (address[] memory o) {
        o = new address[](3);
    }

    function getModulesPaginated(address, uint256) external pure returns (address[] memory a, address n) {
        return (a, n);
    }
}

/// @dev The scripts' own steps, opened up for the tests. Launches are sent as the settings' creator.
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

    function launch(Settings memory s, Parts memory p) external returns (address token) {
        vm.startPrank(s.creator, s.creator);
        token = _launchToken(s, p);
        vm.stopPrank();
    }

    function checkToken(Settings memory s, Parts memory p, address token) external view returns (address, bytes32) {
        return _checkToken(s, p, token);
    }
}

/// @notice The KRATER deploy steps against Montra's live contracts at the fork block, with what must stop them.
///         Config 1 is HYPE-paired at 2% with no anti-snipe window; no 3% config is tested here.
contract KraterDeployForkTest is Test {
    address constant SAFE_L2 = 0x3E5c63644E683549055b9Be8653de26E0B4CD36E;
    address constant SAFE_FACTORY = 0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2;
    address constant SAFE_FALLBACK = 0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4;
    bytes32 constant GUARD_SLOT = 0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8;

    Steps steps;
    bool enabled;
    address creator = makeAddr("creator");
    uint256 nonce;

    function setUp() public {
        enabled = vm.envOr("ELYSIUM_FORK", false);
        if (!enabled) return;
        vm.createSelectFork(vm.envOr("ELYSIUM_FORK_URL", string("http://127.0.0.1:8546")));
        steps = new Steps();
        vm.deal(creator, 10 ether);
    }

    modifier onFork() {
        if (!enabled) {
            vm.skip(true);
            return;
        }
        _;
    }

    /// @dev A real Safe 1.3.0 made through the factory on Kinetiq's list.
    function _safe(uint256 threshold, uint256 count) internal returns (address) {
        address[] memory owners = new address[](count);
        for (uint256 i; i < count; ++i) {
            owners[i] = address(uint160(1000 + i));
        }
        bytes memory init = abi.encodeWithSignature(
            "setup(address[],uint256,address,bytes,address,address,uint256,address)",
            owners,
            threshold,
            address(0),
            "",
            SAFE_FALLBACK,
            address(0),
            0,
            address(0)
        );
        return ISafeFactory(SAFE_FACTORY).createProxyWithNonce(SAFE_L2, init, ++nonce);
    }

    function _settings() internal returns (KraterSteps.Settings memory s) {
        s.admin = _safe(2, 3);
        s.operator = makeAddr("operator");
        s.team = creator;
        s.creator = creator;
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

        // Once connected, the launch step refuses to run again, even with another salt.
        s.salt = keccak256("second");
        vm.expectRevert(_bad("KRATER is already connected"));
        steps.launch(s, p);
    }

    /// @dev Montra's HYPE-paired 3% configs (read from the live chain 2026-12-11): 2 has no anti-snipe window, 22 one
    ///      of 60 seconds, 37 one of 1800. The whole deploy and launch, and the fee read back from Montra's lens.
    function _launchAt3(uint256 config, uint256 window) internal {
        KraterSteps.Settings memory s = _settings();
        (s.configId, s.totalFeePips, s.antiSnipeSeconds) = (config, 30_000, window);
        s.salt = keccak256(abi.encode("three", config));
        steps.roles(s);
        steps.launchable(s);
        KraterSteps.Parts memory p = steps.deploy(s);
        steps.checkParts(s, p);
        address token = steps.launch(s, p);
        (address hook, bytes32 id) = steps.checkToken(s, p, token);
        assertGt(IERC20Like(token).balanceOf(creator), 0, "first buy reached the creator");
        vm.prank(s.admin);
        p.pour.wire(hook, id, token, address(p.burn), address(p.gas));
        assertEq(p.pour.krater(), token);
    }

    function test_fork_launch_at_3pct_no_window() public onFork {
        _launchAt3(2, 0);
    }

    function test_fork_launch_at_3pct_60s_window() public onFork {
        _launchAt3(22, 60);
    }

    function test_fork_launch_at_3pct_1800s_window() public onFork {
        _launchAt3(37, 1800);
    }

    function test_fork_creator_cannot_redirect_fees() public onFork {
        KraterSteps.Settings memory s = _settings();
        KraterSteps.Parts memory p = steps.deploy(s);
        address token = steps.launch(s, p);
        (address hook, bytes32 id) = steps.checkToken(s, p, token);
        address splitter = IMontraHook(hook).recipientOf(id);
        vm.startPrank(creator);
        vm.expectRevert();
        IMontraHook(hook).updateRecipient(id, creator);
        vm.expectRevert();
        IMontraHook(hook).lowerTotalFee(id, 10_000);
        vm.expectRevert();
        IMontraHook(hook).lockFee(id);
        vm.stopPrank();
        assertEq(IMontraHook(hook).recipientOf(id), splitter);
    }

    function test_fork_same_salt_twice_is_refused() public onFork {
        KraterSteps.Settings memory s = _settings();
        KraterSteps.Parts memory p = steps.deploy(s);
        steps.launch(s, p);
        vm.expectRevert(_bad("this salt was already used"));
        steps.launch(s, p);
    }

    function test_fork_refuses_weak_fake_or_changed_safes() public onFork {
        KraterSteps.Settings memory s = _settings();
        s.admin = _safe(1, 1);
        vm.expectRevert(_bad("Safe is weaker than 2 of 3"));
        steps.roles(s);
        s.allowOneSigner = true;
        vm.expectRevert(_bad("KRATER_ONE_SIGNER_SAFE must name this Safe"));
        steps.roles(s);
        s.oneSignerSafe = s.admin;
        steps.roles(s);

        s = _settings();
        s.admin = address(new FakeSafe());
        vm.expectRevert(_bad("admin is not a Safe proxy"));
        steps.roles(s);

        s.admin = makeAddr("plain");
        vm.expectRevert(_bad("admin is not a Safe proxy"));
        steps.roles(s);

        s = _settings();
        vm.prank(s.admin);
        ISafeAdmin(s.admin).enableModule(makeAddr("module"));
        vm.expectRevert(_bad("Safe has a module"));
        steps.roles(s);

        s = _settings();
        vm.store(s.admin, GUARD_SLOT, bytes32(uint256(0xbeef)));
        vm.expectRevert(_bad("Safe has a guard"));
        steps.roles(s);
    }

    function test_fork_refuses_wrong_wallets() public onFork {
        KraterSteps.Settings memory s = _settings();
        s.operator = address(steps);
        vm.expectRevert(_bad("operator must be a plain wallet"));
        steps.roles(s);

        s = _settings();
        s.team = address(1);
        vm.expectRevert(_bad("team wallet missing"));
        steps.roles(s);

        s = _settings();
        s.team = s.operator;
        vm.expectRevert(_bad("team and operator must differ"));
        steps.roles(s);

        s = _settings();
        s.team = makeAddr("other team");
        vm.expectRevert(_bad("with a first buy, team must be the creator"));
        steps.roles(s);
        s.firstBuy = 0;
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

        s = _settings();
        s.salt = bytes32(0);
        vm.expectRevert(_bad("salt missing"));
        steps.launchable(s);

        s = _settings();
        s.launchFee = 1;
        vm.expectRevert(_bad("Montra's launch fee changed"));
        steps.launchable(s);
    }

    function test_fork_refuses_a_bad_basket() public onFork {
        vm.expectRevert(_bad("not a Montra basket"));
        steps.basket(makeAddr("nothing"), 1 ether);
    }

    function test_fork_refuses_other_contracts_or_settings() public onFork {
        KraterSteps.Settings memory s = _settings();
        KraterSteps.Parts memory p = steps.deploy(s);

        KraterBurn right = p.burn;
        p.burn = new KraterBurn(p.pour, 0.1 ether);
        vm.expectRevert(_bad("KraterBurn is not this code"));
        steps.checkParts(s, p);
        p.burn = right;

        KraterSteps.Parts memory other = p;
        KraterPour kept = p.pour;
        other.pour = new KraterPour(
            s.admin, s.operator, p.pour.factory(), p.pour.registry(), 1 hours, 25 minutes, 0.1 ether, 100_000 ether
        );
        vm.expectRevert(_bad("KraterPour is not this code"));
        steps.checkParts(s, other);
        p.pour = kept;

        s.operator = makeAddr("someone else");
        vm.expectRevert(_bad("wrong operator"));
        steps.checkParts(s, p);
    }

    /// @dev Someone else launches a look-alike with the same name, split and first buy.
    function test_fork_refuses_a_copycat_token() public onFork {
        KraterSteps.Settings memory s = _settings();
        KraterSteps.Parts memory p = steps.deploy(s);
        KraterSteps.Settings memory copy = _settings(); // a fresh copy: memory structs are shared by reference
        copy.admin = s.admin;
        address attacker = makeAddr("attacker");
        vm.deal(attacker, 10 ether);
        copy.creator = attacker;
        copy.team = s.team;
        copy.firstBuy = 0;
        address fake = steps.launch(copy, p);
        vm.expectRevert(_bad("token is not the one our creator and salt make"));
        steps.checkToken(s, p, fake);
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
