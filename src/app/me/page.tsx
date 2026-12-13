import Link from "next/link";

import { ConfirmButton, Dropzone } from "@/components/client";
import { pageMeta } from "@/components/site";
import { label, STAGES } from "@/lib/choices";
import { config } from "@/lib/config";
import { formatDate, truncateChars } from "@/lib/text";
import { shortName } from "@/server/accounts";
import { candidateHome } from "@/server/ats";
import { jobUrl } from "@/server/jobs";
import { requireCandidate } from "@/server/request";

import { deleteResumeAction, uploadResumeAction } from "./actions";

export const generateMetadata = () => pageMeta({ title: `My applications | ${config.brandName}`, noindex: true });

function StagePill({ stage }: { stage: string }) {
  if (stage === "rejected") return <span className="pill">Not selected</span>;
  if (stage === "new" || stage === "screening") return <span className="pill">Under review</span>;
  if (stage === "hired") return <span className="pill pill-ok">Hired</span>;
  return <span className="pill pill-brand">{label(STAGES, stage)}</span>;
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCandidate();
  const notice = (await searchParams).notice === "upload-first";
  const { applications, resumes } = await candidateHome(user);
  return (
    <div className="container">
      {notice ? <ul className="messages" role="status"><li className="alert alert-info">Upload a resume first, then check your match.</li></ul> : null}
      <div className="page-head"><div><h1>Hi, {shortName(user)}</h1><p className="muted mb-0">Track your applications and manage your resumes.</p></div>
        <Link className="btn btn-primary" href="/jobs/">Find jobs</Link></div>
      <div className="layout-side">
        <div>
          <h2>Applications</h2>
          {applications.length ? (
            <div className="table-wrap"><table>
              <thead><tr><th>Job</th><th>Company</th><th>Status</th><th>Applied</th></tr></thead>
              <tbody>{applications.map(({ app, job, orgName }) => (
                <tr key={app.id}>
                  <td><Link className="row-link" href={jobUrl(job)}>{job.title}</Link></td>
                  <td>{orgName}</td>
                  <td><StagePill stage={app.stage} /></td>
                  <td className="small muted">{formatDate(app.createdAt, config.timeZone)}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <div className="card empty"><p>You haven&apos;t applied to any jobs yet.</p><Link className="btn btn-primary" href="/jobs/">Browse jobs</Link></div>}
        </div>
        <aside>
          <div className="card">
            <h3>My resumes</h3>
            <ul className="list-clean">{resumes.length ? resumes.map((r) => (
              <li key={r.id} className="flex between">
                <span><a href={`/files/resume/${r.id}/`}>{truncateChars(r.originalName, 28)}</a>{r.isDefault ? <> <span className="pill pill-brand">Default</span></> : null}
                  {r.parseError ? <><br /><span className="small muted">{r.parseError}</span></> : null}</span>
                <form action={deleteResumeAction.bind(null, r.id)}><ConfirmButton className="link-btn small" message="Delete this resume?">Delete</ConfirmButton></form>
              </li>
            )) : <li className="small muted">No resumes yet.</li>}</ul>
            <form action={uploadResumeAction} className="mt-2">
              <Dropzone name="file" required empty="Add a resume" />
              <button className="btn btn-primary btn-sm mt-1" type="submit">Upload</button>
            </form>
          </div>
          <div className="card card-flat mt-2"><h3>Improve your resume</h3><p className="small muted">See what employers&apos; screening software reads and what to fix.</p>
            <Link className="btn btn-ghost btn-sm" href="/ats-resume-checker/">Free resume checker</Link></div>
        </aside>
      </div>
    </div>
  );
}
