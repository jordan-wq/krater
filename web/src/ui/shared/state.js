// What the visitor has clicked or typed. One object, shared by all pages; reset when the site starts.
import { BASKET_IDS } from '../../live/ids';
import { SHOW_DEV_TOOLS } from '../dev-only';
import { sampleState } from '../sample-data';

const initialState = () => ({
  route: 'home',
  walletConnected: false,
  walletAddress: '0x7a3F...91eC',
  // Design System interactive controls
  dsFillPct: 64,
  dsReducedMotion: false,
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
  activeBasketId: BASKET_IDS[0],
  activeLaunch: '',
  // Round 3: Portfolio, How It Works
  portfolioPreview: SHOW_DEV_TOOLS ? 'filled' : 'disconnected', // 'filled' | 'empty' | 'disconnected'
  // Made-up wallet history and launch draft for the hidden pages (src/ui/sample-data.js).
  ...sampleState(),
  howStep: 0,
  // Round 4: Docs/FAQ
  docsSection: 'overview', // 'overview' | 'contracts' | 'audit' | 'fees' | 'companies' | 'faq' | 'terms' | 'privacy'
  docsSearch: '',
});

export const state = initialState();
export const resetState = () => Object.assign(state, initialState());
