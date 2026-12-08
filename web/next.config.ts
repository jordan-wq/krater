import type { NextConfig } from 'next';
import { resolve } from 'node:path';
import { SITE } from './src/site.js';

// Server code imports the chain-reading code in ../keeper/src, whose ".js" import paths mean its ".ts" files.
// Turbopack cannot do that mapping yet, so dev and build use webpack (see package.json).
export default {
  experimental: { externalDir: true, extensionAlias: { '.js': ['.ts', '.js'] } },
  webpack(config, { isServer, dev }) {
    // A planned part that is switched off is replaced by an empty file, so its words never reach a visitor's browser.
    const off = { krater: !SITE.showKrater, roadmap: !SITE.showRoadmap, launches: !SITE.showLaunches };
    for (const [name, isOff] of Object.entries(off)) {
      if (isOff) config.resolve.alias[resolve(`src/ui/planned/${name}.js`)] = resolve('src/ui/planned/off.js');
    }
    if (isServer) {
      // The keeper finds its data files with `new URL(path, import.meta.url)`. Leave that to Node, not the bundler.
      config.module.parser = { ...config.module.parser, javascript: { ...config.module.parser?.javascript, url: false } };
      // Without this, Next cannot list the files Vercel needs.
      if (!dev) config.module.rules.push({ test: /\.[cm]?[jt]sx?$/, enforce: 'post', use: resolve('scripts/bigint-literals.mjs') });
    }
    return config;
  },
} satisfies NextConfig;
