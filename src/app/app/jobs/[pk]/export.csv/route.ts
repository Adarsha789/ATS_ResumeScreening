import { exportCsv } from "@/server/ats";
import { handler } from "@/server/http";

export const GET = handler(async (_req, user, { pk }) => {
  const { filename, csv } = await exportCsv(user, Number(pk));
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
});
