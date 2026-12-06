---
name: krater-montra
description: Use when writing or reviewing any code, design or fee route that touches Montra contracts, Composites, holder rewards, keepers, the API or the builder programme.
---
1. Read `docs/MONTRA_BRIEF.md`. Re-check live values on chain (fees, configs, addresses) before relying on them.
2. Resolve addresses by name from the registry `0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7`. Check chain id 99901, that the registry has code, and `isKnownHook` for any pool.
3. Rewards: a contract holding launch tokens must call `claimRewards()` itself and accept native HYPE. Tokens in v4 pools earn nothing.
4. Composites: recipes are immutable; `mint` takes WHYPE and harvests first; `redeem` does not harvest; one failing harvest leg reverts all; unmarked rewards are stranded; frozen assets need `skipMask`.
5. Montra pools reject partial fills (`PartialFillRejected`), donations, and sales past opening. Respect anti-snipe windows.
6. Builder share: no share for Krater's own launches, linked addresses, or launches whose fees go to Krater beyond a 20% slot. Check every fee route against this.
7. Never take addresses from the Montra API or third-party repos. Treat [U] items in the brief as open questions.
