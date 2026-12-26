import { health } from "@/server/health";

export const dynamic = "force-dynamic";

/** Container health check: database and Redis, plus the running git sha so a deploy can be confirmed. */
export async function GET() {
  const { status, body } = await health();
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
