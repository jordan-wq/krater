// The founder's design, moved from a single HTML file. Pages are HTML strings drawn into #app-main.
// Anything a person can type must go through esc() before it reaches a template.
import { SHOW_DEV_TOOLS } from './dev-only';
import { AVAILABLE_TOKENS, FEATURED_BASKETS, KRATERS } from './sample-data';

export function mountPreview() {
  const listeners = new AbortController();
  const { signal } = listeners;
  const listen = (target, type, fn) => target.addEventListener(type, fn, { signal });

  // ============================================================
  // APP STATE
  // ============================================================
  const state = {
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
    // Round 3: Featured Basket, Portfolio, How It Works
    activeBasketId: 'elon',
    basketChartRange: '7D',
    basketChartAsTable: false,
    portfolioPreview: SHOW_DEV_TOOLS ? 'filled' : 'disconnected', // 'filled' | 'empty' | 'disconnected'
    claimedRewards: { olive: false, marble: false, agora: false },
    portfolioActivity: [
      { type: 'Claim', desc: 'Claimed 0.31 HYPE holder fees from OLIVE', time: '2d ago', tx: '0x91e2...4a11' },
      { type: 'Buy', desc: 'Bought 4.20 GROVE basket shares on Montra', time: '4d ago', tx: '0x4c08...8d22' },
      { type: 'Launch', desc: 'Launched Olive Cat (OLIVE) + Olive Grove (20.00 HYPE seed)', time: '7d ago', tx: '0x7a3f...19c0' }
    ],
    howStep: 0,
    // Round 4: Network status, Docs/FAQ, UI state previews
    statusMode: 'good', // 'good' | 'delayed' | 'attention'
    docsSection: 'overview', // 'overview' | 'contracts' | 'audit' | 'fees' | 'faq' | 'terms' | 'privacy'
    docsSearch: '',
    exploreUiState: 'normal', // 'normal' | 'loading' | 'error'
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
  };


  const LAUNCH_FAILURE_INFO = {
    readings: {
      title: 'Not enough price readings yet',
      detail: 'Only 2 of the last 6 ten-minute periods have price readings for EQTSLA. Krater needs at least 4 of 6 before launching a basket.',
      next: 'Wait 10 to 20 minutes for recorders to post fresh readings, or remove EQTSLA from your basket.'
    },
    price: {
      title: 'Price moved during launch',
      detail: 'One of the basket tokens moved more than your 2.0% price limit while your transaction was waiting to confirm.',
      next: 'Review the updated share quote in Step 6 and submit the launch again.'
    },
    thin: {
      title: 'Pool too thin for this mix',
      detail: 'The KNTQ pool does not have enough depth right now to fill 25% of your basket without heavy slippage.',
      next: 'Lower that token weight to 5–10%, remove it from the basket, or reduce your HYPE seed.'
    },
    seed: {
      title: 'Seed too large for this mix',
      detail: 'A first buy this large pushes the new token’s price up too far for the basket’s pool.',
      next: 'Lower your HYPE seed, or give the new token a smaller part of the basket.'
    },
    smart_wallet: {
      title: 'Smart wallet not supported',
      detail: 'Your connected address is a contract wallet. This version of Krater only supports standard externally owned (EOA) wallets for launches.',
      next: 'Switch to a standard EOA wallet, move your seed HYPE there, and try again.'
    },
    blocked: {
      title: 'Next basket address blocked',
      detail: 'Someone already opened a pool for the next basket address at a bad price.',
      next: 'Try again and skip past the blocked address. The launch can skip up to 32, and each one costs more gas.'
    }
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  // Launch form values, ready to place in HTML.
  const escapedLaunch = () => Object.fromEntries(
    Object.entries(state.launch).map(([k, v]) => [k, typeof v === 'string' ? esc(v) : v])
  );

  let uidCounter = 1;
  function nextUid(prefix) {
    uidCounter += 1;
    return `${prefix}-${uidCounter}`;
  }

  // ============================================================
  // SIGNATURE ELEMENT: THE VESSEL (SVG)
  // Flat terracotta Greek krater cup: wide rim, two looped handles,
  // footed base, 3 wavy bands (terracotta, parchment, mint) inside.
  // Sizes: 24, 96, 420. States: filling, full, erupting, waiting.
  // ============================================================
  function renderVesselSVG({ fillPct = 64, state: vState = 'filling', size = 96, eruptHour = 14 }) {
    const clamped = Math.max(0, Math.min(100, vState === 'full' || vState === 'erupting' ? 100 : fillPct));
    const uid = nextUid('krtr');
    const isMini = size <= 32;
    const isHero = size >= 240;

    // Exact palette matching the uploaded Krater logo
    const isWaiting = vState === 'waiting';
    const frameStroke = isWaiting ? '#E2A84B' : '#E0683C';
    const frameGradId = `${uid}-terra`;
    const mintGradId = `${uid}-mint`;
    const orbitGradId = `${uid}-orbit`;
    const glowId = `${uid}-glow`;

    // Four stacked trapezoidal bars (bottom to top) representing 0-25%, 25-50%, 50-75%, 75-100%
    // Exact tapered silhouette from the uploaded Krater logo
    const bars = [
      {
        // Bottom bar (0-25%): deep emerald-teal
        min: 0, max: 25,
        pts: '94,136 146,136 139,149 101,149',
        fill: isWaiting ? '#8B6B2E' : '#147A65',
        activeCls: vState === 'filling' || vState === 'erupting' ? 'vessel-bar-live' : ''
      },
      {
        // 2nd bar (25-50%): bright Elysian Mint
        min: 25, max: 50,
        pts: '85,116 155,116 149,130 91,130',
        fill: isWaiting ? '#C9963B' : `url(#${mintGradId})`,
        activeCls: vState === 'filling' || vState === 'erupting' ? 'vessel-bar-live' : ''
      },
      {
        // 3rd bar (50-75%): warm terracotta-clay (or parchment highlight in full)
        min: 50, max: 75,
        pts: '77,96 163,96 157,110 83,110',
        fill: isWaiting ? '#E2A84B' : `url(#${frameGradId})`,
        activeCls: vState === 'filling' || vState === 'erupting' ? 'vessel-bar-live' : ''
      },
      {
        // Top rim bar (75-100%): wide terracotta crown
        min: 75, max: 100,
        pts: '69,76 171,76 165,90 75,90',
        fill: isWaiting ? '#E2A84B' : `url(#${frameGradId})`,
        activeCls: ''
      }
    ];

    const barsSVG = bars.map((b, idx) => {
      const frac = Math.max(0, Math.min(1, (clamped - b.min) / (b.max - b.min)));
      const barClip = `${uid}-bclip-${idx}`;
      // Compute horizontal/vertical fill fraction inside each trapezoidal bar
      const yTop = 136 - idx * 20;
      const barH = 14;
      const fillH = (frac * barH).toFixed(1);
      const fillY = (yTop + (barH - frac * barH)).toFixed(1);
      return `
        <polygon points="${b.pts}" fill="#0C0F0E" fill-opacity="0.72" stroke="${frameStroke}" stroke-opacity="0.22" stroke-width="1"/>
        ${frac > 0 ? `
          <defs><clipPath id="${barClip}"><polygon points="${b.pts}"/></clipPath></defs>
          <g clip-path="url(#${barClip})" class="${b.activeCls}">
            <rect x="64" y="${fillY}" width="112" height="${(Number(fillH) + 1).toFixed(1)}" fill="${b.fill}"/>
            ${!isMini ? `<rect x="64" y="${fillY}" width="112" height="2" fill="#F3ECE0" fill-opacity="0.28"/>` : ''}
          </g>
        ` : ''}
      `;
    }).join('');

    // Orbital rings matching the uploaded logo (circular outer ring + tilted ellipse with orbiting mint node)
    let orbitalsSVG = '';
    if (!isMini) {
      orbitalsSVG = `
        <!-- Main circular orbital ring (terracotta top/left, Elysian Mint lower-right) -->
        <circle cx="120" cy="112" r="96" stroke="url(#${orbitGradId})" stroke-width="${isHero ? '1.6' : '2.2'}" fill="none" opacity="0.88" class="vessel-orbit-pulse"/>
        <!-- Top and bottom warm terracotta star glints -->
        <circle cx="120" cy="16" r="${isHero ? '2.8' : '3.5'}" fill="#F3ECE0"/>
        <circle cx="120" cy="16" r="${isHero ? '7' : '8'}" fill="#E0683C" fill-opacity="0.35"/>
        <circle cx="120" cy="208" r="${isHero ? '2.6' : '3.2'}" fill="#F3ECE0"/>
        <circle cx="120" cy="208" r="${isHero ? '6.5' : '7.5'}" fill="#E0683C" fill-opacity="0.32"/>

        <!-- Tilted elliptical orbit + orbiting mint node -->
        <g transform="rotate(-24 120 112)">
          <ellipse cx="120" cy="112" rx="108" ry="38" stroke="url(#${orbitGradId})" stroke-width="${isHero ? '1.5' : '2'}" fill="none" opacity="0.78"/>
        </g>
        <g class="${vState === 'waiting' ? '' : 'vessel-orbit-spin'}">
          <circle cx="206" cy="96" r="${isHero ? '4' : '5'}" fill="#6EF2C4"/>
          <circle cx="206" cy="96" r="${isHero ? '9' : '10'}" fill="#6EF2C4" fill-opacity="0.28"/>
        </g>
      `;
    }

    // 24-mark progress ring for erupting state
    let progressRingSVG = '';
    if (vState === 'erupting' && !isMini) {
      const cx = 120;
      const cy = 112;
      const rOuter = 109;
      const rInner = 102;
      const ticks = [];
      for (let i = 0; i < 24; i++) {
        const angle = ((i * 15) - 90) * (Math.PI / 180);
        const x1 = (cx + Math.cos(angle) * rInner).toFixed(1);
        const y1 = (cy + Math.sin(angle) * rInner).toFixed(1);
        const x2 = (cx + Math.cos(angle) * rOuter).toFixed(1);
        const y2 = (cy + Math.sin(angle) * rOuter).toFixed(1);
        const lit = i < eruptHour;
        ticks.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${lit ? '#6EF2C4' : '#8C9690'}" stroke-opacity="${lit ? '1' : '0.3'}" stroke-width="${isHero ? '2.2' : '2.8'}" stroke-linecap="round"/>`);
      }
      progressRingSVG = `<g aria-hidden="true">${ticks.join('')}</g>`;
    }

    // Erupting twin streams: Feed (Mint) and Deepen (Terracotta)
    let streamsSVG = '';
    if (vState === 'erupting') {
      if (isMini) {
        streamsSVG = `
          <path d="M68 72 Q46 42 28 78" fill="none" stroke="#6EF2C4" stroke-width="6" stroke-linecap="round"/>
          <path d="M172 72 Q194 42 212 78" fill="none" stroke="#E0683C" stroke-width="6" stroke-linecap="round"/>
        `;
      } else {
        streamsSVG = `
          <path d="M74 72 C52 38, 30 42, 26 88" fill="none" stroke="#6EF2C4" stroke-width="${isHero ? '2.8' : '3.6'}" stroke-linecap="round" class="vessel-stream-anim"/>
          <path d="M166 72 C188 38, 210 42, 214 88" fill="none" stroke="#E0683C" stroke-width="${isHero ? '2.8' : '3.6'}" stroke-linecap="round" class="vessel-stream-anim"/>
          ${isHero ? `
            <rect x="4" y="92" width="52" height="22" rx="6" fill="#0C0F0E" fill-opacity="0.88" stroke="#6EF2C4" stroke-width="1.2"/>
            <text x="30" y="107" text-anchor="middle" fill="#6EF2C4"  font-size="11" font-weight="600">Feed</text>
            <rect x="178" y="92" width="58" height="22" rx="6" fill="#0C0F0E" fill-opacity="0.88" stroke="#E0683C" stroke-width="1.2"/>
            <text x="207" y="107" text-anchor="middle" fill="#E0683C"  font-size="11" font-weight="600">Deepen</text>
          ` : ''}
        `;
      }
    }

    return `
      <svg width="${size}" height="${size}" viewBox="0 0 240 224" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Krater vessel logo, ${Math.round(clamped)}% full, state ${vState}" class="shrink-0 select-none">
        <defs>
          <linearGradient id="${frameGradId}" x1="60" y1="68" x2="180" y2="180" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#F2844B"/>
            <stop offset="55%" stop-color="#E0683C"/>
            <stop offset="100%" stop-color="#B84B24"/>
          </linearGradient>
          <linearGradient id="${mintGradId}" x1="84" y1="116" x2="156" y2="132" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#3FE6BA"/>
            <stop offset="50%" stop-color="#6EF2C4"/>
            <stop offset="100%" stop-color="#2AD1A8"/>
          </linearGradient>
          <linearGradient id="${orbitGradId}" x1="24" y1="40" x2="216" y2="196" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#E0683C"/>
            <stop offset="52%" stop-color="#E0683C" stop-opacity="0.65"/>
            <stop offset="78%" stop-color="#6EF2C4"/>
            <stop offset="100%" stop-color="#2CE5B8"/>
          </linearGradient>
          <filter id="${glowId}" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.2" result="blur"/>
            <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>

        ${orbitalsSVG}
        ${progressRingSVG}
        ${streamsSVG}

        <!-- Left and right verbatim Krater curved volute C-scroll handles -->
        <path d="M68 88 C68 74, 42 74, 42 92 C42 103, 52 110, 62 120 L86 146"
          stroke="${isWaiting ? '#E2A84B' : `url(#${frameGradId})`}"
          stroke-width="${isMini ? '14' : '11'}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
        <path d="M172 88 C172 74, 198 74, 198 92 C198 103, 188 110, 178 120 L154 146"
          stroke="${isWaiting ? '#E2A84B' : `url(#${frameGradId})`}"
          stroke-width="${isMini ? '14' : '11'}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>

        <!-- Four stacked horizontal trapezoidal bars (verbatim logo gauge) -->
        <g ${!isMini ? `filter="url(#${glowId})"` : ''}>
          ${barsSVG}
        </g>

        <!-- Cut-crystal glass sheen diagonal across the stacked bars -->
        ${!isMini ? `
          <polygon points="82,76 102,76 88,149 74,149" fill="#F3ECE0" fill-opacity="0.10" pointer-events="none"/>
        ` : ''}

        <!-- Verbatim flared pedestal base -->
        <path d="M107 156 H133 L137 166 L157 175 C160 176.5 159 180 155 180 H85 C81 180 80 176.5 83 175 L103 166 Z"
          fill="${isWaiting ? '#E2A84B' : `url(#${frameGradId})`}"/>
        ${!isMini ? `<line x1="88" y1="178" x2="152" y2="178" stroke="#F3ECE0" stroke-opacity="0.25" stroke-width="1.2"/>` : ''}
      </svg>
    `;
  }

  // ============================================================
  // SHARED UI HELPERS
  // ============================================================
  function renderStateBadge(vState, eruptHour, waitReason) {
    if (vState === 'filling') {
      return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-obsidian border border-ash/30 text-mint">
        <span class="w-1.5 h-1.5 rounded-full bg-mint" aria-hidden="true"></span>
        Filling
      </span>`;
    }
    if (vState === 'full') {
      return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-mint/15 border border-mint/50 text-mint">
        <svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8.5L6.5 12L13 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        Ready to erupt
      </span>`;
    }
    if (vState === 'erupting') {
      return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-terracotta/20 border border-terracotta/50 text-parchment">
        <svg class="w-3.5 h-3.5 text-terracotta" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 13V3M8 3L4.5 6.5M8 3L11.5 6.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        Erupting · ${eruptHour || 14}/24h
      </span>`;
    }
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-amberMuted/15 border border-amberMuted/45 text-amberMuted" title="${waitReason || 'Payouts paused'}">
      <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5"/><path d="M8 5V8.5L10.5 10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      Waiting
    </span>`;
  }

  function renderWarningChip(label) {
    return `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium bg-amberMuted/10 border border-amberMuted/40 text-amberMuted whitespace-nowrap">
      <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 2L14.5 13.5H1.5L8 2Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M8 6.2V9.3M8 11.4H8.01" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
      </svg>
      <span>${label}</span>
    </span>`;
  }

  function renderWeightBar(weights, showLegend = true) {
    const bar = weights.map(w => `<div style="width:${w.pct}%;background-color:${w.color};" class="h-full first:rounded-l-sm last:rounded-r-sm" title="${w.sym} ${w.pct}%"></div>`).join('');
    const legend = showLegend
      ? `<div class="flex flex-wrap gap-x-2.5 gap-y-0.5 mt-1.5 text-[11px] text-ash tnum">
          ${weights.map(w => `<span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-xs shrink-0" style="background-color:${w.color};"></span>${w.sym} ${w.pct}%</span>`).join('')}
        </div>`
      : '';
    return `
      <div class="w-full">
        <div class="w-full h-2 rounded-sm bg-obsidian flex overflow-hidden gap-px border border-ash/15" role="img" aria-label="Basket mix: ${weights.map(w => w.sym + ' ' + w.pct + '%').join(', ')}">
          ${bar}
        </div>
        ${legend}
      </div>
    `;
  }

  function renderGapText(gapPct) {
    const isPos = gapPct > 0;
    const isNeg = gapPct < 0;
    const sign = isPos ? '+' : '';
    const arrow = isPos ? '▲' : isNeg ? '▼' : '•';
    const colorCls = Math.abs(gapPct) >= 5
      ? 'text-amberMuted'
      : isPos
        ? 'text-mint'
        : isNeg
          ? 'text-redMuted'
          : 'text-ash';
    return `<span class="tnum text-xs font-medium ${colorCls}">${arrow} ${sign}${gapPct.toFixed(1)}% vs value</span>`;
  }

  function renderTokenEmblem(symbol, category) {
    const accent = category === 'meme' ? '#E0683C' : '#6EF2C4';
    const initials = symbol.slice(0, 2);
    return `
      <div class="w-9 h-9 rounded-lg bg-obsidian border border-ash/30 flex items-center justify-center shrink-0 relative" aria-hidden="true">
        <span class="font-display font-normal text-xs" style="color:${accent};">${initials}</span>
      </div>
    `;
  }

  function renderKraterCard(k) {
    const fillPct = Math.round((k.fillCurrent / k.fillTarget) * 100);
    const vesselText = k.state === 'erupting'
      ? `${k.eruptHour} of 24h paid`
      : `${k.fillCurrent.toFixed(1)} of ${k.fillTarget.toFixed(0)} HYPE`;
    return `
      <article class="card-surface-interactive p-5 flex flex-col gap-4">
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-start gap-3 min-w-0">
            ${renderTokenEmblem(k.symbol, k.category)}
            <div class="min-w-0">
              <h3 class="font-display font-normal text-base text-parchment leading-snug break-words">${k.name} <span class="text-ash font-sans font-medium text-xs">${k.symbol}</span></h3>
              <p class="text-xs text-ash truncate">Basket: ${k.basketName} (${k.basketSymbol})</p>
            </div>
          </div>
          <span class="shrink-0 text-[11px] px-2 py-0.5 rounded border border-ash/25 text-ash tnum">${k.feePct}% fee</span>
        </div>

        <!-- Vessel + numeric text beside it -->
        <div class="flex items-center gap-4 bg-obsidian/70 rounded-lg p-3 border border-ash/15">
          ${renderVesselSVG({ fillPct, state: k.state, size: 96, eruptHour: k.eruptHour })}
          <div class="min-w-0 flex-1 space-y-1.5">
            <div>${renderStateBadge(k.state, k.eruptHour, k.waitReason)}</div>
            <div class="tnum text-base font-semibold text-parchment">${vesselText}</div>
            <div class="text-xs text-ash">
              ${k.state === 'waiting' ? k.waitReason : k.state === 'full' ? 'Next transaction can start eruption' : k.state === 'erupting' ? 'Feeding basket & deepening pool' : `${(k.fillTarget - k.fillCurrent).toFixed(1)} HYPE left to fill`}
            </div>
          </div>
        </div>

        <!-- Basket mix -->
        <div>
          <div class="text-xs text-ash mb-1.5">Inside ${k.basketName}</div>
          ${renderWeightBar(k.weights, true)}
        </div>

        <!-- Metrics row -->
        <div class="grid grid-cols-3 gap-2 pt-3 border-t border-ash/15 text-xs">
          <div>
            <div class="text-ash">Value / share</div>
            <div class="tnum font-semibold text-parchment mt-0.5">${k.valuePerShare.toFixed(2)} HYPE</div>
          </div>
          <div>
            <div class="text-ash">Pool price</div>
            <div class="tnum font-semibold text-parchment mt-0.5">${k.poolPrice.toFixed(2)} HYPE</div>
            <div>${renderGapText(k.gapPct)}</div>
          </div>
          <div>
            <div class="text-ash">Pool depth</div>
            <div class="tnum font-semibold text-parchment mt-0.5">${k.poolDepthHype.toFixed(1)} HYPE</div>
            <div class="text-[11px] text-ash tnum">24h: ${k.vol24hHype.toFixed(0)}</div>
          </div>
        </div>

        ${k.warnings.length > 0 ? `<div class="flex flex-wrap gap-1.5">${k.warnings.map(renderWarningChip).join('')}</div>` : ''}

        <button type="button" data-open-krater="${k.id}" class="mt-auto w-full h-11 rounded-lg border border-ash/30 hover:border-mint text-parchment hover:text-mint text-sm font-medium transition-colors">
          Open ${k.symbol} krater
        </button>
      </article>
    `;
  }

  // ============================================================
  // VIEW 1: DESIGN SYSTEM (Round 1 First View)
  // ============================================================
  function renderDesignSystemView() {
    const swatches = [
      { name: 'Obsidian', hex: '#0C0F0E', role: 'Page background', textOn: '#F3ECE0', ratio: 'Base' },
      { name: 'Basalt', hex: '#1A201E', role: 'Cards & panels', textOn: '#F3ECE0', ratio: '14.1:1 text' },
      { name: 'Parchment', hex: '#F3ECE0', role: 'Main text', textOn: '#0C0F0E', ratio: '16.8:1 on Obsidian' },
      { name: 'Terracotta', hex: '#E0683C', role: 'Primary buttons & vessel', textOn: '#0C0F0E', ratio: '6.3:1 dark text' },
      { name: 'Elysian Mint', hex: '#6EF2C4', role: 'Gains, links, live states', textOn: '#0C0F0E', ratio: '14.2:1 on Obsidian' },
      { name: 'Ash', hex: '#8C9690', role: 'Borders & muted text', textOn: '#0C0F0E', ratio: '6.2:1 on Obsidian' },
      { name: 'Muted Amber', hex: '#E2A84B', role: 'Warnings & waiting state', textOn: '#0C0F0E', ratio: '9.5:1 on Obsidian' },
      { name: 'Muted Red', hex: '#DF6C62', role: 'Losses & negative gaps', textOn: '#0C0F0E', ratio: '5.7:1 on Obsidian' }
    ];

    const oliveSample = KRATERS[0];

    return `
      <div class="space-y-12">
        <!-- Round 1 Banner / Intro -->
        <section class="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div class="max-w-2xl space-y-3">
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-md border border-ash/30 text-xs font-medium text-mint bg-basalt">
              <span>Complete · All 4 Rounds</span>
              <span aria-hidden="true">·</span>
              <span>All 10 pages, 404 &amp; UI states live</span>
            </div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment leading-tight">Krater <em class="italic font-normal">Design System</em></h1>
            <p class="text-base text-ash leading-relaxed">
              Smoked obsidian crystal glass meets painted Greek pottery. Frosted translucent panels with crisp specular edges, warm parchment type, terracotta clay for primary actions and the vessel, and tabular numbers for every figure.
            </p>
          </div>
          <div class="flex flex-wrap gap-3 shrink-0">
            <button type="button" data-nav="home" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors">
              View Home page
            </button>
            <button type="button" data-nav="explore" class="px-5 h-11 rounded-lg bg-basalt border border-ash/30 hover:border-mint text-parchment hover:text-mint font-medium text-sm transition-colors">
              View Explore page
            </button>
          </div>
        </section>

        <!-- 1. Colors -->
        <section aria-labelledby="ds-colors-heading" class="space-y-4">
          <div class="flex items-baseline justify-between gap-4">
            <h2 id="ds-colors-heading" class="font-display text-xl sm:text-2xl font-normal">1. Color tokens</h2>
            <span class="text-xs text-ash">WCAG AA verified · Never rely on color alone</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            ${swatches.map(s => `
              <div class="card-surface overflow-hidden">
                <div class="h-20 p-3 flex items-end justify-between" style="background-color:${s.hex}; color:${s.textOn};">
                  <span class="tnum text-xs font-semibold">${s.hex}</span>
                  <span class="text-[11px] font-medium opacity-85">${s.ratio}</span>
                </div>
                <div class="p-3">
                  <div class="font-semibold text-sm text-parchment">${s.name}</div>
                  <div class="text-xs text-ash mt-0.5">${s.role}</div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>

        <!-- 2. Typography -->
        <section aria-labelledby="ds-type-heading" class="space-y-4">
          <h2 id="ds-type-heading" class="font-display text-xl sm:text-2xl font-normal">2. Typography &amp; tabular numbers</h2>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div class="card-surface p-6 space-y-5">
              <div class="text-xs uppercase tracking-wider text-ash">Headings — Newsreader (Editorial serif + italic)</div>
              <div>
                <div class="font-display text-4xl sm:text-5xl font-normal leading-tight">Launch a <em class="italic font-normal">token</em>.</div>
                <div class="text-xs text-ash mt-1">H1 · 40–60px · Editorial serif with italic emphasis (-0.02em)</div>
              </div>
              <div>
                <div class="font-display text-2xl font-normal">Closest to erupting</div>
                <div class="text-xs text-ash mt-1">H2 · 24–32px</div>
              </div>
              <div>
                <div class="font-display text-lg font-normal">Olive Cat (OLIVE)</div>
                <div class="text-xs text-ash mt-1">H3 · 18–20px</div>
              </div>
            </div>
            <div class="card-surface p-6 space-y-5">
              <div class="text-xs uppercase tracking-wider text-ash">Body &amp; Figures — Geist + Tabular Numbers</div>
              <p class="text-base text-parchment leading-relaxed">
                Every trade of the token pays a fee. After Montra's part, 60% goes to token holders and 40% fills the krater.
              </p>
              <div class="bg-obsidian rounded-lg p-4 border border-ash/20">
                <div class="text-xs text-ash mb-2">Aligned tabular figures (tabular-nums)</div>
                <div class="grid grid-cols-3 gap-2 tnum text-sm">
                  <span class="text-ash">Value / share</span><span class="text-right text-parchment">1.42 HYPE</span><span class="text-right text-mint">▲ +2.1%</span>
                  <span class="text-ash">Pool depth</span><span class="text-right text-parchment">134.00 HYPE</span><span class="text-right text-ash">Locked</span>
                  <span class="text-ash">Krater fill</span><span class="text-right text-parchment">6.40 / 10.00</span><span class="text-right text-amberMuted">Waiting</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div class="greek-key-divider" aria-hidden="true"></div>

        <!-- 3. The Vessel: All 4 states + All 3 sizes -->
        <section aria-labelledby="ds-vessel-heading" class="space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 id="ds-vessel-heading" class="font-display text-xl sm:text-2xl font-normal">3. The Vessel — 4 states &amp; 3 sizes</h2>
              <p class="text-sm text-ash mt-1">A real SVG gauge with three rising bands (terracotta, parchment, mint). Always paired with text beside it.</p>
            </div>
            <div class="flex flex-wrap items-center gap-4 bg-basalt border border-ash/25 rounded-lg px-4 py-2.5">
              <label for="ds-fill-slider" class="text-xs text-ash flex items-center gap-2">
                <span>Fill level:</span>
                <strong id="ds-fill-readout" class="tnum text-parchment w-9">${state.dsFillPct}%</strong>
              </label>
              <input id="ds-fill-slider" type="range" min="0" max="100" value="${state.dsFillPct}" class="krater-range w-28 sm:w-36" />
              <label class="inline-flex items-center gap-2 text-xs text-parchment cursor-pointer select-none">
                <input id="ds-motion-toggle" type="checkbox" ${state.dsReducedMotion ? 'checked' : ''} class="w-4 h-4 accent-[#6EF2C4]" />
                <span>Reduce motion</span>
              </label>
            </div>
          </div>

          <!-- Official Brand Mark (verbatim uploaded logo) vs Animated SVG Gauge -->
          <div class="card-surface p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div class="flex items-center gap-4">
              <img src="/brand/krater-logo.jpg" alt="Official Krater logo emblem" class="w-28 h-28 sm:w-32 sm:h-32 rounded-xl object-cover border border-parchment/20 shrink-0" />
              <div class="space-y-1">
                <div class="text-xs uppercase tracking-wider text-mint font-semibold">Official Logo</div>
                <h3 class="font-display text-base font-normal text-parchment">Verbatim brand mark</h3>
                <p class="text-xs text-ash leading-relaxed">Four stacked terracotta and mint bars inside curved volute handles with twin orbital rings.</p>
              </div>
            </div>
            <div class="flex items-center gap-4 bg-obsidian/70 rounded-xl p-4 border border-parchment/15">
              ${renderVesselSVG({ fillPct: state.dsFillPct, state: 'filling', size: 112 })}
              <div class="space-y-1">
                <div class="text-xs uppercase tracking-wider text-terracotta font-semibold">Live Animated SVG</div>
                <div class="tnum text-sm font-semibold text-parchment">${(state.dsFillPct / 10).toFixed(1)} of 10 HYPE</div>
                <p class="text-xs text-ash leading-relaxed">Driven directly by live fill level, erupting streams, and orbiting light node.</p>
              </div>
            </div>
          </div>

          <!-- 4 States -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" id="ds-vessel-states">
            <div class="card-surface p-5 flex items-center gap-4">
              ${renderVesselSVG({ fillPct: state.dsFillPct, state: 'filling', size: 96 })}
              <div class="min-w-0 space-y-1.5">
                ${renderStateBadge('filling')}
                <div class="tnum text-sm font-semibold text-parchment">${(state.dsFillPct / 10).toFixed(1)} of 10 HYPE</div>
                <div class="text-xs text-ash">Gentle slow wave</div>
              </div>
            </div>
            <div class="card-surface p-5 flex items-center gap-4">
              ${renderVesselSVG({ fillPct: 100, state: 'full', size: 96 })}
              <div class="min-w-0 space-y-1.5">
                ${renderStateBadge('full')}
                <div class="tnum text-sm font-semibold text-parchment">10.0 of 10 HYPE</div>
                <div class="text-xs text-ash">Bands reach the rim</div>
              </div>
            </div>
            <div class="card-surface p-5 flex items-center gap-4">
              ${renderVesselSVG({ fillPct: 100, state: 'erupting', size: 96, eruptHour: 14 })}
              <div class="min-w-0 space-y-1.5">
                ${renderStateBadge('erupting', 14)}
                <div class="tnum text-sm font-semibold text-parchment">5.8 of 10 HYPE paid</div>
                <div class="text-xs text-ash">Feed + Deepen streams, 24 marks</div>
              </div>
            </div>
            <div class="card-surface p-5 flex items-center gap-4">
              ${renderVesselSVG({ fillPct: 100, state: 'waiting', size: 96 })}
              <div class="min-w-0 space-y-1.5">
                ${renderStateBadge('waiting')}
                <div class="tnum text-sm font-semibold text-parchment">10.0 of 10 HYPE</div>
                <div class="text-xs text-amberMuted">Waiting for 4 of 6 price readings</div>
              </div>
            </div>
          </div>

          <!-- 3 Sizes: 24px, 96px, 420px -->
          <div class="card-surface p-6 space-y-6">
            <div class="text-xs uppercase tracking-wider text-ash">Three scale sizes: 24px (table), 96px (card), 420px (hero)</div>
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div class="lg:col-span-5 space-y-6">
                <div class="p-4 rounded-lg bg-obsidian border border-ash/20 flex items-center gap-3">
                  ${renderVesselSVG({ fillPct: state.dsFillPct, state: 'filling', size: 24 })}
                  <div>
                    <div class="tnum text-sm font-semibold text-parchment">${(state.dsFillPct / 10).toFixed(1)} of 10 HYPE</div>
                    <div class="text-xs text-ash">24px — Explore table row</div>
                  </div>
                </div>
                <div class="p-4 rounded-lg bg-obsidian border border-ash/20 flex items-center gap-4">
                  ${renderVesselSVG({ fillPct: state.dsFillPct, state: 'filling', size: 96 })}
                  <div>
                    <div class="tnum text-base font-semibold text-parchment">${(state.dsFillPct / 10).toFixed(1)} of 10 HYPE</div>
                    <div class="text-xs text-ash mt-1">96px — Krater card &amp; step panel</div>
                  </div>
                </div>
              </div>
              <div class="lg:col-span-7 flex flex-col sm:flex-row items-center justify-center gap-4 bg-obsidian rounded-lg p-4 border border-ash/20 overflow-hidden">
                <div class="w-full max-w-[340px] sm:max-w-[420px] flex justify-center">
                  <div class="w-full max-w-[420px] [&>svg]:w-full [&>svg]:h-auto">
                    ${renderVesselSVG({ fillPct: 100, state: 'erupting', size: 420, eruptHour: 14 })}
                  </div>
                </div>
                <div class="text-center sm:text-left space-y-1 shrink-0">
                  <div class="text-xs text-ash">420px — Hero &amp; Krater page</div>
                  <div class="tnum text-base font-semibold text-parchment">14 of 24h erupting</div>
                  <div class="text-xs text-mint">Feed (50%) · Deepen (50%)</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 4. Buttons & Chips -->
        <section aria-labelledby="ds-controls-heading" class="space-y-4">
          <h2 id="ds-controls-heading" class="font-display text-xl sm:text-2xl font-normal">4. Buttons &amp; chips</h2>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div class="card-surface p-6 space-y-4">
              <div class="text-xs uppercase tracking-wider text-ash">Buttons (44px min height, clear action labels)</div>
              <div class="flex flex-wrap items-center gap-3">
                <button type="button" data-nav="launch" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors">
                  Launch a token
                </button>
                <button type="button" data-nav="explore" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/35 hover:border-mint text-parchment hover:text-mint font-medium text-sm transition-colors">
                  Explore kraters
                </button>
                <button type="button" data-nav="risks" class="px-4 h-11 rounded-lg text-mint hover:underline font-medium text-sm">
                  Read all risks
                </button>
                <button type="button" disabled class="px-5 h-11 rounded-lg bg-obsidian border border-ash/15 text-ash/60 font-medium text-sm cursor-not-allowed">
                  Connect wallet first
                </button>
              </div>
            </div>
            <div class="card-surface p-6 space-y-4">
              <div class="text-xs uppercase tracking-wider text-ash">Status, warning &amp; fee chips</div>
              <div class="flex flex-wrap gap-2">
                ${renderStateBadge('filling')}
                ${renderStateBadge('full')}
                ${renderStateBadge('erupting', 14)}
                ${renderStateBadge('waiting')}
              </div>
              <div class="flex flex-wrap gap-2">
                ${renderWarningChip('Thin pool')}
                ${renderWarningChip('Creator holds 12% of shares')}
                ${renderWarningChip('Payouts waiting')}
                ${renderWarningChip('Few holders')}
              </div>
              <div class="flex flex-wrap gap-2">
                <span class="px-2.5 py-1 rounded-md text-xs border border-ash/25 text-ash bg-obsidian">60% holders · 40% krater</span>
                <span class="px-2.5 py-1 rounded-md text-xs border border-ash/25 text-ash bg-obsidian">Made by Montra · No krater attached</span>
              </div>
            </div>
          </div>
        </section>

        <!-- 5. Table Row & Card Specimens -->
        <section aria-labelledby="ds-patterns-heading" class="space-y-4">
          <h2 id="ds-patterns-heading" class="font-display text-xl sm:text-2xl font-normal">5. Table row &amp; card specimens</h2>
          <div class="card-surface overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr class="border-b border-ash/20 text-xs text-ash">
                  <th class="py-3 px-4 font-medium">Token &amp; Basket</th>
                  <th class="py-3 px-4 font-medium">Krater</th>
                  <th class="py-3 px-4 font-medium">Inside</th>
                  <th class="py-3 px-4 font-medium text-right">Value / share</th>
                  <th class="py-3 px-4 font-medium text-right">Pool vs value</th>
                  <th class="py-3 px-4 font-medium text-right">Pool depth</th>
                  <th class="py-3 px-4 font-medium text-right">24h volume</th>
                </tr>
              </thead>
              <tbody>
                <tr class="hover:bg-obsidian/50 transition-colors cursor-pointer" data-open-krater="olive">
                  <td class="py-3.5 px-4">
                    <div class="flex items-center gap-3">
                      ${renderTokenEmblem(oliveSample.symbol, oliveSample.category)}
                      <div>
                        <div class="font-semibold text-sm text-parchment">${oliveSample.name} <span class="text-ash font-normal text-xs">${oliveSample.symbol}</span></div>
                        <div class="text-xs text-ash">${oliveSample.basketName} · ${oliveSample.feeLabel}</div>
                      </div>
                    </div>
                  </td>
                  <td class="py-3.5 px-4">
                    <div class="flex items-center gap-2.5">
                      ${renderVesselSVG({ fillPct: 64, state: 'filling', size: 24 })}
                      <div class="tnum text-sm text-parchment">6.4 / 10 HYPE</div>
                    </div>
                  </td>
                  <td class="py-3.5 px-4 w-48">${renderWeightBar(oliveSample.weights, false)}</td>
                  <td class="py-3.5 px-4 text-right tnum text-sm">1.42 HYPE</td>
                  <td class="py-3.5 px-4 text-right">
                    <div class="tnum text-sm">1.45 HYPE</div>
                    <div>${renderGapText(oliveSample.gapPct)}</div>
                  </td>
                  <td class="py-3.5 px-4 text-right tnum text-sm">48.2 HYPE</td>
                  <td class="py-3.5 px-4 text-right tnum text-sm">112.4 HYPE</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="max-w-sm">
            ${renderKraterCard(oliveSample)}
          </div>
        </section>
      </div>
    `;
  }

  // ============================================================
  // VIEW 2: HOME
  // ============================================================
  function renderTrendingArtwork(k, rank) {
    // Distinct square 1:1 editorial monogram / geometric pottery art tile per token
    const styles = [
      { bg: 'linear-gradient(145deg, #3A4035 0%, #1B2019 100%)', fg: '#F3ECE0', mono: ['O', 'c'] },
      { bg: 'linear-gradient(145deg, #101413 0%, #1F2926 100%)', fg: '#F3ECE0', mono: ['M', 'p'] },
      { bg: 'linear-gradient(145deg, #4B3D42 0%, #241F24 100%)', fg: '#F3ECE0', mono: ['A', 'g'] },
      { bg: 'linear-gradient(145deg, #163631 0%, #0C1C1A 100%)', fg: '#6EF2C4', mono: ['A', 'm'] },
      { bg: 'linear-gradient(145deg, #4A281B 0%, #1D120E 100%)', fg: '#E0683C', mono: ['F', 'r'] },
      { bg: 'linear-gradient(145deg, #27323A 0%, #13181D 100%)', fg: '#F3ECE0', mono: ['S', 'd'] },
      { bg: 'linear-gradient(145deg, #3C3222 0%, #1A1711 100%)', fg: '#E2A84B', mono: ['K', 'd'] },
      { bg: 'linear-gradient(145deg, #262E2B 0%, #101413 100%)', fg: '#6EF2C4', mono: ['P', 'b'] }
    ];
    const own = ['olive', 'marble', 'agora', 'amphora', 'frog', 'dial', 'kiln', 'pebble'].indexOf(k.id);
    const st = styles[own >= 0 ? own : (rank - 1) % styles.length];
    const mono = own >= 0 ? st.mono : [k.symbol.slice(0, 1), k.symbol.slice(1, 2).toLowerCase()];
    const fillPct = Math.round((k.fillCurrent / k.fillTarget) * 100);
    const badgeText = k.state === 'erupting' ? `${k.eruptHour}/24h` : `${k.fillCurrent.toFixed(1)}/${k.fillTarget.toFixed(0)}`;

    return `
      <div class="relative w-full aspect-square rounded-xl overflow-hidden border border-parchment/15 flex items-center justify-center" style="background:${st.bg};">
        <div class="absolute inset-0 bg-gradient-to-tr from-black/25 via-transparent to-white/10 pointer-events-none"></div>
        <div class="font-display text-6xl tracking-tight select-none leading-none" style="color:${st.fg};">
          <span class="font-medium">${mono[0]}</span><em class="italic font-normal">${mono[1]}</em>
        </div>
        <div class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-obsidian/75 backdrop-blur-md border border-parchment/15 text-[10px] tnum font-medium ${k.state === 'erupting' ? 'text-terracotta' : k.state === 'full' ? 'text-mint' : 'text-parchment/90'}">
          ${badgeText}
        </div>
        <div class="absolute bottom-0 inset-x-0 h-1 bg-obsidian/60">
          <div class="h-full ${k.state === 'waiting' ? 'bg-amberMuted' : 'bg-mint'}" style="width:${fillPct}%;"></div>
        </div>
      </div>
    `;
  }

  function renderMiniSparkline(k) {
    const rows = generateKraterChartData(k, '24H');
    const vals = rows.map(r => r.pool);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const W = 200;
    const H = 32;
    const pts = vals.map((v, i) => {
      const x = ((i / (vals.length - 1)) * W).toFixed(1);
      const y = (H - 4 - ((v - minV) / (maxV - minV || 1)) * (H - 8)).toFixed(1);
      return `${x},${y}`;
    });
    const isPos = k.gapPct >= 0;
    const stroke = isPos ? '#6EF2C4' : '#DF6C62';
    const gid = nextUid('sp');
    const area = `M 0 ${H} L ${pts.join(' L ')} L ${W} ${H} Z`;
    return `
      <svg viewBox="0 0 ${W} ${H}" class="w-full h-8 overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${stroke}" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="${stroke}" stop-opacity="0.0"/>
          </linearGradient>
        </defs>
        <path d="${area}" fill="url(#${gid})"/>
        <polyline points="${pts.join(' ')}" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `;
  }

  function renderTrendingBand() {
    const ranked = [...KRATERS].sort((a, b) => b.vol24hHype - a.vol24hHype).slice(0, 7);
    const renderCard = (k, idx, isClone) => {
      const rank = idx + 1;
      const isPos = k.gapPct >= 0;
      const sign = isPos ? '+' : '';
      return `
        <button type="button" data-open-krater="${k.id}" ${isClone ? 'tabindex="-1" aria-hidden="true"' : ''} class="trending-card group focus-visible:outline-none">
          ${renderTrendingArtwork(k, rank)}
          <div class="pt-3 space-y-1">
            <div class="flex items-baseline gap-1.5 min-w-0">
              <span class="font-display italic text-sm text-ash shrink-0">${rank}</span>
              <span class="text-sm font-semibold text-parchment truncate group-hover:text-mint transition-colors">${k.name}</span>
              <span class="text-xs text-ash uppercase shrink-0">${k.symbol}</span>
            </div>
            <div class="flex items-baseline gap-2 tnum">
              <span class="font-display text-lg font-normal text-parchment">${k.vol24hHype.toFixed(1)} HYPE</span>
              <span class="text-xs font-medium ${isPos ? 'text-mint' : 'text-redMuted'}">${isPos ? '▲' : '▼'} ${sign}${k.gapPct.toFixed(1)}% vs value</span>
            </div>
            <div class="pt-1">
              ${renderMiniSparkline(k)}
            </div>
          </div>
        </button>
      `;
    };

    return `
      <section aria-labelledby="home-trending-heading" class="space-y-4">
        <div class="flex items-center justify-between gap-4">
          <div class="flex items-baseline gap-3">
            <h2 id="home-trending-heading" class="font-display text-2xl sm:text-3xl font-normal text-parchment">Trending</h2>
            <span class="text-xs text-ash hidden sm:inline">24h volume · hover to pause · click any token for chart</span>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" id="trending-pause-btn" class="px-3 h-9 rounded-lg bg-basalt border border-ash/25 hover:border-mint text-xs font-medium text-parchment" aria-pressed="${state.trendingPaused}">
              ${state.trendingPaused ? 'Resume band' : 'Pause band'}
            </button>
          </div>
        </div>

        <div class="trending-band-viewport py-1">
          <div class="trending-band-track ${state.trendingPaused ? 'is-paused' : ''}">
            ${ranked.map((k, idx) => renderCard(k, idx, false)).join('')}
            ${ranked.map((k, idx) => renderCard(k, idx, true)).join('')}
          </div>
        </div>
      </section>
    `;
  }

  function renderHomeView() {
    const feePct = state.homeFeeTier;
    const totalFee = (100 * feePct) / 100;
    const montraFee = totalFee * 0.2;
    const afterMontra = totalFee - montraFee;
    const holdersFee = afterMontra * 0.6;
    const feedFee = afterMontra * 0.2;
    const deepenFee = afterMontra * 0.2;

    const closestKraters = [
      KRATERS.find(k => k.id === 'marble'),
      KRATERS.find(k => k.id === 'agora'),
      KRATERS.find(k => k.id === 'amphora')
    ];

    const heroStateMap = {
      filling: { fillPct: 64, text: '6.4 of 10 HYPE', sub: 'Olive Cat (OLIVE) · Filling from trades' },
      full: { fillPct: 100, text: '10.0 of 10 HYPE', sub: 'Marble Protocol (MRBL) · Ready to erupt' },
      erupting: { fillPct: 100, text: '14 of 24 hours paid', sub: 'Terracotta Frog (FROG) · Feeding & deepening' }
    };
    const heroMeta = heroStateMap[state.homeHeroState];

    return `
      <div class="space-y-14">
        <!-- Full-width architectural Hero (bespoke obsidian-crystal backdrop, no hero logo card) -->
        <section class="relative overflow-hidden rounded-xl border border-parchment/15 px-6 sm:px-10 lg:px-12 py-12 sm:py-16 lg:py-20">
          <img src="/brand/hero-obsidian.jpg" alt="" aria-hidden="true" class="absolute inset-0 w-full h-full object-cover object-center opacity-85 pointer-events-none select-none" />
          <div class="absolute inset-0 bg-gradient-to-r from-obsidian/80 via-obsidian/45 to-obsidian/25 pointer-events-none" aria-hidden="true"></div>
          <div class="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-obsidian/85 to-transparent pointer-events-none" aria-hidden="true"></div>

          <div class="relative z-10 max-w-4xl space-y-6">
            <h1 class="font-display text-4xl sm:text-6xl lg:text-[64px] font-normal text-parchment leading-[1.03] tracking-[-0.03em]">
              Launch a token. Fill the <em class="italic font-normal">krater</em>.
            </h1>
            <p class="text-[15px] sm:text-lg text-parchment/85 max-w-[54ch] leading-[1.55]">
              Launch a token with a basket behind it. Part of every trading fee fills the krater. When it is full, it feeds the basket and deepens its pool.
            </p>
            <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pt-2">
              <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
                <button type="button" data-nav="launch" class="px-6 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors">
                  Launch a token
                </button>
                <button type="button" data-nav="explore" class="editorial-link">
                  Explore kraters
                </button>
                <button type="button" data-nav="how-it-works" class="editorial-link">
                  How Krater works
                </button>
              </div>
              <p class="text-xs text-parchment/70 max-w-[38ch] leading-relaxed">
                Being built on Montra, on Elysium. No Krater fee, no creator fee, and no owner key in Krater’s contracts.
              </p>
            </div>
          </div>
        </section>

        <!-- Crisp 4-column editorial stats strip (no boxy cards, sharp typographic rhythm) -->
        <section aria-label="Krater sample totals" class="grid grid-cols-2 lg:grid-cols-4 gap-y-6 gap-x-8 py-2 border-b border-ash/20 pb-8">
          <div class="space-y-1">
            <div class="text-xs text-ash">Volume 24h</div>
            <div class="kpi-figure text-3xl sm:text-4xl text-parchment">${KRATERS.reduce((s, x) => s + x.vol24hHype, 0).toFixed(1)} HYPE</div>
            <div class="text-xs text-ash tnum">Across ${KRATERS.length} sample kraters</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Pool depth</div>
            <div class="kpi-figure text-3xl sm:text-4xl text-parchment">${KRATERS.reduce((s, x) => s + x.poolDepthHype, 0).toFixed(1)} HYPE</div>
            <div class="text-xs text-ash">No code can remove Krater’s part</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Paid via eruptions</div>
            <div class="kpi-figure text-3xl sm:text-4xl text-parchment">420.0 HYPE</div>
            <div class="text-xs text-ash">50% Feed · 50% Deepen</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Active kraters</div>
            <div class="kpi-figure text-3xl sm:text-4xl text-parchment">${KRATERS.length}</div>
            <div class="text-xs text-ash tnum">${KRATERS.filter(x => x.state === 'erupting').length} erupting now · ${KRATERS.filter(x => x.state === 'full').length} ready</div>
          </div>
        </section>

        <!-- Continuous Spinning Trending Band -->
        ${renderTrendingBand()}

        <div class="greek-key-divider" aria-hidden="true"></div>

        <!-- Where 100 HYPE of trades goes -->
        <section aria-labelledby="home-flow-heading" class="space-y-5">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 id="home-flow-heading" class="font-display text-3xl sm:text-4xl font-normal">Where 100 HYPE of <em class="italic">trades</em> goes</h2>
              <p class="text-sm text-ash mt-1">Exact split for a <span class="tnum text-parchment font-medium">${feePct}%</span> fee token. Krater and the creator take 0 HYPE.</p>
            </div>
            <div class="flex flex-wrap items-center gap-3">
              <div class="inline-flex items-center gap-1 bg-basalt border border-ash/25 rounded-lg p-1" role="group" aria-label="Select fee tier">
                ${[1, 2, 3, 5].map(tier => `
                  <button type="button" data-fee-tier="${tier}" class="px-3 h-9 rounded-lg text-xs font-semibold tnum transition-colors ${feePct === tier ? 'bg-terracotta text-obsidian' : 'text-ash hover:text-parchment'}">${tier}%</button>
                `).join('')}
              </div>
              <button type="button" id="toggle-flow-view" class="px-3.5 h-11 rounded-lg bg-basalt border border-ash/25 hover:border-mint text-xs font-medium text-parchment">
                ${state.homeFlowAsTable ? 'View as diagram' : 'View as table'}
              </button>
            </div>
          </div>

          ${state.homeFlowAsTable ? `
            <div class="card-surface overflow-x-auto">
              <table class="w-full text-left border-collapse">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-3 px-4 font-medium">Destination</th>
                    <th class="py-3 px-4 font-medium">Share of fee</th>
                    <th class="py-3 px-4 font-medium text-right">Amount per 100 HYPE traded</th>
                    <th class="py-3 px-4 font-medium">What it does</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 text-sm">
                  <tr>
                    <td class="py-3.5 px-4 font-medium text-parchment">Montra</td>
                    <td class="py-3.5 px-4 tnum text-ash">20% of total fee</td>
                    <td class="py-3.5 px-4 text-right tnum font-semibold">${montraFee.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-4 text-ash">Underlying market fee</td>
                  </tr>
                  <tr>
                    <td class="py-3.5 px-4 font-medium text-mint">Token holders</td>
                    <td class="py-3.5 px-4 tnum text-ash">60% after Montra</td>
                    <td class="py-3.5 px-4 text-right tnum font-semibold text-mint">${holdersFee.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-4 text-ash">Claimable by holders of the token</td>
                  </tr>
                  <tr>
                    <td class="py-3.5 px-4 font-medium text-parchment">Krater — Feed</td>
                    <td class="py-3.5 px-4 tnum text-ash">20% after Montra</td>
                    <td class="py-3.5 px-4 text-right tnum font-semibold">${feedFee.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-4 text-ash">Buys more tokens into the basket</td>
                  </tr>
                  <tr>
                    <td class="py-3.5 px-4 font-medium text-terracotta">Krater — Deepen</td>
                    <td class="py-3.5 px-4 tnum text-ash">20% after Montra</td>
                    <td class="py-3.5 px-4 text-right tnum font-semibold text-terracotta">${deepenFee.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-4 text-ash">Adds locked liquidity to the basket's pool</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ` : `
            <div class="card-surface p-5 sm:p-7">
              <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                <!-- Input -->
                <div class="lg:col-span-3 bg-obsidian border border-ash/25 rounded-lg p-4 space-y-1">
                  <div class="text-xs text-ash">Trading volume</div>
                  <div class="font-display text-2xl font-normal tnum text-parchment">100 HYPE</div>
                  <div class="text-xs text-ash">Creates <span class="tnum text-parchment font-medium">${totalFee.toFixed(2)} HYPE</span> in fees (${feePct}%)</div>
                </div>

                <!-- Arrow -->
                <div class="lg:col-span-1 flex justify-center text-ash" aria-hidden="true">
                  <svg class="w-6 h-6 rotate-90 lg:rotate-0" viewBox="0 0 24 24" fill="none"><path d="M5 12H19M19 12L13 6M19 12L13 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </div>

                <!-- 4 Output Buckets -->
                <div class="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div class="bg-obsidian border border-ash/20 rounded-lg p-4 flex items-center justify-between gap-3">
                    <div>
                      <div class="text-xs text-ash">Montra (20% of fee)</div>
                      <div class="text-sm font-medium text-parchment mt-0.5">Market protocol</div>
                    </div>
                    <div class="tnum font-display text-lg font-normal text-ash">${montraFee.toFixed(2)} <span class="text-xs font-sans font-normal">HYPE</span></div>
                  </div>
                  <div class="bg-obsidian border border-mint/35 rounded-lg p-4 flex items-center justify-between gap-3">
                    <div>
                      <div class="text-xs text-mint">Token holders (60% of rest)</div>
                      <div class="text-sm font-medium text-parchment mt-0.5">Paid to holders</div>
                    </div>
                    <div class="tnum font-display text-lg font-normal text-mint">${holdersFee.toFixed(2)} <span class="text-xs font-sans font-normal">HYPE</span></div>
                  </div>
                  <div class="bg-obsidian border border-parchment/30 rounded-lg p-4 flex items-center justify-between gap-3">
                    <div>
                      <div class="text-xs text-parchment">Feed (20% of rest)</div>
                      <div class="text-sm font-medium text-ash mt-0.5">Buys more tokens into basket</div>
                    </div>
                    <div class="tnum font-display text-lg font-normal text-parchment">${feedFee.toFixed(2)} <span class="text-xs font-sans font-normal">HYPE</span></div>
                  </div>
                  <div class="bg-obsidian border border-terracotta/45 rounded-lg p-4 flex items-center justify-between gap-3">
                    <div>
                      <div class="text-xs text-terracotta">Deepen (20% of rest)</div>
                      <div class="text-sm font-medium text-ash mt-0.5">Adds locked pool liquidity</div>
                    </div>
                    <div class="tnum font-display text-lg font-normal text-terracotta">${deepenFee.toFixed(2)} <span class="text-xs font-sans font-normal">HYPE</span></div>
                  </div>
                </div>
              </div>
            </div>
          `}
        </section>

        <!-- Three Steps: Launch, Fill, Erupt -->
        <section aria-labelledby="home-steps-heading" class="space-y-5">
          <div class="flex items-baseline justify-between gap-4">
            <h2 id="home-steps-heading" class="font-display text-3xl sm:text-4xl font-normal">How a <em class="italic">krater</em> works</h2>
            <button type="button" data-nav="how-it-works" class="editorial-link text-xs">Full walkthrough</button>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div class="card-surface p-6 flex flex-col gap-4">
              <div class="flex items-center gap-4">
                ${renderVesselSVG({ fillPct: 12, state: 'filling', size: 96 })}
                <div>
                  <div class="text-xs font-semibold text-terracotta uppercase tracking-wider">Step 1</div>
                  <h3 class="font-display text-xl font-normal mt-0.5">Launch</h3>
                  <div class="tnum text-xs text-ash mt-1">Seed: 4+ HYPE</div>
                </div>
              </div>
              <p class="text-sm text-parchment/85 leading-relaxed">
                Put in at least 4 HYPE in one transaction. Half fills the new basket. Half goes beside it in the basket's trading pool as liquidity the contract cannot remove.
              </p>
            </div>

            <div class="card-surface p-6 flex flex-col gap-4">
              <div class="flex items-center gap-4">
                ${renderVesselSVG({ fillPct: 72, state: 'filling', size: 96 })}
                <div>
                  <div class="text-xs font-semibold text-mint uppercase tracking-wider">Step 2</div>
                  <h3 class="font-display text-xl font-normal mt-0.5">Fill</h3>
                  <div class="tnum text-xs text-ash mt-1">7.2 of 10 HYPE</div>
                </div>
              </div>
              <p class="text-sm text-parchment/85 leading-relaxed">
                Every trade of the token pays a fee. After Montra's part, 60% goes to token holders and 40% pours into the krater until it reaches its rim.
              </p>
            </div>

            <div class="card-surface p-6 flex flex-col gap-4">
              <div class="flex items-center gap-4">
                ${renderVesselSVG({ fillPct: 100, state: 'erupting', size: 96, eruptHour: 14 })}
                <div>
                  <div class="text-xs font-semibold text-parchment uppercase tracking-wider">Step 3</div>
                  <h3 class="font-display text-xl font-normal mt-0.5">Erupt</h3>
                  <div class="tnum text-xs text-ash mt-1">24+ hour payout</div>
                </div>
              </div>
              <p class="text-sm text-parchment/85 leading-relaxed">
                When full, the krater pays out slowly, over about a day or longer. Half buys more tokens into the basket (Feed). Half adds locked liquidity to its pool (Deepen).
              </p>
            </div>
          </div>
        </section>

        <!-- Closest to erupting -->
        <section aria-labelledby="home-closest-heading" class="space-y-5">
          <div class="flex items-baseline justify-between gap-4">
            <div>
              <h2 id="home-closest-heading" class="font-display text-3xl sm:text-4xl font-normal">Closest to <em class="italic">erupting</em></h2>
              <p class="text-sm text-ash mt-1">Sample kraters nearest to their rim. Sorted by fill level.</p>
            </div>
            <button type="button" data-nav="explore" class="editorial-link text-xs shrink-0">See all kraters</button>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            ${closestKraters.map(renderKraterCard).join('')}
          </div>
        </section>

        <!-- All launches through Krater (Montra-style live market table on the front page) -->
        ${renderLaunchesTableSection({
          heading: 'All launches through Krater',
          subtitle: 'Every token and basket launched through Krater, with fill level, pool depth, and fee split.',
          showViewToggle: true,
          compactHeader: false
        })}

        <!-- Featured baskets row -->
        <section aria-labelledby="home-featured-heading" class="space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 id="home-featured-heading" class="font-display text-3xl sm:text-4xl font-normal">Featured <em class="italic">baskets</em></h2>
              <p class="text-xs sm:text-sm text-ash mt-1">Real Montra baskets with made-up numbers. They will be picked by a public rule, never paid for. Not advice.</p>
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            ${FEATURED_BASKETS.map(b => `
              <article class="card-surface-interactive p-4 flex flex-col gap-3">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <h3 class="font-display font-normal text-base text-parchment">${b.symbol}</h3>
                    <p class="text-[11px] text-ash mt-0.5">${b.maker}</p>
                  </div>
                  <span class="tnum text-[11px] px-2 py-0.5 rounded border border-ash/25 text-ash">${b.ageDays}d</span>
                </div>
                ${renderWeightBar(b.weights, true)}
                <div class="grid grid-cols-2 gap-2 pt-2 border-t border-ash/15 text-xs">
                  <div>
                    <div class="text-ash">Value / share</div>
                    <div class="tnum font-semibold text-parchment mt-0.5">${b.valuePerShare.toFixed(2)} HYPE</div>
                  </div>
                  <div>
                    <div class="text-ash">Pool price</div>
                    <div class="tnum font-semibold text-parchment mt-0.5">${b.poolPrice.toFixed(2)} HYPE</div>
                    <div>${renderGapText(b.gapPct)}</div>
                  </div>
                </div>
                <button type="button" data-open-basket="${b.id}" class="mt-auto w-full h-11 rounded-lg border border-ash/25 hover:border-mint text-xs font-medium text-parchment hover:text-mint transition-colors">
                  Inspect ${b.symbol} basket
                </button>
              </article>
            `).join('')}
          </div>
        </section>

        <!-- For one person or a whole community -->
        <section aria-labelledby="home-audience-heading" class="space-y-5">
          <h2 id="home-audience-heading" class="font-display text-2xl sm:text-3xl font-normal">For one person or a whole community</h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="card-surface p-6 space-y-3">
              <div class="inline-flex items-center gap-2 text-xs font-semibold text-terracotta uppercase tracking-wider">
                <svg class="w-4 h-4" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="6.5" r="3" stroke="currentColor" stroke-width="1.6"/><path d="M4.5 16.5C5.2 13.5 7.3 12 10 12C12.7 12 14.8 13.5 15.5 16.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
                For one person
              </div>
              <h3 class="font-display text-xl font-normal">Launch a meme or side project in one transaction</h3>
              <p class="text-sm text-parchment/85 leading-relaxed">
                Start with 4 HYPE, pick a starter basket mix, and part of every trading fee goes to the krater. You write no contracts, and nobody holds a key to the locked liquidity.
              </p>
            </div>
            <div class="card-surface p-6 space-y-3">
              <div class="inline-flex items-center gap-2 text-xs font-semibold text-mint uppercase tracking-wider">
                <svg class="w-4 h-4" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="2.5" stroke="currentColor" stroke-width="1.6"/><circle cx="13.5" cy="7.5" r="2" stroke="currentColor" stroke-width="1.6"/><path d="M2.5 16C3.2 13.5 5 12.2 7.2 12.2C9.4 12.2 11.2 13.5 11.8 16M12 12.5C14 12.5 16 13.7 16.8 16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
                For a whole community
              </div>
              <h3 class="font-display text-xl font-normal">Pair a project token with a public basket</h3>
              <p class="text-sm text-parchment/85 leading-relaxed">
                Combine your token with HYPE and stock tokens. It is not a treasury: the community cannot withdraw the seed or the krater. Anyone can inspect what each share holds, see locked pool depth, and verify every eruption on-chain.
              </p>
            </div>
          </div>
        </section>

        <!-- What can go wrong (proper section, not fine print) -->
        <section aria-labelledby="home-risks-heading" class="card-surface p-6 sm:p-8 border-amberMuted/45">
          <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
            <div class="space-y-4 max-w-3xl">
              <div class="inline-flex items-center gap-2 text-xs font-semibold text-amberMuted uppercase tracking-wider">
                <svg class="w-4 h-4" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M10 2.5L18 16.5H2L10 2.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
                  <path d="M10 7.5V11.5M10 14.2H10.01" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                </svg>
                Read before using
              </div>
              <h2 id="home-risks-heading" class="font-display text-3xl sm:text-4xl font-normal text-parchment">What can go <em class="italic">wrong</em></h2>
              <ul class="space-y-3 text-sm sm:text-base text-parchment/90 list-disc pl-5">
                <li>You can lose all the money you put into a token, a basket, or a launch seed.</li>
                <li>If nobody trades the token, the krater never fills and never erupts.</li>
                <li>Stock tokens are not the real stocks; their issuers can freeze them and hold up payouts for weeks.</li>
                <li>The contracts are not audited yet and have no owner who can undo a mistake.</li>
              </ul>
            </div>
            <div class="shrink-0">
              <button type="button" data-nav="risks" class="px-5 h-11 rounded-lg bg-obsidian border border-amberMuted/50 hover:border-amberMuted text-amberMuted font-semibold text-sm transition-colors">
                Read all risks
              </button>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  // ============================================================
  // VIEW 3: EXPLORE
  // ============================================================
  function getFilteredKraters() {
    const q = state.exploreSearch.trim().toLowerCase();
    let list = KRATERS.filter(k => {
      if (state.exploreTab === 'filling' && k.state !== 'filling' && k.state !== 'full') return false;
      if (state.exploreTab === 'erupting' && k.state !== 'erupting') return false;
      if (state.exploreTab === 'waiting' && k.state !== 'waiting') return false;
      if (state.exploreTab === 'new' && !k.isNew) return false;
      if (q) {
        const hay = `${k.name} ${k.symbol} ${k.basketName} ${k.basketSymbol} ${k.weights.map(w => w.sym).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      if (state.exploreSort === 'fill') {
        return (b.fillCurrent / b.fillTarget) - (a.fillCurrent / a.fillTarget) || b.vol24hHype - a.vol24hHype;
      }
      if (state.exploreSort === 'depth') return b.poolDepthHype - a.poolDepthHype;
      if (state.exploreSort === 'volume') return b.vol24hHype - a.vol24hHype;
      if (state.exploreSort === 'age') return a.ageHours - b.ageHours;
      return 0;
    });

    return list;
  }

  function renderLaunchesTableSection({ heading = 'All launches through Krater', subtitle = 'Every token and basket launched through Krater, with fill level, pool depth, and fee split.', showViewToggle = true, compactHeader = false } = {}) {
    const filtered = getFilteredKraters();
    const counts = {
      all: KRATERS.length,
      filling: KRATERS.filter(k => k.state === 'filling' || k.state === 'full').length,
      erupting: KRATERS.filter(k => k.state === 'erupting').length,
      waiting: KRATERS.filter(k => k.state === 'waiting').length,
      new: KRATERS.filter(k => k.isNew).length
    };

    const tabs = [
      { id: 'all', label: 'All' },
      { id: 'filling', label: 'Filling' },
      { id: 'erupting', label: 'Erupting' },
      { id: 'waiting', label: 'Waiting' },
      { id: 'new', label: 'New' }
    ];

    const headerHtml = compactHeader ? '' : `
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 class="font-display text-2xl sm:text-3xl font-normal text-parchment">${heading}</h2>
          <p class="text-sm text-ash mt-1">${subtitle}</p>
        </div>
        <button type="button" data-nav="explore" class="editorial-link text-xs shrink-0 self-start sm:self-auto">Open full Explore view</button>
      </div>
    `;

    return `
      <section aria-label="${heading}" class="space-y-4">
        ${headerHtml}
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <!-- Tabs -->
          <div class="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by state">
            ${tabs.map(t => `
              <button type="button" role="tab" aria-selected="${state.exploreTab === t.id}" data-explore-tab="${t.id}" class="px-3.5 h-11 rounded-lg text-sm font-medium transition-colors inline-flex items-center gap-1.5 ${state.exploreTab === t.id ? 'bg-terracotta text-obsidian font-semibold' : 'bg-basalt border border-ash/25 text-parchment hover:border-ash/50'}">
                <span>${t.label}</span>
                <span class="tnum text-xs opacity-75">${counts[t.id]}</span>
              </button>
            `).join('')}
          </div>

          <!-- Search + Sort + View Toggle -->
          <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div class="relative flex-1 sm:w-60">
              <label for="explore-search-input" class="sr-only">Search kraters by token, basket, or asset</label>
              <input id="explore-search-input" type="search" value="${state.exploreSearch.replace(/"/g, '&quot;')}" placeholder="Search token, basket, asset..." class="w-full h-11 pl-3.5 pr-9 rounded-lg bg-basalt border border-ash/30 text-sm text-parchment placeholder:text-ash focus:border-mint" />
              <svg class="w-4 h-4 text-ash absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <circle cx="9" cy="9" r="5.5" stroke="currentColor" stroke-width="1.6"/>
                <path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              </svg>
            </div>

            <div class="flex items-center gap-2">
              <label for="explore-sort-select" class="text-xs text-ash whitespace-nowrap">Sort by</label>
              <select id="explore-sort-select" class="h-11 px-3 rounded-lg bg-basalt border border-ash/30 text-sm text-parchment focus:border-mint">
                <option value="fill" ${state.exploreSort === 'fill' ? 'selected' : ''}>Krater fill</option>
                <option value="depth" ${state.exploreSort === 'depth' ? 'selected' : ''}>Pool depth</option>
                <option value="volume" ${state.exploreSort === 'volume' ? 'selected' : ''}>24h volume</option>
                <option value="age" ${state.exploreSort === 'age' ? 'selected' : ''}>Newest first</option>
              </select>
            </div>

            ${showViewToggle ? `
            <!-- Desktop Table / Cards toggle -->
            <div class="hidden lg:inline-flex rounded-lg bg-basalt border border-ash/25 p-1" role="group" aria-label="Switch layout">
              <button type="button" data-explore-view="table" class="px-3 h-9 rounded-lg text-xs font-medium transition-colors ${state.exploreView === 'table' ? 'bg-obsidian text-mint' : 'text-ash hover:text-parchment'}">Table</button>
              <button type="button" data-explore-view="cards" class="px-3 h-9 rounded-lg text-xs font-medium transition-colors ${state.exploreView === 'cards' ? 'bg-obsidian text-mint' : 'text-ash hover:text-parchment'}">Cards</button>
            </div>
            ` : ''}
          </div>
        </div>

        <!-- Results -->
        ${filtered.length === 0 ? `
          <div class="card-surface p-10 text-center space-y-4">
            <div class="flex justify-center">${renderVesselSVG({ fillPct: 0, state: 'waiting', size: 96 })}</div>
            <div class="space-y-1">
              <h3 class="font-display text-lg font-normal text-parchment">No kraters match your filters</h3>
              <p class="text-sm text-ash">Try a different search term or reset your active tab.</p>
            </div>
            <button type="button" id="explore-reset-btn" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">
              Reset filters
            </button>
          </div>
        ` : `
          <!-- Desktop Table View -->
          <div class="${state.exploreView === 'table' ? 'hidden lg:block' : 'hidden'} card-surface overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="border-b border-ash/20 text-xs text-ash">
                  <th class="py-3.5 px-4 font-medium">Token &amp; basket</th>
                  <th class="py-3.5 px-3 font-medium">Krater</th>
                  <th class="py-3.5 px-3 font-medium">Inside</th>
                  <th class="py-3.5 px-3 font-medium text-right">Value / share</th>
                  <th class="py-3.5 px-3 font-medium text-right">Pool vs value</th>
                  <th class="py-3.5 px-3 font-medium text-right">Pool depth</th>
                  <th class="py-3.5 px-3 font-medium text-right">24h vol</th>
                  <th class="py-3.5 px-3 font-medium">Last eruption</th>
                  <th class="py-3.5 px-4 font-medium">Warnings</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15 text-sm">
                ${filtered.map(k => {
                  const fillPct = Math.round((k.fillCurrent / k.fillTarget) * 100);
                  const fillLabel = k.state === 'erupting' ? `${k.eruptHour}/24h` : `${k.fillCurrent.toFixed(1)} / ${k.fillTarget.toFixed(0)} HYPE`;
                  return `
                    <tr class="hover:bg-obsidian/55 transition-colors cursor-pointer" data-open-krater="${k.id}">
                      <td class="py-3.5 px-4 max-w-[230px]">
                        <div class="flex items-start gap-2.5">
                          ${renderTokenEmblem(k.symbol, k.category)}
                          <div class="min-w-0">
                            <div class="font-semibold text-parchment leading-snug break-words">${k.name} <span class="text-ash font-normal text-xs">${k.symbol}</span></div>
                            <div class="text-xs text-ash truncate">${k.basketName} · ${k.feeLabel}</div>
                          </div>
                        </div>
                      </td>
                      <td class="py-3.5 px-3 whitespace-nowrap">
                        <div class="flex items-center gap-2">
                          ${renderVesselSVG({ fillPct, state: k.state, size: 24, eruptHour: k.eruptHour })}
                          <div>
                            <div class="tnum text-sm font-medium text-parchment">${fillLabel}</div>
                            <div class="text-[11px] ${k.state === 'waiting' ? 'text-amberMuted' : k.state === 'full' ? 'text-mint' : 'text-ash'} capitalize">${k.state === 'full' ? 'Ready to erupt' : k.state}</div>
                          </div>
                        </div>
                      </td>
                      <td class="py-3.5 px-3 w-40">
                        ${renderWeightBar(k.weights, false)}
                        <div class="text-[11px] text-ash mt-1 truncate" title="${k.weights.map(w => w.sym + ' ' + w.pct + '%').join(', ')}">
                          ${k.weights.map(w => `${w.sym} ${w.pct}%`).join(' · ')}
                        </div>
                      </td>
                      <td class="py-3.5 px-3 text-right tnum whitespace-nowrap font-medium">${k.valuePerShare.toFixed(2)} HYPE</td>
                      <td class="py-3.5 px-3 text-right whitespace-nowrap">
                        <div class="tnum font-medium">${k.poolPrice.toFixed(2)} HYPE</div>
                        <div>${renderGapText(k.gapPct)}</div>
                      </td>
                      <td class="py-3.5 px-3 text-right tnum whitespace-nowrap">${k.poolDepthHype.toFixed(1)} HYPE</td>
                      <td class="py-3.5 px-3 text-right tnum whitespace-nowrap">${k.vol24hHype.toFixed(1)} HYPE</td>
                      <td class="py-3.5 px-3 whitespace-nowrap text-xs tnum text-ash">${k.lastEruption}</td>
                      <td class="py-3.5 px-4">
                        ${k.warnings.length > 0
                          ? `<div class="flex flex-col gap-1 items-start">${k.warnings.map(renderWarningChip).join('')}</div>`
                          : `<span class="text-xs text-ash">None</span>`
                        }
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>

          <!-- Card Grid (always on mobile/tablet; on desktop when card view selected) -->
          <div class="${state.exploreView === 'cards' ? 'grid' : 'grid lg:hidden'} grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${filtered.map(renderKraterCard).join('')}
          </div>
        `}
      </section>
    `;
  }

  function renderExploreView() {
    return `
      <div class="space-y-8">
        <!-- Header -->
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Explore <em class="italic font-normal">kraters</em></h1>
            <p class="text-sm text-ash mt-1">Compare sample kraters by fill level, basket mix, pool depth, and price gap.</p>
          </div>
          <button type="button" data-nav="launch" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors self-start sm:self-auto">
            Launch a token
          </button>
        </div>

        <!-- Preview UI states (Normal / Loading / Error) -->
        ${SHOW_DEV_TOOLS ? `
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-ash">
          <span>Preview Explore states:</span>
          <div class="inline-flex rounded-lg bg-basalt border border-ash/25 p-1">
            ${[
              { id: 'normal', label: 'Sample data' },
              { id: 'loading', label: 'Loading skeleton' },
              { id: 'error', label: 'RPC error' }
            ].map(st => `
              <button type="button" data-explore-ui="${st.id}" class="px-2.5 h-7 rounded-md font-medium ${state.exploreUiState === st.id ? 'bg-terracotta text-obsidian font-semibold' : 'text-ash hover:text-parchment'}">${st.label}</button>
            `).join('')}
          </div>
        </div>
        ` : ''}

        ${state.exploreUiState === 'loading' ? `
          <div class="space-y-3" aria-busy="true" aria-label="Loading kraters">
            ${[1, 2, 3, 4].map(() => `
              <div class="card-surface p-4 flex items-center justify-between gap-4">
                <div class="flex items-center gap-3 flex-1">
                  <div class="w-9 h-9 rounded-lg skeleton-bar shrink-0"></div>
                  <div class="space-y-2 flex-1 max-w-xs">
                    <div class="h-3.5 w-36 rounded skeleton-bar"></div>
                    <div class="h-2.5 w-24 rounded skeleton-bar"></div>
                  </div>
                </div>
                <div class="h-3 w-28 rounded skeleton-bar hidden sm:block"></div>
                <div class="h-3 w-20 rounded skeleton-bar"></div>
              </div>
            `).join('')}
          </div>
        ` : state.exploreUiState === 'error' ? `
          <div class="card-surface p-8 text-center space-y-4 border-redMuted/45">
            <div class="flex justify-center">${renderVesselSVG({ fillPct: 0, state: 'waiting', size: 80 })}</div>
            <div class="space-y-1">
              <h2 class="font-display text-2xl font-normal text-parchment">Could not load Elysium data</h2>
              <p class="text-sm text-ash">The RPC node did not answer in time. This page could not read the chain. Try again.</p>
            </div>
            <button type="button" data-explore-ui="normal" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">Retry connection</button>
          </div>
        ` : ''}

        <!-- Featured baskets strip -->
        <section aria-labelledby="explore-featured-heading" class="card-surface p-4 sm:p-5 space-y-3">
          <div class="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
            <h2 id="explore-featured-heading" class="font-display text-sm font-normal text-parchment">Featured baskets</h2>
            <p class="text-xs text-ash">Real Montra baskets with made-up numbers. They will be picked by a public rule, never paid for. Not advice.</p>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            ${FEATURED_BASKETS.map(b => `
              <button type="button" data-open-basket="${b.id}" class="text-left p-3 rounded-lg bg-obsidian border border-ash/20 hover:border-mint transition-colors space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-display font-normal text-sm text-parchment">${b.symbol}</span>
                  <span class="text-[11px] text-ash">No krater</span>
                </div>
                ${renderWeightBar(b.weights, false)}
                <div class="flex items-baseline justify-between gap-2 text-xs tnum">
                  <span class="text-parchment font-semibold">${b.poolPrice.toFixed(2)} HYPE</span>
                  ${renderGapText(b.gapPct)}
                </div>
              </button>
            `).join('')}
          </div>
        </section>

        ${renderLaunchesTableSection({
          heading: 'All launches through Krater',
          showViewToggle: true,
          compactHeader: true
        })}
      </div>
    `;
  }

  // ============================================================
  // VIEW 4 (ROUND 2): KRATER PAGE
  // ============================================================
  function getKraterDetails(k) {
    const hasStocks = k.weights.some(w => ['EQTSLA', 'EQSPCX', 'wNVDAx', 'wSPYx', 'wQQQx'].includes(w.sym));
    const originalSeed = k.fillTarget * 2; // a pot’s size is half the seed
    const lockedPct = k.id === 'olive' ? 62 : k.warnings.some(w => w.includes('12%')) ? 54 : 68;
    const creatorPct = k.warnings.some(w => w.includes('12%')) ? 12 : 4;
    const othersPct = 100 - lockedPct - creatorPct;
    const kraterFeeRate = (k.feePct / 100) * 0.8 * 0.4; // after Montra 20%, 40% to krater
    const remainingHype = Math.max(0, k.fillTarget - k.fillCurrent);
    const volumeNeeded = kraterFeeRate > 0 ? remainingHype / kraterFeeRate : 0;

    return {
      hasStocks,
      description: k.id === 'olive'
        ? 'Olive Cat is a community token paired with the Olive Grove basket. Every trade splits fees between OLIVE holders and the krater vessel.'
        : `${k.name} (${k.symbol}) is paired with the ${k.basketName} basket on Montra. Fees after Montra's part go 60% to token holders and 40% to the krater.`,
      creatorAddr: k.id === 'olive' ? '0x4b12...8e9A' : '0x91c4...3f2D',
      originalSeed,
      lockedPct,
      creatorPct,
      othersPct,
      remainingHype,
      volumeNeeded,
      contracts: [
        { label: `${k.symbol} Token`, addr: `0x71e4A9c8F201...${k.symbol}01` },
        { label: `${k.basketName} Basket`, addr: `0x38b2C1d9A440...${k.basketSymbol}02` },
        { label: 'Krater pot (no owner)', addr: '0x90aF0042E711...KRTR03' },
        { label: 'Locked Liquidity Pool', addr: '0x54d8B721C309...POOL04' }
      ],
      history: [
        { date: 'Dec 4, 2026', total: `${k.fillTarget.toFixed(2)} HYPE`, feed: `${(k.fillTarget / 2).toFixed(2)} HYPE`, deepen: `${(k.fillTarget / 2).toFixed(2)} HYPE`, duration: '24h 12m', tx: '0x8a3f...11c4' },
        { date: 'Dec 1, 2026', total: `${k.fillTarget.toFixed(2)} HYPE`, feed: `${(k.fillTarget / 2).toFixed(2)} HYPE`, deepen: `${(k.fillTarget / 2).toFixed(2)} HYPE`, duration: '25h 04m', tx: '0x4d21...90b2' },
        { date: 'Nov 29, 2026', total: `${k.fillTarget.toFixed(2)} HYPE`, feed: `${(k.fillTarget / 2).toFixed(2)} HYPE`, deepen: `${(k.fillTarget / 2).toFixed(2)} HYPE`, duration: '24h 08m', tx: '0x2c9e...5e71' }
        ].slice(0, k.lastEruption === 'Never' ? 0 : k.ageHours < 120 ? 1 : 3),
      feesIn: [
        { time: '12m ago', trade: '42.0 HYPE', toKrater: '+0.27 HYPE', running: `${k.fillCurrent.toFixed(2)} / ${k.fillTarget.toFixed(2)}` },
        { time: '38m ago', trade: '18.5 HYPE', toKrater: '+0.12 HYPE', running: `${Math.max(0, k.fillCurrent - 0.27).toFixed(2)} / ${k.fillTarget.toFixed(2)}` },
        { time: '1h ago', trade: '65.0 HYPE', toKrater: '+0.42 HYPE', running: `${Math.max(0, k.fillCurrent - 0.39).toFixed(2)} / ${k.fillTarget.toFixed(2)}` },
        { time: '3h ago', trade: '29.0 HYPE', toKrater: '+0.19 HYPE', running: `${Math.max(0, k.fillCurrent - 0.81).toFixed(2)} / ${k.fillTarget.toFixed(2)}` }
      ],
      holders: [
        { addr: '0x54d8...OL04', role: 'Locked pool', shares: '21.05', pct: `${lockedPct}%` },
        { addr: k.id === 'olive' ? '0x4b12...8e9A' : '0x91c4...3f2D', role: 'Creator', shares: '1.36', pct: `${creatorPct}%` },
        { addr: '0x88a1...4d2F', role: 'Holder', shares: '4.82', pct: '14%' },
        { addr: '0x19f0...7c11', role: 'Holder', shares: '3.15', pct: '9%' },
        { addr: 'Other 38 wallets', role: 'Holders', shares: '3.56', pct: `${Math.max(0, othersPct - 23)}%` }
      ]
    };
  }

  function generateKraterChartData(k, range) {
    // Deterministic realistic series seeded by token id so each token has its own distinct chart
    let seed = 0;
    for (let i = 0; i < k.id.length; i++) seed += k.id.charCodeAt(i) * (i + 7);
    const pts = range === '24H' ? 12 : range === '7D' ? 14 : 15;
    const labels24 = ['00:00','02:00','04:00','06:00','08:00','10:00','12:00','14:00','16:00','18:00','20:00','Now'];
    const labels7d = ['Nov 30','Nov 30 PM','Dec 1','Dec 1 PM','Dec 2','Dec 2 PM','Dec 3','Dec 3 PM','Dec 4','Dec 4 PM','Dec 5','Dec 5 PM','Dec 6','Now'];
    const labels30d = ['Nov 8','Nov 10','Nov 12','Nov 14','Nov 16','Nov 18','Nov 20','Nov 22','Nov 24','Nov 26','Nov 28','Nov 30','Dec 2','Dec 4','Now'];
    const labels = range === '24H' ? labels24 : range === '7D' ? labels7d : labels30d;

    const baseVal = k.valuePerShare;
    const basePool = k.poolPrice;
    const baseTok = Math.max(0.012, Number((baseVal * 0.032).toFixed(4)));
    const rows = [];

    for (let i = 0; i < pts; i++) {
      const t = i / (pts - 1);
      const wave1 = Math.sin((i + seed) * 0.85) * 0.055;
      const wave2 = Math.cos((i * 1.3 + seed) * 0.6) * 0.03;
      const drift = (1 - t) * (seed % 2 === 0 ? -0.09 : 0.06);
      const val = i === pts - 1 ? baseVal : Number((baseVal * (1 + drift + wave1 * 0.65)).toFixed(3));
      const pool = i === pts - 1 ? basePool : Number((val * (1 + (k.gapPct / 100) * 0.65 + wave2)).toFixed(3));
      const tok = i === pts - 1 ? baseTok : Number((baseTok * (1 + drift * 1.4 + wave1 * 1.3 + wave2)).toFixed(4));
      const gap = val > 0 ? Number((((pool - val) / val) * 100).toFixed(1)) : 0;
      rows.push({ label: labels[i], val, pool, tok, gap });
    }
    return rows;
  }

  function renderKraterChartSection(k) {
    const range = state.kraterChartRange;
    const mode = state.kraterChartMode;
    const rows = generateKraterChartData(k, range);
    const first = rows[0];
    const last = rows[rows.length - 1];

    const activeVals = mode === 'basket' ? rows.flatMap(r => [r.pool, r.val]) : rows.map(r => r.tok);
    const minV = Math.min(...activeVals);
    const maxV = Math.max(...activeVals);
    const pad = Math.max((maxV - minV) * 0.16, 0.002);
    const yMin = Math.max(0, minV - pad);
    const yMax = maxV + pad;

    const changeStart = mode === 'basket' ? first.pool : first.tok;
    const changeEnd = mode === 'basket' ? last.pool : last.tok;
    const changePct = changeStart > 0 ? ((changeEnd - changeStart) / changeStart) * 100 : 0;
    const isUp = changePct >= 0;
    const highV = Math.max(...(mode === 'basket' ? rows.map(r => r.pool) : rows.map(r => r.tok)));
    const lowV = Math.min(...(mode === 'basket' ? rows.map(r => r.pool) : rows.map(r => r.tok)));

    // SVG geometry
    const W = 760;
    const H = 260;
    const padL = 56;
    const padR = 18;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xOf = (i) => padL + (i / (rows.length - 1)) * plotW;
    const yOf = (v) => padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;

    const primaryPoints = rows.map((r, i) => `${xOf(i).toFixed(1)},${yOf(mode === 'basket' ? r.pool : r.tok).toFixed(1)}`).join(' ');
    const areaPath = `M ${xOf(0).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${rows.map((r, i) => `${xOf(i).toFixed(1)} ${yOf(mode === 'basket' ? r.pool : r.tok).toFixed(1)}`).join(' L ')} L ${xOf(rows.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
    const secondaryPoints = mode === 'basket'
      ? rows.map((r, i) => `${xOf(i).toFixed(1)},${yOf(r.val).toFixed(1)}`).join(' ')
      : '';

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map(f => {
      const v = yMin + f * (yMax - yMin);
      const y = yOf(v).toFixed(1);
      return { v, y };
    });

    const gradId = nextUid('chart-grad');
    const primaryStroke = mode === 'basket' ? '#6EF2C4' : '#E0683C';

    return `
      <section class="card-surface p-5 sm:p-6 space-y-5" aria-labelledby="krater-chart-heading">
        <!-- Top header & controls -->
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div class="space-y-1">
            <div class="flex flex-wrap items-baseline gap-3">
              <h2 id="krater-chart-heading" class="font-display text-lg sm:text-xl font-normal text-parchment">
                ${mode === 'basket' ? `${k.basketName} (${k.basketSymbol}) price chart` : `${k.name} (${k.symbol}) token chart`}
              </h2>
              <span class="kpi-figure text-2xl sm:text-3xl text-parchment">
                ${mode === 'basket' ? `${last.pool.toFixed(2)} HYPE` : `${last.tok.toFixed(4)} HYPE`}
              </span>
              <span class="tnum text-xs font-semibold px-2 py-0.5 rounded-md border ${isUp ? 'bg-mint/10 border-mint/40 text-mint' : 'bg-redMuted/10 border-redMuted/40 text-redMuted'}">
                ${isUp ? '▲ +' : '▼ '}${changePct.toFixed(1)}% (${range})
              </span>
            </div>
            <p class="text-xs text-ash">
              ${mode === 'basket'
                ? 'Hover or tap any point to compare pool price against real basket value.'
                : `Spot price of 1 ${k.symbol} in HYPE over the selected window.`}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <!-- Mode toggle -->
            <div class="inline-flex rounded-lg bg-obsidian/80 border border-ash/25 p-1" role="group" aria-label="Chart series">
              <button type="button" data-chart-mode="basket" class="px-3 h-8 rounded-lg text-xs font-medium transition-colors ${mode === 'basket' ? 'bg-terracotta text-obsidian font-semibold' : 'text-ash hover:text-parchment'}">Basket vs value</button>
              <button type="button" data-chart-mode="token" class="px-3 h-8 rounded-lg text-xs font-medium transition-colors ${mode === 'token' ? 'bg-terracotta text-obsidian font-semibold' : 'text-ash hover:text-parchment'}">${k.symbol} token</button>
            </div>

            <!-- Range tabs -->
            <div class="inline-flex rounded-lg bg-obsidian/80 border border-ash/25 p-1" role="group" aria-label="Chart timeframe">
              ${['24H', '7D', '30D'].map(r => `
                <button type="button" data-chart-range="${r}" class="px-2.5 h-8 rounded-lg text-xs font-semibold tnum transition-colors ${range === r ? 'bg-basalt text-mint border border-mint/40' : 'text-ash hover:text-parchment'}">${r}</button>
              `).join('')}
            </div>

            <!-- Table option -->
            <button type="button" id="toggle-krater-chart-table" class="px-3 h-10 rounded-lg bg-obsidian/80 border border-ash/25 hover:border-mint text-xs font-medium text-parchment">
              ${state.kraterChartAsTable ? 'View chart' : 'View table'}
            </button>
          </div>
        </div>

        <!-- Quick range summary strip -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div class="bg-obsidian/70 rounded-lg p-3 border border-ash/15">
            <span class="text-ash block">${range} High</span>
            <strong class="tnum text-sm text-parchment mt-0.5 block">${mode === 'basket' ? highV.toFixed(2) : highV.toFixed(4)} HYPE</strong>
          </div>
          <div class="bg-obsidian/70 rounded-lg p-3 border border-ash/15">
            <span class="text-ash block">${range} Low</span>
            <strong class="tnum text-sm text-parchment mt-0.5 block">${mode === 'basket' ? lowV.toFixed(2) : lowV.toFixed(4)} HYPE</strong>
          </div>
          <div class="bg-obsidian/70 rounded-lg p-3 border border-ash/15">
            <span class="text-ash block">24h Volume</span>
            <strong class="tnum text-sm text-parchment mt-0.5 block">${k.vol24hHype.toFixed(1)} HYPE</strong>
          </div>
          <div class="bg-obsidian/70 rounded-lg p-3 border border-ash/15">
            <span class="text-ash block">Locked Pool Depth</span>
            <strong class="tnum text-sm text-parchment mt-0.5 block">${k.poolDepthHype.toFixed(1)} HYPE</strong>
          </div>
        </div>

        ${state.kraterChartAsTable ? `
          <div class="overflow-x-auto bg-obsidian/60 rounded-lg border border-ash/20">
            <table class="w-full text-left border-collapse text-xs sm:text-sm tnum">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-2.5 px-4 font-medium">Time</th>
                  <th class="py-2.5 px-3 font-medium text-right">Pool price (HYPE)</th>
                  <th class="py-2.5 px-3 font-medium text-right">Real value (HYPE)</th>
                  <th class="py-2.5 px-3 font-medium text-right">Gap</th>
                  <th class="py-2.5 px-4 font-medium text-right">${k.symbol} price (HYPE)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15">
                ${rows.map(r => `
                  <tr>
                    <td class="py-2 px-4 text-ash">${r.label}</td>
                    <td class="py-2 px-3 text-right text-mint font-medium">${r.pool.toFixed(3)}</td>
                    <td class="py-2 px-3 text-right text-parchment">${r.val.toFixed(3)}</td>
                    <td class="py-2 px-3 text-right">${renderGapText(r.gap)}</td>
                    <td class="py-2 px-4 text-right text-terracotta">${r.tok.toFixed(4)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `
          <!-- Interactive SVG Chart -->
          <div class="relative bg-obsidian/70 rounded-xl border border-parchment/10 p-3 sm:p-4">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
              <div class="flex flex-wrap items-center gap-4">
                ${mode === 'basket' ? `
                  <span class="inline-flex items-center gap-1.5 text-mint"><span class="w-3 h-0.5 bg-mint inline-block"></span>Pool price</span>
                  <span class="inline-flex items-center gap-1.5 text-parchment/80"><span class="w-3 h-0.5 border-t border-dashed border-parchment inline-block"></span>Real basket value</span>
                ` : `
                  <span class="inline-flex items-center gap-1.5 text-terracotta"><span class="w-3 h-0.5 bg-terracotta inline-block"></span>${k.symbol} spot price</span>
                `}
              </div>
              <div id="krater-chart-readout" class="tnum text-xs text-parchment bg-basalt/90 px-2.5 py-1 rounded-md border border-ash/25">
                ${mode === 'basket'
                  ? `${last.label}: Pool ${last.pool.toFixed(3)} · Value ${last.val.toFixed(3)} HYPE (${last.gap >= 0 ? '+' : ''}${last.gap}%)`
                  : `${last.label}: ${last.tok.toFixed(4)} HYPE`
                }
              </div>
            </div>

            <div class="w-full overflow-hidden">
              <svg id="krater-price-svg" viewBox="0 0 ${W} ${H}" class="w-full h-auto max-h-[280px] select-none" role="img" aria-label="${k.name} price chart over ${range}">
                <defs>
                  <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="${primaryStroke}" stop-opacity="0.28"/>
                    <stop offset="100%" stop-color="${primaryStroke}" stop-opacity="0.0"/>
                  </linearGradient>
                </defs>

                <!-- Horizontal gridlines + Y labels -->
                ${yTicks.map(t => `
                  <line x1="${padL}" y1="${t.y}" x2="${W - padR}" y2="${t.y}" stroke="#8C9690" stroke-opacity="0.16" stroke-width="1"/>
                  <text x="${padL - 8}" y="${Number(t.y) + 4}" text-anchor="end" fill="#8C9690"  font-size="11">${mode === 'basket' ? t.v.toFixed(2) : t.v.toFixed(3)}</text>
                `).join('')}

                <!-- X axis labels -->
                ${rows.map((r, i) => (i === 0 || i === Math.floor(rows.length / 2) || i === rows.length - 1 || i % 3 === 0) ? `
                  <text x="${xOf(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#8C9690"  font-size="11">${r.label}</text>
                ` : '').join('')}

                <!-- Area fill -->
                <path d="${areaPath}" fill="url(#${gradId})"/>

                <!-- Secondary dashed line (Real basket value) -->
                ${mode === 'basket' ? `
                  <polyline points="${secondaryPoints}" fill="none" stroke="#F3ECE0" stroke-opacity="0.72" stroke-width="1.8" stroke-dasharray="5 4"/>
                ` : ''}

                <!-- Primary line -->
                <polyline points="${primaryPoints}" fill="none" stroke="${primaryStroke}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>

                <!-- Interactive hover points -->
                ${rows.map((r, i) => {
                  const cx = xOf(i).toFixed(1);
                  const cy = yOf(mode === 'basket' ? r.pool : r.tok).toFixed(1);
                  const readout = mode === 'basket'
                    ? `${r.label}: Pool ${r.pool.toFixed(3)} · Value ${r.val.toFixed(3)} HYPE (${r.gap >= 0 ? '+' : ''}${r.gap}%)`
                    : `${r.label}: ${r.tok.toFixed(4)} HYPE`;
                  return `
                    <g class="chart-hit-group cursor-pointer" data-chart-readout="${readout.replace(/"/g, '&quot;')}">
                      <line x1="${cx}" y1="${padT}" x2="${cx}" y2="${padT + plotH}" stroke="#6EF2C4" stroke-opacity="0" stroke-width="1" class="chart-hover-line"/>
                      <circle cx="${cx}" cy="${cy}" r="4.5" fill="${primaryStroke}" stroke="#0C0F0E" stroke-width="2" opacity="${i === rows.length - 1 ? '1' : '0.35'}" class="chart-hover-dot"/>
                      <rect x="${(Number(cx) - 18).toFixed(1)}" y="${padT}" width="36" height="${plotH}" fill="transparent"/>
                    </g>
                  `;
                }).join('')}
              </svg>
            </div>
          </div>
        `}
      </section>
    `;
  }

  function getKraterTradeFeed(k) {
    const feeRateToKrater = (k.feePct / 100) * 0.8 * 0.4;
    const basePrice = Math.max(0.012, Number((k.valuePerShare * 0.032).toFixed(4)));
    const defaults = [
      { side: 'buy', size: 18.4, price: (basePrice * 1.012).toFixed(4), wallet: '0x88a1...4d2F', time: '1m ago', target: k.symbol },
      { side: 'sell', size: 9.2, price: (basePrice * 1.004).toFixed(4), wallet: '0x3f9c...7b10', time: '4m ago', target: k.symbol },
      { side: 'buy', size: 32.0, price: (basePrice * 1.009).toFixed(4), wallet: '0x19f0...7c11', time: '9m ago', target: k.symbol },
      { side: 'buy', size: 12.5, price: (basePrice * 0.996).toFixed(4), wallet: '0x62d4...1a8E', time: '16m ago', target: k.basketSymbol },
      { side: 'sell', size: 24.8, price: (basePrice * 0.991).toFixed(4), wallet: '0xa4b0...9c32', time: '22m ago', target: k.symbol },
      { side: 'buy', size: 41.0, price: (basePrice * 1.002).toFixed(4), wallet: '0x5c17...e804', time: '31m ago', target: k.symbol },
      { side: 'sell', size: 6.4, price: (basePrice * 0.988).toFixed(4), wallet: '0x2d08...6f5A', time: '44m ago', target: k.basketSymbol },
      { side: 'buy', size: 15.0, price: (basePrice * 0.994).toFixed(4), wallet: '0x7e41...0b29', time: '58m ago', target: k.symbol }
    ].map(t => ({
      ...t,
      toKrater: t.target === k.symbol ? Number((t.size * feeRateToKrater).toFixed(3)) : 0
    }));
    const extra = state.simulatedTrades[k.id] || [];
    return [...extra, ...defaults];
  }

  function renderTradeFeedPanel(k) {
    const allTrades = getKraterTradeFeed(k);
    const trades = allTrades.filter(t => state.kraterTradeFilter === 'all' || t.side === state.kraterTradeFilter);
    return `
      <aside class="card-surface p-5 flex flex-col justify-between gap-4 h-full" aria-labelledby="krater-feed-heading">
        <div class="space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h2 id="krater-feed-heading" class="font-display text-base font-normal text-parchment">Sample trade feed</h2>
              <p class="text-[11px] text-ash">Montra trades · fee inflow to krater</p>
            </div>
            <span class="inline-flex items-center gap-1.5 text-[11px] text-mint">
              <span class="w-1.5 h-1.5 rounded-full bg-mint" aria-hidden="true"></span>
              Sample
            </span>
          </div>

          <!-- Filter pills -->
          <div class="inline-flex rounded-lg bg-obsidian/80 border border-ash/25 p-1 w-full" role="group" aria-label="Filter trade feed">
            ${[
              { id: 'all', label: 'All' },
              { id: 'buy', label: 'Buys' },
              { id: 'sell', label: 'Sells' }
            ].map(f => `
              <button type="button" data-trade-filter="${f.id}" class="flex-1 h-8 rounded-lg text-xs font-medium transition-colors ${state.kraterTradeFilter === f.id ? 'bg-basalt text-parchment border border-ash/30 font-semibold' : 'text-ash hover:text-parchment'}">${f.label}</button>
            `).join('')}
          </div>

          <!-- Feed list -->
          <div class="overflow-y-auto max-h-[300px] divide-y divide-ash/15 pr-1">
            ${trades.map(t => {
              const isBuy = t.side === 'buy';
              return `
                <div class="py-2.5 flex items-center justify-between gap-2 text-xs tnum">
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <span class="font-semibold ${isBuy ? 'text-mint' : 'text-redMuted'}">${isBuy ? '▲ Buy' : '▼ Sell'}</span>
                      <span class="text-parchment font-medium">${t.size.toFixed(1)} HYPE</span>
                      <span class="text-[10px] px-1.5 py-0.5 rounded bg-obsidian border border-ash/20 text-ash">${t.target}</span>
                    </div>
                    <div class="text-[11px] text-ash mt-0.5 flex items-center gap-2">
                      <span>${t.wallet}</span>
                      <span aria-hidden="true">·</span>
                      <span>${t.time}</span>
                    </div>
                  </div>
                  <div class="text-right shrink-0">
                    <div class="text-parchment">${t.price}</div>
                    <div class="text-[11px] ${t.toKrater > 0 ? 'text-terracotta font-medium' : 'text-ash'}">
                      ${t.toKrater > 0 ? `+${t.toKrater.toFixed(3)} to krater` : 'Basket trade'}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Interactive simulate trade button so user can see the krater fill tick up live -->
        <div class="pt-3 border-t border-ash/15 space-y-2">
          <button type="button" id="simulate-trade-btn" class="w-full h-11 rounded-lg bg-obsidian border border-ash/35 hover:border-mint text-parchment hover:text-mint text-xs font-semibold transition-colors">
            Simulate 25 HYPE buy (fills krater)
          </button>
          <p class="text-[11px] text-ash text-center">Sample feed preview · adds the krater’s fee share to the vessel below</p>
        </div>
      </aside>
    `;
  }

  function renderKraterPageView() {
    const k = KRATERS.find(item => item.id === state.activeKraterId) || KRATERS[0];
    const d = getKraterDetails(k);

    // Allow previewing the second state (Erupting) or Waiting right on the Krater page
    const effectiveState = state.kraterPreviewState === 'live' ? k.state : state.kraterPreviewState;
    const effectiveFillPct = effectiveState === 'erupting' || effectiveState === 'full' || effectiveState === 'waiting'
      ? 100
      : Math.round((k.fillCurrent / k.fillTarget) * 100);
    const effectiveEruptHour = effectiveState === 'erupting' ? (k.eruptHour || 14) : 0;

    const paidSoFar = (effectiveEruptHour / 24) * k.fillTarget;
    const leftToPay = Math.max(0, k.fillTarget - paidSoFar);
    const feedPaid = paidSoFar / 2;
    const deepenPaid = paidSoFar / 2;
    const eruptPct = Math.round((effectiveEruptHour / 24) * 100);

    const shareBreakdownRows = k.weights.map(w => {
      const hypeVal = (k.valuePerShare * w.pct) / 100;
      const unitPrice = w.sym === 'HYPE' ? 1 : w.sym === k.symbol ? 0.042 : w.sym === 'EQTSLA' ? 5.8 : w.sym === 'wQQQx' ? 8.4 : 4.2;
      const units = hypeVal / unitPrice;
      return { ...w, hypeVal, units };
    });

    return `
      <div class="space-y-8">
        <!-- Breadcrumb + State Preview Switcher -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-3 text-xs text-ash">
            <button type="button" id="krater-back-btn" class="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-basalt border border-ash/25 hover:border-mint text-parchment hover:text-mint font-medium transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span>Back to ${state.kraterPrevRoute === 'home' ? 'Home' : 'Explore'}</span>
            </button>
            <span class="hidden sm:inline text-parchment font-medium">${k.name} (${k.symbol})</span>
          </div>
          ${SHOW_DEV_TOOLS ? `
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-xs text-ash">Preview vessel state:</span>
            <div class="inline-flex rounded-lg bg-basalt border border-ash/25 p-1" role="group" aria-label="Preview krater state">
              ${[
                { id: 'live', label: `Default (${k.state === 'full' ? 'Full' : k.state})` },
                { id: 'erupting', label: 'Erupting' },
                { id: 'waiting', label: 'Waiting' }
              ].map(opt => `
                <button type="button" data-krater-preview="${opt.id}" class="px-3 h-8 rounded-lg text-xs font-medium capitalize transition-colors ${state.kraterPreviewState === opt.id ? 'bg-terracotta text-obsidian font-semibold' : 'text-ash hover:text-parchment'}">
                  ${opt.label}
                </button>
              `).join('')}
            </div>
          </div>
          ` : ''}
        </div>

        <!-- Top Header -->
        <section class="card-surface p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div class="flex items-start gap-4 min-w-0 max-w-2xl">
            <div class="w-14 h-14 rounded-xl bg-obsidian border border-ash/30 flex items-center justify-center shrink-0">
              <span class="font-display font-normal text-lg text-terracotta">${k.symbol.slice(0, 2)}</span>
            </div>
            <div class="min-w-0 space-y-2">
              <div class="flex flex-wrap items-center gap-2">
                <h1 class="font-display text-2xl sm:text-3xl font-normal text-parchment break-words">${k.name}</h1>
                <span class="px-2.5 py-0.5 rounded-md bg-obsidian border border-ash/25 text-xs font-semibold text-ash">${k.symbol}</span>
                <span class="px-2.5 py-0.5 rounded-md bg-obsidian border border-ash/25 text-xs text-parchment">Basket: ${k.basketName} (${k.basketSymbol})</span>
              </div>
              <p class="text-sm text-parchment/85 leading-relaxed">${d.description}</p>
              <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ash pt-1">
                <span>Age: <strong class="text-parchment font-medium tnum">${k.ageLabel}</strong></span>
                <span class="inline-flex items-center gap-1.5">
                  Creator: <span class="tnum text-parchment">${d.creatorAddr}</span>
                  <button type="button" data-copy="${d.creatorAddr}" data-copy-label="Creator address copied." class="text-mint hover:underline">Copy</button>
                </span>
                <button type="button" data-external="Token website" class="text-mint hover:underline">Website</button>
                <button type="button" data-external="Token X profile" class="text-mint hover:underline">X</button>
                <button type="button" data-external="Elysium explorer" class="text-mint hover:underline">Explorer</button>
              </div>
            </div>
          </div>

          <!-- Main Actions -->
          <div class="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0 lg:w-64">
            <button type="button" data-external="Montra token market" class="w-full h-11 px-4 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm transition-colors">
              Trade token on Montra
            </button>
            <button type="button" data-external="Montra basket market" class="w-full h-11 px-4 rounded-lg bg-obsidian border border-ash/35 hover:border-mint text-parchment hover:text-mint font-medium text-sm transition-colors">
              Trade basket shares
            </button>
          </div>
        </section>

        <!-- Full-Screen Chart + Live Trade Feed Terminal Row -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div class="lg:col-span-8">
            ${renderKraterChartSection(k)}
          </div>
          <div class="lg:col-span-4">
            ${renderTradeFeedPanel(k)}
          </div>
        </div>

        <!-- Core Vessel + Eruption / Fill Panel -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <!-- Large Vessel Card -->
          <div class="lg:col-span-5 card-surface p-6 flex flex-col items-center justify-between gap-4">
            <div class="w-full flex items-center justify-between">
              <h2 class="font-display text-lg font-normal">The Krater</h2>
              ${renderStateBadge(effectiveState, effectiveEruptHour, k.waitReason || 'Waiting for 4 of 6 price readings')}
            </div>
            <div class="w-full max-w-[320px] sm:max-w-[380px] [&>svg]:w-full [&>svg]:h-auto">
              ${renderVesselSVG({ fillPct: effectiveFillPct, state: effectiveState, size: 420, eruptHour: effectiveEruptHour })}
            </div>
            <div class="w-full bg-obsidian rounded-lg p-4 border border-ash/20 space-y-1">
              <div class="tnum text-xl font-display font-normal text-parchment">
                ${effectiveState === 'erupting'
                  ? `${paidSoFar.toFixed(2)} of ${k.fillTarget.toFixed(0)} HYPE paid`
                  : `${((effectiveFillPct / 100) * k.fillTarget).toFixed(1)} of ${k.fillTarget.toFixed(0)} HYPE`
                }
              </div>
              <div class="text-xs text-ash leading-relaxed">
                ${effectiveState === 'filling'
                  ? `Needs about <strong class="tnum text-parchment">${d.volumeNeeded.toFixed(0)} HYPE</strong> more in ${k.symbol} trading volume to reach ${k.fillTarget.toFixed(0)} HYPE. Fill time depends only on trading.`
                  : effectiveState === 'full'
                    ? 'Full to the rim. The next qualifying transaction starts the 24-hour payout.'
                    : effectiveState === 'erupting'
                      ? `Hour ${effectiveEruptHour} of 24. Paying out slowly so trades do not move the pool sharply.`
                      : 'Payouts are paused until price readings catch up. The HYPE stays in the krater while it waits.'
                }
              </div>
            </div>
          </div>

          <!-- Right Column: Eruption Status Panel + Locked Liquidity + Fee Split -->
          <div class="lg:col-span-7 flex flex-col gap-5">
            <!-- Eruption / Waiting Status Panel -->
            <div class="card-surface p-6 space-y-4">
              <div class="flex items-center justify-between gap-3">
                <h2 class="font-display text-lg font-normal">
                  ${effectiveState === 'erupting' ? 'Eruption in progress' : effectiveState === 'waiting' ? 'Why payouts are waiting' : 'Next eruption plan'}
                </h2>
                <span class="tnum text-xs text-ash">${effectiveState === 'erupting' ? `${eruptPct}% complete` : 'Pays over 24h+'}</span>
              </div>

              ${effectiveState === 'waiting' ? `
                <div class="bg-amberMuted/10 border border-amberMuted/45 rounded-lg p-4 space-y-2">
                  <div class="text-sm font-semibold text-amberMuted">Waiting for 4 of 6 price readings</div>
                  <p class="text-sm text-parchment/90 leading-relaxed">
                    Only 3 of the last 6 ten-minute periods have a price reading. The contract waits until at least 4 do. This lowers the chance of buying at a bad price. It does not remove it.
                  </p>
                  <button type="button" data-nav="status" class="text-xs font-medium text-mint hover:underline pt-1">Check Network status</button>
                </div>
              ` : `
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                    <div class="text-xs text-ash">Paid so far</div>
                    <div class="tnum font-display text-lg font-normal text-mint mt-1">${effectiveState === 'erupting' ? paidSoFar.toFixed(2) : '0.00'} HYPE</div>
                  </div>
                  <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                    <div class="text-xs text-ash">Left to pay</div>
                    <div class="tnum font-display text-lg font-normal text-parchment mt-1">${effectiveState === 'erupting' ? leftToPay.toFixed(2) : k.fillTarget.toFixed(2)} HYPE</div>
                  </div>
                  <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                    <div class="text-xs text-ash">Next payout room</div>
                    <div class="tnum font-display text-lg font-normal text-parchment mt-1">${effectiveState === 'erupting' ? `${(k.fillTarget / 24).toFixed(2)} HYPE` : 'Waiting for rim'}</div>
                    <div class="text-[11px] text-ash mt-0.5">${effectiveState === 'erupting' ? 'Opens in 18 min' : `Triggers at ${k.fillTarget.toFixed(1)} HYPE`}</div>
                  </div>
                </div>

                <!-- Feed & Deepen Progress Bars -->
                <div class="space-y-3 pt-1">
                  <div>
                    <div class="flex justify-between text-xs mb-1">
                      <span class="text-mint font-medium">Feed (50%) — buys more tokens into ${k.basketName}</span>
                      <span class="tnum text-parchment">${effectiveState === 'erupting' ? `${feedPaid.toFixed(2)} / ${(k.fillTarget / 2).toFixed(2)} HYPE` : `0.00 / ${(k.fillTarget / 2).toFixed(2)} HYPE`}</span>
                    </div>
                    <div class="h-2.5 rounded-sm bg-obsidian border border-ash/20 overflow-hidden">
                      <div class="h-full bg-mint" style="width:${effectiveState === 'erupting' ? eruptPct : 0}%;"></div>
                    </div>
                  </div>
                  <div>
                    <div class="flex justify-between text-xs mb-1">
                      <span class="text-terracotta font-medium">Deepen (50%) — adds locked liquidity to pool</span>
                      <span class="tnum text-parchment">${effectiveState === 'erupting' ? `${deepenPaid.toFixed(2)} / ${(k.fillTarget / 2).toFixed(2)} HYPE` : `0.00 / ${(k.fillTarget / 2).toFixed(2)} HYPE`}</span>
                    </div>
                    <div class="h-2.5 rounded-sm bg-obsidian border border-ash/20 overflow-hidden">
                      <div class="h-full bg-terracotta" style="width:${effectiveState === 'erupting' ? eruptPct : 0}%;"></div>
                    </div>
                  </div>
                </div>
              `}
            </div>

            <!-- Locked Liquidity + Fee Split side-by-side -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-5 flex-1">
              <!-- Locked liquidity card: current value NOW as main number, original seed small secondary -->
              <div class="card-surface p-5 flex flex-col justify-between gap-3">
                <div>
                  <div class="text-xs text-ash uppercase tracking-wider">Locked liquidity</div>
                  <div class="kpi-figure text-3xl sm:text-4xl text-parchment mt-1">${k.poolDepthHype.toFixed(2)} HYPE</div>
                  <div class="text-xs text-ash mt-1">Current pool value held by the contract</div>
                </div>
                <div class="pt-3 border-t border-ash/15 text-xs text-ash space-y-1">
                  <div class="tnum">Original launch seed: ${d.originalSeed.toFixed(2)} HYPE (${(d.originalSeed / 2).toFixed(2)} to pool)</div>
                  <div>Contract cannot withdraw this liquidity.</div>
                </div>
              </div>

              <!-- Fee split bar -->
              <div class="card-surface p-5 flex flex-col justify-between gap-3">
                <div>
                  <div class="flex items-baseline justify-between gap-2">
                    <div class="text-xs text-ash uppercase tracking-wider">Fee split</div>
                    <span class="tnum text-xs text-parchment font-medium">${k.feePct}% trade fee</span>
                  </div>
                  <p class="text-xs text-ash mt-1">After Montra takes 20% of the fee, the rest splits:</p>
                </div>
                <div class="space-y-2">
                  <div class="w-full h-3 rounded-sm bg-obsidian flex overflow-hidden gap-px border border-ash/20" role="img" aria-label="60% holders, 20% feed, 20% deepen">
                    <div class="bg-mint h-full" style="width:60%;" title="60% Holders"></div>
                    <div class="bg-parchment h-full" style="width:20%;" title="20% Feed"></div>
                    <div class="bg-terracotta h-full" style="width:20%;" title="20% Deepen"></div>
                  </div>
                  <div class="flex justify-between text-xs tnum">
                    <span class="text-mint font-medium">60% holders</span>
                    <span class="text-parchment font-medium">20% feed</span>
                    <span class="text-terracotta font-medium">20% deepen</span>
                  </div>
                </div>
                <div class="text-[11px] text-ash">Creator fee: 0% · Krater fee: 0%</div>
              </div>
            </div>
          </div>
        </section>

        <!-- Basket Contents + Who Holds Shares -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <!-- Basket: What one share holds + Value vs Pool Price -->
          <div class="lg:col-span-7 card-surface p-6 space-y-5">
            <div class="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <div>
                <h2 class="font-display text-lg font-normal">What one ${k.basketSymbol} share holds</h2>
                <p class="text-xs text-ash mt-0.5">Compare real basket value against the pool price before buying.</p>
              </div>
            </div>

            <!-- Pool price vs real value -->
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                <div class="text-xs text-ash">Real value / share</div>
                <div class="tnum font-display text-lg font-normal text-parchment mt-1">${k.valuePerShare.toFixed(2)} HYPE</div>
              </div>
              <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                <div class="text-xs text-ash">Pool price</div>
                <div class="tnum font-display text-lg font-normal text-parchment mt-1">${k.poolPrice.toFixed(2)} HYPE</div>
              </div>
              <div class="bg-obsidian rounded-lg p-3.5 border border-ash/20">
                <div class="text-xs text-ash">Price gap</div>
                <div class="mt-1.5">${renderGapText(k.gapPct)}</div>
                <div class="text-[11px] text-ash mt-0.5">${k.gapPct >= 0 ? 'Pool trades above basket value' : 'Pool trades below basket value'}</div>
              </div>
            </div>

            ${renderWeightBar(k.weights, false)}

            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse text-sm">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-2 pr-3 font-medium">Asset</th>
                    <th class="py-2 px-3 font-medium text-right">Target weight</th>
                    <th class="py-2 px-3 font-medium text-right">Amount / share</th>
                    <th class="py-2 pl-3 font-medium text-right">Value (HYPE)</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 tnum">
                  ${shareBreakdownRows.map(r => `
                    <tr>
                      <td class="py-2.5 pr-3 font-medium text-parchment">
                        <span class="inline-flex items-center gap-2">
                          <span class="w-2.5 h-2.5 rounded-xs shrink-0" style="background-color:${r.color};"></span>
                          ${r.sym}
                        </span>
                      </td>
                      <td class="py-2.5 px-3 text-right">${r.pct}%</td>
                      <td class="py-2.5 px-3 text-right text-ash">${r.units.toFixed(3)} ${r.sym}</td>
                      <td class="py-2.5 pl-3 text-right font-medium">${r.hypeVal.toFixed(3)} HYPE</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <!-- Who holds shares + Token-specific Risks -->
          <div class="lg:col-span-5 flex flex-col gap-5">
            <div class="card-surface p-6 space-y-4">
              <h2 class="font-display text-lg font-normal">Who holds ${k.basketSymbol} shares</h2>
              <div class="w-full h-3.5 rounded-sm bg-obsidian flex overflow-hidden gap-px border border-ash/20" role="img" aria-label="Locked pool ${d.lockedPct}%, Creator ${d.creatorPct}%, Others ${d.othersPct}%">
                <div class="bg-terracotta h-full" style="width:${d.lockedPct}%;" title="Locked pool ${d.lockedPct}%"></div>
                <div class="bg-amberMuted h-full" style="width:${d.creatorPct}%;" title="Creator ${d.creatorPct}%"></div>
                <div class="bg-mint h-full" style="width:${d.othersPct}%;" title="Others ${d.othersPct}%"></div>
              </div>
              <div class="grid grid-cols-3 gap-2 text-xs tnum">
                <div>
                  <div class="text-terracotta font-semibold">${d.lockedPct}%</div>
                  <div class="text-ash">Locked pool</div>
                </div>
                <div>
                  <div class="text-amberMuted font-semibold">${d.creatorPct}%</div>
                  <div class="text-ash">Creator</div>
                </div>
                <div>
                  <div class="text-mint font-semibold">${d.othersPct}%</div>
                  <div class="text-ash">Others</div>
                </div>
              </div>
            </div>

            <!-- Token-specific risks panel -->
            <div class="card-surface p-6 border-amberMuted/45 space-y-3 flex-1">
              <div class="inline-flex items-center gap-2 text-xs font-semibold text-amberMuted uppercase tracking-wider">
                <svg class="w-4 h-4" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M10 2.5L18 16.5H2L10 2.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
                  <path d="M10 7.5V11.5M10 14.2H10.01" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                </svg>
                Risks for ${k.symbol} &amp; ${k.basketSymbol}
              </div>
              <ul class="space-y-2.5 text-sm text-parchment/90 list-disc pl-5">
                ${d.hasStocks ? `<li><strong class="text-parchment">Stock tokens are not the stocks.</strong> Their issuers can freeze or change them, which can hold up eruptions for weeks. If no token in the basket can be bought, the krater’s money is stuck for good.</li>` : ''}
                <li>If trading volume in ${k.symbol} stops, the krater stays at its current fill and never erupts.</li>
                <li>Buying basket shares when the pool trades above real value means paying a premium over the tokens inside.</li>
                <li>Krater contracts are not audited yet and have no owner who can reverse transactions.</li>
              </ul>
            </div>
          </div>
        </section>

        <!-- Bottom Tabs: Eruption history, Fees in, Holders, Contracts -->
        <section class="card-surface overflow-hidden">
          <div class="flex flex-wrap border-b border-ash/20 px-4 pt-3 gap-1" role="tablist" aria-label="Krater details">
            ${[
              { id: 'history', label: 'Eruption history' },
              { id: 'fees', label: 'Fees in' },
              { id: 'holders', label: 'Holders' },
              { id: 'contracts', label: 'Contracts' }
            ].map(t => `
              <button type="button" role="tab" aria-selected="${state.kraterTab === t.id}" data-krater-tab="${t.id}" class="px-4 h-11 text-sm font-medium border-b-2 transition-colors ${state.kraterTab === t.id ? 'border-terracotta text-parchment font-semibold' : 'border-transparent text-ash hover:text-parchment'}">
                ${t.label}
              </button>
            `).join('')}
          </div>

          <div class="p-4 sm:p-6 overflow-x-auto">
            ${state.kraterTab === 'history' ? `
              <table class="w-full text-left border-collapse text-sm min-w-[600px]">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-2.5 pr-4 font-medium">Date</th>
                    <th class="py-2.5 px-3 font-medium text-right">Total paid</th>
                    <th class="py-2.5 px-3 font-medium text-right">Feed (50%)</th>
                    <th class="py-2.5 px-3 font-medium text-right">Deepen (50%)</th>
                    <th class="py-2.5 px-3 font-medium">Duration</th>
                    <th class="py-2.5 pl-3 font-medium text-right">Transaction</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 tnum">
                  ${d.history.map(h => `
                    <tr>
                      <td class="py-3 pr-4 text-parchment">${h.date}</td>
                      <td class="py-3 px-3 text-right font-semibold">${h.total}</td>
                      <td class="py-3 px-3 text-right text-mint">${h.feed}</td>
                      <td class="py-3 px-3 text-right text-terracotta">${h.deepen}</td>
                      <td class="py-3 px-3 text-ash">${h.duration}</td>
                      <td class="py-3 pl-3 text-right">
                        <button type="button" data-copy="${h.tx}" data-copy-label="Transaction hash copied." class="text-mint hover:underline text-xs">${h.tx}</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : state.kraterTab === 'fees' ? `
              <table class="w-full text-left border-collapse text-sm min-w-[520px]">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-2.5 pr-4 font-medium">Time</th>
                    <th class="py-2.5 px-3 font-medium text-right">Trade size</th>
                    <th class="py-2.5 px-3 font-medium text-right">Added to krater</th>
                    <th class="py-2.5 pl-3 font-medium text-right">Vessel level</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 tnum">
                  ${d.feesIn.map(f => `
                    <tr>
                      <td class="py-3 pr-4 text-ash">${f.time}</td>
                      <td class="py-3 px-3 text-right text-parchment">${f.trade}</td>
                      <td class="py-3 px-3 text-right text-mint font-semibold">${f.toKrater}</td>
                      <td class="py-3 pl-3 text-right text-parchment">${f.running} HYPE</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : state.kraterTab === 'holders' ? `
              <table class="w-full text-left border-collapse text-sm min-w-[500px]">
                <thead>
                  <tr class="border-b border-ash/20 text-xs text-ash">
                    <th class="py-2.5 pr-4 font-medium">Wallet</th>
                    <th class="py-2.5 px-3 font-medium">Role</th>
                    <th class="py-2.5 px-3 font-medium text-right">Shares (${k.basketSymbol})</th>
                    <th class="py-2.5 pl-3 font-medium text-right">Share of supply</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15 tnum">
                  ${d.holders.map(h => `
                    <tr>
                      <td class="py-3 pr-4 text-parchment">${h.addr}</td>
                      <td class="py-3 px-3"><span class="px-2 py-0.5 rounded text-xs border border-ash/25 bg-obsidian text-ash">${h.role}</span></td>
                      <td class="py-3 px-3 text-right text-parchment">${h.shares}</td>
                      <td class="py-3 pl-3 text-right font-semibold text-parchment">${h.pct}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : `
              <div class="divide-y divide-ash/15">
                ${d.contracts.map(c => `
                  <div class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div class="text-sm font-medium text-parchment">${c.label}</div>
                      <div class="tnum text-xs text-ash">${c.addr}</div>
                    </div>
                    <div class="flex items-center gap-2">
                      <button type="button" data-copy="${c.addr}" data-copy-label="${c.label} address copied." class="px-3 h-9 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium text-parchment">Copy address</button>
                      <button type="button" data-external="Explorer (${c.label})" class="px-3 h-9 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium text-mint">Explorer</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </section>
      </div>
    `;
  }

  // ============================================================
  // VIEW 5 (ROUND 2): LAUNCH FLOW (6-step form + sticky preview)
  // ============================================================
  function getLaunchWeightsArray() {
    const L = state.launch;
    const sym = esc((L.symbol || 'NEW').trim().toUpperCase().slice(0, 8) || 'NEW');
    const list = [
      { sym, pct: L.newTokenPct, color: '#E0683C' },
      { sym: 'HYPE', pct: L.hypePct, color: '#8C9690' }
    ];
    L.extras.forEach(ex => {
      const meta = AVAILABLE_TOKENS.find(t => t.sym === ex.sym);
      list.push({ sym: ex.sym, pct: ex.pct, color: meta ? meta.color : '#6EF2C4' });
    });
    return list;
  }

  function rebalanceLaunchWeights(changedKey, newVal) {
    const L = state.launch;
    if (changedKey === 'newToken') {
      const clamped = Math.max(20, Math.min(50, newVal));
      const maxAllowed = 100 - 10 - (L.extras.length * 5);
      L.newTokenPct = Math.min(clamped, maxAllowed);
    } else if (changedKey === 'hype') {
      const maxAllowed = 100 - L.newTokenPct - (L.extras.length * 5);
      L.hypePct = Math.max(10, Math.min(maxAllowed, newVal));
    } else {
      const idx = L.extras.findIndex(e => e.sym === changedKey);
      if (idx >= 0) {
        const othersMin = (L.extras.length - 1) * 5;
        const maxAllowed = 100 - L.newTokenPct - 10 - othersMin;
        L.extras[idx].pct = Math.max(5, Math.min(maxAllowed, newVal));
      }
    }

    // Rebalance so total === 100 while respecting minimums
    let total = L.newTokenPct + L.hypePct + L.extras.reduce((s, e) => s + e.pct, 0);
    let diff = 100 - total;

    // First adjust HYPE if changedKey !== 'hype'
    if (diff !== 0 && changedKey !== 'hype') {
      const nextHype = Math.max(10, L.hypePct + diff);
      diff -= (nextHype - L.hypePct);
      L.hypePct = nextHype;
    }
    // Next adjust extras (other than changedKey)
    if (diff !== 0) {
      for (let i = 0; i < L.extras.length && diff !== 0; i++) {
        if (L.extras[i].sym === changedKey) continue;
        const nextP = Math.max(5, L.extras[i].pct + diff);
        diff -= (nextP - L.extras[i].pct);
        L.extras[i].pct = nextP;
      }
    }
    // Finally adjust newTokenPct if still off
    if (diff !== 0 && changedKey !== 'newToken') {
      const nextN = Math.max(20, Math.min(50, L.newTokenPct + diff));
      diff -= (nextN - L.newTokenPct);
      L.newTokenPct = nextN;
    }
  }

  function applyStarterPack(packId) {
    const L = state.launch;
    L.pack = packId;
    if (packId === 'elon') {
      L.newTokenPct = 30;
      L.hypePct = 20;
      L.extras = [
        { sym: 'EQTSLA', pct: 25 },
        { sym: 'EQSPCX', pct: 25 }
      ];
    } else if (packId === 'megacap') {
      L.newTokenPct = 25;
      L.hypePct = 15;
      L.extras = [
        { sym: 'wNVDAx', pct: 20 },
        { sym: 'wSPYx', pct: 20 },
        { sym: 'wQQQx', pct: 20 }
      ];
    } else if (packId === 'simple') {
      L.newTokenPct = 40;
      L.hypePct = 60;
      L.extras = [];
    }
  }

  function renderLaunchView() {
    const L = escapedLaunch();
    const weights = getLaunchWeightsArray();
    const totalWeight = weights.reduce((s, w) => s + w.pct, 0);
    const seedNum = Number(L.seedHype) || 0;
    const halfSeed = seedNum / 2;
    const seedValid = seedNum >= 4;
    const allChecked = L.checks.c1 && L.checks.c2 && L.checks.c3;
    const canLaunch = seedValid && totalWeight === 100 && allChecked && L.name.trim() && L.symbol.trim() && L.basketName.trim();

    const feeTotal = L.feePct;
    const montraPart = feeTotal * 0.2;
    const afterMontra = feeTotal - montraPart;
    const holdersPart = afterMontra * 0.6;
    const feedPart = afterMontra * 0.2;
    const deepenPart = afterMontra * 0.2;

    // State preview switcher bar at top so reviewers can inspect progress, success, and all 6 failure states
    const stateBar = !SHOW_DEV_TOOLS ? '' : `
      <div class="card-surface p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div class="text-xs text-ash">Preview launch states:</div>
        <div class="flex flex-wrap gap-1.5">
          ${[
            { id: 'form', label: 'Form' },
            { id: 'progress', label: 'In progress' },
            { id: 'success', label: 'Success' },
            { id: 'error:readings', label: 'Fail: Price readings' },
            { id: 'error:price', label: 'Fail: Price moved' },
            { id: 'error:thin', label: 'Fail: Thin pool' },
            { id: 'error:seed', label: 'Fail: Seed too large' },
            { id: 'error:smart_wallet', label: 'Fail: Smart wallet' },
            { id: 'error:blocked', label: 'Fail: Address blocked' }
          ].map(btn => {
            const active = btn.id.startsWith('error:')
              ? (L.phase === 'error' && L.errorType === btn.id.split(':')[1])
              : L.phase === btn.id;
            return `<button type="button" data-launch-phase="${btn.id}" class="px-2.5 h-8 rounded-lg text-xs font-medium transition-colors ${active ? 'bg-terracotta text-obsidian font-semibold' : 'bg-obsidian border border-ash/25 text-ash hover:text-parchment'}">${btn.label}</button>`;
          }).join('')}
        </div>
      </div>
    `;

    if (L.phase === 'progress') {
      const steps = [
        { title: '1. Checking price readings', desc: 'Confirming 4 of last 6 periods for every asset in your basket.' },
        { title: '2. Creating token and basket', desc: `Deploying ${L.symbol.toUpperCase()} and ${L.basketName} in one transaction.` },
        { title: '3. Seeding basket and locking pool', desc: `Splitting ${seedNum.toFixed(2)} HYPE half to the basket and half to locked liquidity.` }
      ];
      return `
        <div class="space-y-6">
          ${stateBar}
          <div class="max-w-xl mx-auto card-surface p-8 space-y-6 text-center">
            <div class="flex justify-center">${renderVesselSVG({ fillPct: 48, state: 'filling', size: 96 })}</div>
            <div>
              <h1 class="font-display text-2xl font-normal">Launching ${L.name} (${L.symbol.toUpperCase()})</h1>
              <p class="text-sm text-ash mt-1">Design preview. No transaction is being sent.</p>
            </div>
            <div class="space-y-3 text-left">
              ${steps.map((st, idx) => `
                <div class="p-3.5 rounded-lg bg-obsidian border ${idx <= L.progressStep ? 'border-mint/45' : 'border-ash/20'} flex items-start gap-3">
                  <span class="w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${idx < L.progressStep ? 'bg-mint text-obsidian' : idx === L.progressStep ? 'bg-terracotta text-obsidian' : 'bg-basalt text-ash'}">${idx < L.progressStep ? '✓' : idx + 1}</span>
                  <div>
                    <div class="text-sm font-medium text-parchment">${st.title}</div>
                    <div class="text-xs text-ash mt-0.5">${st.desc}</div>
                  </div>
                </div>
              `).join('')}
            </div>
            <div class="flex justify-center gap-3 pt-2">
              <button type="button" data-launch-phase="success" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">Simulate confirmation</button>
              <button type="button" data-launch-phase="form" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 text-parchment text-sm font-medium">Back to form</button>
            </div>
          </div>
        </div>
      `;
    }

    if (L.phase === 'success') {
      const shareText = `Launched ${L.name} (${L.symbol.toUpperCase()}) with the ${L.basketName} basket on Krater. 60% of fees go to holders, 40% fill the krater.`;
      return `
        <div class="space-y-6">
          ${stateBar}
          <div class="max-w-2xl mx-auto space-y-6">
            <div class="card-surface p-6 sm:p-8 text-center space-y-4">
              <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-mint/15 border border-mint/45 text-mint text-xs font-semibold">
                Sample result. Nothing was sent
              </div>
              <h1 class="font-display text-3xl font-normal">Your krater is ready</h1>
              <p class="text-sm text-ash max-w-md mx-auto">
                ${L.name} (${L.symbol.toUpperCase()}) and ${L.basketName} would now be live. ${halfSeed.toFixed(2)} HYPE filled the basket and ${halfSeed.toFixed(2)} HYPE is locked in the pool.
              </p>
            </div>

            <!-- Share card -->
            <div class="card-surface p-6 border-terracotta/45 space-y-5">
              <div class="flex flex-col sm:flex-row items-center gap-5">
                ${renderVesselSVG({ fillPct: 0, state: 'filling', size: 96 })}
                <div class="flex-1 text-center sm:text-left space-y-2 w-full">
                  <div class="font-display text-xl font-normal text-parchment">${L.name} (${L.symbol.toUpperCase()})</div>
                  <div class="text-xs text-ash">Basket: ${L.basketName} (${L.basketSymbol.toUpperCase()}) · ${L.feePct}% fee · 60% holders / 40% krater</div>
                  ${renderWeightBar(weights, true)}
                </div>
              </div>
              <div class="flex flex-wrap gap-3 pt-4 border-t border-ash/20">
                <button type="button" id="launch-open-new-krater" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">
                  Open ${L.symbol.toUpperCase()} krater page
                </button>
                <button type="button" data-copy="${shareText.replace(/"/g, '&quot;')}" data-copy-label="Share text copied." class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">
                  Copy share card text
                </button>
                <button type="button" data-launch-phase="form" class="px-4 h-11 rounded-lg text-ash hover:text-parchment text-sm">
                  Launch another
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    if (L.phase === 'error') {
      const err = LAUNCH_FAILURE_INFO[L.errorType] || LAUNCH_FAILURE_INFO.readings;
      return `
        <div class="space-y-6">
          ${stateBar}
          <div class="max-w-xl mx-auto card-surface p-6 sm:p-8 border-amberMuted/50 space-y-5">
            <div class="flex items-center gap-4">
              ${renderVesselSVG({ fillPct: 0, state: 'waiting', size: 96 })}
              <div class="space-y-1">
                <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-amberMuted/15 border border-amberMuted/45 text-amberMuted text-xs font-semibold">Launch did not complete</span>
                <h1 class="font-display text-2xl font-normal text-parchment">${err.title}</h1>
              </div>
            </div>
            <p class="text-sm text-parchment/90 leading-relaxed">${err.detail}</p>
            <div class="bg-obsidian rounded-lg p-4 border border-ash/20 space-y-1">
              <div class="text-xs font-semibold text-mint uppercase tracking-wider">What to do next</div>
              <p class="text-sm text-parchment/90">${err.next}</p>
            </div>
            <div class="text-xs text-ash bg-obsidian/60 px-3.5 py-2.5 rounded-lg border border-ash/20">
              <strong class="text-parchment">A failed launch spends only gas.</strong> Your ${seedNum.toFixed(2)} HYPE seed stayed in your wallet.
            </div>
            <div class="flex flex-wrap gap-3 pt-1">
              <button type="button" data-launch-phase="form" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">
                Fix and try again
              </button>
              <button type="button" data-nav="status" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">
                Check Network status
              </button>
            </div>
          </div>
        </div>
      `;
    }

    // DEFAULT PHASE: 6-step numbered form (left) + sticky live preview (right)
    return `
      <div class="space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Launch a token + <em class="italic font-normal">basket</em></h1>
            <p class="text-sm text-ash mt-1">One transaction on Elysium. No Krater fee, no creator fee, and no owner key.</p>
          </div>
        </div>

        ${stateBar}

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <!-- Left: 6 Numbered Steps -->
          <div class="lg:col-span-7 space-y-6">

            <!-- 1. Identity -->
            <section class="card-surface p-5 sm:p-6 space-y-4" aria-labelledby="launch-step-1">
              <div class="flex items-center gap-3">
                <span class="w-7 h-7 rounded-full bg-terracotta text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">1</span>
                <h2 id="launch-step-1" class="font-display text-lg font-normal">Identity</h2>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="l-name" class="block text-xs font-medium text-ash mb-1.5">Token name</label>
                  <input id="l-name" data-launch-field="name" type="text" value="${L.name.replace(/"/g, '&quot;')}" maxlength="32" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint" />
                </div>
                <div>
                  <label for="l-symbol" class="block text-xs font-medium text-ash mb-1.5">Token symbol</label>
                  <input id="l-symbol" data-launch-field="symbol" type="text" value="${L.symbol.replace(/"/g, '&quot;')}" maxlength="10" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment uppercase focus:border-mint" />
                </div>
                <div>
                  <label for="l-bname" class="block text-xs font-medium text-ash mb-1.5">Basket name</label>
                  <input id="l-bname" data-launch-field="basketName" type="text" value="${L.basketName.replace(/"/g, '&quot;')}" maxlength="32" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint" />
                </div>
                <div>
                  <label for="l-bsym" class="block text-xs font-medium text-ash mb-1.5">Basket symbol</label>
                  <input id="l-bsym" data-launch-field="basketSymbol" type="text" value="${L.basketSymbol.replace(/"/g, '&quot;')}" maxlength="10" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment uppercase focus:border-mint" />
                </div>
              </div>
              <div>
                <label for="l-desc" class="block text-xs font-medium text-ash mb-1.5">Short description</label>
                <textarea id="l-desc" data-launch-field="description" rows="2" maxlength="160" class="w-full p-3 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint">${L.description}</textarea>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="l-web" class="block text-xs font-medium text-ash mb-1.5">Website (optional)</label>
                  <input id="l-web" data-launch-field="website" type="url" value="${L.website.replace(/"/g, '&quot;')}" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint" />
                </div>
                <div>
                  <label for="l-x" class="block text-xs font-medium text-ash mb-1.5">X handle (optional)</label>
                  <input id="l-x" data-launch-field="xHandle" type="text" value="${L.xHandle.replace(/"/g, '&quot;')}" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border border-ash/30 text-sm text-parchment focus:border-mint" />
                </div>
              </div>
            </section>

            <!-- 2. Basket -->
            <section class="card-surface p-5 sm:p-6 space-y-5" aria-labelledby="launch-step-2">
              <div class="flex items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                  <span class="w-7 h-7 rounded-full bg-terracotta text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">2</span>
                  <h2 id="launch-step-2" class="font-display text-lg font-normal">Basket mix</h2>
                </div>
                <span class="tnum text-xs font-semibold ${totalWeight === 100 ? 'text-mint' : 'text-amberMuted'}">Total: ${totalWeight}%</span>
              </div>

              <!-- Starter packs -->
              <div class="space-y-2">
                <div class="text-xs text-ash">Starter packs</div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  ${[
                    { id: 'elon', label: 'Tesla + SpaceX', sub: 'EQTSLA + EQSPCX' },
                    { id: 'megacap', label: 'Nvidia + S&P 500 + Nasdaq-100', sub: 'wNVDAx + wSPYx + wQQQx' },
                    { id: 'simple', label: 'Just my token + HYPE', sub: 'No stock tokens' },
                    { id: 'custom', label: 'Custom mix', sub: 'Pick up to 6 extra tokens' }
                  ].map(p => `
                    <button type="button" data-launch-pack="${p.id}" class="text-left p-3 rounded-lg border transition-colors ${L.pack === p.id ? 'bg-obsidian border-terracotta text-parchment' : 'bg-obsidian/60 border-ash/25 text-ash hover:border-ash/50'}">
                      <div class="text-sm font-semibold text-parchment">${p.label}</div>
                      <div class="text-xs text-ash mt-0.5">${p.sub}</div>
                    </button>
                  `).join('')}
                </div>
              </div>

              <!-- Rules reminder -->
              <div class="text-xs text-ash bg-obsidian px-3.5 py-2.5 rounded-lg border border-ash/20">
                Rules: New token <strong class="text-parchment">20–50%</strong> · HYPE <strong class="text-parchment">at least 10%</strong> · Each other token <strong class="text-parchment">at least 5%</strong> (up to 6 others).
              </div>

              <!-- Linked sliders -->
              <div class="space-y-4">
                <div class="space-y-1.5">
                  <div class="flex justify-between text-sm">
                    <label for="slider-new" class="font-medium text-parchment">${(L.symbol || 'NEW').toUpperCase()} (new token)</label>
                    <span class="tnum font-semibold text-terracotta">${L.newTokenPct}%</span>
                  </div>
                  <input id="slider-new" data-weight-slider="newToken" type="range" min="20" max="50" value="${L.newTokenPct}" class="krater-range w-full" />
                </div>

                <div class="space-y-1.5">
                  <div class="flex justify-between text-sm">
                    <label for="slider-hype" class="font-medium text-parchment">HYPE</label>
                    <span class="tnum font-semibold text-parchment">${L.hypePct}%</span>
                  </div>
                  <input id="slider-hype" data-weight-slider="hype" type="range" min="10" max="80" value="${L.hypePct}" class="krater-range w-full" />
                </div>

                ${L.extras.map(ex => `
                  <div class="space-y-1.5">
                    <div class="flex justify-between items-center text-sm">
                      <label for="slider-${ex.sym}" class="font-medium text-parchment">${ex.sym}</label>
                      <div class="flex items-center gap-3">
                        <span class="tnum font-semibold text-mint">${ex.pct}%</span>
                        <button type="button" data-remove-extra="${ex.sym}" class="text-xs text-ash hover:text-redMuted py-1 px-1.5">Remove</button>
                      </div>
                    </div>
                    <input id="slider-${ex.sym}" data-weight-slider="${ex.sym}" type="range" min="5" max="65" value="${ex.pct}" class="krater-range w-full" />
                  </div>
                `).join('')}
              </div>

              <!-- Add available tokens -->
              <div class="space-y-2 pt-2 border-t border-ash/15">
                <div class="text-xs text-ash">Add tokens (${L.extras.length} of 6 used)</div>
                <div class="flex flex-wrap gap-2">
                  ${AVAILABLE_TOKENS.map(tok => {
                    const added = L.extras.some(e => e.sym === tok.sym);
                    return `
                      <button type="button" data-toggle-token="${tok.sym}" class="px-3 h-9 rounded-lg text-xs font-medium border transition-colors ${added ? 'bg-mint/15 border-mint/50 text-mint' : 'bg-obsidian border-ash/25 text-parchment hover:border-ash/50'}">
                        ${added ? '✓ ' : '+ '}${tok.sym}
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            </section>

            <!-- 3. Seed -->
            <section class="card-surface p-5 sm:p-6 space-y-4" aria-labelledby="launch-step-3">
              <div class="flex items-center gap-3">
                <span class="w-7 h-7 rounded-full bg-terracotta text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">3</span>
                <h2 id="launch-step-3" class="font-display text-lg font-normal">Seed HYPE</h2>
              </div>

              <div class="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div class="flex-1">
                  <label for="l-seed" class="block text-xs font-medium text-ash mb-1.5">Amount in HYPE (minimum 4)</label>
                  <input id="l-seed" data-launch-field="seedHype" type="number" min="4" step="0.5" value="${L.seedHype}" class="w-full h-11 px-3.5 rounded-lg bg-obsidian border ${seedValid ? 'border-ash/30' : 'border-redMuted'} text-sm tnum text-parchment focus:border-mint" />
                </div>
                <div class="flex gap-1.5">
                  ${[4, 10, 25, 50].map(amt => `
                    <button type="button" data-seed-preset="${amt}" class="px-3 h-11 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium tnum text-parchment">${amt}</button>
                  `).join('')}
                </div>
              </div>
              ${!seedValid ? `<p class="text-xs text-redMuted">Minimum seed is 4 HYPE.</p>` : ''}

              <!-- Half / Half diagram -->
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div class="bg-obsidian rounded-lg p-3.5 border border-mint/35">
                  <div class="text-xs text-mint font-medium">Half to the basket (50%)</div>
                  <div class="tnum font-display text-lg font-normal text-parchment mt-1">${halfSeed.toFixed(2)} HYPE</div>
                  <div class="text-xs text-ash mt-0.5">Buys the starting mix for ${L.basketName}</div>
                </div>
                <div class="bg-obsidian rounded-lg p-3.5 border border-terracotta/45">
                  <div class="text-xs text-terracotta font-medium">Half to the pool (50%)</div>
                  <div class="tnum font-display text-lg font-normal text-parchment mt-1">${halfSeed.toFixed(2)} HYPE</div>
                  <div class="text-xs text-ash mt-0.5">Locked liquidity the contract cannot remove</div>
                </div>
              </div>

              <p class="text-xs text-amberMuted bg-amberMuted/10 border border-amberMuted/35 rounded-lg px-3.5 py-2.5">
                This money is spent. Krater has no button to get it back.
              </p>
            </section>

            <!-- 4. Fees -->
            <section class="card-surface p-5 sm:p-6 space-y-4" aria-labelledby="launch-step-4">
              <div class="flex items-center gap-3">
                <span class="w-7 h-7 rounded-full bg-terracotta text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">4</span>
                <h2 id="launch-step-4" class="font-display text-lg font-normal">Trading fee</h2>
              </div>
              <div class="grid grid-cols-4 gap-2" role="group" aria-label="Select token trading fee">
                ${[1, 2, 3, 5].map(pct => `
                  <button type="button" data-launch-fee="${pct}" class="h-11 rounded-lg text-sm font-semibold tnum border transition-colors ${L.feePct === pct ? 'bg-terracotta border-terracotta text-obsidian' : 'bg-obsidian border-ash/25 text-parchment hover:border-ash/50'}">${pct}%${pct === 2 ? ' (default)' : ''}</button>
                `).join('')}
              </div>
              <div class="bg-obsidian rounded-lg p-4 border border-ash/20 space-y-2">
                <div class="text-xs text-ash">Fixed 60 / 20 / 20 split after Montra's 20% share (per 100 HYPE traded):</div>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tnum">
                  <div><span class="text-ash block">Montra</span><strong class="text-parchment">${montraPart.toFixed(2)} HYPE</strong></div>
                  <div><span class="text-mint block">Holders (60%)</span><strong class="text-mint">${holdersPart.toFixed(2)} HYPE</strong></div>
                  <div><span class="text-parchment block">Feed (20%)</span><strong class="text-parchment">${feedPart.toFixed(2)} HYPE</strong></div>
                  <div><span class="text-terracotta block">Deepen (20%)</span><strong class="text-terracotta">${deepenPart.toFixed(2)} HYPE</strong></div>
                </div>
              </div>
            </section>

            <!-- 5. Anti-snipe -->
            <section class="card-surface p-5 sm:p-6 space-y-3" aria-labelledby="launch-step-5">
              <div class="flex items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                  <span class="w-7 h-7 rounded-full bg-terracotta text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">5</span>
                  <h2 id="launch-step-5" class="font-display text-lg font-normal">Anti-snipe</h2>
                </div>
                <span class="px-2.5 py-0.5 rounded bg-mint/15 border border-mint/45 text-mint text-xs font-semibold">Always on</span>
              </div>
              <p class="text-sm text-parchment/85">
                Buyers pay an extra fee that starts at up to 99% and falls to zero over the first ${L.antiSnipeSec} seconds. It makes rushing in at launch expensive.
              </p>
              <div class="flex gap-2">
                ${[60, 300, 900].map(sec => `
                  <button type="button" data-launch-snipe="${sec}" class="px-3.5 h-10 rounded-lg text-xs font-semibold tnum border transition-colors ${L.antiSnipeSec === sec ? 'bg-obsidian border-mint text-mint' : 'bg-obsidian/60 border-ash/25 text-ash hover:text-parchment'}">${sec}s${sec === 60 ? ' (default)' : ''}</button>
                `).join('')}
              </div>
            </section>

            <!-- 6. Review -->
            <section class="card-surface p-5 sm:p-6 space-y-5" aria-labelledby="launch-step-6">
              <div class="flex items-center gap-3">
                <span class="w-7 h-7 rounded-full bg-terracotta text-obsidian font-display font-normal text-xs flex items-center justify-center shrink-0">6</span>
                <h2 id="launch-step-6" class="font-display text-lg font-normal">Review &amp; launch</h2>
              </div>

              <div class="bg-obsidian rounded-lg p-4 border border-ash/20 space-y-2 text-sm tnum">
                <div class="flex justify-between"><span class="text-ash">Total seed</span><span class="font-semibold text-parchment">${seedNum.toFixed(2)} HYPE</span></div>
                <div class="flex justify-between"><span class="text-ash">To ${L.basketName} basket</span><span>${halfSeed.toFixed(2)} HYPE</span></div>
                <div class="flex justify-between"><span class="text-ash">To locked liquidity pool</span><span>${halfSeed.toFixed(2)} HYPE</span></div>
                <div class="flex justify-between"><span class="text-ash">Price limit (max move)</span><span>2.0%</span></div>
                <div class="flex justify-between"><span class="text-ash">Token trade fee</span><span>${L.feePct}% (60/20/20 after Montra)</span></div>
                <div class="flex justify-between"><span class="text-ash">Anti-snipe window</span><span>${L.antiSnipeSec} seconds</span></div>
              </div>

              <div class="text-sm font-medium text-parchment bg-obsidian/80 border border-ash/30 rounded-lg px-4 py-3">
                You receive no tokens from the launch itself.
              </div>

              <!-- 3 Plain Checkboxes -->
              <div class="space-y-3">
                <label class="flex items-start gap-3 text-sm text-parchment/90 cursor-pointer">
                  <input type="checkbox" data-launch-check="c1" ${L.checks.c1 ? 'checked' : ''} class="mt-0.5 w-5 h-5 shrink-0 accent-[#E0683C]" />
                  <span>I understand my ${seedNum.toFixed(2)} HYPE seed is spent and cannot be taken back.</span>
                </label>
                <label class="flex items-start gap-3 text-sm text-parchment/90 cursor-pointer">
                  <input type="checkbox" data-launch-check="c2" ${L.checks.c2 ? 'checked' : ''} class="mt-0.5 w-5 h-5 shrink-0 accent-[#E0683C]" />
                  <span>I understand I receive no tokens or basket shares from the launch itself.</span>
                </label>
                <label class="flex items-start gap-3 text-sm text-parchment/90 cursor-pointer">
                  <input type="checkbox" data-launch-check="c3" ${L.checks.c3 ? 'checked' : ''} class="mt-0.5 w-5 h-5 shrink-0 accent-[#E0683C]" />
                  <span>I understand the contracts are not audited yet and have no owner.</span>
                </label>
              </div>

              <button type="button" id="launch-submit-btn" ${canLaunch ? '' : 'disabled'} class="w-full h-12 rounded-lg font-semibold text-sm sm:text-base transition-colors ${canLaunch ? 'bg-terracotta hover:bg-terracottaHover text-obsidian' : 'bg-obsidian border border-ash/20 text-ash/60 cursor-not-allowed'}">
                ${canLaunch ? `Launch ${L.symbol.toUpperCase()} + ${L.basketSymbol.toUpperCase()} (${seedNum.toFixed(2)} HYPE)` : 'Check all three boxes above to launch'}
              </button>
              <p class="text-xs text-ash text-center">A failed launch spends only gas.</p>
            </section>
          </div>

          <!-- Right: Sticky Live Preview + Pre-launch Checks -->
          <aside class="lg:col-span-5 lg:sticky lg:top-20 space-y-5">
            <!-- Live Preview Card -->
            <div class="card-surface p-5 space-y-4">
              <div class="flex items-center justify-between">
                <span class="text-xs uppercase tracking-wider text-ash">Live preview</span>
                <span class="tnum text-xs px-2 py-0.5 rounded border border-ash/25 text-ash">${L.feePct}% fee</span>
              </div>
              <div class="flex items-start gap-3">
                <div class="w-10 h-10 rounded-lg bg-obsidian border border-ash/30 flex items-center justify-center shrink-0">
                  <span class="font-display font-normal text-xs text-terracotta">${(L.symbol || 'NEW').slice(0, 2).toUpperCase()}</span>
                </div>
                <div class="min-w-0">
                  <div class="font-display font-normal text-base text-parchment break-words">${L.name || 'Untitled Token'} <span class="font-sans text-xs text-ash">${(L.symbol || 'NEW').toUpperCase()}</span></div>
                  <div class="text-xs text-ash truncate">Basket: ${L.basketName || 'Untitled Basket'} (${(L.basketSymbol || 'BSK').toUpperCase()})</div>
                </div>
              </div>
              <div class="flex items-center gap-4 bg-obsidian rounded-lg p-3 border border-ash/15">
                ${renderVesselSVG({ fillPct: 0, state: 'filling', size: 96 })}
                <div class="space-y-1">
                  ${renderStateBadge('filling')}
                  <div class="tnum text-sm font-semibold text-parchment">0.0 of ${halfSeed.toFixed(1)} HYPE</div>
                  <div class="text-xs text-ash">Fills from ${L.symbol.toUpperCase()} trades</div>
                </div>
              </div>
              <div>
                <div class="text-xs text-ash mb-1.5">Starting basket mix</div>
                ${renderWeightBar(weights, true)}
              </div>
              <div class="grid grid-cols-2 gap-2 pt-3 border-t border-ash/15 text-xs tnum">
                <div><span class="text-ash block">Starting pool depth</span><strong class="text-parchment">${halfSeed.toFixed(2)} HYPE</strong></div>
                <div><span class="text-ash block">Anti-snipe</span><strong class="text-parchment">${L.antiSnipeSec}s on</strong></div>
              </div>
            </div>

            <!-- Pre-launch checks card -->
            <div class="card-surface p-5 space-y-3">
              <h3 class="font-display text-sm font-normal text-parchment">Pre-launch checks</h3>
              <ul class="space-y-2.5 text-xs">
                <li class="flex items-start justify-between gap-2">
                  <span class="text-parchment">Wallet type supported</span>
                  <span class="text-mint font-medium shrink-0">✓ Standard EOA</span>
                </li>
                <li class="flex items-start justify-between gap-2">
                  <span class="text-parchment">Enough HYPE for seed</span>
                  <span class="${seedNum <= 18.4 && seedValid ? 'text-mint' : 'text-amberMuted'} font-medium tnum shrink-0">${seedNum <= 18.4 && seedValid ? '✓ 18.40 HYPE' : 'Needs ' + seedNum.toFixed(1) + ' HYPE'}</span>
                </li>
                <li class="flex items-start justify-between gap-2">
                  <span class="text-parchment">Price readings ready</span>
                  <span class="text-mint font-medium tnum shrink-0">✓ 4 of last 6 periods</span>
                </li>
                <li class="flex items-start justify-between gap-2">
                  <span class="text-parchment">Pools deep enough</span>
                  <span class="${seedNum <= 40 ? 'text-mint' : 'text-amberMuted'} font-medium shrink-0">${seedNum <= 40 ? '✓ Pass' : 'Large seed warning'}</span>
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    `;
  }

  // ============================================================
  // VIEW 6 (ROUND 3): FEATURED BASKET
  // ============================================================
  function generateBasketChartData(b, range) {
    let seed = 0;
    for (let i = 0; i < b.id.length; i++) seed += b.id.charCodeAt(i) * (i + 5);
    const pts = range === '24H' ? 12 : range === '7D' ? 14 : 15;
    const labels24 = ['00:00','02:00','04:00','06:00','08:00','10:00','12:00','14:00','16:00','18:00','20:00','Now'];
    const labels7d = ['Nov 30','Nov 30 PM','Dec 1','Dec 1 PM','Dec 2','Dec 2 PM','Dec 3','Dec 3 PM','Dec 4','Dec 4 PM','Dec 5','Dec 5 PM','Dec 6','Now'];
    const labels30d = ['Nov 8','Nov 10','Nov 12','Nov 14','Nov 16','Nov 18','Nov 20','Nov 22','Nov 24','Nov 26','Nov 28','Nov 30','Dec 2','Dec 4','Now'];
    const labels = range === '24H' ? labels24 : range === '7D' ? labels7d : labels30d;
    const rows = [];
    for (let i = 0; i < pts; i++) {
      const t = i / (pts - 1);
      const wave = Math.sin((i + seed) * 0.75) * 0.032;
      const drift = (1 - t) * (seed % 2 === 0 ? -0.05 : 0.035);
      const val = i === pts - 1 ? b.valuePerShare : Number((b.valuePerShare * (1 + drift + wave)).toFixed(2));
      const pool = i === pts - 1 ? b.poolPrice : Number((val * (1 + (b.gapPct / 100) * 0.7 + Math.cos(i + seed) * 0.006)).toFixed(2));
      const gap = val > 0 ? Number((((pool - val) / val) * 100).toFixed(1)) : 0;
      rows.push({ label: labels[i], val, pool, gap });
    }
    return rows;
  }

  function renderFeaturedBasketView() {
    const b = FEATURED_BASKETS.find(item => item.id === state.activeBasketId) || FEATURED_BASKETS[0];
    const rows = generateBasketChartData(b, state.basketChartRange);
    const first = rows[0];
    const last = rows[rows.length - 1];
    const changePct = first.val > 0 ? ((last.val - first.val) / first.val) * 100 : 0;
    const isUp = changePct >= 0;

    const allVals = rows.flatMap(r => [r.val, r.pool]);
    const minV = Math.min(...allVals);
    const maxV = Math.max(...allVals);
    const pad = Math.max((maxV - minV) * 0.18, 0.1);
    const yMin = Math.max(0, minV - pad);
    const yMax = maxV + pad;
    const W = 760, H = 250, padL = 54, padR = 16, padT = 18, padB = 34;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const xOf = i => padL + (i / (rows.length - 1)) * plotW;
    const yOf = v => padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
    const valPts = rows.map((r, i) => `${xOf(i).toFixed(1)},${yOf(r.val).toFixed(1)}`).join(' ');
    const poolPts = rows.map((r, i) => `${xOf(i).toFixed(1)},${yOf(r.pool).toFixed(1)}`).join(' ');
    const areaPath = `M ${xOf(0).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${rows.map((r, i) => `${xOf(i).toFixed(1)} ${yOf(r.val).toFixed(1)}`).join(' L ')} L ${xOf(rows.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
    const yTicks = [0, 0.25, 0.5, 0.75, 1].map(f => ({ v: yMin + f * (yMax - yMin), y: yOf(yMin + f * (yMax - yMin)).toFixed(1) }));
    const gradId = nextUid('bchart');

    return `
      <div class="space-y-8">
        <!-- Breadcrumb + Switch Featured Basket -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-3 text-xs text-ash">
            <button type="button" data-nav="explore" class="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-basalt border border-ash/25 hover:border-mint text-parchment hover:text-mint font-medium">
              <svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              <span>Back to Explore</span>
            </button>
            <span class="text-parchment font-medium">${b.symbol} Basket</span>
          </div>
          <div class="flex flex-wrap gap-1.5" role="group" aria-label="Switch featured basket">
            ${FEATURED_BASKETS.map(item => `
              <button type="button" data-open-basket="${item.id}" class="px-3 h-8 rounded-lg text-xs font-medium transition-colors ${item.id === b.id ? 'bg-terracotta text-obsidian font-semibold' : 'bg-basalt border border-ash/25 text-ash hover:text-parchment'}">${item.symbol}</button>
            `).join('')}
          </div>
        </div>

        <!-- Header -->
        <section class="card-surface p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div class="space-y-2.5 max-w-2xl">
            <div class="flex flex-wrap items-center gap-2.5">
              <h1 class="font-display text-3xl sm:text-4xl font-normal text-parchment">${b.symbol} <em class="italic">Basket</em></h1>
              <span class="px-2.5 py-1 rounded-md bg-obsidian border border-ash/30 text-xs text-ash">A Montra basket. No krater attached.</span>
            </div>
            <p class="text-sm text-parchment/80 leading-relaxed">
              A standalone basket listed on Montra. The weights, prices and chart here are made up for this preview. Not advice. You can inspect its weights or start your own Krater launch using this mix.
            </p>
          </div>
          <div class="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0 lg:w-64">
            <button type="button" id="basket-start-launch-btn" data-basket-id="${b.id}" class="w-full h-11 px-4 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">
              Start a launch with this mix
            </button>
            <button type="button" data-external="Montra ${b.symbol} basket" class="w-full h-11 px-4 rounded-lg bg-obsidian border border-ash/35 hover:border-mint text-parchment hover:text-mint font-medium text-sm">
              View on Montra
            </button>
          </div>
        </section>

        <!-- Key Metrics Strip -->
        <section class="grid grid-cols-2 lg:grid-cols-4 gap-6 border-b border-ash/20 pb-6">
          <div class="space-y-1">
            <div class="text-xs text-ash">Value per share</div>
            <div class="kpi-figure text-3xl text-parchment">${b.valuePerShare.toFixed(2)} HYPE</div>
            <div class="text-xs text-ash">Underlying basket holdings</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Pool price</div>
            <div class="kpi-figure text-3xl text-parchment">${b.poolPrice.toFixed(2)} HYPE</div>
            <div>${renderGapText(b.gapPct)}</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Pool depth</div>
            <div class="kpi-figure text-3xl text-parchment">${b.poolDepthHype.toFixed(1)} HYPE</div>
            <div class="text-xs text-ash tnum">24h vol: ${b.vol24hHype.toFixed(1)} HYPE</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Basket age</div>
            <div class="kpi-figure text-3xl text-parchment">${b.ageDays} days</div>
            <div class="text-xs text-ash">No krater fee stream</div>
          </div>
        </section>

        <!-- Value per share over time Chart -->
        <section class="card-surface p-5 sm:p-6 space-y-4" aria-labelledby="basket-chart-heading">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="flex flex-wrap items-baseline gap-3">
              <h2 id="basket-chart-heading" class="font-display text-xl sm:text-2xl font-normal text-parchment">Value per share <em class="italic">over time</em></h2>
              <span class="tnum text-xs font-semibold px-2 py-0.5 rounded border ${isUp ? 'bg-mint/10 border-mint/40 text-mint' : 'bg-redMuted/10 border-redMuted/40 text-redMuted'}">
                ${isUp ? '▲ +' : '▼ '}${changePct.toFixed(1)}% (${state.basketChartRange})
              </span>
            </div>
            <div class="flex items-center gap-2">
              <div class="inline-flex rounded-lg bg-obsidian/80 border border-ash/25 p-1">
                ${['24H', '7D', '30D'].map(r => `
                  <button type="button" data-basket-range="${r}" class="px-2.5 h-8 rounded-md text-xs font-semibold tnum ${state.basketChartRange === r ? 'bg-basalt text-mint border border-mint/40' : 'text-ash hover:text-parchment'}">${r}</button>
                `).join('')}
              </div>
              <button type="button" id="toggle-basket-table" class="px-3 h-10 rounded-lg bg-obsidian/80 border border-ash/25 hover:border-mint text-xs font-medium text-parchment">
                ${state.basketChartAsTable ? 'View chart' : 'View table'}
              </button>
            </div>
          </div>

          ${state.basketChartAsTable ? `
            <div class="overflow-x-auto bg-obsidian/60 rounded-lg border border-ash/20">
              <table class="w-full text-left border-collapse text-xs sm:text-sm tnum">
                <thead>
                  <tr class="border-b border-ash/20 text-ash">
                    <th class="py-2.5 px-4">Time</th>
                    <th class="py-2.5 px-3 text-right">Real value (HYPE)</th>
                    <th class="py-2.5 px-3 text-right">Pool price (HYPE)</th>
                    <th class="py-2.5 px-4 text-right">Gap</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-ash/15">
                  ${rows.map(r => `
                    <tr>
                      <td class="py-2 px-4 text-ash">${r.label}</td>
                      <td class="py-2 px-3 text-right text-mint font-medium">${r.val.toFixed(2)}</td>
                      <td class="py-2 px-3 text-right text-parchment">${r.pool.toFixed(2)}</td>
                      <td class="py-2 px-4 text-right">${renderGapText(r.gap)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : `
            <div class="bg-obsidian/70 rounded-lg border border-parchment/10 p-3 sm:p-4">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
                <div class="flex items-center gap-4">
                  <span class="inline-flex items-center gap-1.5 text-mint"><span class="w-3 h-0.5 bg-mint inline-block"></span>Value per share</span>
                  <span class="inline-flex items-center gap-1.5 text-parchment/80"><span class="w-3 h-0.5 border-t border-dashed border-parchment inline-block"></span>Pool price</span>
                </div>
                <div id="basket-chart-readout" class="tnum text-xs text-parchment bg-basalt/90 px-2.5 py-1 rounded border border-ash/25">
                  ${last.label}: Value ${last.val.toFixed(2)} · Pool ${last.pool.toFixed(2)} HYPE (${last.gap >= 0 ? '+' : ''}${last.gap}%)
                </div>
              </div>
              <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto max-h-[260px] select-none" role="img" aria-label="${b.symbol} value per share chart">
                <defs>
                  <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#6EF2C4" stop-opacity="0.25"/>
                    <stop offset="100%" stop-color="#6EF2C4" stop-opacity="0.0"/>
                  </linearGradient>
                </defs>
                ${yTicks.map(t => `
                  <line x1="${padL}" y1="${t.y}" x2="${W - padR}" y2="${t.y}" stroke="#8C9690" stroke-opacity="0.16" stroke-width="1"/>
                  <text x="${padL - 8}" y="${Number(t.y) + 4}" text-anchor="end" fill="#8C9690"  font-size="11">${t.v.toFixed(2)}</text>
                `).join('')}
                ${rows.map((r, i) => (i === 0 || i === Math.floor(rows.length / 2) || i === rows.length - 1 || i % 3 === 0) ? `
                  <text x="${xOf(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#8C9690"  font-size="11">${r.label}</text>
                ` : '').join('')}
                <path d="${areaPath}" fill="url(#${gradId})"/>
                <polyline points="${poolPts}" fill="none" stroke="#F3ECE0" stroke-opacity="0.7" stroke-width="1.6" stroke-dasharray="5 4"/>
                <polyline points="${valPts}" fill="none" stroke="#6EF2C4" stroke-width="2.2" stroke-linejoin="round"/>
                ${rows.map((r, i) => {
                  const cx = xOf(i).toFixed(1);
                  const cy = yOf(r.val).toFixed(1);
                  const txt = `${r.label}: Value ${r.val.toFixed(2)} · Pool ${r.pool.toFixed(2)} HYPE (${r.gap >= 0 ? '+' : ''}${r.gap}%)`;
                  return `
                    <g class="basket-hit-group cursor-pointer" data-basket-readout="${txt.replace(/"/g, '&quot;')}">
                      <circle cx="${cx}" cy="${cy}" r="4" fill="#6EF2C4" stroke="#0C0F0E" stroke-width="1.8" opacity="${i === rows.length - 1 ? '1' : '0.35'}"/>
                      <rect x="${(Number(cx) - 18).toFixed(1)}" y="${padT}" width="36" height="${plotH}" fill="transparent"/>
                    </g>
                  `;
                }).join('')}
              </svg>
            </div>
          `}
        </section>

        <!-- Weights + Risks -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section class="lg:col-span-7 card-surface p-6 space-y-4">
            <h2 class="font-display text-xl font-normal text-parchment">Basket <em class="italic">weights</em></h2>
            ${renderWeightBar(b.weights, false)}
            <table class="w-full text-left border-collapse tnum">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-2 pr-3">Asset</th>
                  <th class="py-2 px-3 text-right">Weight</th>
                  <th class="py-2 pl-3 text-right">Value / share</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15">
                ${b.weights.map(w => `
                  <tr>
                    <td class="py-2.5 pr-3 font-medium text-parchment">
                      <span class="inline-flex items-center gap-2">
                        <span class="w-2.5 h-2.5 rounded-xs" style="background-color:${w.color};"></span>
                        ${w.sym}
                      </span>
                    </td>
                    <td class="py-2.5 px-3 text-right">${w.pct}%</td>
                    <td class="py-2.5 pl-3 text-right">${((b.valuePerShare * w.pct) / 100).toFixed(2)} HYPE</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </section>

          <section class="lg:col-span-5 card-surface p-6 border-amberMuted/45 space-y-3">
            <div class="text-xs font-semibold text-amberMuted uppercase tracking-wider">Basket risks</div>
            <ul class="space-y-2.5 text-sm text-parchment/90 list-disc pl-5">
              <li><strong class="text-parchment">Stock tokens are not the stocks.</strong> Their issuers can freeze, pause, or change them without notice.</li>
              <li><strong class="text-parchment">No krater attached.</strong> Trading this basket does not feed its holdings or deepen its pool automatically.</li>
              <li>Pool price can drift above or below real basket value during fast market moves.</li>
              <li>No company or person named in a stock token endorses Montra or Krater.</li>
            </ul>
          </section>
        </div>
      </div>
    `;
  }

  // ============================================================
  // VIEW 7 (ROUND 3): PORTFOLIO
  // ============================================================
  function renderPortfolioView() {
    const mode = state.portfolioPreview;
    const stateSwitcher = !SHOW_DEV_TOOLS ? '' : `
      <div class="card-surface p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <span class="text-xs text-ash">Preview portfolio state:</span>
        <div class="flex flex-wrap gap-1.5" role="group" aria-label="Preview portfolio state">
          ${[
            { id: 'filled', label: 'Filled wallet' },
            { id: 'empty', label: 'Connected (empty)' },
            { id: 'disconnected', label: 'Not connected' }
          ].map(m => `
            <button type="button" data-portfolio-mode="${m.id}" class="px-3 h-8 rounded-lg text-xs font-medium ${mode === m.id ? 'bg-terracotta text-obsidian font-semibold' : 'bg-obsidian border border-ash/25 text-ash hover:text-parchment'}">${m.label}</button>
          `).join('')}
        </div>
      </div>
    `;

    if (mode === 'disconnected') {
      return `
        <div class="space-y-6">
          <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Your <em class="italic">portfolio</em></h1>
          ${stateSwitcher}
          <div class="max-w-lg mx-auto card-surface p-8 text-center space-y-5">
            <div class="flex justify-center">${renderVesselSVG({ fillPct: 25, state: 'filling', size: 96 })}</div>
            <div class="space-y-1.5">
              <h2 class="font-display text-2xl font-normal text-parchment">Connect a wallet to see your holdings</h2>
              <p class="text-sm text-ash">View token balances, claimable holder fees, basket share contents, and kraters you launched. No projected earnings are shown.</p>
            </div>
            <button type="button" id="portfolio-connect-btn" class="px-6 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">
              Connect wallet
            </button>
          </div>
        </div>
      `;
    }

    if (mode === 'empty') {
      return `
        <div class="space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Your <em class="italic">portfolio</em></h1>
              <p class="text-xs text-ash mt-1 tnum">Wallet: ${state.walletAddress} · Sample preview</p>
            </div>
          </div>
          ${stateSwitcher}
          <div class="max-w-lg mx-auto card-surface p-8 text-center space-y-5">
            <div class="flex justify-center">${renderVesselSVG({ fillPct: 0, state: 'filling', size: 96 })}</div>
            <div class="space-y-1.5">
              <h2 class="font-display text-2xl font-normal text-parchment">No Krater holdings yet</h2>
              <p class="text-sm text-ash">This wallet holds no Krater tokens, basket shares, or launched kraters on Elysium.</p>
            </div>
            <div class="flex flex-wrap justify-center gap-3">
              <button type="button" data-nav="explore" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">Explore kraters</button>
              <button type="button" data-nav="launch" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">Launch a token</button>
            </div>
          </div>
        </div>
      `;
    }

    // Filled state
    const holdings = [
      { id: 'olive', name: 'Olive Cat', sym: 'OLIVE', bal: '420.0', valHype: 18.90, claimable: state.claimedRewards.olive ? 0 : 0.42 },
      { id: 'marble', name: 'Marble Protocol', sym: 'MRBL', bal: '115.0', valHype: 8.05, claimable: state.claimedRewards.marble ? 0 : 0.18 },
      { id: 'agora', name: 'Agora Commons', sym: 'AGORA', bal: '60.0', valHype: 5.70, claimable: state.claimedRewards.agora ? 0 : 0.09 }
    ];
    const totalClaimable = holdings.reduce((s, h) => s + h.claimable, 0);

    const basketHoldings = [
      { kraterId: 'olive', name: 'Olive Grove', sym: 'GROVE', shares: 4.20, valPerShare: 1.42, weights: KRATERS[0].weights },
      { kraterId: 'marble', name: 'Quarry Index', sym: 'QRY', shares: 2.50, valPerShare: 2.18, weights: KRATERS[1].weights }
    ];

    const launchedByMe = [KRATERS[0], ...KRATERS.filter(k => k.id.startsWith('custom-'))];

    return `
      <div class="space-y-8">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Your <em class="italic">portfolio</em></h1>
            <p class="text-xs text-ash mt-1 tnum">Wallet: ${state.walletAddress} · Actual balances only, no projected earnings</p>
          </div>
          <button type="button" data-nav="launch" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm self-start sm:self-auto">
            Launch a token
          </button>
        </div>

        ${stateSwitcher}

        <!-- Summary Totals -->
        <section class="grid grid-cols-1 sm:grid-cols-3 gap-6 border-b border-ash/20 pb-6">
          <div class="space-y-1">
            <div class="text-xs text-ash">Token holdings value</div>
            <div class="kpi-figure text-3xl text-parchment">32.65 HYPE</div>
            <div class="text-xs text-ash">Across 3 tokens</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Basket shares value</div>
            <div class="kpi-figure text-3xl text-parchment">11.41 HYPE</div>
            <div class="text-xs text-ash">2 baskets held</div>
          </div>
          <div class="space-y-1">
            <div class="text-xs text-ash">Holder rewards ready to claim</div>
            <div class="kpi-figure text-3xl text-mint">${totalClaimable.toFixed(2)} HYPE</div>
            <div class="text-xs text-ash">From past trades already settled</div>
          </div>
        </section>

        <!-- 1. Token Holdings & Claimable Rewards -->
        <section class="card-surface overflow-hidden">
          <div class="p-5 border-b border-ash/15 flex items-center justify-between gap-3">
            <h2 class="font-display text-xl font-normal text-parchment">Token holdings &amp; <em class="italic">holder rewards</em></h2>
            <span class="text-xs text-ash">60% of post-Montra fees go to holders</span>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[560px]">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-3 px-5">Token</th>
                  <th class="py-3 px-3 text-right">Balance</th>
                  <th class="py-3 px-3 text-right">Value</th>
                  <th class="py-3 px-3 text-right">Ready to claim</th>
                  <th class="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15 tnum">
                ${holdings.map(h => `
                  <tr>
                    <td class="py-3.5 px-5 font-medium text-parchment">
                      <button type="button" data-open-krater="${h.id}" class="hover:text-mint transition-colors text-left">${h.name} <span class="text-ash text-xs">${h.sym}</span></button>
                    </td>
                    <td class="py-3.5 px-3 text-right">${h.bal} ${h.sym}</td>
                    <td class="py-3.5 px-3 text-right">${h.valHype.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-3 text-right font-semibold ${h.claimable > 0 ? 'text-mint' : 'text-ash'}">${h.claimable.toFixed(2)} HYPE</td>
                    <td class="py-3.5 px-5 text-right">
                      ${h.claimable > 0
                        ? `<button type="button" data-claim-reward="${h.id}" class="px-3.5 h-9 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-xs">Claim ${h.claimable.toFixed(2)} HYPE</button>`
                        : `<span class="text-xs text-ash">Claimed</span>`
                      }
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>

        <!-- 2. Basket Shares & What They Hold -->
        <section class="space-y-4">
          <h2 class="font-display text-2xl font-normal text-parchment">Basket shares &amp; <em class="italic">what they hold</em></h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            ${basketHoldings.map(bh => {
              const totalV = bh.shares * bh.valPerShare;
              return `
                <article class="card-surface p-5 space-y-4">
                  <div class="flex items-start justify-between gap-3">
                    <div>
                      <h3 class="font-display text-xl font-normal text-parchment">${bh.name} <span class="font-sans text-xs text-ash">${bh.sym}</span></h3>
                      <div class="text-xs text-ash tnum mt-0.5">${bh.shares.toFixed(2)} shares · ${bh.valPerShare.toFixed(2)} HYPE/share</div>
                    </div>
                    <div class="kpi-figure text-2xl text-parchment">${totalV.toFixed(2)} HYPE</div>
                  </div>
                  ${renderWeightBar(bh.weights, false)}
                  <div class="grid grid-cols-2 gap-2 text-xs tnum bg-obsidian/65 p-3 rounded-lg border border-ash/15">
                    ${bh.weights.map(w => `
                      <div class="flex justify-between gap-2">
                        <span class="text-ash">${w.sym} (${w.pct}%)</span>
                        <span class="text-parchment">${((totalV * w.pct) / 100).toFixed(2)} HYPE</span>
                      </div>
                    `).join('')}
                  </div>
                  <button type="button" data-open-krater="${bh.kraterId}" class="w-full h-10 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-xs font-medium text-parchment hover:text-mint">
                    Open ${bh.name} krater
                  </button>
                </article>
              `;
            }).join('')}
          </div>
        </section>

        <!-- 3. Kraters I Launched + 4. Recent Activity -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section class="lg:col-span-6 card-surface p-5 space-y-4">
            <h2 class="font-display text-xl font-normal text-parchment">Kraters <em class="italic">I launched</em></h2>
            <div class="divide-y divide-ash/15">
              ${launchedByMe.map(k => `
                <div class="py-3 flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3 min-w-0">
                    ${renderVesselSVG({ fillPct: Math.round((k.fillCurrent / k.fillTarget) * 100), state: k.state, size: 28 })}
                    <div class="min-w-0">
                      <div class="text-sm font-semibold text-parchment truncate">${k.name} (${k.symbol})</div>
                      <div class="text-xs text-ash tnum">${k.fillCurrent.toFixed(1)}/${k.fillTarget.toFixed(0)} HYPE · Pool ${k.poolDepthHype.toFixed(1)} HYPE</div>
                    </div>
                  </div>
                  <button type="button" data-open-krater="${k.id}" class="px-3 h-9 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium text-parchment shrink-0">Open</button>
                </div>
              `).join('')}
            </div>
          </section>

          <section class="lg:col-span-6 card-surface p-5 space-y-4">
            <h2 class="font-display text-xl font-normal text-parchment">Recent <em class="italic">activity</em></h2>
            <div class="divide-y divide-ash/15">
              ${state.portfolioActivity.map(act => `
                <div class="py-3 flex items-start justify-between gap-3 text-xs">
                  <div class="space-y-0.5">
                    <span class="px-2 py-0.5 rounded bg-obsidian border border-ash/20 text-[11px] font-medium text-mint">${act.type}</span>
                    <div class="text-sm text-parchment mt-1">${act.desc}</div>
                  </div>
                  <div class="text-right shrink-0 tnum text-ash">
                    <div>${act.time}</div>
                    <button type="button" data-copy="${act.tx}" data-copy-label="Tx hash copied." class="text-mint hover:underline mt-0.5">${act.tx}</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </section>
        </div>
      </div>
    `;
  }

  // ============================================================
  // VIEW 8 (ROUND 3): HOW IT WORKS (Pinned Vessel Story + Table + Glossary)
  // ============================================================
  function renderHowItWorksView() {
    const chapters = [
      {
        id: 'launch', num: '01', title: 'Launch',
        fill: 10, vState: 'filling', eruptHour: 0,
        vesselCaption: 'Seed: 4+ HYPE · Half to basket, half to locked pool',
        body: 'A creator picks a token name, a basket mix (their token, HYPE, and optional stock tokens), and a seed of at least 4 HYPE. All in one transaction, half the seed fills the basket and half locks into the basket’s trading pool. The creator receives zero tokens from the launch itself.'
      },
      {
        id: 'trade', num: '02', title: 'Trade',
        fill: 42, vState: 'filling', eruptHour: 0,
        vesselCaption: '4.2 of 10 HYPE · Fees flowing from Montra trades',
        body: 'People buy and sell the token on Montra. Every trade pays the fixed trading fee chosen at launch (1%, 2%, 3%, or 5%). '
      },
      {
        id: 'fill', num: '03', title: 'Fill',
        fill: 82, vState: 'filling', eruptHour: 0,
        vesselCaption: '8.2 of 10 HYPE · 60% holders, 40% krater',
        body: 'After Montra takes its 20% share of the fee, 60% goes straight to token holders to claim anytime, and 40% pours into the krater vessel. Neither Krater nor the creator takes a cut.'
      },
      {
        id: 'erupt', num: '04', title: 'Erupt',
        fill: 100, vState: 'full', eruptHour: 0,
        vesselCaption: '10.0 of 10 HYPE · Ready to erupt over 24h+',
        body: 'The krater is full when it holds half of what the launch seed was (10 HYPE in this example). Anyone can then start an eruption. Instead of dumping everything in one block, the contract pays out slowly, over about a day or longer, checking recent price readings before each slice.'
      },
      {
        id: 'feed', num: '05', title: 'Feed',
        fill: 100, vState: 'erupting', eruptHour: 10,
        vesselCaption: 'Hour 10 of 24 · Feed stream buying basket assets',
        body: 'Half of every eruption is FEED. It buys more of the underlying assets directly into the basket without minting new basket shares—so every existing share holds slightly more of the underlying mix.'
      },
      {
        id: 'deepen', num: '06', title: 'Deepen',
        fill: 100, vState: 'erupting', eruptHour: 20,
        vesselCaption: 'Hour 20 of 24 · Deepen stream locking pool liquidity',
        body: 'The other half is DEEPEN. It adds permanent liquidity to the basket’s trading pool. Over time, repeated eruptions make the basket easier to trade with less slippage.'
      }
    ];

    const activeCh = chapters[state.howStep] || chapters[0];

    const permissions = [
      { action: 'Launch a token + basket', creator: 'Yes', team: 'Yes (same as anyone)', holders: 'Yes', anyone: 'Yes' },
      { action: 'Withdraw locked pool liquidity', creator: 'No', team: 'No', holders: 'No', anyone: 'No' },
      { action: 'Change fee split or raise fee', creator: 'No', team: 'No', holders: 'No', anyone: 'No' },
      { action: 'Claim 60% holder fee share', creator: 'Only if holding', team: 'Only if holding', holders: 'Yes', anyone: 'No' },
      { action: 'Trigger eruption when vessel is full', creator: 'Yes', team: 'Yes', holders: 'Yes', anyone: 'Yes' },
      { action: 'Pause, upgrade, or freeze Krater contracts', creator: 'No', team: 'No (ownerless)', holders: 'No', anyone: 'No' }
    ];

    const glossary = [
      { term: 'Krater', def: 'The ownerless smart contract pot that collects 40% of post-Montra trading fees until it holds half the launch seed and can erupt.' },
      { term: 'Seed', def: 'The HYPE put in at launch (minimum 4 HYPE). Half buys the initial basket holdings and half locks into the trading pool.' },
      { term: 'Basket share', def: 'A token representing a proportional slice of everything held inside the basket (the new token, HYPE, and any stock tokens).' },
      { term: 'Real value vs. pool price', def: 'Real value is what the assets inside one share are worth right now. Pool price is what the basket’s pool charges right now.' },
      { term: 'Feed', def: 'Half of each eruption. Buys more tokens into the basket without creating new shares.' },
      { term: 'Deepen', def: 'The other half of each eruption. Adds permanent liquidity to the basket’s trading pool.' },
      { term: 'Locked liquidity', def: 'Pool liquidity held by the contract with no withdrawal function. Its HYPE value still moves with market prices.' },
      { term: 'Price recorder', def: 'A wallet that records prices on-chain. Krater needs readings in at least 4 of the last 6 ten-minute periods. At least two independent recorders must run before Krater goes live.' },
      { term: 'Stock token', def: 'A third-party token tracking a stock or index (like EQTSLA or wSPYx). It is not the real stock, and its issuer can freeze it.' }
    ];

    return `
      <div class="space-y-14">
        <!-- Header -->
        <section class="max-w-2xl space-y-3">
          <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">How <em class="italic">Krater</em> works</h1>
          <p class="text-base text-parchment/80 leading-relaxed">
            Click or step through each stage to watch the Vessel move from launch seed to 24-hour eruption.
          </p>
        </section>

        <!-- Scrolling Story with Pinned Vessel -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <!-- Pinned Vessel Panel -->
          <div class="lg:col-span-5 lg:sticky lg:top-28 card-surface p-6 flex flex-col items-center gap-4">
            <div class="w-full flex items-center justify-between">
              <span class="font-display italic text-sm text-ash">Stage ${activeCh.num} of 06</span>
              ${renderStateBadge(activeCh.vState, activeCh.eruptHour)}
            </div>
            <div class="w-full max-w-[300px] sm:max-w-[340px] [&>svg]:w-full [&>svg]:h-auto">
              ${renderVesselSVG({ fillPct: activeCh.fill, state: activeCh.vState, size: 420, eruptHour: activeCh.eruptHour })}
            </div>
            <div class="w-full bg-obsidian/70 rounded-lg p-3.5 border border-ash/20 space-y-1 text-center">
              <div class="font-display text-xl font-normal text-parchment">${activeCh.title}</div>
              <div class="tnum text-xs text-mint">${activeCh.vesselCaption}</div>
            </div>
            <div class="w-full flex gap-2">
              <button type="button" id="how-prev-btn" ${state.howStep === 0 ? 'disabled' : ''} class="flex-1 h-10 rounded-lg bg-obsidian border border-ash/30 text-xs font-medium text-parchment disabled:opacity-40">Previous</button>
              <button type="button" id="how-next-btn" ${state.howStep === chapters.length - 1 ? 'disabled' : ''} class="flex-1 h-10 rounded-lg bg-terracotta text-obsidian font-semibold text-xs disabled:opacity-40">Next stage</button>
            </div>
          </div>

          <!-- 6 Story Chapters -->
          <div class="lg:col-span-7 space-y-4">
            ${chapters.map((ch, idx) => `
              <button type="button" data-how-step="${idx}" class="w-full text-left card-surface-interactive p-5 sm:p-6 space-y-2 ${state.howStep === idx ? 'border-mint/55' : ''}">
                <div class="flex items-baseline gap-3">
                  <span class="font-display italic text-xl ${state.howStep === idx ? 'text-terracotta' : 'text-ash'}">${ch.num}</span>
                  <h2 class="font-display text-2xl font-normal text-parchment">${ch.title}</h2>
                </div>
                <p class="text-sm text-parchment/85 leading-relaxed">${ch.body}</p>
              </button>
            `).join('')}
          </div>
        </section>

        <div class="greek-key-divider" aria-hidden="true"></div>

        <!-- Who can do what -->
        <section class="space-y-4" aria-labelledby="how-perms-heading">
          <div>
            <h2 id="how-perms-heading" class="font-display text-3xl sm:text-4xl font-normal text-parchment">Who can do <em class="italic">what</em></h2>
            <p class="text-sm text-ash mt-1">Krater contracts have no owner key. Nobody can change the rules after launch.</p>
          </div>
          <div class="card-surface overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-3.5 px-5">Action</th>
                  <th class="py-3.5 px-3">Creator</th>
                  <th class="py-3.5 px-3">Krater team</th>
                  <th class="py-3.5 px-3">Holders</th>
                  <th class="py-3.5 px-5">Anyone</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15">
                ${permissions.map(p => {
                  const fmt = val => `<span class="${val.startsWith('Yes') ? 'text-mint font-medium' : val.startsWith('No') ? 'text-ash' : 'text-parchment'}">${val}</span>`;
                  return `
                    <tr>
                      <td class="py-3.5 px-5 font-medium text-parchment">${p.action}</td>
                      <td class="py-3.5 px-3">${fmt(p.creator)}</td>
                      <td class="py-3.5 px-3">${fmt(p.team)}</td>
                      <td class="py-3.5 px-3">${fmt(p.holders)}</td>
                      <td class="py-3.5 px-5">${fmt(p.anyone)}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </section>

        <!-- Plain-English Glossary -->
        <section class="space-y-4" aria-labelledby="how-glossary-heading">
          <h2 id="how-glossary-heading" class="font-display text-3xl sm:text-4xl font-normal text-parchment">Plain-English <em class="italic">glossary</em></h2>
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${glossary.map(g => `
              <div class="card-surface p-5 space-y-1.5">
                <h3 class="font-display text-lg font-normal text-parchment">${g.term}</h3>
                <p class="text-xs sm:text-sm text-ash leading-relaxed">${g.def}</p>
              </div>
            `).join('')}
          </div>
        </section>
      </div>
    `;
  }

  // ============================================================
  // VIEW 9 (ROUND 4): RISKS
  // ============================================================
  function renderRisksView() {
    const risks = [
      {
        title: 'You can lose all the money you put in',
        what: 'Tokens, basket shares, and launch seed HYPE can drop to zero. Markets on Elysium move fast and liquidity can dry up.',
        who: 'Anyone who buys a token, buys basket shares, or spends HYPE to launch a krater.',
        doAbout: 'We never promise returns or prices, we show real value next to pool price on every screen, and we require three explicit confirmations before any launch.'
      },
      {
        title: 'If nobody trades, the krater never fills',
        what: 'The krater only fills from trading fees on the token. If trading stops, the vessel stays at its current level and never erupts.',
        who: 'Token holders and basket share holders expecting future feeds or deeper liquidity.',
        doAbout: 'We never show predicted eruption dates or countdown timers—only the current HYPE in the vessel and how much trading volume is still needed.'
      },
      {
        title: 'Large holders get most of a feed',
        what: 'When a krater erupts and feeds the basket, every share gains proportionally. Whoever holds the most basket shares at that moment receives the largest slice, even if they bought about half an hour earlier.',
        who: 'Smaller basket holders when one wallet or creator holds a large share of supply.',
        doAbout: 'Every Krater page shows a "Who holds shares" breakdown (Locked pool, Creator, Others) and Explore surfaces warning chips like "Creator holds 12% of shares".'
      },
      {
        title: 'Payouts can be delayed',
        what: 'Eruptions pay out slowly, over about a day or longer, and pause automatically whenever price readings are stale or a pool is too thin.',
        who: 'Basket holders and traders waiting for an active eruption to finish.',
        doAbout: 'The Vessel switches clearly to an amber Waiting state with the plain-English reason shown right beside it and on the Network status page.'
      },
      {
        title: 'A frozen stock token can hold up payouts for weeks',
        what: 'Stock tokens like EQTSLA, EQSPCX, wNVDAx, wSPYx, or wQQQx are issued by third parties, not the underlying companies. An issuer can freeze transfers or change terms.',
        who: 'Any krater or basket that includes one or more stock tokens.',
        doAbout: 'We label stock-token baskets clearly on Launch and Krater pages, let launchers pick a HYPE-only mix with zero stock tokens, and after 14 days without a full feed, feeds can leave a frozen token out. If no token can be bought, the money is stuck for good.'
      },
      {
        title: 'A creator may recover part of the seed by trading if nobody independent records prices',
        what: 'If independent price recorders go offline and only one party controls price updates, a launch could be gamed to extract value from the starting basket.',
        who: 'Early buyers of a newly launched token or basket during a recorder outage.',
        doAbout: 'Krater will not go live until at least two independent people record prices. The contract needs readings in 4 of the last 6 ten-minute periods, but it cannot tell who is independent.'
      },
      {
        title: 'Contracts are not audited yet',
        what: 'Smart contracts can contain bugs that lead to permanent loss of funds. Because Krater contracts have no owner, nobody can patch a live contract or reverse transactions.',
        who: 'Every user interacting with Krater contracts.',
        doAbout: 'We keep a permanent banner ("Preview. Not live and not audited.") at the top of every page and list audit status plainly in Docs.'
      },
      {
        title: 'Some countries may not be allowed to use stock tokens',
        what: 'Local laws or third-party issuer rules may restrict residents of certain jurisdictions from holding or trading tokenized stocks.',
        who: 'Users in restricted regions interacting with baskets containing stock tokens.',
        doAbout: 'We remind users plainly before launch and on basket pages, and offer a "Just my token + HYPE" pack with no stock tokens.'
      }
    ];

    return `
      <div class="space-y-8">
        <section class="max-w-3xl space-y-3">
          <div class="inline-flex items-center gap-2 px-3 py-1 rounded-md border border-amberMuted/45 bg-amberMuted/10 text-amberMuted text-xs font-medium">
            Plain-English risk guide · Not legal advice
          </div>
          <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">What can go <em class="italic">wrong</em></h1>
          <p class="text-base text-parchment/80 leading-relaxed">
            Read these eight risks before you buy a token, hold a basket, or spend HYPE to launch a krater. Every risk below is written in plain words—not buried in fine print.
          </p>
        </section>

        <section class="grid grid-cols-1 md:grid-cols-2 gap-5">
          ${risks.map((r, i) => `
            <article class="card-surface p-6 space-y-4 border-parchment/15">
              <div class="flex items-baseline gap-3">
                <span class="font-display italic text-lg text-amberMuted shrink-0">0${i + 1}</span>
                <h2 class="font-display text-xl font-normal text-parchment leading-snug">${r.title}</h2>
              </div>
              <div class="space-y-3 text-sm leading-relaxed">
                <div>
                  <div class="text-[11px] uppercase tracking-wider text-ash font-medium">What can happen</div>
                  <p class="text-parchment/90 mt-0.5">${r.what}</p>
                </div>
                <div>
                  <div class="text-[11px] uppercase tracking-wider text-ash font-medium">Who it affects</div>
                  <p class="text-parchment/80 mt-0.5">${r.who}</p>
                </div>
                <div class="pt-2 border-t border-ash/15">
                  <div class="text-[11px] uppercase tracking-wider text-mint font-medium">What we do about it</div>
                  <p class="text-parchment/85 mt-0.5">${r.doAbout}</p>
                </div>
              </div>
            </article>
          `).join('')}
        </section>
      </div>
    `;
  }

  // ============================================================
  // VIEW 10 (ROUND 4): NETWORK STATUS
  // ============================================================
  function renderNetworkStatusView() {
    const mode = state.statusMode;
    const bannerMeta = {
      good: { label: 'All good', color: 'text-mint border-mint/45 bg-mint/10', desc: 'Sample status: 4 of 4 price recorders are online. All listed tokens have at least 4 of 6 recent periods recorded.' },
      delayed: { label: 'Delayed', color: 'text-amberMuted border-amberMuted/45 bg-amberMuted/10', desc: 'Sample status: 3 of 4 price recorders are online. EQTSLA readings are delayed; affected kraters are paused in Waiting state.' },
      attention: { label: 'Needs attention', color: 'text-redMuted border-redMuted/45 bg-redMuted/10', desc: 'Sample status: 1 of 4 price recorders online. New launches and eruptions are paused automatically until at least 4 of 6 periods resume.' }
    }[mode];

    const recorders = [
      { name: 'Recorder A (sample)', addr: '0x11a0...8c21', online: true, last: '1m ago', count: '6 / 6' },
      { name: 'Recorder B (sample)', addr: '0x44f9...2b08', online: mode !== 'attention', last: mode === 'attention' ? '34m ago' : '2m ago', count: mode === 'attention' ? '2 / 6' : '6 / 6' },
      { name: 'Recorder C (sample)', addr: '0x77c2...9e44', online: mode !== 'attention', last: mode === 'attention' ? '41m ago' : '3m ago', count: mode === 'attention' ? '1 / 6' : '5 / 6' },
      { name: 'Recorder D (sample)', addr: '0x99d1...5a12', online: mode === 'good', last: mode === 'good' ? '2m ago' : '28m ago', count: mode === 'good' ? '6 / 6' : '3 / 6' }
    ];

    const tokenReadings = [
      { sym: 'HYPE', last: '1m ago', slots: [1,1,1,1,1,1] },
      { sym: 'wSPYx', last: '2m ago', slots: [1,1,1,1,1,1] },
      { sym: 'wNVDAx', last: '2m ago', slots: [1,1,1,1,1,1] },
      { sym: 'wQQQx', last: '4m ago', slots: mode === 'attention' ? [1,1,0,0,0,0] : [1,1,1,1,1,0] },
      { sym: 'EQTSLA', last: mode === 'good' ? '3m ago' : '24m ago', slots: mode === 'good' ? [1,1,1,1,1,1] : [1,1,1,0,0,0] },
      { sym: 'EQSPCX', last: mode === 'attention' ? '31m ago' : '5m ago', slots: mode === 'attention' ? [1,0,0,0,0,0] : [1,1,1,1,0,1] },
      { sym: 'KNTQ', last: '6m ago', slots: [1,1,1,1,0,1] }
    ];

    const waitingKraters = KRATERS.filter(k => k.state === 'waiting' || (mode !== 'good' && k.id === 'olive'));

    return `
      <div class="space-y-8">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Network <em class="italic">status</em></h1>
            <p class="text-sm text-ash mt-1">A preview of how price readings will be shown. No recorder is running yet.</p>
          </div>
          ${SHOW_DEV_TOOLS ? `
          <div class="inline-flex rounded-lg bg-basalt border border-ash/25 p-1" role="group" aria-label="Preview network state">
            ${[
              { id: 'good', label: 'All good' },
              { id: 'delayed', label: 'Delayed' },
              { id: 'attention', label: 'Needs attention' }
            ].map(m => `
              <button type="button" data-status-mode="${m.id}" class="px-3 h-8 rounded-md text-xs font-medium ${mode === m.id ? 'bg-terracotta text-obsidian font-semibold' : 'text-ash hover:text-parchment'}">${m.label}</button>
            `).join('')}
          </div>
          ` : ''}
        </div>

        <!-- Overall State Banner -->
        <section class="card-surface p-5 sm:p-6 border ${bannerMeta.color} space-y-1.5">
          <div class="flex items-center gap-2.5">
            <span class="w-2.5 h-2.5 rounded-full ${mode === 'good' ? 'bg-mint' : mode === 'delayed' ? 'bg-amberMuted' : 'bg-redMuted'}"></span>
            <h2 class="font-display text-2xl font-normal text-parchment">${bannerMeta.label}</h2>
          </div>
          <p class="text-sm text-parchment/85">${bannerMeta.desc}</p>
        </section>

        <!-- Independent Price Recorders -->
        <section class="space-y-3">
          <h2 class="font-display text-2xl font-normal text-parchment">Price <em class="italic">recorders</em></h2>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            ${recorders.map(rec => `
              <div class="card-surface p-4 space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-semibold ${rec.online ? 'text-mint' : 'text-amberMuted'}">${rec.online ? '● Online' : '▲ Offline'}</span>
                  <span class="tnum text-xs text-ash">${rec.last}</span>
                </div>
                <div class="text-sm font-medium text-parchment">${rec.name}</div>
                <div class="flex items-center justify-between text-xs text-ash tnum pt-1 border-t border-ash/15">
                  <span>${rec.addr}</span>
                  <span>${rec.count} periods</span>
                </div>
              </div>
            `).join('')}
          </div>
        </section>

        <!-- 10-minute timeline for the past hour -->
        <section class="card-surface overflow-hidden">
          <div class="p-5 border-b border-ash/15 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
            <h2 class="font-display text-xl font-normal text-parchment">Last hour <em class="italic">price readings</em> (10-minute periods)</h2>
            <span class="text-xs text-ash">Needs at least 4 of 6 recorded to launch or erupt</span>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse min-w-[560px]">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-3 px-5">Token</th>
                  <th class="py-3 px-3">Last reading</th>
                  <th class="py-3 px-3">Past 60 minutes (-50m to Now)</th>
                  <th class="py-3 px-5 text-right">Status</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15 tnum">
                ${tokenReadings.map(tr => {
                  const count = tr.slots.reduce((a, b) => a + b, 0);
                  const ok = count >= 4;
                  return `
                    <tr>
                      <td class="py-3 px-5 font-semibold text-parchment">${tr.sym}</td>
                      <td class="py-3 px-3 text-ash">${tr.last}</td>
                      <td class="py-3 px-3">
                        <div class="flex items-center gap-1.5" role="img" aria-label="${count} of 6 periods recorded">
                          ${tr.slots.map((s, idx) => `<span class="w-7 h-3 rounded-xs ${s ? 'bg-mint' : 'bg-amberMuted/35 border border-amberMuted/60'}" title="${50 - idx * 10}m ago: ${s ? 'Recorded' : 'Missed'}"></span>`).join('')}
                        </div>
                      </td>
                      <td class="py-3 px-5 text-right font-medium ${ok ? 'text-mint' : 'text-amberMuted'}">${count}/6 · ${ok ? 'Ready' : 'Waiting'}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </section>

        <!-- Kraters Waiting -->
        <section class="space-y-3">
          <h2 class="font-display text-2xl font-normal text-parchment">Kraters with payouts <em class="italic">waiting</em></h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            ${waitingKraters.map(k => `
              <div class="card-surface p-5 flex items-center justify-between gap-4 border-amberMuted/40">
                <div class="flex items-center gap-3 min-w-0">
                  ${renderVesselSVG({ fillPct: 100, state: 'waiting', size: 64 })}
                  <div class="min-w-0 space-y-1">
                    <div class="text-sm font-semibold text-parchment truncate">${k.name} (${k.symbol})</div>
                    <div class="text-xs text-amberMuted">${k.waitReason || 'Waiting for 4 of 6 price readings on EQTSLA'}</div>
                  </div>
                </div>
                <button type="button" data-open-krater="${k.id}" class="px-3.5 h-9 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-xs font-medium text-parchment shrink-0">Inspect</button>
              </div>
            `).join('')}
          </div>
        </section>
      </div>
    `;
  }

  // ============================================================
  // VIEW 11 (ROUND 4): DOCS, FAQ, TERMS & PRIVACY TEMPLATES
  // ============================================================
  function renderDocsView() {
    const sec = state.docsSection;
    const q = state.docsSearch.trim().toLowerCase();

    const navItems = [
      { id: 'overview', label: 'Overview' },
      { id: 'contracts', label: 'Contract addresses' },
      { id: 'audit', label: 'Audit status' },
      { id: 'fees', label: 'Fee table' },
      { id: 'faq', label: 'FAQ' },
      { id: 'terms', label: 'Terms (Draft)' },
      { id: 'privacy', label: 'Privacy (Draft)' }
    ];

    const faqs = [
      { q: 'Does Krater have its own protocol coin?', a: 'No. This version of Krater has no Krater token.' },
      { q: 'Can the creator pull the locked liquidity?', a: 'No. Half of the launch seed locks into the basket pool in a contract with no function to take it out. A creator may still get part of the seed back by trading if nobody independent records prices. See Risks.' },
      { q: 'Why did my launch fail?', a: 'Most failed launches happen because fewer than 4 of the last 6 price periods were recorded, a token price moved past your limit, or a smart wallet was used instead of an EOA wallet. A failed launch spends only gas.' },
      { q: 'Are stock tokens real shares of Tesla, SpaceX, or Nvidia?', a: 'No. Stock tokens are third-party tokens that track stock prices. Their issuers can freeze or change them, and none of those companies endorse Krater.' },
      { q: 'How long does an eruption take?', a: 'About a day or longer. Small baskets can take longer, and payouts wait when prices look wrong. Paying slowly keeps each buy small.' },
      { q: 'Is Krater part of Montra?', a: 'No. Krater is built on top of Montra on Elysium, and is independent of Montra.' }
    ];

    const filteredFaqs = q ? faqs.filter(f => (f.q + ' ' + f.a).toLowerCase().includes(q)) : faqs;

    const contractsList = [
      { name: 'KraterLauncher', addr: 'Not deployed' },
      { name: 'KraterPot (one for each launch)', addr: 'Not deployed' }
    ];

    let bodyHtml = '';
    if (sec === 'overview') {
      bodyHtml = `
        <div class="space-y-4">
          <h2 class="font-display text-3xl font-normal text-parchment">Krater <em class="italic">documentation</em></h2>
          <p class="text-sm text-parchment/85 leading-relaxed">
            Krater is a launch kit on Elysium built on top of Montra. In one transaction, anyone can launch a token paired with a basket holding that token, HYPE, and optional stock tokens.
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div class="sharp-well p-4 space-y-1">
              <div class="text-xs text-ash">Audit status</div>
              <div class="text-base font-semibold text-amberMuted">Not audited</div>
              <div class="text-xs text-ash">Contracts have no owner key and are currently in preview.</div>
            </div>
            <div class="sharp-well p-4 space-y-1">
              <div class="text-xs text-ash">Protocol &amp; creator fee</div>
              <div class="text-base font-semibold text-mint tnum">0% / 0%</div>
              <div class="text-xs text-ash">Post-Montra fees split 60% holders, 20% Feed, 20% Deepen.</div>
            </div>
          </div>
        </div>
      `;
    } else if (sec === 'contracts') {
      bodyHtml = `
        <div class="space-y-4">
          <h2 class="font-display text-3xl font-normal text-parchment">Contract <em class="italic">addresses</em></h2>
          <p class="text-xs text-amberMuted">Nothing is deployed yet. Addresses will be listed here after deployment.</p>
          <div class="divide-y divide-ash/15">
            ${contractsList.map(c => `
              <div class="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div class="text-sm font-medium text-parchment">${c.name}</div>
                  <div class="tnum text-xs text-ash">${c.addr}</div>
                </div>
                <button type="button" data-copy="${c.addr}" data-copy-label="${c.name} copied." class="px-3 h-9 rounded-lg bg-obsidian border border-ash/25 hover:border-mint text-xs font-medium text-parchment self-start sm:self-auto">Copy</button>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    } else if (sec === 'audit') {
      bodyHtml = `
        <div class="space-y-4">
          <div class="inline-flex items-center px-3 py-1 rounded bg-amberMuted/15 border border-amberMuted/45 text-amberMuted text-xs font-semibold">Not audited</div>
          <h2 class="font-display text-3xl font-normal text-parchment">Audit <em class="italic">status</em></h2>
          <p class="text-sm text-parchment/85 leading-relaxed">
            Krater smart contracts have <strong>not been audited</strong> yet. Do not deposit money you cannot afford to lose. When an independent review is completed, the full report and commit hash will be linked here.
          </p>
        </div>
      `;
    } else if (sec === 'fees') {
      bodyHtml = `
        <div class="space-y-4">
          <h2 class="font-display text-3xl font-normal text-parchment">Fee <em class="italic">table</em></h2>
          <p class="text-sm text-ash">Split per 100 HYPE traded, for each fee tier. Whoever triggers a payout gets a tip of 0.5% of what it spends, at most 0.005 HYPE. Trading basket shares costs a separate 0.30% pool fee.</p>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse tnum min-w-[520px]">
              <thead>
                <tr class="border-b border-ash/20 text-ash">
                  <th class="py-2.5 pr-3">Fee tier</th>
                  <th class="py-2.5 px-3 text-right">Montra (20%)</th>
                  <th class="py-2.5 px-3 text-right">Holders (60% rest)</th>
                  <th class="py-2.5 px-3 text-right">Feed (20% rest)</th>
                  <th class="py-2.5 pl-3 text-right">Deepen (20% rest)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ash/15">
                ${[1, 2, 3, 5].map(t => {
                  const m = t * 0.2;
                  const rest = t - m;
                  return `
                    <tr>
                      <td class="py-3 pr-3 font-semibold text-parchment">${t}%${t === 2 ? ' (default)' : ''}</td>
                      <td class="py-3 px-3 text-right text-ash">${m.toFixed(2)} HYPE</td>
                      <td class="py-3 px-3 text-right text-mint font-medium">${(rest * 0.6).toFixed(2)} HYPE</td>
                      <td class="py-3 px-3 text-right text-parchment">${(rest * 0.2).toFixed(2)} HYPE</td>
                      <td class="py-3 pl-3 text-right text-terracotta">${(rest * 0.2).toFixed(2)} HYPE</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (sec === 'faq') {
      bodyHtml = `
        <div class="space-y-4">
          <h2 class="font-display text-3xl font-normal text-parchment">Frequently asked <em class="italic">questions</em></h2>
          ${filteredFaqs.length === 0 ? `<p class="text-sm text-ash">No FAQ entries match "${esc(state.docsSearch)}".</p>` : `
            <div class="divide-y divide-ash/15">
              ${filteredFaqs.map(f => `
                <div class="py-4 space-y-1.5">
                  <h3 class="font-display text-lg font-normal text-parchment">${f.q}</h3>
                  <p class="text-sm text-ash leading-relaxed">${f.a}</p>
                </div>
              `).join('')}
            </div>
          `}
        </div>
      `;
    } else if (sec === 'terms') {
      bodyHtml = `
        <div class="space-y-4">
          <div class="inline-flex items-center px-3 py-1 rounded bg-amberMuted/15 border border-amberMuted/45 text-amberMuted text-xs font-semibold">Draft for lawyer</div>
          <h2 class="font-display text-3xl font-normal text-parchment">Terms of <em class="italic">Use</em></h2>
          <p class="text-sm text-parchment/85 leading-relaxed">
            This website is an interface to ownerless smart contracts on Elysium. By using it, you confirm you are legally permitted to use on-chain software in your jurisdiction, you understand the contracts are not audited, and you accept full responsibility for your wallet and transactions.
          </p>
          <p class="text-sm text-ash leading-relaxed">
            Krater is independent of Montra and is not endorsed by Montra or any issuer of stock tokens. Nothing on this site is investment, tax, or legal advice.
          </p>
        </div>
      `;
    } else if (sec === 'privacy') {
      bodyHtml = `
        <div class="space-y-4">
          <div class="inline-flex items-center px-3 py-1 rounded bg-amberMuted/15 border border-amberMuted/45 text-amberMuted text-xs font-semibold">Draft for lawyer</div>
          <h2 class="font-display text-3xl font-normal text-parchment">Privacy <em class="italic">Policy</em></h2>
          <p class="text-sm text-parchment/85 leading-relaxed">
            Krater does not ask for your name, email address, or account signup. Public blockchain data—such as wallet addresses and transactions you submit to Elysium—is permanently visible on-chain.
          </p>
          <p class="text-sm text-ash leading-relaxed">
            Your browser may contact RPC providers to load the interface. No personal data is sold or used for advertising.
          </p>
        </div>
      `;
    }

    return `
      <div class="space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Docs &amp; <em class="italic">FAQ</em></h1>
            <p class="text-sm text-ash mt-1">Contracts, fee math, audit status, and plain-language answers.</p>
          </div>
          <div class="sm:w-64">
            <label for="docs-search-input" class="sr-only">Search docs and FAQ</label>
            <input id="docs-search-input" type="search" value="${state.docsSearch.replace(/"/g, '&quot;')}" placeholder="Search FAQ..." class="w-full h-11 px-3.5 rounded-lg bg-basalt border border-ash/30 text-sm text-parchment placeholder:text-ash focus:border-mint" />
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <!-- Side Navigation -->
          <aside class="lg:col-span-3 card-surface p-3 space-y-1">
            ${navItems.map(item => `
              <button type="button" data-docs-sec="${item.id}" class="w-full text-left px-3.5 h-10 rounded-lg text-sm font-medium transition-colors ${sec === item.id ? 'bg-obsidian text-mint border border-mint/35' : 'text-ash hover:text-parchment'}">
                ${item.label}
              </button>
            `).join('')}
            ${SHOW_DEV_TOOLS ? `
            <div class="pt-2 mt-2 border-t border-ash/15">
              <button type="button" data-nav="404" class="w-full text-left px-3.5 h-10 rounded-lg text-xs text-ash hover:text-terracotta transition-colors">
                Preview 404 page →
              </button>
            </div>
            ` : ''}
          </aside>

          <!-- Doc Content -->
          <section class="lg:col-span-9 card-surface p-6 sm:p-8">
            ${bodyHtml}
          </section>
        </div>
      </div>
    `;
  }

  // ============================================================
  // VIEW 12 (ROUND 4): 404 PAGE WITH TIPPED-OVER, EMPTY VESSEL
  // ============================================================
  function render404View() {
    return `
      <div class="max-w-lg mx-auto py-12">
        <div class="card-surface p-8 sm:p-10 text-center space-y-6">
          <div class="flex justify-center">
            <div class="transform -rotate-[68deg] opacity-90" aria-hidden="true">
              ${renderVesselSVG({ fillPct: 0, state: 'waiting', size: 120 })}
            </div>
          </div>
          <div class="space-y-2">
            <div class="tnum text-xs uppercase tracking-wider text-ash">Error 404 · Empty vessel</div>
            <h1 class="font-display text-4xl font-normal text-parchment">Nothing in this <em class="italic">krater</em></h1>
            <p class="text-sm text-ash">The page or token address you looked for is not here.</p>
          </div>
          <div class="flex flex-wrap justify-center gap-3">
            <button type="button" data-nav="home" class="px-5 h-11 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">Back to Home</button>
            <button type="button" data-nav="explore" class="px-5 h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">Explore kraters</button>
          </div>
        </div>
      </div>
    `;
  }

  // ============================================================
  // MODAL & TOAST HELPERS
  // ============================================================
  const modalRoot = document.getElementById('modal-root');
  const modalTitle = document.getElementById('modal-title');
  const modalBody = document.getElementById('modal-body');
  const modalCloseBtn = document.getElementById('modal-close-btn');
  const toastRoot = document.getElementById('toast-root');
  let toastTimer = null;

  function openModal(title, bodyHTML) {
    modalTitle.textContent = title;
    modalBody.innerHTML = bodyHTML;
    modalRoot.classList.remove('hidden');
    modalRoot.classList.add('flex');
    modalCloseBtn.focus();
  }

  function closeModal() {
    modalRoot.classList.add('hidden');
    modalRoot.classList.remove('flex');
  }

  function showToast(msg) {
    toastRoot.textContent = msg;
    toastRoot.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastRoot.classList.add('hidden');
    }, 3200);
  }

  function copyText(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(label || 'Copied.')).catch(() => fallbackCopy(text, label));
    } else {
      fallbackCopy(text, label);
    }
  }

  function fallbackCopy(text, label) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast(label || 'Copied.'); } catch (e) { showToast('Copy unavailable.'); }
    document.body.removeChild(ta);
  }

  listen(modalCloseBtn, 'click', closeModal);
  listen(modalRoot, 'click', (e) => {
    if (e.target === modalRoot) closeModal();
  });
  listen(document, 'keydown', (e) => {
    if (e.key === 'Escape' && !modalRoot.classList.contains('hidden')) closeModal();
  });

  // ============================================================
  // RENDER & NAVIGATION
  // ============================================================
  const mainEl = document.getElementById('app-main');
  const walletBtn = document.getElementById('wallet-btn');
  const networkPillBtn = document.getElementById('network-pill-btn');

  document.getElementById('header-logo-vessel').innerHTML = renderVesselSVG({ fillPct: 64, state: 'filling', size: 28 });

  function renderTopTicker() {
    const track = document.getElementById('top-ticker-track');
    if (!track) return;
    const makeItem = (k, isClone) => {
      const isPos = k.gapPct >= 0;
      const sign = isPos ? '+' : '';
      return `
        <button type="button" data-ticker-krater="${k.id}" ${isClone ? 'tabindex="-1" aria-hidden="true"' : ''} class="inline-flex items-center gap-2 py-1 text-xs hover:text-mint transition-colors whitespace-nowrap">
          <span class="font-semibold text-parchment tracking-tight">${k.symbol}</span>
          <span class="text-ash">${k.poolPrice.toFixed(2)} HYPE</span>
          <span class="${isPos ? 'text-mint' : 'text-redMuted'} font-medium">${sign}${k.gapPct.toFixed(1)}% vs value</span>
        </button>
      `;
    };
    track.innerHTML = KRATERS.map(k => makeItem(k, false)).join('') + KRATERS.map(k => makeItem(k, true)).join('');
    track.querySelectorAll('[data-ticker-krater]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (state.route !== 'krater') state.kraterPrevRoute = state.route;
        state.activeKraterId = btn.dataset.tickerKrater;
        state.kraterPreviewState = 'live';
        state.kraterTab = 'history';
        navigate('krater');
      });
    });
  }
  renderTopTicker();

  function updateNavHighlights() {
    document.querySelectorAll('.nav-link').forEach(btn => {
      const active = btn.dataset.nav === state.route;
      btn.classList.toggle('text-parchment', active);
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('text-ash', !active);
    });
    document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
      const active = btn.dataset.nav === state.route;
      btn.classList.toggle('text-mint', active);
      btn.classList.toggle('text-ash', !active);
    });
    walletBtn.textContent = state.walletConnected ? state.walletAddress : 'Connect wallet';
  }

  function renderApp() {
    document.body.classList.toggle('force-reduced-motion', state.dsReducedMotion);
    if (SHOW_DEV_TOOLS && state.route === 'design-system') {
      mainEl.innerHTML = renderDesignSystemView();
    } else if (state.route === 'home') {
      mainEl.innerHTML = renderHomeView();
    } else if (state.route === 'explore') {
      mainEl.innerHTML = renderExploreView();
    } else if (state.route === 'krater') {
      mainEl.innerHTML = renderKraterPageView();
    } else if (state.route === 'launch') {
      mainEl.innerHTML = renderLaunchView();
    } else if (state.route === 'basket') {
      mainEl.innerHTML = renderFeaturedBasketView();
    } else if (state.route === 'portfolio') {
      mainEl.innerHTML = renderPortfolioView();
    } else if (state.route === 'how-it-works') {
      mainEl.innerHTML = renderHowItWorksView();
    } else if (state.route === 'risks') {
      mainEl.innerHTML = renderRisksView();
    } else if (state.route === 'status') {
      mainEl.innerHTML = renderNetworkStatusView();
    } else if (state.route === 'docs') {
      mainEl.innerHTML = renderDocsView();
    } else if (state.route === 'terms') {
      state.docsSection = 'terms';
      mainEl.innerHTML = renderDocsView();
    } else if (state.route === 'privacy') {
      state.docsSection = 'privacy';
      mainEl.innerHTML = renderDocsView();
    } else {
      mainEl.innerHTML = render404View();
    }
    updateNavHighlights();
    bindViewEvents();
  }

  const pathFor = (route) => route === 'home' ? '/'
    : route === 'krater' ? `/krater/${state.activeKraterId}`
    : route === 'basket' ? `/basket/${state.activeBasketId}`
    : `/${route}`;

  function readPath() {
    const [page = 'home', id] = window.location.pathname.split('/').filter(Boolean);
    state.route = page;
    if (page === 'krater') {
      if (KRATERS.some(k => k.id === id)) state.activeKraterId = id;
      else state.route = '404';
    }
    if (page === 'basket') {
      if (FEATURED_BASKETS.some(b => b.id === id)) state.activeBasketId = id;
      else state.route = '404';
    }
  }

  function navigate(route) {
    state.route = route;
    if (window.location.pathname !== pathFor(route)) window.history.pushState(null, '', pathFor(route));
    if (route === 'docs') state.docsSection = 'overview';
    renderApp();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function bindViewEvents() {
    // Design system controls
    const slider = document.getElementById('ds-fill-slider');
    if (slider) {
      slider.addEventListener('input', (e) => {
        state.dsFillPct = Number(e.target.value);
        renderApp();
        const refreshed = document.getElementById('ds-fill-slider');
        if (refreshed) refreshed.focus();
      });
    }
    const motionToggle = document.getElementById('ds-motion-toggle');
    if (motionToggle) {
      motionToggle.addEventListener('change', (e) => {
        state.dsReducedMotion = e.target.checked;
        renderApp();
      });
    }

    // Home controls
    mainEl.querySelectorAll('[data-hero-state]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.homeHeroState = btn.dataset.heroState;
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-fee-tier]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.homeFeeTier = Number(btn.dataset.feeTier);
        renderApp();
      });
    });
    const trendingPauseBtn = document.getElementById('trending-pause-btn');
    if (trendingPauseBtn) {
      trendingPauseBtn.addEventListener('click', () => {
        state.trendingPaused = !state.trendingPaused;
        renderApp();
      });
    }
    const flowToggle = document.getElementById('toggle-flow-view');
    if (flowToggle) {
      flowToggle.addEventListener('click', () => {
        state.homeFlowAsTable = !state.homeFlowAsTable;
        renderApp();
      });
    }

    // Explore controls
    mainEl.querySelectorAll('[data-explore-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.exploreTab = btn.dataset.exploreTab;
        renderApp();
      });
    });
    const searchInput = document.getElementById('explore-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const pos = e.target.selectionStart;
        state.exploreSearch = e.target.value;
        renderApp();
        const nextInput = document.getElementById('explore-search-input');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }
    const sortSelect = document.getElementById('explore-sort-select');
    if (sortSelect) {
      sortSelect.addEventListener('change', (e) => {
        state.exploreSort = e.target.value;
        renderApp();
      });
    }
    mainEl.querySelectorAll('[data-explore-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.exploreView = btn.dataset.exploreView;
        renderApp();
      });
    });
    const resetBtn = document.getElementById('explore-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.exploreTab = 'all';
        state.exploreSearch = '';
        renderApp();
      });
    }

    // Card / row / basket previews
    mainEl.querySelectorAll('[data-open-krater]').forEach(el => {
      el.addEventListener('click', () => {
        if (state.route !== 'krater') state.kraterPrevRoute = state.route;
        state.activeKraterId = el.dataset.openKrater;
        state.kraterPreviewState = 'live';
        state.kraterTab = 'history';
        navigate('krater');
      });
    });

    const kraterBackBtn = document.getElementById('krater-back-btn');
    if (kraterBackBtn) {
      kraterBackBtn.addEventListener('click', () => {
        navigate(state.kraterPrevRoute || 'explore');
      });
    }

    // Interactive Krater price chart controls & hover readout
    mainEl.querySelectorAll('[data-chart-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.kraterChartMode = btn.dataset.chartMode;
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-chart-range]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.kraterChartRange = btn.dataset.chartRange;
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-trade-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.kraterTradeFilter = btn.dataset.tradeFilter;
        renderApp();
      });
    });
    const simTradeBtn = document.getElementById('simulate-trade-btn');
    if (simTradeBtn) {
      simTradeBtn.addEventListener('click', () => {
        const k = KRATERS.find(item => item.id === state.activeKraterId) || KRATERS[0];
        const feeToKrater = Number((25 * (k.feePct / 100) * 0.8 * 0.4).toFixed(3));
        const basePrice = Math.max(0.012, Number((k.valuePerShare * 0.032).toFixed(4)));
        if (!state.simulatedTrades[k.id]) state.simulatedTrades[k.id] = [];
        state.simulatedTrades[k.id].unshift({
          side: 'buy',
          size: 25.0,
          price: (basePrice * 1.015).toFixed(4),
          wallet: state.walletConnected ? state.walletAddress : '0x7a3F...91eC',
          time: 'Just now',
          target: k.symbol,
          toKrater: feeToKrater
        });
        k.vol24hHype = Number((k.vol24hHype + 25).toFixed(1));
        k.fillCurrent = Math.min(k.fillTarget, Number((k.fillCurrent + feeToKrater).toFixed(3)));
        if (k.fillCurrent >= k.fillTarget && k.state === 'filling') {
          k.state = 'full';
        }
        showToast(`Simulated 25 HYPE buy: +${feeToKrater.toFixed(3)} HYPE poured into the krater.`);
        renderApp();
      });
    }
    const toggleChartTableBtn = document.getElementById('toggle-krater-chart-table');
    if (toggleChartTableBtn) {
      toggleChartTableBtn.addEventListener('click', () => {
        state.kraterChartAsTable = !state.kraterChartAsTable;
        renderApp();
      });
    }
    const chartReadoutEl = document.getElementById('krater-chart-readout');
    if (chartReadoutEl) {
      mainEl.querySelectorAll('.chart-hit-group').forEach(g => {
        const showPoint = () => {
          chartReadoutEl.textContent = g.dataset.chartReadout;
          const line = g.querySelector('.chart-hover-line');
          const dot = g.querySelector('.chart-hover-dot');
          if (line) line.setAttribute('stroke-opacity', '0.5');
          if (dot) dot.setAttribute('opacity', '1');
        };
        const hidePoint = () => {
          const line = g.querySelector('.chart-hover-line');
          const dot = g.querySelector('.chart-hover-dot');
          if (line) line.setAttribute('stroke-opacity', '0');
          if (dot) dot.setAttribute('opacity', '0.35');
        };
        g.addEventListener('mouseenter', showPoint);
        g.addEventListener('mouseleave', hidePoint);
        g.addEventListener('click', showPoint);
      });
    }

    // Round 2: Krater page controls
    mainEl.querySelectorAll('[data-krater-preview]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.kraterPreviewState = btn.dataset.kraterPreview;
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-krater-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.kraterTab = btn.dataset.kraterTab;
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-copy]').forEach(btn => {
      btn.addEventListener('click', () => {
        copyText(btn.dataset.copy, btn.dataset.copyLabel);
      });
    });
    mainEl.querySelectorAll('[data-external]').forEach(el => {
      el.addEventListener('click', () => {
        showToast(`${el.dataset.external} opens externally when live.`);
      });
    });

    // Round 2: Launch flow controls
    mainEl.querySelectorAll('[data-launch-phase]').forEach(btn => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.launchPhase;
        if (val.startsWith('error:')) {
          state.launch.phase = 'error';
          state.launch.errorType = val.split(':')[1];
        } else {
          state.launch.phase = val;
          if (val === 'progress') state.launch.progressStep = 1;
        }
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-launch-field]').forEach(inp => {
      inp.addEventListener('input', (e) => {
        const field = inp.dataset.launchField;
        const pos = e.target.selectionStart;
        state.launch[field] = field === 'seedHype' ? e.target.value : e.target.value;
        renderApp();
        const again = mainEl.querySelector(`[data-launch-field="${field}"]`);
        if (again) {
          again.focus();
          if (again.type !== 'number' && typeof pos === 'number') {
            try { again.setSelectionRange(pos, pos); } catch (_) {}
          }
        }
      });
    });
    mainEl.querySelectorAll('[data-launch-pack]').forEach(btn => {
      btn.addEventListener('click', () => {
        applyStarterPack(btn.dataset.launchPack);
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-weight-slider]').forEach(sl => {
      sl.addEventListener('input', (e) => {
        const key = sl.dataset.weightSlider;
        state.launch.pack = 'custom';
        rebalanceLaunchWeights(key, Number(e.target.value));
        renderApp();
        const again = mainEl.querySelector(`[data-weight-slider="${key}"]`);
        if (again) again.focus();
      });
    });
    mainEl.querySelectorAll('[data-toggle-token]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sym = btn.dataset.toggleToken;
        const idx = state.launch.extras.findIndex(e => e.sym === sym);
        state.launch.pack = 'custom';
        if (idx >= 0) {
          const freed = state.launch.extras[idx].pct;
          state.launch.extras.splice(idx, 1);
          state.launch.hypePct += freed;
        } else if (state.launch.extras.length < 6) {
          state.launch.extras.push({ sym, pct: 5 });
          rebalanceLaunchWeights(sym, 5);
        } else {
          showToast('You can add up to 6 extra tokens.');
        }
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-remove-extra]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sym = btn.dataset.removeExtra;
        const idx = state.launch.extras.findIndex(e => e.sym === sym);
        if (idx >= 0) {
          const freed = state.launch.extras[idx].pct;
          state.launch.extras.splice(idx, 1);
          state.launch.hypePct += freed;
          state.launch.pack = 'custom';
          renderApp();
        }
      });
    });
    mainEl.querySelectorAll('[data-seed-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.launch.seedHype = Number(btn.dataset.seedPreset);
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-launch-fee]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.launch.feePct = Number(btn.dataset.launchFee);
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-launch-snipe]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.launch.antiSnipeSec = Number(btn.dataset.launchSnipe);
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-launch-check]').forEach(cb => {
      cb.addEventListener('change', (e) => {
        state.launch.checks[cb.dataset.launchCheck] = e.target.checked;
        renderApp();
      });
    });
    const submitLaunchBtn = document.getElementById('launch-submit-btn');
    if (submitLaunchBtn) {
      submitLaunchBtn.addEventListener('click', () => {
        state.launch.phase = 'progress';
        state.launch.progressStep = 1;
        renderApp();
      });
    }
    const openNewKraterBtn = document.getElementById('launch-open-new-krater');
    if (openNewKraterBtn) {
      openNewKraterBtn.addEventListener('click', () => {
        const L = state.launch;
        const rawSym = (L.symbol || 'NEW').toUpperCase();
          const sym = esc(rawSym);
          const newId = 'custom-' + (rawSym.toLowerCase().replace(/[^a-z0-9]/g, '') || 'new');
        if (!KRATERS.some(x => x.id === newId)) {
          KRATERS.unshift({
            id: newId,
            name: esc(L.name || 'New Token'),
            symbol: sym,
            basketName: esc(L.basketName || 'New Basket'),
            basketSymbol: esc((L.basketSymbol || 'BSK').toUpperCase()),
            category: 'project',
            state: 'filling',
            fillCurrent: 0.0,
              fillTarget: (Number(L.seedHype) || 4) / 2,
            eruptHour: 0,
            waitReason: '',
            feePct: L.feePct,
            feeLabel: '60% holders · 40% krater',
            weights: getLaunchWeightsArray(),
            valuePerShare: 1.00,
            poolPrice: 1.00,
            gapPct: 0.0,
            poolDepthHype: (Number(L.seedHype) || 4) / 2,
            vol24hHype: 0.0,
            lastEruption: 'Never',
            ageHours: 0,
            ageLabel: 'Just now',
            isNew: true,
            warnings: ['Thin pool', 'Few holders']
          });
        }
        state.activeKraterId = newId;
        state.kraterPreviewState = 'live';
        state.kraterTab = 'history';
        navigate('krater');
      });
    }
    mainEl.querySelectorAll('[data-open-basket]').forEach(el => {
      el.addEventListener('click', () => {
        state.activeBasketId = el.dataset.openBasket;
        navigate('basket');
      });
    });

    // Round 3: Featured Basket controls
    mainEl.querySelectorAll('[data-basket-range]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.basketChartRange = btn.dataset.basketRange;
        renderApp();
      });
    });
    const toggleBasketTable = document.getElementById('toggle-basket-table');
    if (toggleBasketTable) {
      toggleBasketTable.addEventListener('click', () => {
        state.basketChartAsTable = !state.basketChartAsTable;
        renderApp();
      });
    }
    const basketReadout = document.getElementById('basket-chart-readout');
    if (basketReadout) {
      mainEl.querySelectorAll('.basket-hit-group').forEach(g => {
        const show = () => { basketReadout.textContent = g.dataset.basketReadout; };
        g.addEventListener('mouseenter', show);
        g.addEventListener('click', show);
      });
    }
    const startLaunchMixBtn = document.getElementById('basket-start-launch-btn');
    if (startLaunchMixBtn) {
      startLaunchMixBtn.addEventListener('click', () => {
        const b = FEATURED_BASKETS.find(item => item.id === startLaunchMixBtn.dataset.basketId);
        if (b) {
          state.launch.phase = 'form';
          state.launch.pack = b.id === 'elon' ? 'elon' : b.id === 'megacap' ? 'megacap' : 'custom';
          if (b.id === 'elon' || b.id === 'megacap') {
            applyStarterPack(b.id);
          } else {
            const nonHype = b.weights.filter(w => AVAILABLE_TOKENS.some(t => t.sym === w.sym)); // only tokens a launch may use
            state.launch.newTokenPct = 30;
            state.launch.hypePct = 20;
            const share = Math.floor(50 / Math.max(1, nonHype.length));
            state.launch.extras = nonHype.map((w, i) => ({
              sym: w.sym,
              pct: i === 0 ? 50 - share * (nonHype.length - 1) : share
            }));
          }
          showToast(`Loaded the ${b.symbol} tokens that a launch can use.`);
          navigate('launch');
        }
      });
    }

    // Round 3: Portfolio controls
    mainEl.querySelectorAll('[data-portfolio-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.portfolioPreview = btn.dataset.portfolioMode;
        renderApp();
      });
    });
    const portfolioConnectBtn = document.getElementById('portfolio-connect-btn');
    if (portfolioConnectBtn) {
      portfolioConnectBtn.addEventListener('click', () => {
        state.walletConnected = true;
        state.portfolioPreview = 'filled';
        updateNavHighlights();
        showToast(`Connected sample wallet ${state.walletAddress}.`);
        renderApp();
      });
    }
    mainEl.querySelectorAll('[data-claim-reward]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.claimReward;
        state.claimedRewards[id] = true;
        state.portfolioActivity.unshift({
          type: 'Claim',
          desc: `Claimed holder fee rewards from ${id.toUpperCase()}`,
          time: 'Just now',
          tx: '0x5f12...8b9a'
        });
        showToast('Holder rewards claimed (sample preview).');
        renderApp();
      });
    });

    // Round 3: How It Works controls
    mainEl.querySelectorAll('[data-how-step]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.howStep = Number(btn.dataset.howStep);
        renderApp();
      });
    });
    const howPrev = document.getElementById('how-prev-btn');
    if (howPrev) howPrev.addEventListener('click', () => { state.howStep = Math.max(0, state.howStep - 1); renderApp(); });
    // Round 4: Network status, Docs, and Explore UI state controls
    mainEl.querySelectorAll('[data-status-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.statusMode = btn.dataset.statusMode;
        renderApp();
      });
    });
    mainEl.querySelectorAll('[data-docs-sec]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.docsSection = btn.dataset.docsSec;
        state.route = 'docs';
        renderApp();
      });
    });
    const docsSearch = document.getElementById('docs-search-input');
    if (docsSearch) {
      docsSearch.addEventListener('input', (e) => {
        const pos = e.target.selectionStart;
        state.docsSearch = e.target.value;
        state.docsSection = 'faq';
        renderApp();
        const again = document.getElementById('docs-search-input');
        if (again) { again.focus(); again.setSelectionRange(pos, pos); }
      });
    }
    mainEl.querySelectorAll('[data-explore-ui]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.exploreUiState = btn.dataset.exploreUi;
        renderApp();
      });
    });
    const howNext = document.getElementById('how-next-btn');
    if (howNext) howNext.addEventListener('click', () => { state.howStep = Math.min(5, state.howStep + 1); renderApp(); });
    mainEl.querySelectorAll('[data-nav]').forEach(el => {
      el.addEventListener('click', () => navigate(el.dataset.nav));
    });
  }

  // Global persistent listeners
  document.querySelectorAll('header [data-nav], footer [data-nav], nav [data-nav]').forEach(el => {
    listen(el, 'click', () => navigate(el.dataset.nav));
  });

  document.querySelectorAll('[data-external]').forEach(el => {
    listen(el, 'click', () => {
      showToast(`${el.dataset.external} link is disabled in this design preview.`);
    });
  });

  listen(networkPillBtn, 'click', () => {
    openModal('Elysium Network', `
      <div class="flex items-center gap-2 text-mint font-medium">
        <span class="w-2.5 h-2.5 rounded-full bg-mint"></span>
        <span>All good · Sample preview status</span>
      </div>
      <p class="text-sm text-ash">No recorder is running yet. This shows what the status will look like.</p>
      <button type="button" id="modal-go-status" class="w-full h-11 rounded-lg bg-obsidian border border-ash/30 hover:border-mint text-parchment text-sm font-medium">
        Open Network status
      </button>
    `);
    const btn = document.getElementById('modal-go-status');
    if (btn) btn.addEventListener('click', () => { closeModal(); navigate('status'); });
  });

  listen(walletBtn, 'click', () => {
    if (state.walletConnected) {
      openModal('Sample wallet connected', `
        <div class="bg-obsidian p-3 rounded-lg border border-ash/20 tnum text-sm text-parchment">${state.walletAddress}</div>
        <p class="text-xs text-ash">Design preview mode. No real wallet or funds are connected.</p>
        <button type="button" id="modal-disconnect-btn" class="w-full h-11 rounded-lg border border-redMuted/50 text-redMuted font-semibold text-sm">
          Disconnect sample wallet
        </button>
      `);
      const btn = document.getElementById('modal-disconnect-btn');
      if (btn) btn.addEventListener('click', () => {
        state.walletConnected = false;
        state.portfolioPreview = 'disconnected';
        closeModal();
        renderApp();
        showToast('Sample wallet disconnected.');
      });
    } else {
      openModal('Connect a wallet', `
        <p class="text-xs text-ash">Choose a sample wallet to preview connected states. Standard EOA wallets only; smart wallets are not supported in v1.</p>
        <button type="button" id="modal-connect-eoa" class="w-full h-11 px-4 rounded-lg bg-terracotta hover:bg-terracottaHover text-obsidian font-semibold text-sm">
          Connect sample EOA wallet (0x7a3F...91eC)
        </button>
      `);
      const btn = document.getElementById('modal-connect-eoa');
      if (btn) btn.addEventListener('click', () => {
        state.walletConnected = true;
        state.portfolioPreview = 'filled';
        closeModal();
        renderApp();
        showToast('Connected sample wallet 0x7a3F...91eC.');
      });
    }
  });

  window.addEventListener('popstate', () => { readPath(); renderApp(); }, { signal });

  // Initial render
  readPath();
  renderApp();

  return () => listeners.abort();
}
