// Home: the note about launching, for later. On or off: `showLaunches` in src/site.js.
import { PLANNED } from '../shared/tags';

export default {
  nav: ['launches', 'Launch'],
  render: () => `
    <section id="launches" class="wrap section" aria-labelledby="launches-title">
      <div class="panel launches-panel">
        <div class="launches">
          <div class="launches-head">
            <div>${PLANNED}</div>
            <h2 id="launches-title">Launch a token with its own&nbsp;basket.</h2>
          </div>
          <div>
            <p class="lead">Our launch is in development.</p>
            <p>Built for one person or a whole community. Once ready, you will be able to launch a token together with a basket right from here.</p>
            <button class="btn btn-quiet" type="button" disabled>In development</button>
          </div>
        </div>
      </div>
    </section>
  `,
};
