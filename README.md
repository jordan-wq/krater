# Krater starter pack for Claude Code

## Start
1. Unzip, `cd krater`, run `git init`.
2. Open the folder in Claude Code (desktop Code tab, or `claude` in a terminal). Check `/agents` and `/skills`.
3. Paste the kickoff prompt.

## Kickoff prompt
```
Read CLAUDE.md and everything in docs/. Do not write product code yet.
1. Have product-lead restate the Phase 1 scope and list the open questions in docs/OPEN_QUESTIONS.md that block it.
2. Run Phase 0 from docs/EXECUTION_PLAN.md: toolchain check (ask before installing), an anvil fork of Elysium mainnet, and read-only calls that resolve Montra's registry and list existing Composites.
3. Record results in docs/adr/ and run the krater-phase-gate skill. Stop for my approval.
```

## You will need
Node 22+, Foundry, an Elysium RPC (Alchemy credits are free for builders), a test wallet with no real funds. A small funded wallet only when you approve going live.

## Contents
- `docs/`: mission, product, plan, Montra and Elysium briefs, prior art, open questions, token plan, brand, threat model
- `.claude/agents/`: 11 specialists
- `.claude/skills/`: 7 Krater skills and 6 Trail of Bits security skills (see THIRD_PARTY.md)
- `.claude/settings.json`: blocks some risky commands. A safety net, not a sandbox.
