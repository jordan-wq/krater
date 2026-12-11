# Alchemy Elysium credit request: draft text

For the founder to submit at https://www.alchemy.com/credits-program/elysium from the Alchemy account (not submitted by Claude). Approval is Alchemy's call, final and not guaranteed. Read the terms first: https://www.alchemy.com/terms-conditions/elysium-credit-program-terms-and-conditions. Remove anything you do not want public.

**Project:** Krater, tools for Montra baskets (Composites) on Elysium: live basket prices and history, plus contracts that turn trading fees into basket shares for holders (in testing, not deployed, not audited).

**What we use Alchemy for:** reading chain state through the website (basket prices every few seconds, pool depth, trade history) and for a keeper that builds holder lists and runs fork tests. Today we run on the free plan and hit its limits: about 6 requests per price read.

**Why it helps Elysium:** it makes Montra baskets readable without a login or a wallet, and it needs steady, honest RPC reads on Elysium.

**What we would spend credits on:** RPC reads (mainnet, chain 99901), `eth_getLogs` for history, debug calls for fork testing.

**Status, said plainly:** website live behind a login for the team; no contract deployed on mainnet; nothing audited.
