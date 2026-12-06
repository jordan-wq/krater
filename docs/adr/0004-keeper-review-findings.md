# ADR 0004: Keeper review findings (security F1-F13, QA coverage)

Status: applied to `keeper/` on 2026-12-06; re-review fixes (below) applied the same day and not yet re-reviewed. The keeper stays read-only with `DRY_RUN=true`.

## Fixed (each has a unit or fork test unless noted)
| # | Change |
|---|--------|
| F1 | `assets()` mismatch marks the composite broken. Snapshot shape, chain id, factory (vs registry) and `isComposite` per entry are validated. |
| F2 | Errors are classified; unknown counts as transport. Transport never becomes "frozen" or "not a launch token". A skipped-frozen leg gives `complete=false`, a null total and a `forfeited` list. |
| F3 | No priced leg, no assets or zero shares gives a null total and confidence `none`. `pricedHype` removed. |
| F4 | Pool routes capped at `medium`; 100 HYPE depth floor; size-vs-depth, route divergence, negative impact and shared pools give `low`. |
| F5 | `decisionGrade` field; health flags and formula problems lower confidence and clear it; an unchecked formula is reported. |
| F6 | Discovery reads pinned to the quote block; cache keyed (asset, block) with TTL; nothing cached after an error. |
| F7 | Wall-clock head age (60 s) on `rpc`; stale quotes are unpriceable; no default target. |
| F8 | Checks re-run after a run; timer helper; hook, WHYPE and factory checks; code hash pins; optional second RPC. |
| F9 | Only the RPC host is printed; URLs in error text are cut to scheme and host. |
| F10 | Abort signal, request budget, exponential backoff; 429 is a transport error. |
| F11 | Safety test anchored to its own path; import and dependency allowlists; wider grep; RPC method allowlist. |
| F12 | README rewritten; "7 composites with unharvested rewards" corrected to 4 composites, 7 flags. |
| F13 | `rv=0` reported, no `-0`, zero buy cost rejected, `earnedMany` transport errors flagged, decimals validated (file and chain). |
| QA | Minimum coverage asserted; swallowing `catch {}` removed; frozen, reverting `balanceOf`, stranded, anti-snipe and `mint()` fork tests; edge and property tests; CLI and snapshot error tests. |

Two further defects found by the new tests and fixed: `solveMinIn` could run out of iterations and return a cost far
above the minimum (it now returns nothing unless converged); an abort raised synchronously inside a call was missed.

## Deferred
- **Manipulation resistance** (time-weighted or median prices, minimum observation windows): Phase 1b Feed.
- **Calibrating thresholds** (`keeper/src/pricing/thresholds.ts`): placeholders. Today they leave 3 of 81 rows
  decision-grade. Needs a product decision with data; do not relax them just to get more rows.
- **Joint simulation of shared-pool legs**: belongs to the route builder (1.5). Flagged for now.
- **Enforcing `decisionGrade`** in a consumer: no consumer exists yet. Task 1.6 guards must require it.
- **Cancelling in-flight HTTP requests**: abort stops further calls and waiting; the request ends at its own timeout.
- **Re-check timer in a running loop**: helper tested, no loop yet (1.7).
- **Code pins for hooks added later**: they only need to have code; the second-RPC check compares their hashes.
- **Block-age limit for `rpc`** (50 blocks): not tuned to Elysium block time, not run against the public RPC.
- **Real stranded or anti-snipe examples**: none existed at the fork block; covered with stubbed `LaunchLens` code.

## Rejected or done differently
- **Rebuilding the asset list from chain on mismatch (F1 alternative):** rejected. Symbols and decimals would be
  unreviewed; refusing the composite is simpler and fails closed.
- **Reporting a HYPE forfeit figure for frozen legs (F2 alternative):** not done. A frozen asset has no executable
  sale for the composite, so units are listed instead of a price.
- **Refusing a planted-pool quote outright (F4):** not done. The quote is returned as `low` (so not decision-grade).
  Picking the lower route instead would let an attacker steer the value downwards just as easily.
- **`mint()` fork test via `anvil_setCode` or funded accounts:** replaced by `eth_call` with storage overrides, which
  runs the real token code and sends nothing.

## Re-review (2026-12-06)
| # | Change (regression tests: `keeper/test/rereview.test.ts`, fork tests where noted) |
|---|--------|
| 1 | CCIP-Read off (`ccipRead: false`) in the one place a client is built (`readOnlyClient`); `OffchainLookup` is a revert. Also a fork test with hostile token code. |
| 2 | A dropped, empty, unreadable or refused pool caps at `low`; depth is an executed probe (virtual reserves can only fail a pool); `medium` needs a second deep route sharing no pool and within the divergence limit. |
| 3 | The composite pool needs both executable quotes and is graded on impact and depth (`PoolReport.confidence`). |
| 4 | `eth_getStorageAt` allowed; ERC-1967 implementation, admin and beacon pinned for every checked contract (empty unless listed), plus the implementation's code hash. Fork test swaps WHYPE's implementation. |
| 5 | Discovery errors, failed routes and a missing mid price cap at `low`. |
| 6 | The depth floor applies to every hop (converted at mid), so WHYPE-quoted and token-quoted pools get it. |
| 8 | JSON-RPC code 3 or revert data outranks "429"/"timeout" words; HTTP status and rate-limit codes still outrank both. |
| 9 | The 200,000 request budget is per one-hour window. |
| 10 | Cross-check must be a different parsed host (loopback: different port); `--target fork` refuses non-local URLs. |

Placeholder thresholds were tightened: divergence 25 bps, impact 500 bps, `low` when a quote is more than 3 blocks old
(or the head more than 10 s old on `rpc`); unpriceable still only past 50 blocks, so a snapshot stays usable.

Proxies, read on the local fork: WHYPE is an upgradeable proxy (implementation
`0xf098387f303b6bbfe9da7cb16f70639b76430542`, admin `0xdeae688c60778379f98f3e29c7e94d6e3934a30a`, whose `owner()` is
`0xce4ceced412aa9359840c7d52bbd99827a5d42b9`; that owner is not monitored). The "upgradeable factory" in
`MONTRA_BRIEF.md` is the token **LaunchFactory** (registry key `factory`, `0x38d3ef3a06d18fa3286fb5deafe611be725fcd15`,
implementation `0x54b5b72311fa360cd827ccaf2835bfba44f63840`). `CompositeFactory` has empty ERC-1967 slots (this does not
rule out other upgrade patterns). The keeper does not call LaunchFactory and does not pin it.

## Finding 7: token transfer behaviour (open, for the route builder)
Pricing assumes a token moves exactly the amount asked. The pool quotes and the 1-unit frozen probe do not show
fee-on-transfer, rebasing, `false` instead of revert, size or recipient limits, blocklists, callbacks, or behaviour that
depends on caller or block. A quote or `decisionGrade` is therefore never enough to trade on.

Requirements for the route builder and guards (tasks 1.5, 1.6). None exists yet:
1. Simulate the whole route atomically in one `eth_call` (executor, all legs, mint or redeem), from the real sender,
   and decide on **balance deltas** of every token touched, not on return values. This also covers shared-pool legs.
2. `minOut` / `maxIn` on every hop, and on `mint` / `redeem`.
3. Minimum profit after pool fees and gas, enforced on chain from balance deltas.
4. A short deadline; re-quote and re-check `decisionGrade` and block age just before sending.
5. Exact approvals, reset to zero in the same transaction.
6. An explicit `skipMask` chosen by the guard and logged; never derived silently from the frozen probe.
7. Per-trade size, daily volume and gas price caps held outside the pricing code, so a wrong price cannot raise them.
8. A token allowlist (reviewed behaviour, code hash and proxy slots pinned); anything else is not traded.

## Re-review: deferred
- Manipulation resistance is still Phase 1b. Two deep, agreeing, moved or planted pools would still read `medium`.
- Anyone can create a dust or empty pool at an unused tier and force an asset to `low` (fails closed).
- Beacon proxies: a pinned beacon's `implementation()` is not read. No checked contract uses one.
- Asset tokens and hooks added later have no pins (an added hook that is an ERC-1967 proxy is refused).
- The composite pool has no second pool to compare with; its check is against the value computed from the legs.
