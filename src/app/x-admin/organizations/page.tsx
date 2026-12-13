import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { formatDate } from "@/lib/text";
import { listOrganizations } from "@/server/admin";

import { AdminNav } from "../AdminNav";
import { requireStaff } from "../session";

export const generateMetadata = () => pageMeta({ title: `Organizations | ${config.brandName} admin`, noindex: true });

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireStaff();
  const q = ((await searchParams).q ?? "").slice(0, 100);
  const rows = await listOrganizations(q);
  return (
    <div className="container">
      <div className="page-head"><h1>Organizations</h1></div>
      <AdminNav q={q} search />
      <div className="table-wrap mt-2"><table>
        <thead><tr><th>Name</th><th>Slug</th><th>City</th><th>Country</th><th>Blind screening</th><th>Created</th></tr></thead>
        <tbody>{rows.map((o) => (
          <tr key={o.id}><td>{o.name}</td><td>{o.slug}</td><td>{o.city}</td><td>{o.country}</td><td>{o.blindScreening ? "On" : "Off"}</td>
            <td className="small muted">{formatDate(o.createdAt, config.timeZone)}</td></tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
