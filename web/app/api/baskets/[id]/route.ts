import { BASKET_IDS, basketsAnswer } from '../../../../src/server/baskets';
import { respond } from '../../../../src/server/respond';

export const dynamic = 'force-dynamic';
// Seconds. A first read takes about a minute on the public node; 300 is the most Vercel's free plan allows.
export const maxDuration = 300;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!BASKET_IDS.includes(id)) {
    return Response.json(
      { state: 'unavailable', network: null, read: null, error: 'there is no such basket', data: null },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const all = await basketsAnswer();
  return respond({ ...all, data: all.data?.find((b) => b.id === id) ?? null });
}
