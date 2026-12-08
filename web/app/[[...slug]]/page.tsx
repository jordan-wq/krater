import { notFound } from 'next/navigation';
import { BASKET_IDS, isAddress } from '../../src/live/ids';
import { SHOW_DEV_TOOLS } from '../../src/ui/dev-only';
import { SITE } from '../../src/site';
import { KRATERS } from '../../src/ui/sample-data';

const PAGES = [
  'explore', 'launch', 'how-it-works', 'risks', 'status', 'docs', 'terms', 'privacy',
  ...(SITE.showWallet ? ['portfolio'] : []),
  ...(SHOW_DEV_TOOLS ? ['design-system'] : []),
];

// Launch pages are named by address, so not every page can be listed at build time. Others are refused below.
export const dynamicParams = true;

export function generateStaticParams() {
  return [
    { slug: [] },
    ...PAGES.map((page) => ({ slug: [page] })),
    ...KRATERS.map((k) => ({ slug: ['krater', k.id] })),
    ...BASKET_IDS.map((id) => ({ slug: ['basket', id] })),
  ];
}

function exists([page, id, ...rest]: string[]) {
  if (page === undefined) return true;
  if (rest.length > 0) return false;
  if (page === 'krater') return KRATERS.some((k) => k.id === id);
  if (page === 'basket') return BASKET_IDS.includes(id);
  // Whether our launcher made this basket is answered by /api/launches/[basket].
  if (page === 'launches') return isAddress(id);
  return id === undefined && PAGES.includes(page);
}

// The page itself is drawn by src/ui/engine.js, which reads the address.
export default async function Page({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug = [] } = await params;
  if (!exists(slug)) notFound();
  return null;
}
