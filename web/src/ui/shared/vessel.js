// The vessel (the krater cup drawn as SVG): wide rim, two looped handles, footed base.
// States: filling, full, erupting, waiting.

let uidCounter = 1;

export function nextUid(prefix) {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

export function renderVesselSVG({ fillPct = 64, state: vState = 'filling', size = 96, eruptHour = 14 }) {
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
