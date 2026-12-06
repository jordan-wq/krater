---
name: krater-keeper-safety
description: Use when writing, changing or running any Krater keeper or bot that sends transactions.
---
1. Default `DRY_RUN=true`. Live mode needs founder approval in chat and caps in config.
2. Before sending: quote every leg, simulate the whole route with `eth_call`, and require profit after gas and pool fees above `MIN_PROFIT_BPS`.
3. Guards on every call: `minOut`/`maxIn`, short deadline, max size per trade, daily volume cap, max gas price.
4. Pass the price you saw and revert on drift where the contract supports it.
5. Skip: assets in anti-snipe windows, frozen or paused assets, composites flagged stranded, pools too thin for the size.
6. Hot wallet holds only working capital; profits sweep to the treasury Safe.
7. One nonce manager per wallet; handle reverts without retry storms; respect RPC rate limits.
8. Log every decision with inputs, and alert on failures.
