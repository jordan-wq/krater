import type { Envelope } from './types';

export function respond<T>(envelope: Envelope<T>): Response {
  return Response.json(envelope, {
    status: envelope.state === 'unavailable' ? 503 : 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
