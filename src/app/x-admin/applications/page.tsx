import { pageMeta } from "@/components/site";
import { APP_STATUSES, label, SOURCES, STAGES } from "@/lib/choices";
import { config } from "@/lib/config";
import { formatDate } from "@/lib/text";
import { listApplications } from "@/server/admin";

import { AdminNav } from "../AdminNav";
import { requireStaff } from "../session";

export const generateMetadata = () => pageMeta({ title: `Applications | ${config.brandName} admin`, noindex: true });

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireStaff();
  const q = ((await searchParams).q ?? "").slice(0, 100);
  const rows = await listApplications(q);
  return (
    <div className="container">
      <div className="page-head"><h1>Applications</h1></div>
      <AdminNav q={q} search />
      <div className="table-wrap mt-2"><table>
        <thead><tr><th>ID</th><th>Job</th><th>Name</th><th>Email</th><th>Score</th><th>Stage</th><th>Status</th><th>Source</th><th>Received</th></tr></thead>
        <tbody>{rows.map(({ app, jobTitle }) => (
          <tr key={app.id}><td>{app.id}</td><td>{jobTitle}</td><td>{app.name}</td><td>{app.email}</td><td className="num">{app.score ?? ""}</td>
            <td>{label(STAGES, app.stage)}</td><td>{label(APP_STATUSES, app.status)}</td><td>{label(SOURCES, app.source)}</td>
            <td className="small muted">{formatDate(app.createdAt, config.timeZone)}</td></tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
