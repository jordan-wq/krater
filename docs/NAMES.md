# Names

One row per branch, tool or planned thing. Rule: `CLAUDE.md`, "Names". Last checked 2026-12-11.

## Branches
| Name now | What it is | Better name, once free |
|---|---|---|
| `main` | The live website (private) | keep |
| `phase-1` | Newest work, not live | `develop` |
| `claude/practical-heyrovsky-0c3e52` | Depth tool, lending plans. Backed up on GitHub as `feature/depth-tool` | `feature/depth-tool` |
| `claude/three-percent-fee` | Open pull request 12 | keep until it closes |
| `claude/project-thread-odnf8a` | Options trading plan (2026-12-17) | `plan/options` |
| `claude/laughing-lamport-b1b7ff` | v1 write-up, merged into `phase-1` | delete |

Deleted 2026-12-11 (founder's yes), all fully inside `main`. To bring one back: `git branch <name> <commit>`. `claude/` + `archive-first-site` af49549, `compute-value-and-logos` 5157532, `home-live-0373c4` 19cb9cc, `krater-split-and-burn` afea0d3, `launch-words` 6acc04f, `min-holding-100k` 4a9d55a, `notes-after-pr-6` 1e51393, `notes-after-pr-9` 172a6a7, `notice-and-headers` 1d78a10.

## Tools and contracts
| Name | What it does | State |
|---|---|---|
| `KraterPour`, `KraterBurn`, `KraterGas`, `PourFiller` | KRATER's contracts | Built, not deployed, not audited |
| `KraterPot`, `KraterLauncher` | Open launches | Built, not deployed, not audited |
| `pour-bot` | Runs KRATER's rounds | Practice mode only |
| `preflight` | Checks a basket before it is named | Built |
| Depth tool (`depth`, `mixes`) | Measures pools, suggests mixes | Being built |
| Exit helper | Gets a holder out of a basket | Planned (C2) |
| `CompositeValuer` | Values a share from what it holds (C1) | Built, no price source, not deployed, not audited |
| Depth panel | Shows how much can be sold (C1) | Built on `phase-1`, not live |
| Cheaper-way buying | Pool or mint, whichever gives more shares (next plan 1) | Planned |
| Claim and skip handling | Harvest and exit around a broken or frozen part (next plan 2) | Planned |
| Season vault | Holds several baskets for depositors (next plan 4) | Planned, needs its own founder decision |
| `QuoteGuard` | HyperCore check on pool prices (next plan 5) | On hold |
| Lending market, `Liquidator` | Lending against baskets | Planned (C3), needs its own founder decision |
| `homeOnly`, In development page | Opens only Home; every other page shows In development and is left out of the public files | Built on `phase-1`, not live |
| Options (`KraterOptions`, working name) | Fully backed options on Elysium tokens | Planning, kind not picked |
| How it is built | Home part: what is live, built and planned, and the Montra and Elysium parts | Built on `phase-1`, not live |
