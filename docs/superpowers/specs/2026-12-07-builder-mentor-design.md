# Builder mentor agent (short design)

**Status: written 2026-12-07, waiting for the founder's approval. Nothing is built.**

## Why
In a year the founder wants to have built real infrastructure that others depend on (their own chain, or a project on the scale of Montra), and a product people use every day. The mentor helps them become that builder. Krater is the first project, not the limit.

## Goals
- Turn the one-year goal into the next concrete step.
- Remember progress between sessions.
- Judge ideas by who would use them, and say so bluntly.

## Not goals
- Building or changing project code.
- Running on a schedule (maybe later).
- Replacing `product-lead`, which still owns what Krater builds now.

It has failed if it cheers every idea, invents progress or users, or sends the founder off to a new idea before the current one has been put in front of people.

## Approaches
| Way | Trade-off |
|---|---|
| **Mentor for every project, with a notebook (picked)** | Follows the founder. Knows only the notebook and what it reads |
| Krater-only strategist | Deeper on Krater, no help on the next project |
| Mentor plus a monthly check-in | Harder to ignore, more to set up, reports may go unread |

## What gets made
1. `~/.claude/agents/builder-mentor.md`: the agent, available in every project on this computer.
2. `~/.claude/mentor/notebook.md`: the goal, what has shipped, who uses it, lessons, and the current next step. Seeded with the goal above. The founder can read and edit it.

## How it behaves
- Reads the notebook first, then the current project's own mission and plans if there are any.
- Asks of every step: **who uses this today, and who would miss it if it vanished?**
- Ends with one next step, small enough to finish in about two weeks, and how to tell it worked.
- Prefers a small piece of infrastructure with real users over a large one with none. A chain has to be earned that way.
- Keeps facts and guesses apart. Looks up anything time-sensitive.
- Updates the notebook with what actually happened. Writes nowhere else.
- No investment advice, no price or return promises. A project's own hard rules still apply.

## How to use it
Say "ask the builder mentor" and your question. It works in the background and Claude passes its answer back, so it is not a separate chat window.

## Limits
"Writes nowhere else" is an instruction, not a lock. Whether its advice is any good is untested until used.
