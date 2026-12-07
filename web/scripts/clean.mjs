// OneDrive marks generated folders as cloud folders. `next build` takes those for links and fails with EPERM,
// so clear the old build first. `.next/dev` belongs to a running `npm run dev` and stays.
import { existsSync, readdirSync, rmSync } from 'node:fs';

const out = new URL('../.next/', import.meta.url);
if (existsSync(out)) {
  for (const name of readdirSync(out)) {
    if (name !== 'dev') rmSync(new URL(name, out), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
