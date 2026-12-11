// keccak256 of eth_getCode, DERIVED BY US with scripts/derive-codehashes.ts from a local anvil fork of Elysium mainnet
// (chain 99901) forked from https://rpc.elysium.kinetiq.xyz at block 18668105, 2026-12-06. Addresses were resolved from
// Montra's on-chain registry plus the pinned WHYPE and StateView (pinned.ts).
// These are NOT published by Montra, Kinetiq or Uniswap and say nothing about whether the code is correct: they only
// detect that code CHANGED since that block (or that we are talking to a different chain or a lying RPC). A hook the
// registry adds later has no pin and is only required to have code. After a legitimate upgrade, re-derive and review.
export const CODEHASH_PINS: Readonly<Record<string, `0x${string}`>> = {
  registry: "0xb74617829f4458f3229b6d49d92c4eb3863905aeb46df139c4c8d2fb8819163b",
  poolManager: "0xbb5fb2091cfd38e71f56d14a2b6b5e71a22ac2b8e5881faa422ccf92b40df7a1",
  quoter: "0x469aa0c619f9e32d2e75aaf4e6d86c2d3ddeb43349936a912b4e0bd49fef7e9f",
  lens: "0xd41c6515abc8f383f34cac09bffe2d168af30639d35405b52bf17862492546aa",
  router: "0x35e5e98060a3b8a42191f80b5e24b2201008b28984e8cec0950ce1f60b1682e1",
  quoteRegistry: "0x1050f968e1bb8c677d10fa3e64081de5a6e2afbdb60507944e270ebf98e96a80",
  compositeFactory: "0x2838f71d9da34617ef2654f038f04bdcd519127e6d984f559be4c42c94f17247",
  // Montra's CompositeZapV3 at 0x8D92...0490, as the registry named it at block 22226244 of the live chain (2026-12-11).
  // Read by hand: scripts/derive-codehashes.ts does not print this one. It held no proxy slot.
  compositeZap: "0x77962559d2828ae008943b02d6e27b71bd2e4dfc508d3d933e16928a5e7815d9",
  stateView: "0x213962cb8e24945a420ab6e609f9fee79a539472c952f12b8bfcbbbead5e8eba",
  whype: "0x5706be52f64875fee65a2cec0d80e47a23d8793cbe85d214b48445e2d05f5353",
  "impl:whype": "0x5c8bd8778c99ee1d97fcf871bc2888edc3300657713f7f4fe608e05ce8e7b01f", // WHYPE's implementation
  "hook:0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec": "0x1be97e9e8bab23afd85598310005dd27f934013c3993cc3db6bd806ae8d1d953",
};

export interface ProxySlots {
  implementation: `0x${string}`;
  admin: `0x${string}`;
  beacon: `0x${string}`;
}

/** ERC-1967 storage slots (keccak256("eip1967.proxy.<name>") - 1). */
export const PROXY_SLOTS: Readonly<ProxySlots> = {
  implementation: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc",
  admin: "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103",
  beacon: "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50",
};

// Read by us with eth_getStorageAt on the local fork of 99901, 2026-12-06. Every other checked contract had all three
// slots EMPTY, and the keeper requires that. WHYPE is an upgradeable proxy: its admin can change what it does.
export const SLOT_PINS: Readonly<Record<string, ProxySlots>> = {
  whype: {
    implementation: "0xf098387f303b6bbfe9da7cb16f70639b76430542",
    admin: "0xdeae688c60778379f98f3e29c7e94d6e3934a30a",
    beacon: "0x0000000000000000000000000000000000000000",
  },
};
