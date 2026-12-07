import { basketsAnswer } from '../../../src/server/baskets';
import { respond } from '../../../src/server/respond';

export const dynamic = 'force-dynamic';
// Seconds. A first read takes tens of seconds on the public node; 300 is the most Vercel's free plan allows.
export const maxDuration = 300;

export async function GET(): Promise<Response> {
  return respond(await basketsAnswer());
}
