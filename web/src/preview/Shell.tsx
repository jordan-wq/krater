'use client';

import { useEffect } from 'react';
import { SHOW_DEV_TOOLS } from './dev-only';
import { mountPreview } from './engine';

// Header, footer and empty containers. engine.js fills them, so this component must never re-render.
export function Shell() {
  useEffect(() => mountPreview(), []);

  return (
    <>
      {/* Site-wide thin banner */}
      <div className="glass-banner text-center px-4 py-2 text-xs sm:text-sm text-parchment/90">
        <span className="inline-flex items-center gap-2 justify-center">
          <svg className="w-4 h-4 text-amberMuted shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M10 2.5L18 16.5H2L10 2.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/>
            <path d="M10 7.5V11.5M10 14.2H10.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
          </svg>
          <span><strong className="font-semibold text-parchment">Preview.</strong> Not live and not audited. Every number here is sample data.</span>
        </span>
      </div>

      {/* Global Header (Crisp 56px editorial bar) */}
      <header className="sticky top-0 z-40 glass-header">
        <div className="max-w-site mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          {/* Brand + Nav grouped tightly left like Montra */}
          <div className="flex items-center gap-5 min-w-0">
            <button type="button" data-nav="home" className="flex items-center gap-2 touch-target pr-1 rounded-lg text-left group shrink-0" aria-label="Krater home">
              <span id="header-logo-vessel" className="shrink-0 flex items-center"></span>
              <span className="font-display font-normal text-xl tracking-tight text-parchment group-hover:text-mint transition-colors">Krater</span>
            </button>

            {/* Desktop Navigation */}
            <nav aria-label="Main navigation" className="hidden md:flex items-center gap-0.5">
              <button type="button" data-nav="home" className="nav-link px-3 h-11 rounded-md text-[13px] font-medium text-ash hover:text-parchment transition-colors">Home</button>
              <button type="button" data-nav="explore" className="nav-link px-3 h-11 rounded-md text-[13px] font-medium text-ash hover:text-parchment transition-colors">Explore</button>
              <button type="button" data-nav="launch" className="nav-link px-3 h-11 rounded-md text-[13px] font-medium text-ash hover:text-parchment transition-colors">Launch</button>
              <button type="button" data-nav="portfolio" className="nav-link px-3 h-11 rounded-md text-[13px] font-medium text-ash hover:text-parchment transition-colors">Portfolio</button>
              <button type="button" data-nav="how-it-works" className="nav-link px-3 h-11 rounded-md text-[13px] font-medium text-ash hover:text-parchment transition-colors">How it works</button>
              <button type="button" data-nav="docs" className="nav-link px-3 h-11 rounded-md text-[13px] font-medium text-ash hover:text-parchment transition-colors">Docs</button>
              {SHOW_DEV_TOOLS && (
                <>
                  <span className="h-4 w-px bg-ash/25 mx-1.5" aria-hidden="true"></span>
                  <button type="button" data-nav="design-system" className="nav-link px-3 h-11 rounded-md text-[13px] font-medium text-ash hover:text-parchment transition-colors">Design system</button>
                </>
              )}
            </nav>
          </div>

          {/* Right Actions: Network Pill + Connect Wallet */}
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" id="network-pill-btn" className="inline-flex items-center gap-2 px-3 h-9 rounded-lg bg-basalt/80 border border-ash/25 text-xs font-medium text-parchment hover:border-ash/50 transition-colors" aria-label="Network status: Elysium">
              <span className="w-1.5 h-1.5 rounded-full bg-mint shrink-0" aria-hidden="true"></span>
              <span>Elysium</span>
            </button>
            <button type="button" id="wallet-btn" className="inline-flex items-center justify-center px-3.5 h-9 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-xs transition-colors whitespace-nowrap">
              Connect wallet
            </button>
          </div>
        </div>
      </header>

      {/* Scrolling price ticker (sample data) */}
      <div id="top-ticker-bar" className="top-ticker-bar h-9 flex items-center" aria-label="Sample price ticker">
        <div id="top-ticker-track" className="top-ticker-track px-4 text-xs tnum"></div>
      </div>

      {/* Main Content Container */}
      <main id="app-main" className="flex-1 w-full max-w-site mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Rendered dynamically by JS */}
      </main>

      {/* Global Footer */}
      <footer className="border-t border-parchment/15 bg-obsidian/65 backdrop-blur-md mt-12">
        <div className="max-w-site mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <button type="button" data-nav="risks" className="text-ash hover:text-mint transition-colors py-1">Risks</button>
              <button type="button" data-nav="status" className="text-ash hover:text-mint transition-colors py-1">Network status</button>
              <button type="button" data-nav="docs" className="text-ash hover:text-mint transition-colors py-1">Docs</button>
              <button type="button" data-external="GitHub" className="text-ash hover:text-mint transition-colors py-1">GitHub</button>
              <button type="button" data-external="X" className="text-ash hover:text-mint transition-colors py-1">X</button>
              <button type="button" data-nav="terms" className="text-ash hover:text-mint transition-colors py-1">Terms</button>
              <button type="button" data-nav="privacy" className="text-ash hover:text-mint transition-colors py-1">Privacy</button>
            </div>
            <div className="text-xs text-ash flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Built on Montra. Krater is independent of Montra.</span>
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span className="px-2 py-0.5 rounded border border-ash/25 text-ash">Design preview: sample data</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Tab Bar */}
      <nav aria-label="Mobile navigation" className="md:hidden fixed bottom-0 inset-x-0 z-40 glass-header border-t border-parchment/15 border-b-0">
        <div className="grid grid-cols-4 h-16">
          <button type="button" data-nav="explore" className="mobile-nav-btn flex flex-col items-center justify-center gap-1 text-xs font-medium text-ash">
            <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.6"/>
              <path d="M13.5 13.5L17 17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
            </svg>
            <span>Explore</span>
          </button>
          <button type="button" data-nav="launch" className="mobile-nav-btn flex flex-col items-center justify-center gap-1 text-xs font-medium text-ash">
            <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M10 4V16M4 10H16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            </svg>
            <span>Launch</span>
          </button>
          <button type="button" data-nav="portfolio" className="mobile-nav-btn flex flex-col items-center justify-center gap-1 text-xs font-medium text-ash">
            <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <rect x="3" y="4.5" width="14" height="11" rx="2" stroke="currentColor" strokeWidth="1.6"/>
              <path d="M12.5 10H17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
            </svg>
            <span>Portfolio</span>
          </button>
          <button type="button" data-nav="how-it-works" className="mobile-nav-btn flex flex-col items-center justify-center gap-1 text-xs font-medium text-ash">
            <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M4 5.5C4 4.67 4.67 4 5.5 4H14.5C15.33 4 16 4.67 16 5.5V15.5L10 12.5L4 15.5V5.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/>
            </svg>
            <span>Learn</span>
          </button>
        </div>
      </nav>

      {/* Modal / Drawer Layer */}
      <div id="modal-root" className="fixed inset-0 z-50 hidden items-center justify-center bg-black/65 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="card-surface w-full max-w-md p-6 relative">
          <div className="flex items-start justify-between gap-4 mb-4">
            <h3 id="modal-title" className="font-display text-lg font-normal text-parchment">Modal</h3>
            <button type="button" id="modal-close-btn" className="touch-target flex items-center justify-center rounded-lg border border-ash/25 text-ash hover:text-parchment" aria-label="Close dialog">
              <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none"><path d="M5 5L15 15M15 5L5 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
            </button>
          </div>
          <div id="modal-body" className="text-sm text-parchment/90 space-y-4"></div>
        </div>
      </div>

      {/* Toast Notification */}
      <div id="toast-root" className="fixed bottom-20 md:bottom-6 right-4 z-50 hidden max-w-sm card-surface px-4 py-3 text-sm text-parchment border-mint/40" role="status" aria-live="polite"></div>
    </>
  );
}
