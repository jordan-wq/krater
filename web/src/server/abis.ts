// Copied from the build of contracts/src (forge build, contracts/out/*.json), internalType removed, so the website
// does not depend on build output. If a contract changes, copy again. test/launches-abis.test.ts compares them.

export const launcherAbi = [
  {"type":"event","name":"Launched","inputs":[{"name":"sender","type":"address","indexed":true},{"name":"token","type":"address","indexed":true},{"name":"basket","type":"address","indexed":true},{"name":"pot","type":"address","indexed":false},{"name":"launchPoolId","type":"bytes32","indexed":false},{"name":"configId","type":"uint256","indexed":false},{"name":"seed","type":"uint256","indexed":false},{"name":"lockedHype","type":"uint256","indexed":false},{"name":"lockedShares","type":"uint256","indexed":false}],"anonymous":false},
  {"type":"event","name":"FeesSent","inputs":[{"name":"basket","type":"address","indexed":true},{"name":"pot","type":"address","indexed":true},{"name":"hype","type":"uint256","indexed":false},{"name":"shares","type":"uint256","indexed":false}],"anonymous":false},
  {"type":"function","name":"launches","inputs":[{"name":"basket","type":"address"}],"outputs":[{"name":"token","type":"address"},{"name":"pot","type":"address"},{"name":"centerTick","type":"int24"},{"name":"liquidity","type":"uint128"}],"stateMutability":"view"},
  {"type":"function","name":"listLength","inputs":[],"outputs":[{"name":"","type":"uint256"}],"stateMutability":"view"},
  {"type":"function","name":"list","inputs":[{"name":"","type":"uint256"}],"outputs":[{"name":"token","type":"address"},{"name":"fee","type":"uint24"},{"name":"tickSpacing","type":"int24"}],"stateMutability":"view"},
  {"type":"function","name":"cheapest","inputs":[{"name":"index","type":"uint256"}],"outputs":[{"name":"sqrtP","type":"uint256"}],"stateMutability":"view"},
  {"type":"function","name":"registry","inputs":[],"outputs":[{"name":"","type":"address"}],"stateMutability":"view"},
] as const;

export const potAbi = [
  {"type":"event","name":"Collected","inputs":[{"name":"amount","type":"uint256","indexed":false}],"anonymous":false},
  {"type":"event","name":"Ignited","inputs":[{"name":"toFeed","type":"uint256","indexed":false},{"name":"toDeepen","type":"uint256","indexed":false}],"anonymous":false},
  {"type":"event","name":"Erupted","inputs":[{"name":"side","type":"uint8","indexed":true},{"name":"caller","type":"address","indexed":true},{"name":"shares","type":"uint256","indexed":false},{"name":"spent","type":"uint256","indexed":false},{"name":"tip","type":"uint256","indexed":false}],"anonymous":false},
  {"type":"event","name":"Redirected","inputs":[{"name":"amount","type":"uint256","indexed":false}],"anonymous":false},
  {"type":"function","name":"filling","inputs":[],"outputs":[{"name":"","type":"uint256"}],"stateMutability":"view"},
  {"type":"function","name":"threshold","inputs":[],"outputs":[{"name":"","type":"uint256"}],"stateMutability":"view"},
  {"type":"function","name":"sides","inputs":[{"name":"","type":"uint256"}],"outputs":[{"name":"reserve","type":"uint256"},{"name":"slice","type":"uint256"},{"name":"lastSpend","type":"uint256"},{"name":"used","type":"uint256"},{"name":"usedShares","type":"uint256"}],"stateMutability":"view"},
  {"type":"function","name":"available","inputs":[{"name":"side","type":"uint8"}],"outputs":[{"name":"","type":"uint256"}],"stateMutability":"view"},
  {"type":"function","name":"references","inputs":[],"outputs":[{"name":"ready","type":"bool"},{"name":"cheapest","type":"uint160[]"},{"name":"dearest","type":"uint160[]"},{"name":"supply","type":"uint256"}],"stateMutability":"view"},
  {"type":"function","name":"centerTick","inputs":[],"outputs":[{"name":"","type":"int24"}],"stateMutability":"view"},
  {"type":"function","name":"positionLiquidity","inputs":[],"outputs":[{"name":"","type":"uint256"}],"stateMutability":"view"},
] as const;
