// Home: the roadmap. On or off: `showRoadmap` in src/site.js. Its KRATER steps come from krater.js and leave with it.
import { SOON } from '../shared/tags';

const NOW = ['Now', 'See what is inside', 'Live figures for Montra baskets: what a share holds, its price, its history and its risks.'];
const LAUNCH = ['Next', 'Open launches', 'Anyone will be able to launch a token with a basket of their own, alone or as a community.'];
const MORE = ['Then', 'More baskets', 'More of the baskets on Montra, with the same figures for each.'];

export default {
  nav: ['roadmap', 'Roadmap'],
  render(krater) {
    const steps = [krater ? krater.roadmap.now : NOW, LAUNCH, krater ? krater.roadmap.then : MORE];
    return `
      <section id="roadmap" class="wrap section roadmap" aria-labelledby="roadmap-title">
        <div class="head"><h2 id="roadmap-title">Where we are&nbsp;going.</h2><p>Open launches come next. No dates: each step starts when the one before it works, and plans can change.</p></div>
        <ol style="--steps:${steps.length}">${steps.map((s, i) => `<li${i === 0 ? ' class="is-now"' : ''}><p class="when">${s[0]}${s === LAUNCH ? ` ${SOON}` : ''}</p><h3>${s[1]}</h3><p>${s[2]}</p></li>`).join('')}</ol>
        ${krater ? `<p class="risk roadmap-risk">${krater.risk}</p>` : ''}
        <div class="wont"><h3>What we will not do</h3><p>No presale. No hidden team wallets. No promises about prices. Contracts are not audited yet, and an outside audit comes before any contract of ours holds people’s tokens.</p></div>
      </section>
    `;
  },
};
