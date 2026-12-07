# KraterPot Implementation Plan

> **Original plan, already built.** Review fixes later changed the limits, the liquidity range, who may call `record` and `erupt`, and the fee split. `docs/adr/0006-krater-eruption-direction.md` and `contracts/src/KraterPot.sol` are current.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One contract per community that collects creator fees in HYPE and pays them out slowly into the basket and its pool, with no way for anyone to take the money.

**Architecture:** `KraterPot` is ownerless. `wire` fixes the basket and one native-HYPE pool per asset, once. Swaps and liquidity go straight to the v4 PoolManager. Guards compare the live pool with readings the pot stores in 10-minute buckets.

**Tech Stack:** Solidity 0.8.26, Foundry, forge-std 1.9.7. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-06-krater-eruption-design.md` and `docs/adr/0006-krater-eruption-direction.md`.

## Global Constraints
- Local tests and anvil fork only. No deploy script. No commit without founder approval.
- Compiler settings in `contracts/foundry.toml` stay frozen.
- No owner, upgrade, pause, withdraw, delegatecall, negative `liquidityDelta`, `updateRecipient`, `rotate` or `lowerTotalFee`.
- Constants: `SLICES 24`, `SLOT 1 hours`, `IGNITION_GAP 24 hours`, `BUCKET 10 minutes`, `LOOKBACK 6`, `MIN_BUCKETS 4`, `MIN_SQRT_BPS 9760` (token at most 5% dearer), `MAX_SQRT_BPS 10500` (deepen only, token at most about 10% cheaper), `MAX_FEE_BPS 1200`, `MAX_SUPPLY_JUMP_BPS 500`, `MAX_SHARE_PRICE_GAP_BPS 1200`, `TIP_BPS 50`, `MAX_TIP 0.005 ether`, `MAX_FEED_BPS 200` (of share supply, per hour), `MIN_SPEND 0.001 ether` per call, `MAX_ASSETS 8`, `MIN_THRESHOLD 1 ether`.

## Review Focus
1. Pool price pushed up, or shares minted, right before a slice: the slice reverts.
2. Anti-snipe fee active: the slice reverts even though the price looks normal.
3. Thin pool: a full slice reverts, a smaller one works, and the rest stays available.
4. Shares, HYPE or WHYPE sent to the pot by a stranger: nothing breaks and no limit is bypassed.
5. Basket pool opened first by a stranger at an absurd price: deepen waits, feed still works.

## Files
- Create `contracts/src/KraterPot.sol`, `contracts/src/interfaces/IKrater.sol` (launch hook, splitter, v4 liquidity and `extsload` signatures)
- Create `contracts/test/unit/KraterPot.t.sol`, `contracts/test/unit/KraterPot.invariant.t.sol`, `contracts/test/mocks/PotMocks.sol`
- Create `contracts/test/fork/KraterPot.fork.t.sol`

## Interface
```solidity
enum Side { Feed, Deepen }
struct Pool { uint24 fee; int24 tickSpacing; address hooks; } // currency0 is native HYPE, currency1 the asset
constructor(address deployer, IPoolManager, ICompositeFactory, IMontraRegistry, uint128 threshold, uint16 feedBps)
function wire(address hook, bytes32 launchPoolId, address basket, Pool[] calldata pools) external; // deployer, once
function collect() external returns (uint256);   // open: claims fees from the hook or the splitter
function ignite() external;                      // open: sets `threshold` aside, split by feedBps
function record() external;                      // open: stores readings for the current bucket
function erupt(Side side, uint256 shares) external returns (uint256 spent); // open: part or all of a slice
function references() public view returns (bool ready, uint160[] memory cheapest, uint160[] memory dearest, uint256 supply); // sqrtPriceX96
function available(Side side) public view returns (uint256); // HYPE this side may spend now
```

### Task 1: Wiring, collecting, ignition
- [ ] Tests first: only the deployer wires, once; bad hook, pool order, uninitialised pool, over 8 assets, non-composite and missing launch token are refused; `collect` works for direct and splitter recipients; `ignite` needs a full pot and a 24-hour gap, sets aside exactly `threshold`, and adds to unspent reserves.
- [ ] Run `forge test --match-contract KraterPotTest`, see them fail; implement; see them pass.

### Task 2: Readings
- [ ] Tests first: a bucket keeps the highest and lowest sqrt price and the lowest supply; under 4 of the last 6 full buckets is not ready; the current bucket never counts; the median ignores a minority of false readings either way; old ring entries are not reused.
- [ ] Fail, implement, pass.

### Task 3: Feed
- [ ] Tests first: buys `previewMint(shares)` and sends all of it to the basket; hourly limit, 2% supply cap, minimum spend, price limit, fee limit, supply jump, no readings; the tip and its cap; reentry is refused.
- [ ] Fail, implement, pass.

### Task 4: Deepen
- [ ] Tests first: opens the pool at the shares' value if missing; adds full range; refuses a bad pool price; returns swap fees to the pot; stray shares cannot block or over-spend it; a frozen asset stops nothing but its own call.
- [ ] Fail, implement, pass.

### Task 5: Whole-life tests
- [ ] Invariants under random calls: HYPE held covers the reserves; liquidity never falls; the only HYPE leaving goes to the PoolManager, WHYPE and tips; no tip above its cap.
- [ ] Fork: a real launch with a 30/70 split, trades, `collect`, `ignite`, readings, both sides over 24 slices, and the sandwich, last-second-mint and anti-snipe attacks refused.

### Task 6: Review
- [ ] Run the full suite with `ELYSIUM_FORK=true forge test --isolate`.
- [ ] `security-auditor` review; fix or record each finding, with a test for each fix; update ADR 0006.
