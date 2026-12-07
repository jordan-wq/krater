import { BASKET_IDS } from '../../../../src/server/baskets';
import { basketHistoryAnswer } from '../../../../src/server/history';
import { respond } from '../../../../src/server/respond';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!BASKET_IDS.includes(id)) {
    return Response.json(
      { state: 'unavailable', network: null, read: null, error: 'there is no such basket', data: null },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return respond(await basketHistoryAnswer(id));
}
