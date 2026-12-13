import { health } from "@/server/health";

export const dynamic = "force-dynamic";

/** Container health check: database and Redis. */
export async function GET() {
  const { status, body } = await health();
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
