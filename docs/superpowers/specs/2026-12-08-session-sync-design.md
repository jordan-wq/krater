# Keeping all sessions in step (design)

**Status: waiting for the founder's approval. Nothing is built.**

## Why
On 2026-12-08 one session recorded that the burn and gas contracts did not exist, after another session had built and merged them.
It had checked GitHub when it started, not again before writing. Every session should know what the others did, without anyone having to remember to tell it.

## Goals
1. A session starts knowing what was last done, by whom, and what is unfinished.
2. It hears about changes while it works, not only at the start.
3. It cannot quietly edit a file that `main` has changed since its copy was made.
4. The record is kept even if a session is stopped halfway.

**Not goals:** sessions chatting live, sync with other computers or cloud sessions beyond what is on GitHub, merging code automatically.
**It fails if:** it slows every message noticeably, blocks work when GitHub is unreachable, writes secrets to a file, or sessions learn to ignore it because it says too much.

## Approaches
| Way | Trade-off |
|---|---|
| A skill and a rule in `CLAUDE.md` | Quick, but each session has to obey |
| **Hooks plus one skill (picked by the founder)** | Automatic. More to build and test |
| The same plus an activity board on GitHub | Reaches other computers. Not needed now |

Ready-made community handoff plugins were not used: they run their own scripts and were not read.

## What gets built
One Node script, `.claude/hooks/sync.mjs`, no packages, set up in `.claude/settings.json`.

| When | What it does |
|---|---|
| Session starts | Fetches GitHub. Shows: newest commits on `main`, how far behind this copy is, other copies of the project (branch, unsaved files), the last 10 log lines |
| You send a message | Fetches again, at most once a minute. Says only what is new since this session was last told. Says nothing if nothing changed |
| Before a file edit (Edit, Write) | Fetches if the last fetch is over a minute old, since others can merge in the middle of a task. **Stops the edit** if `main` changed that file since this copy split off, and says how to catch up. Warns if another session touched the same file in the last 2 hours |
| After an edit or a command | Adds a log line for changed files and new commits. After a command it also warns about the two cases above |
| Claude finishes | Adds a log line. If files changed and there is no handoff note, asks once for one |

**The shared log** is `.git/krater-sync/log.jsonl`. All copies of the project on this computer share that folder, and git never uploads it.
A line holds: time, session, branch, event, file names, commit titles. **Never** messages, commands, file contents or settings values. Old lines are dropped after 500.

**The `krater-sync` skill** (`.claude/skills/krater-sync/SKILL.md`): how to read the log, and what to write when finishing a task: done, checked how, untested, next. The note goes in the log; lasting facts still go in `docs/HANDOFF.md`. One line in `CLAUDE.md` points to it.

## Limits
- A command that writes files (a script, `git` itself) is not stopped beforehand. It is only noticed afterwards.
- A session stopped by you skips the "finishes" step. Its edits and commits are already logged.
- A copy whose branch does not have these files gets none of this. It must be merged into `main`, and older branches updated.
- The log shows what changed. Why depends on the session writing the note.
- If GitHub cannot be reached, it says so and lets work go on.
- Not confirmed in the official docs: that project hooks behave the same in every extra copy (worktree), and whether open sessions pick them up without a restart. Both get tested.

## Checks before it counts as working
1. Automatic tests on a throwaway repository with a pretend GitHub: each row above, plus no network, a damaged log and two sessions writing at once.
2. **Replay today:** an old copy, `main` changes `docs/HANDOFF.md`, the edit must be stopped. Remove the check and the test must fail.
3. Real run: two sessions here, one in an extra copy. Record what each was told.
4. Time added to a message and to an edit, measured. Aim: under 2 seconds with a fetch, under 0.3 without.
5. A review by someone who did not build it.

## Building it
On its own branch from the newest `main`, so today's out-of-date folder is not touched. Nothing is committed, pushed or merged without the founder's OK.

## Left to the builder
Wording of messages, how the script is split up, test layout.
