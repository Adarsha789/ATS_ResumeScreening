import { pageMeta } from "@/components/site";
import { JOB_STATUSES, label } from "@/lib/choices";
import { config } from "@/lib/config";
import { formatDate } from "@/lib/text";
import { listJobs } from "@/server/admin";

import { setJobStatusAction } from "../actions";
import { AdminNav } from "../AdminNav";
import { requireStaff } from "../session";

export const generateMetadata = () => pageMeta({ title: `Jobs | ${config.brandName} admin`, noindex: true });

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireStaff();
  const q = ((await searchParams).q ?? "").slice(0, 100);
  const rows = await listJobs(q);
  return (
    <div className="container">
      <div className="page-head"><h1>Jobs</h1></div>
      <AdminNav q={q} search />
      <div className="table-wrap mt-2"><table>
        <thead><tr><th>Title</th><th>Organization</th><th>Status</th><th>City</th><th>Created</th><th></th></tr></thead>
        <tbody>{rows.map(({ job, orgName }) => (
          <tr key={job.id}><td><a href={`/jobs/${job.slug}/`}>{job.title}</a></td><td>{orgName}</td><td>{label(JOB_STATUSES, job.status)}</td>
            <td>{job.city}</td><td className="small muted">{formatDate(job.createdAt, config.timeZone)}</td>
            <td>{job.status === "open" ? <form action={setJobStatusAction.bind(null, job.id, "closed")}>
              <button className="btn btn-ghost btn-sm" type="submit">Close</button></form> : null}</td></tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
