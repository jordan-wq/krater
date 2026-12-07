// What the visitor has clicked or typed. One object, shared by all pages; reset when the site starts.
import { SHOW_DEV_TOOLS } from '../dev-only';

const initialState = () => ({
  route: 'home', // Opens on Home with bespoke obsidian-crystal hero backdrop
  walletConnected: false,
  walletAddress: '0x7a3F...91eC',
  // Design System interactive controls
  dsFillPct: 64,
  dsReducedMotion: false,
  // Home interactive controls
  homeHeroState: 'filling',
  homeFeeTier: 2,
  homeFlowAsTable: false,
  trendingPaused: false,
  // Explore controls
  exploreTab: 'all',
  exploreSearch: '',
  exploreSort: 'fill',
  exploreView: 'table', // 'table' or 'cards' on desktop; mobile always cards
  // Round 2: Krater detail page state
  activeKraterId: 'olive',
  kraterPreviewState: 'live', // 'live' | 'erupting' | 'waiting'
  kraterTab: 'history', // 'history' | 'fees' | 'holders' | 'contracts'
  kraterChartRange: '7D', // '24H' | '7D' | '30D'
  kraterChartMode: 'basket', // 'basket' (pool vs value) | 'token' (token price)
  kraterChartAsTable: false,
  kraterPrevRoute: 'home',
  kraterTradeFilter: 'all', // 'all' | 'buy' | 'sell'
  simulatedTrades: {}, // keyed by krater id,
  // Live pages
  activeBasketId: 'elon',
  activeLaunch: '',
  // Round 3: Portfolio, How It Works
  portfolioPreview: SHOW_DEV_TOOLS ? 'filled' : 'disconnected', // 'filled' | 'empty' | 'disconnected'
  claimedRewards: { olive: false, marble: false, agora: false },
  portfolioActivity: [
    { type: 'Claim', desc: 'Claimed 0.31 HYPE holder fees from OLIVE', time: '2d ago', tx: '0x91e2...4a11' },
    { type: 'Buy', desc: 'Bought 4.20 GROVE basket shares on Montra', time: '4d ago', tx: '0x4c08...8d22' },
    { type: 'Launch', desc: 'Launched Olive Cat (OLIVE) + Olive Grove (20.00 HYPE seed)', time: '7d ago', tx: '0x7a3f...19c0' }
  ],
  howStep: 0,
  // Round 4: Docs/FAQ
  docsSection: 'overview', // 'overview' | 'contracts' | 'audit' | 'fees' | 'faq' | 'terms' | 'privacy'
  docsSearch: '',
  // Round 2: Launch flow state
  launch: {
    name: 'Olive Cat',
    symbol: 'OLIVE',
    emblem: 'amphora',
    description: 'A community cat token backed by HYPE, Tesla, and Nasdaq-100 stock tokens.',
    website: 'https://olivecat.example',
    xHandle: '@olivecat_elysium',
    basketName: 'Olive Grove',
    basketSymbol: 'GROVE',
    pack: 'custom', // 'elon' | 'megacap' | 'simple' | 'custom'
    newTokenPct: 30,
    hypePct: 40,
    extras: [
      { sym: 'EQTSLA', pct: 10 },
      { sym: 'wQQQx', pct: 20 }
    ],
    seedHype: 6,
    feePct: 2,
    antiSnipeSec: 60,
    checks: { c1: false, c2: false, c3: false },
    phase: 'form', // 'form' | 'progress' | 'success' | 'error'
    progressStep: 0,
    errorType: 'readings', // 'readings' | 'price' | 'thin' | 'seed' | 'smart_wallet' | 'blocked'
    createdKraterId: null
  }
});

export const state = initialState();
export const resetState = () => Object.assign(state, initialState());
