import { historyAnswer } from '../../../src/server/history';
import { respond } from '../../../src/server/respond';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  return respond(await historyAnswer(undefined, new URL(request.url).searchParams.get('activity') === '1'));
}
