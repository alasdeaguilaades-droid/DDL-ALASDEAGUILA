import { resolveTurnIceServers } from '../server/turnCredentials.ts';

export async function GET(): Promise<Response> {
  const result = await resolveTurnIceServers();
  return Response.json(result, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
