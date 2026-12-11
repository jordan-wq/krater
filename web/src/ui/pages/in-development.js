// Stands in for every page except Home while `homeOnly` is on in src/site.js. next.config.ts swaps this file in
// for those pages, the sample kraters and their table, so none of their words are in the files sent to visitors.
// It must export every name that engine.js, the live figures and app/[[...slug]]/page.tsx take from those files.
import { renderVesselSVG } from '../shared/vessel';

const view = () => `
      <div class="max-w-lg mx-auto py-12">
        <div class="card-surface p-8 sm:p-10 text-center space-y-6">
          <div class="flex justify-center">
            <div class="opacity-90" aria-hidden="true">
              ${renderVesselSVG({ fillPct: 35, state: 'filling', size: 120 })}
            </div>
          </div>
          <div class="space-y-2">
            <div class="tnum text-xs uppercase tracking-wider text-ash">Krater</div>
            <h1 class="font-display text-4xl font-normal text-parchment">In <em class="italic">development</em></h1>
            <p class="text-sm text-ash">This page is not open yet. Home shows the live baskets and what we are building.</p>
          </div>
          <div class="flex flex-wrap justify-center gap-3">
            <button type="button" data-nav="home" class="px-5 h-11 rounded-lg bg-accent hover:bg-accentHover text-obsidian font-semibold text-sm">Back to Home</button>
          </div>
        </div>
      </div>
    `;
const nothing = () => {};

// Pages
export const renderFeaturedBasketView = view;
export const renderDesignSystemView = view;
export const renderDocsView = view;
export const renderExploreView = view;
export const renderHowItWorksView = view;
export const renderKraterPage = view;
export const renderLaunchView = view;
export const renderLaunchPageView = view;
export const renderPortfolioPage = view;
export const renderRisksView = view;
export const renderNetworkStatusView = view;
export const bindBasket = nothing;
export const bindDesignSystem = nothing;
export const bindDocs = nothing;
export const bindHowItWorks = nothing;
export const bindKrater = nothing;
export const bindLaunch = nothing;
export const bindPortfolio = nothing;
// No basket offers "launch with this mix" while the launch form is hidden.
export const mixTokens = () => [];
export const startMix = nothing;

// Sample kraters and their table
export const KRATERS = [];
export const AVAILABLE_TOKENS = [];
export const sampleState = () => ({});
export const renderLaunchesTableSection = () => '';
export const bindKratersTable = nothing;
