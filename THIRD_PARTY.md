# Third-party skills

From https://github.com/trailofbits/skills at commit 149d7b2, licensed CC BY-SA 4.0 (LICENSE copied into each folder):
token-integration-analyzer, secure-workflow-guide, audit-prep-assistant, entry-point-analyzer, property-based-testing, differential-review.

Changes: removed each skill's agents/ folder (configs for another tool). Pattern-scanned and spot-read, not fully audited.

# Third-party code (contracts/)

| Dependency | Version | Licence | Use |
|---|---|---|---|
| [forge-std](https://github.com/foundry-rs/forge-std) | v1.9.7, commit `77041d2ce690e692d6e03cc812b57d1ddaa4d505` | MIT or Apache-2.0 | Tests only. Cloned into `contracts/lib/` (git-ignored); nothing from it is in `src/`. |
| solc | 0.8.26 | GPL-3.0 (compiler, not linked or copied) | Build |

No Uniswap or OpenZeppelin code is used or copied. The PoolManager, Composite, factory, registry and WHYPE interfaces in `contracts/src/interfaces/IExternal.sol` were written from public function signatures.
