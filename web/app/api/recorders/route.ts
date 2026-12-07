import { recorders } from '../../../src/server/recorders';
import { respond } from '../../../src/server/respond';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  return respond(await recorders());
}
