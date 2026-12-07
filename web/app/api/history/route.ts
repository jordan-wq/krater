import { historyAnswer } from '../../../src/server/history';
import { respond } from '../../../src/server/respond';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(): Promise<Response> {
  return respond(await historyAnswer());
}
