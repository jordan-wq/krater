import type { NextConfig } from 'next';

// Server code imports the chain-reading code in ../keeper/src, whose ".js" import paths mean its ".ts" files.
// Turbopack cannot do that mapping yet, so dev and build use webpack (see package.json).
export default {
  experimental: { externalDir: true, extensionAlias: { '.js': ['.ts', '.js'] } },
  webpack(config, { isServer }) {
    if (isServer) {
      // The keeper finds its data files with `new URL(path, import.meta.url)`. Leave that to Node, not the bundler.
      config.module.parser = { ...config.module.parser, javascript: { ...config.module.parser?.javascript, url: false } };
      // Next's file tracer crashes on the keeper's big-number code ("Cannot mix BigInt and other types"). Its file
      // lists are only needed for standalone or serverless hosting; `next start` does not use them. Revisit when hosting.
      config.plugins = config.plugins.filter((p: { constructor?: { name?: string } }) => p?.constructor?.name !== 'TraceEntryPointsPlugin');
    }
    return config;
  },
} satisfies NextConfig;
