import { basketsAnswer } from '../../../src/server/baskets';
import { respond } from '../../../src/server/respond';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  return respond(await basketsAnswer());
}
