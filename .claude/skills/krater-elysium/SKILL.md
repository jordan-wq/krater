---
name: krater-elysium
description: Use for Elysium deployment, chain config, RPC, indexing, time or ordering logic, bridging, or any HyperCore work.
---
1. Read `docs/ELYSIUM_BRIEF.md`.
2. Define chains 99901 and 99801 with viem `defineChain`; never use viem's `elysiumTestnet`.
3. Use `ArbSys(100).arbBlockNumber()` for Elysium block numbers; never assume unique timestamps; keep log ranges within RPC limits.
4. No oracle exists: derive prices from pool quotes or time-weighted pool prices, never a single small pool.
5. Single sequencer, no public mempool; transactions via the HyperEVM delayed inbox are visible early.
6. HyperCore precompile and ElysiumCoreWriter: confirm they are live and ABIs are published before writing code against them. HyperEVM precompile addresses do not work on Elysium.
7. Verify every address against Kinetiq's or Uniswap's official lists. Deploy to mainnet only with founder approval in chat.
