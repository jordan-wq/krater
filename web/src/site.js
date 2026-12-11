// The words and settings of the website that change most often. Edit here; no other file needs touching.
// Claims about safety, audits or returns must be true (see docs/KRATER.md).
export const SITE = {
  name: 'Krater',

  // The thin bar at the top of every page.
  banner: { strong: 'Not audited.', text: 'Tokens can lose value. Open launches are coming soon.' },
  testChainBanner: 'Local test chain. These figures come from a test copy of Elysium, not the real network.',

  // Menu at the top on a computer. `page` is the page's address.
  nav: [
    { page: 'home', label: 'Home' },
    { page: 'explore', label: 'Explore' },
    { page: 'launch', label: 'Launch' },
    { page: 'portfolio', label: 'Portfolio' },
    { page: 'how-it-works', label: 'How it works' },
    { page: 'docs', label: 'Docs' },
  ],

  // Links at the bottom. `page` goes to a page of this site; `external` is a name from `links` below.
  footerLinks: [
    { page: 'risks', label: 'Risks' },
    { page: 'status', label: 'Network status' },
    { page: 'docs', label: 'Docs' },
    { external: 'GitHub' },
    { external: 'X' },
    { page: 'terms', label: 'Terms' },
    { page: 'privacy', label: 'Privacy' },
  ],
  footerNote: 'Built on Montra. Krater is independent of Montra.',
  footerTag: 'Not audited',
  copyright: '© 2026 Krater. All rights reserved.',

  // false: search engines are asked not to list the site. They can ignore it; only the login keeps people out.
  allowSearchEngines: false,

  // Full https:// addresses. While one is empty, its button only says the link is not live yet.
  links: { GitHub: '', X: '' },

  // true: Home is the only open page. Every other page shows "In development", and its words are not in the files
  // sent to visitors (next.config.ts). Set false on your own computer to work on the other pages.
  homeOnly: true,

  // Parts of the Home page. One that is false is not in the files sent to visitors at all (web/README.md, "Planned parts").
  // They say KRATER's launch is coming soon. Every line must stay true.
  showKrater: true,
  showRoadmap: true,
  showLaunches: true,
  // KRATER's real address (0x...), once it exists. The build stops if search engines are allowed while this is empty.
  kraterAddress: '',
  // The wallet button and the portfolio page. Leave false until a real wallet connection is built: now it is only a made-up example.
  showWallet: false,
  // Open launches: anyone launching a token. false: every page says "coming soon" and the launch form cannot be sent.
  openLaunches: false,
  // false: Home is a still page. Visitors who ask their device for less motion always get that.
  homeMotion: true,
  // The block explorer's address (https://..., no / at the end). While empty, Home shows addresses to copy, without links.
  explorer: '',

  // true: the made-up kraters on Explore disappear as soon as one real launch exists.
  hideSamplesOnceLaunchesExist: true,

  // How often an open page asks for new basket prices, and for everything else. Nothing is asked while the tab is hidden.
  // Prices are read from the chain at most this often too: keep it at or above KRATER_CACHE_PRICES_SECONDS.
  priceSeconds: 3,
  refreshSeconds: 45,
  // How many launches are shown.
  launchesOnHome: 6,
  launchesPerPage: 12,
};
