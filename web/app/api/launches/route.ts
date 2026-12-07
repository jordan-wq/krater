import { listLaunches, PAGE_MAX } from '../../../src/server/launches';
import { respond } from '../../../src/server/respond';

export const dynamic = 'force-dynamic';

const number = (v: string | null, fallback: number) => (v !== null && /^\d{1,9}$/.test(v) ? Number(v) : fallback);

export async function GET(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const limit = Math.min(Math.max(number(query.get('limit'), PAGE_MAX), 1), PAGE_MAX);
  return respond(await listLaunches(number(query.get('offset'), 0), limit));
}
