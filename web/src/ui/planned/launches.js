// Home: open launches, coming soon. On or off: `showLaunches` in src/site.js.
import { SOON } from '../shared/tags';

export default {
  nav: ['launches', 'Open launches'],
  heroTag: '<a class="tag tag-soon tag-large" href="#launches">Open launches · Coming soon</a>',
  render: () => `
    <section id="launches" class="wrap section" aria-labelledby="launches-title">
      <div class="panel launches-panel">
        <div class="launches">
          <div class="launches-head">
            <div>${SOON}</div>
            <h2 id="launches-title">Open launches are coming&nbsp;soon.</h2>
          </div>
          <div>
            <p class="lead">Launch a token with its own basket.</p>
            <p>For one person or a whole community. Pick a name, pick what goes in the basket, and launch both together, right from here.</p>
            <button class="btn" type="button" data-nav="launch">Take a first look</button>
          </div>
        </div>
      </div>
    </section>
  `,
};
