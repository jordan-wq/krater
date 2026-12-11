import type { NextConfig } from 'next';
import { resolve } from 'node:path';
import { SITE } from './src/site.js';

// Server code imports the chain-reading code in ../keeper/src, whose ".js" import paths mean its ".ts" files.
// Turbopack cannot do that mapping yet, so dev and build use webpack (see package.json).
// Sent with every page, picture and API answer. frame-ancestors stops other sites from showing ours inside theirs.
// Scripts, connections, pictures and fonts may come only from this site, so nothing can be loaded from another host.
// Next writes small scripts into each page, so scripts need 'unsafe-inline': this rule does NOT stop an injected inline
// script. Before a wallet is added, replace it with a per-visit code (nonce) set in middleware. Dev needs 'unsafe-eval'.
const dev = process.env.NODE_ENV !== 'production';
const SCRIPT_SRC = `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`;
const HEADERS = [
  { key: 'Content-Security-Policy', value: `default-src 'self'; ${SCRIPT_SRC}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'` },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  ...(SITE.allowSearchEngines ? [] : [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]),
];

// The KRATER part is written as if it had launched. Do not let the world find it before it has.
if (SITE.allowSearchEngines && SITE.showKrater && !/^0x[0-9a-fA-F]{40}$/.test(SITE.kraterAddress))
  throw new Error('src/site.js: set kraterAddress, or showKrater to false, before allowSearchEngines (docs/NOW.md)');

export default {
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers: HEADERS }],
  experimental: { externalDir: true, extensionAlias: { '.js': ['.ts', '.js'] } },
  webpack(config, { isServer, dev }) {
    // A planned part that is switched off is replaced by an empty file, so its words never reach a visitor's browser.
    const off = { krater: !SITE.showKrater, roadmap: !SITE.showRoadmap, launches: !SITE.showLaunches };
    for (const [name, isOff] of Object.entries(off)) {
      if (isOff) config.resolve.alias[resolve(`src/ui/planned/${name}.js`)] = resolve('src/ui/planned/off.js');
    }
    // `homeOnly`: every page but Home, the sample kraters and their table become the In development page,
    // so their words never reach a visitor's browser either.
    if (SITE.homeOnly) {
      const pages = ['basket', 'design-system', 'docs', 'explore', 'how-it-works', 'krater', 'launch-detail', 'launch-form', 'portfolio', 'risks', 'status'];
      for (const file of [...pages.map((p) => `src/ui/pages/${p}.js`), 'src/ui/sample-data.js', 'src/ui/shared/kraters-table.js']) {
        config.resolve.alias[resolve(file)] = resolve('src/ui/pages/in-development.js');
      }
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
