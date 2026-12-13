import Link from "next/link";

import { pageMeta } from "@/components/site";
import { APP_STATUSES, JOB_STATUSES, label, STAGES } from "@/lib/choices";
import { config } from "@/lib/config";
import { formatDate, timeSince } from "@/lib/text";
import { dashboard } from "@/server/ats";
import { companyUrl, locationLabel } from "@/server/jobs";
import { requireRecruiter } from "@/server/request";

export const generateMetadata = () => pageMeta({ title: `Dashboard | ${config.brandName}`, noindex: true });

const statusPill = (s: string) => (s === "open" ? "pill-ok" : s === "draft" ? "pill-warn" : "");

export default async function Page() {
  const { org, jobs, recent } = await dashboard(await requireRecruiter());
  return (
    <div className="container">
      <div className="page-head">
        <div><h1>{org.name}</h1><p className="muted mb-0">Careers page: <Link href={companyUrl(org)}>{config.siteUrl}{companyUrl(org)}</Link></p></div>
        <div className="flex"><Link className="btn btn-ghost" href="/accounts/settings/">Company settings</Link><Link className="btn btn-primary" href="/app/jobs/new/">+ New job</Link></div>
      </div>
      {jobs.length ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Job</th><th>Status</th><th>Candidates</th><th>New</th><th>Shortlisted</th><th>Created</th><th></th></tr></thead>
            <tbody>{jobs.map(({ job, nApps, nNew, nShort }) => (
              <tr key={job.id}>
                <td><Link className="row-link" href={`/app/jobs/${job.id}/`}>{job.title}</Link><br /><span className="small muted">{locationLabel(job)}</span></td>
                <td><span className={`pill ${statusPill(job.status)}`}>{label(JOB_STATUSES, job.status)}</span></td>
                <td className="num">{nApps}</td><td className="num">{nNew}</td><td className="num">{nShort}</td>
                <td className="small muted">{formatDate(job.createdAt, config.timeZone)}</td>
                <td><Link className="btn btn-ghost btn-sm" href={`/app/jobs/${job.id}/edit/`}>Edit</Link></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className="card empty">
          <h2>Create your first job</h2>
          <p>Paste a job description. We&apos;ll detect the requirements; then upload resumes or publish the job to receive applications.</p>
          <Link className="btn btn-primary btn-lg" href="/app/jobs/new/">+ New job</Link>
        </div>
      )}
      {recent.length ? <>
        <h2 className="mt-4">Recent candidates</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Candidate</th><th>Job</th><th>Score</th><th>Stage</th><th>Received</th></tr></thead>
          <tbody>{recent.map((app) => (
            <tr key={app.id}>
              <td><Link className="row-link" href={`/app/candidates/${app.id}/`}>{app.name}</Link></td>
              <td>{app.jobTitle}</td>
              <td className="num">{app.score !== null ? <span className={`score-chip band-${app.band}`}>{app.score}</span>
                : <span className="muted small">{label(APP_STATUSES, app.status)}</span>}</td>
              <td>{label(STAGES, app.stage)}</td>
              <td className="small muted">{timeSince(app.createdAt)} ago</td>
            </tr>
          ))}</tbody>
        </table></div>
      </> : null}
    </div>
  );
}
