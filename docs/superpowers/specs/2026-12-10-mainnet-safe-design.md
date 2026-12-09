# Mainnet Safe for KRATER's admin and team wallet (short design)

**Status: draft for founder approval, 2026-12-10. Nothing created. Creating the Safe is a mainnet transaction: it needs the founder's explicit go-ahead in chat for that action.**

## Intent
One Safe on Elysium mainnet (chain 99901) that will hold `KraterPour`'s `admin` role and receive the 9% team share (ADR 0008), so these do not depend on a plain wallet. Founder (2026-12-10): just them, using their own devices.

## Goals
- A Safe 1.3.0 on SafeL2, created from Kinetiq's published contracts, with an address we can verify on chain.
- Before anything depends on it: owners, threshold, version and fallback handler read back from the chain and written to `deployments/`.
- A path to add signers and raise the threshold later without changing the address.

## Non-goals
- No other Safe, module, guard or delegate. No contract of ours is deployed by this.
- Not the bot's wallet: `KraterPour`'s operator and the pour bot stay plain wallets (the contract requires it).
- No testnet practice run (parked by the founder, 2026-12-09).

## Anti-goals (a failure even if it works)
- A key, seed phrase or keystore passing through Claude, chat, `.env` or git.
- The Safe becoming `admin` or receiving money while it is still a 1-of-1.
- A look-alike Safe: wrong singleton, wrong factory or a different version.

## Approaches (founder picked B)
| | What | Trade-off |
|---|---|---|
| A | 2-of-3, three devices the founder owns | Survives losing one device; no single stolen device can act. Three keys to keep safe. Recommended by Claude |
| **B** | **1-of-1 now, add signers later (picked)** | Simple. One stolen key controls everything, so it adds almost nothing over a plain wallet until signers are added |
| C | 2-of-2 | Safer against theft, but losing one device locks the role for good |

**Claude's condition on B (the founder can change it):** go to 2-of-3 before the Safe becomes `admin` or holds funds. Adding owners and the threshold is done by the Safe itself, so the address stays the same.

## Constraints and facts (checked 2026-12-09, `docs/ELYSIUM_BRIEF.md`)
- Kinetiq: deploy behind **SafeL2** `0x3E5c63644E683549055b9Be8653de26E0B4CD36E`; proxy factory `0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2`; fallback handler `0xf48f2B2d2a534e402487b3ee7C18c33Aec0Fe5e4`. All have code on chain; SafeL2 reports 1.3.0.
- Safe's own web app may not list Elysium: not checked. If it does not, the Safe is made by calling the factory's `createProxyWithNonce(singleton, initializer, saltNonce)` from the founder's wallet.
- `KraterPour.admin` moves in two steps: `proposeAdmin(safe)` by the current admin, then the Safe must send its own accept transaction.
- Safe addresses depend on the factory, singleton, owners, threshold and salt: do not assume the address will match other chains.

## The how, as Claude proposes it (founder not yet asked)
1. Founder names the signer address (their device wallet's public address only).
2. Claude prepares the exact call (to, calldata, value 0) and a human-readable check list. Claude sends nothing.
3. Founder signs and sends it from their own wallet, after approving the action in chat.
4. Claude reads back from the chain: code at the new address, singleton, owners, threshold, version, fallback handler, nonce 0. Records it in `deployments/` and the handoff.
5. Later: add two signers and set the threshold to 2 (Safe transactions the founder signs), re-verify, then use the Safe as `admin` and for the team share.

## Left to the builder
The exact initializer encoding and a read-back script (read-only, in `keeper/`, with a test against the testnet or a fork where the same Safe contracts exist).

## Open for the founder
- Which wallet and device will be the first signer (public address only)?
- OK to make 2-of-3 a condition before admin or funds (Claude's proposal)?
