import { SHOW_DEV_TOOLS } from '../../src/preview/dev-only';
import { FEATURED_BASKETS, KRATERS } from '../../src/preview/sample-data';

const PAGES = [
  'explore', 'launch', 'portfolio', 'how-it-works', 'risks', 'status', 'docs', 'terms', 'privacy',
  ...(SHOW_DEV_TOOLS ? ['design-system'] : []),
];

export const dynamicParams = false;

export function generateStaticParams() {
  return [
    { slug: [] },
    ...PAGES.map((page) => ({ slug: [page] })),
    ...KRATERS.map((k) => ({ slug: ['krater', k.id] })),
    ...FEATURED_BASKETS.map((b) => ({ slug: ['basket', b.id] })),
  ];
}

// The page itself is drawn by src/preview/engine.js, which reads the address.
export default function Page() {
  return null;
}
