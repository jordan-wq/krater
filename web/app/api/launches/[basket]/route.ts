import { launchDetail } from '../../../../src/server/launches';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ basket: string }> }): Promise<Response> {
  const { status, envelope } = await launchDetail((await context.params).basket);
  // `respond` only knows 200 and 503; a bad or unknown address needs its own status.
  return Response.json(envelope, { status, headers: { 'Cache-Control': 'no-store' } });
}
