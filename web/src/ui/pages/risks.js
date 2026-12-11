// Risks: /risks

export function renderRisksView() {
  const risks = [
    {
      title: 'You can lose all the money you put in',
      what: 'Tokens, basket shares, and launch seed HYPE can drop to zero. Markets on Elysium move fast and liquidity can dry up.',
      who: 'Anyone who buys a token, buys basket shares, or spends HYPE to launch a krater.',
      doAbout: 'We never promise returns or prices. Open launches are not live yet, so nothing on this site asks you to spend HYPE to launch.'
    },
    {
      title: 'If nobody trades, the krater never fills',
      what: 'The krater only fills from trading fees on the token. If trading stops, the vessel stays at its current level and never erupts.',
      who: 'Token holders and basket share holders expecting future feeds or deeper liquidity.',
      doAbout: 'We never show predicted eruption dates or countdown timers. We cannot make people trade.'
    },
    {
      title: 'Large holders get most of a feed',
      what: 'When a krater erupts and feeds the basket, every share gains proportionally. Whoever holds the most basket shares at that moment receives the largest slice, even if they bought about half an hour earlier.',
      who: 'Smaller basket holders when one wallet or creator holds a large share of supply.',
      doAbout: 'We cannot prevent this. Payouts are spread over time, which limits it, but a large holder can still take most of what is fed in that window. Check who holds the shares before you buy.'
    },
    {
      title: 'Payouts can be delayed',
      what: 'Eruptions pay out slowly, over about a day or longer, and pause automatically whenever price readings are stale or a pool is too thin.',
      who: 'Basket holders and traders waiting for an active eruption to finish.',
      doAbout: 'Pages show when a reading is old or missing, and say so instead of showing a figure as current.'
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
      doAbout: 'Open launches will not start until at least two independent people record prices. The contract needs readings in 4 of the last 6 ten-minute periods, but it cannot tell who is independent.'
    },
    {
      title: 'Contracts are not audited yet',
      what: 'Smart contracts can contain bugs that lead to permanent loss of funds. A live contract cannot be patched, and transactions cannot be reversed.',
      who: 'Every user interacting with Krater contracts.',
      doAbout: 'Home and Docs say plainly that nothing here is audited, and we do not call any part of Krater safe.'
    },
    {
      title: 'Some countries may not be allowed to use stock tokens',
      what: 'Local laws or third-party issuer rules may restrict residents of certain jurisdictions from holding or trading tokenized stocks.',
      who: 'Users in restricted regions interacting with baskets containing stock tokens.',
      doAbout: 'We cannot check where you live or what you are allowed to hold. Check your local rules first. Launches can use a mix with no stock tokens.'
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
