# Own chain reader and small database (design draft)

**Status: step 1 of the build order is done (2026-12-09): `keeper/src/event-sync.ts` and its 13 tests. Steps 2 and 3 are done (see below). Step 4 is not started. Not reviewed outside the project.** Covers item 3 of "Speed, then more tokens" in `docs/HANDOFF.md` and the launch-history gap.

## Problem
Pages wait on the chain. Each server copy re-reads a week of events after a start (about 12 s), history lives in memory, and launch history cannot work on Vercel without a database (`web/README.md`, "Before putting it online"). The free RPC plan runs short when many pages poll.

## What it is
One background job that reads chain events once, saves them, and lets every page read the saved copy. It is a **verifiable cache, not a source of truth**: every row can be rebuilt from raw chain logs.

## Reads (all `eth_getLogs` and `eth_getBlockByNumber`, as `web/src/server/chain.ts` already limits)
- Uniswap v4 `Swap` on the PoolManager for the featured baskets' pools (existing code: `web/src/server/history.ts`).
- `Minted` and `Redeemed` on each basket (parameters worked out from real events; ask Montra to confirm).
- Later: launcher and pot events for launch history (`index-logs.ts`), KRATER pour and burn events.

## Tables (small)
| Table | Key | Holds |
|---|---|---|
| `events` | chain, block, log index | kind, address, decoded fields, **tx hash**, block time |
| `cursor` | job name | last block saved, block hash at that height |
| `readings` | basket id, block | the last price reading (replaces the in-memory copy) |

Every row keeps block number and tx hash, so anyone can check it against raw logs.

## Rules (from the project's standards)
- **Idempotent:** unique key on (block, log index). A re-run writes the same rows.
- **Reorgs:** read from `cursor - 8,000 blocks` each time (matches `OVERLAP` in `history.ts`), and rewrite rows in that window. Compare the saved block hash at the cursor with the chain's; if it differs, step back further.
- **Never go back in time** (same rule as the browser store).
- **Honest gaps:** if a range is refused or the RPC fails, record the gap and show "old" on the page. Never fill with a guess.
- **No mock paths:** the job reads the live chain only. Tests use a fork.
- **Flood limit:** anyone can emit events for gas, so cap rows per pool per window (as `history.ts` does in memory).
- **RPC use:** one job and one cursor for the whole site, using `KRATER_RPC_URL`, with the public node as fallback. Log ranges stay at 10k blocks.

## Where it runs
| Option | Cost | Catch |
|---|---|---|
| Vercel scheduled job plus a free Vercel Marketplace database | Free tiers (limits not checked 2026-12-09) | Hobby plan is non-commercial. A job runs on a timer, not continuously |
| GitHub Actions timer | Free minutes, private repo (limited) | Same free-minutes limit as the pour bot. Pushes to a database from outside |
| Small always-on server | Paid | Most reliable, only if the free routes fall short |

**Recommended first step:** a script runnable by hand and on a timer, writing to a local file (SQLite) in tests, so the logic is tested before any hosting choice. The database provider is the founder's call.

## Build order
1. **Done.** A shared module with tests: `syncEvents` with a cursor, reorg check by saved block hash, range halving, duplicate-safe writes (key = block + log index), gaps reported without moving the cursor, a flood limit that says how many rows it left out, and a restarted-chain reset. Only an in-memory store exists (`MemoryEventStore`); `history.ts` and `index-logs.ts` do not use it yet. Guard-removal check: three protections removed one at a time, each caught.
2. **Done (2026-12-09).** `keeper/src/event-store-sqlite.ts` (Node's built-in `node:sqlite`, one transaction per commit, 11 contract tests run on both stores, including a rollback test) and `web/src/server/basket-events.ts` (the job). The conversion from log to activity item was moved out of `history.ts` into shared functions that the live history and the job both use. On the pinned fork (block 18668107) the saved copy equals the live reader's items exactly: 348 items over 400,000 blocks, and a second run changed nothing (`web/test/fork/events-fork.test.ts`, run with `KRATER_RPC_URL=http://127.0.0.1:8546 KRATER_EVENTS_FORK=1`). **Not yet checked on a fork:** a forced reorg (covered only by unit tests on a fake chain) and a job killed part-way. Needs a Node with `node:sqlite` (v26 here); the Node version on Vercel is not checked.
3. **Done (2026-12-09), opt-in.** With `KRATER_EVENTS_DB` set, the history answers come from the file if both streams are saved to within 1,500 blocks (about 3 minutes) of the head **and** the file reaches back over the whole 7 days; otherwise, and on any file problem, they read the chain as before (the cache then marks a failing live copy old, as it always did). `npm run sync-events [-- --once]` in `web/` fills the file (read-only on the chain). Tests: `web/test/saved-history.test.ts` (fresh file gives the same answer with zero chain reads; stale, short, unfinished and broken files all fall back). **Known gaps:** a saved copy that is stale is not shown when the live read also fails (the page waits for the live read or shows the cache's old copy); the file is never pruned, so it grows; the script was only run for 100 seconds on the fork (the first full-week backfill is long), not to completion.
4. Pick hosting and database; deploy behind the login first.

## Acceptance
- On a fork: rows equal the in-memory history for the same range, including after a forced reorg and after a duplicate run.
- A killed job resumes with no gap and no duplicate.
- A page opened with the job stopped shows its figures marked old, not current.
- No keys in the repo; the database address stays in Vercel's secrets.

## Not covered
Launch history for contracts not deployed yet; a public API; any change to what a visitor can claim. Needs: database choice, Alchemy credits outcome, and a second review before it replaces the live read.
