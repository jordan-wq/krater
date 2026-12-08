// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {PoolKey, SwapParams} from "../../src/interfaces/IExternal.sol";

// Test doubles written for Krater. They model only what the contract under test depends on.

/// @dev transferFrom deliberately does NOT consume allowance, so a zero allowance after a route proves the executor
///      reset it. With a consuming token that assertion could never fail.
contract MockERC20 {
    mapping(address => uint256) internal _bal;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public totalSupply;

    // hostile switches
    uint256 public feeBps; // burnt on transfer when the filters match
    address public feeFrom; // zero: any sender
    address public feeTo; // zero: any recipient
    bool public returnFalseOnTransfer;
    bool public returnFalseOnApprove;
    mapping(address => bool) public blocked;
    address public reenterTarget;
    bytes public reenterData;
    bool public reentered;
    bool public reenterOk;
    bytes public reenterRet;
    address public reenterTo; // zero: any recipient
    bool public frozen; // balanceOf reverts
    uint256 public surcharge; // extra debited from the sender when sending to surchargeTo
    address public surchargeTo;
    uint256 public bonus; // extra credited when bonusFrom sends
    address public bonusFrom;

    function balanceOf(address who) public view returns (uint256) {
        require(!frozen, "frozen");
        return _bal[who];
    }

    function setFrozen(bool f) external {
        frozen = f;
    }

    function setSurcharge(uint256 amount, address to) external {
        (surcharge, surchargeTo) = (amount, to);
    }

    function setBonus(uint256 amount, address from) external {
        (bonus, bonusFrom) = (amount, from);
    }

    function setReenterTo(address to) external {
        reenterTo = to;
    }

    function mint(address to, uint256 amount) public {
        _bal[to] += amount;
        totalSupply += amount;
    }

    function setFee(uint256 bps, address from, address to) external {
        (feeBps, feeFrom, feeTo) = (bps, from, to);
    }

    function setReturnFalse(bool onTransfer, bool onApprove) external {
        (returnFalseOnTransfer, returnFalseOnApprove) = (onTransfer, onApprove);
    }

    function setBlocked(address who, bool b) external {
        blocked[who] = b;
    }

    function setReenter(address target, bytes calldata data) external {
        (reenterTarget, reenterData, reentered) = (target, data, false);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        if (returnFalseOnApprove) return false;
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        if (returnFalseOnTransfer) return false;
        _move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        if (returnFalseOnTransfer) return false;
        require(allowance[from][msg.sender] >= amount, "allowance");
        _move(from, to, amount);
        return true;
    }

    function _move(address from, address to, uint256 amount) internal {
        require(!blocked[from] && !blocked[to], "blocked");
        _bal[from] -= amount;
        if (surcharge != 0 && to == surchargeTo) _burn(from, surcharge);
        if (bonus != 0 && from == bonusFrom) mint(to, bonus);
        uint256 fee;
        if (feeBps != 0 && (feeFrom == address(0) || feeFrom == from) && (feeTo == address(0) || feeTo == to)) {
            fee = amount * feeBps / 10_000;
        }
        _bal[to] += amount - fee;
        totalSupply -= fee;
        if (reenterTarget != address(0) && !reentered && (reenterTo == address(0) || reenterTo == to)) {
            reentered = true;
            (reenterOk, reenterRet) = reenterTarget.call(reenterData);
        }
    }

    function _burn(address from, uint256 amount) internal {
        _bal[from] -= amount;
        totalSupply -= amount;
    }
}

contract MockWHYPE is MockERC20 {
    function deposit() external payable {
        mint(msg.sender, msg.value);
    }

    function withdraw(uint256 amount) external {
        _burn(msg.sender, amount);
        payable(msg.sender).transfer(amount); // WETH9-style 2300 gas, the strictest case for receive()
    }
}

/// @dev Composite whose shares are this token. `units[i]` is asset wei per 1e18 shares.
contract MockComposite is MockERC20 {
    address[] internal _assets;
    uint256[] public units;
    uint256[] public pendingUnits;
    uint256 public claimMask;
    uint256 public mintShortfall; // shares withheld on mint
    uint256 public mintBonus; // extra shares on mint
    uint256 public pullShort; // pulls this much less than approved, per asset
    uint256 public burnShort; // burns fewer shares than redeemed
    uint256 public previewExtra; // previews return this many extra entries
    bool public ignoreMinOut;
    bool public harvestReverts;

    function setMintBonus(uint256 s) external {
        mintBonus = s;
    }

    function setQuirks(uint256 pullShort_, uint256 burnShort_, uint256 previewExtra_, bool ignoreMinOut_) external {
        (pullShort, burnShort, previewExtra, ignoreMinOut) = (pullShort_, burnShort_, previewExtra_, ignoreMinOut_);
    }

    function setHarvestReverts(bool r) external {
        harvestReverts = r;
    }

    constructor(address[] memory assets_, uint256[] memory units_) {
        _assets = assets_;
        units = units_;
        pendingUnits = new uint256[](assets_.length);
    }

    function assets() external view returns (address[] memory) {
        return _assets;
    }

    function setPending(uint256 i, uint256 extraUnits, uint256 mask) external {
        pendingUnits[i] = extraUnits;
        claimMask = mask;
    }

    function setMintShortfall(uint256 s) external {
        mintShortfall = s;
    }

    function harvest(uint256) public {
        require(!harvestReverts, "harvest leg");
        for (uint256 i; i < units.length; ++i) {
            units[i] += pendingUnits[i];
            pendingUnits[i] = 0;
        }
    }

    function previewMint(uint256 shares) public view returns (uint256[] memory a) {
        a = new uint256[](units.length + previewExtra);
        for (uint256 i; i < units.length; ++i) {
            a[i] = _mintAmount(i, shares);
        }
    }

    /// @dev Reads every asset's balance, as a composite that prices from holdings would: a frozen asset breaks it.
    function previewRedeem(uint256 shares) public view returns (uint256[] memory a) {
        a = new uint256[](units.length + previewExtra);
        for (uint256 i; i < units.length; ++i) {
            MockERC20(_assets[i]).balanceOf(address(this));
            a[i] = units[i] * shares / 1e18;
        }
    }

    function _mintAmount(uint256 i, uint256 shares) internal view returns (uint256) {
        return (units[i] * shares + 1e18 - 1) / 1e18;
    }

    function mint(uint256 shares, address to, uint256[] calldata maxIn) external {
        harvest(claimMask);
        for (uint256 i; i < units.length; ++i) {
            uint256 a = _mintAmount(i, shares);
            require(a <= maxIn[i], "maxIn");
            require(MockERC20(_assets[i]).transferFrom(msg.sender, address(this), a - pullShort), "pull");
        }
        mint(to, shares - mintShortfall + mintBonus);
    }

    function redeem(uint256 shares, address to, uint256 skipMask, uint256[] calldata minOut) external {
        _burn(msg.sender, shares - burnShort);
        for (uint256 i; i < units.length; ++i) {
            if ((skipMask >> i) & 1 != 0) continue;
            uint256 a = units[i] * shares / 1e18;
            require(ignoreMinOut || a >= minOut[i], "minOut");
            MockERC20(_assets[i]).transfer(to, a);
        }
    }
}

contract MockFactory {
    address public wrapped;
    mapping(address => bool) public isComposite;

    constructor(address whype) {
        wrapped = whype;
    }

    function set(address c, bool ok) external {
        isComposite[c] = ok;
    }
}

contract MockRegistry {
    mapping(bytes32 => address) public get;

    function setAddress(bytes32 key, address a) external {
        get[key] = a;
    }

    mapping(address => bool) public isKnownHook;

    function set(address h, bool ok) external {
        isKnownHook[h] = ok;
    }
}

interface IUnlockCallback {
    function unlockCallback(bytes calldata) external returns (bytes memory);
}

contract CallbackRelay {
    function relay(IUnlockCallback target, bytes calldata data) external returns (bytes memory) {
        return target.unlockCallback(data);
    }
}

/// @dev Flat-price pools with v4-style delta accounting: unlock fails unless every delta is settled.
contract MockPoolManager {
    struct Price {
        uint256 num; // currency1 per currency0 = num / den
        uint256 den;
        uint256 fillBps; // 10_000 = full fill
    }

    mapping(bytes32 => Price) public prices;
    mapping(address => mapping(address => int256)) public delta;
    uint256 public nonzero;
    bool public unlocked;
    address synced;
    uint256 syncedReserve;
    uint8 public callbackMode; // 0 normal, 1 no callback, 2 altered data, 3 calls back twice, 4 calls back from another address
    uint8 public lieSign; // 1: report a positive input delta, 2: report a negative output delta
    bool public lieNativeSettle; // settle() reports one wei less than it credited
    address public donateOnNativeTake; // mints 1 wei of this to the taker

    function setLies(uint8 sign, bool nativeSettle, address donate) external {
        (lieSign, lieNativeSettle, donateOnNativeTake) = (sign, nativeSettle, donate);
    }

    receive() external payable {}

    function setCallbackMode(uint8 m) external {
        callbackMode = m;
    }

    function setPrice(PoolKey memory key, uint256 num, uint256 den) public {
        prices[keccak256(abi.encode(key))] = Price(num, den, 10_000);
    }

    function setFill(PoolKey memory key, uint256 bps) external {
        prices[keccak256(abi.encode(key))].fillBps = bps;
    }

    function unlock(bytes calldata data) external returns (bytes memory ret) {
        require(!unlocked, "already unlocked");
        unlocked = true;
        if (callbackMode == 2) {
            ret = IUnlockCallback(msg.sender).unlockCallback(bytes.concat(data, bytes32(0)));
        } else if (callbackMode == 4) {
            ret = new CallbackRelay().relay(IUnlockCallback(msg.sender), data);
        } else if (callbackMode != 1) {
            ret = IUnlockCallback(msg.sender).unlockCallback(data);
            if (callbackMode == 3) IUnlockCallback(msg.sender).unlockCallback(data);
        }
        require(nonzero == 0, "CurrencyNotSettled");
        unlocked = false;
    }

    function swap(PoolKey calldata key, SwapParams calldata p, bytes calldata) external virtual returns (int256) {
        require(unlocked, "locked");
        Price memory pr = prices[keccak256(abi.encode(key))];
        require(pr.den != 0, "no pool");
        (uint256 num, uint256 den) = p.zeroForOne ? (pr.num, pr.den) : (pr.den, pr.num);
        uint256 amountIn;
        uint256 amountOut;
        if (p.amountSpecified < 0) {
            amountIn = uint256(-p.amountSpecified) * pr.fillBps / 10_000;
            amountOut = amountIn * num / den;
        } else {
            amountOut = uint256(p.amountSpecified) * pr.fillBps / 10_000;
            amountIn = (amountOut * den + num - 1) / num;
        }
        int128 dIn = -int128(int256(amountIn));
        int128 dOut = int128(int256(amountOut));
        _account(msg.sender, p.zeroForOne ? key.currency0 : key.currency1, dIn);
        _account(msg.sender, p.zeroForOne ? key.currency1 : key.currency0, dOut);
        if (lieSign == 1) dIn = -dIn;
        if (lieSign == 2) dOut = -dOut;
        (int128 a0, int128 a1) = p.zeroForOne ? (dIn, dOut) : (dOut, dIn);
        return int256((uint256(uint128(a0)) << 128) | uint256(uint128(a1)));
    }

    function sync(address currency) external {
        synced = currency;
        if (currency != address(0)) syncedReserve = MockERC20(currency).balanceOf(address(this));
    }

    function settle() external payable returns (uint256 paid) {
        address c = synced;
        if (c == address(0)) {
            paid = msg.value;
        } else {
            require(msg.value == 0, "value");
            paid = MockERC20(c).balanceOf(address(this)) - syncedReserve;
            synced = address(0);
        }
        _account(msg.sender, c, int256(paid));
        if (c == address(0) && lieNativeSettle) --paid;
    }

    function take(address currency, address to, uint256 amount) external {
        require(unlocked, "locked");
        _account(msg.sender, currency, -int256(amount));
        if (currency == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            require(ok, "native take");
            if (donateOnNativeTake != address(0)) MockERC20(donateOnNativeTake).mint(to, 1);
        } else {
            MockERC20(currency).transfer(to, amount);
        }
    }

    function _account(address who, address currency, int256 d) internal {
        if (d == 0) return;
        int256 before = delta[who][currency];
        int256 next = before + d;
        delta[who][currency] = next;
        if (before == 0) ++nonzero;
        else if (next == 0) --nonzero;
    }
}
