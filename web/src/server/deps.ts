// What the answers are built from. Tests pass their own.
import { cached, errorText } from './cache';
import { chain, type Chain, type Lane } from './chain';
import { readConfig, type Config } from './config';
import type { Envelope } from './types';

export interface Deps {
  config: () => Config;
  chain: (lane: Lane) => Promise<Chain>;
  cached: typeof cached;
}

export const defaultDeps: Deps = { config: () => readConfig(), chain, cached };

/** Settings that cannot be used answer `unavailable` without any call to the node. */
export function settings(deps: Deps): { config: Config } | { broken: Envelope<never> } {
  try {
    return { config: deps.config() };
  } catch (e) {
    return { broken: { state: 'unavailable', network: 'elysium', read: null, error: errorText(e), data: null } };
  }
}
