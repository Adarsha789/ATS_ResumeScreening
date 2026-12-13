import Link from "next/link";

import { PendingPoller } from "@/components/client";
import { ScoreReport } from "@/components/ScoreReport";
import { Lines, pageMeta } from "@/components/site";
import { label, SOURCES, STAGES } from "@/lib/choices";
import { config } from "@/lib/config";
import { formatDate, timeSince, truncateChars } from "@/lib/text";
import { applicationDetail } from "@/server/ats";
import { requireRecruiter } from "@/server/request";

import { noteAction, rescoreAction } from "../../actions";
import { load } from "../../load";

type Props = { params: Promise<{ pk: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const generateMetadata = () => pageMeta({ title: `Candidate | ${config.brandName}`, noindex: true });

export default async function Page({ params, searchParams }: Props) {
  const user = await requireRecruiter();
  const reveal = (await searchParams).reveal === "1";
  const d = await load(async () => applicationDetail(user, Number((await params).pk), reveal));
  const { app, job, blind, result: r } = d;
  const pageUrl = `/app/candidates/${app.id}/`;
  return (
    <div className="container">
      <nav className="breadcrumbs"><Link href="/app/">Dashboard</Link> / <Link href={`/app/jobs/${job.id}/`}>{job.title}</Link></nav>
      <div className="page-head">
        <div>
          <h1>{app.name}</h1>
          <p className="muted mb-0">{d.rank ? `Ranked #${d.rank} of ${d.rankedTotal} · ` : ""}{label(SOURCES, app.source)} {timeSince(app.createdAt)} ago</p>
        </div>
        <div className="flex">
          {d.prevId ? <Link className="btn btn-ghost btn-sm" href={`/app/candidates/${d.prevId}/`}>← Higher</Link> : null}
          {d.nextId ? <Link className="btn btn-ghost btn-sm" href={`/app/candidates/${d.nextId}/`}>Lower →</Link> : null}
        </div>
      </div>

      <div className="layout-side">
        <div>
          {app.status === "done" ? <ScoreReport r={r} audience="recruiter" />
            : app.status === "failed" ? <div className="alert alert-error">Could not analyse this resume: {app.error}</div>
              : <PendingPoller url={`/app/jobs/${job.id}/status/`} initial={null}>Analysing</PendingPoller>}
          <div className="card card-flat mt-2">
            <div className="flex between"><h3 className="mb-0">Resume text</h3>{blind ? <span className="pill pill-brand">Personal details hidden</span> : null}</div>
            <div className="resume-text mt-1">{d.resumeText || "No text could be extracted from this file."}</div>
          </div>
          {app.coverLetter ? <div className="card card-flat mt-2"><h3>Cover letter</h3><div className="resume-text">{app.coverLetter}</div></div> : null}
        </div>

        <aside>
          <div className="card">
            <form method="post" action={`${pageUrl}stage/`}>
              <input type="hidden" name="back" value={pageUrl} />
              <label htmlFor="stage">Stage</label>
              <div className="flex"><select id="stage" name="stage" defaultValue={app.stage}>{STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <button className="btn btn-primary btn-sm" type="submit">Move</button></div>
            </form>
            <dl className="kv mt-2">
              {blind ? <><dt>Identity</dt><dd>Hidden · <a href="?reveal=1">Reveal</a></dd></> : <>
                <dt>Email</dt><dd>{app.email ? <a href={`mailto:${app.email}`}>{app.email}</a> : "—"}</dd>
                <dt>Phone</dt><dd>{app.phone || "—"}</dd>
                {app.links.map((link) => <span key={link} className="contents"><dt>Link</dt><dd>
                  <a href={link.includes("http") ? link : `https://${link}`} rel="noopener nofollow" target="_blank">{truncateChars(link, 40)}</a></dd></span>)}
              </>}
              <dt>File</dt><dd>{blind ? <a href={`/files/resume/${app.resumeId}/?reveal=1`}>Download (reveals identity)</a>
                : <a href={`/files/resume/${app.resumeId}/`}>{truncateChars(app.resumeName, 32)}</a>}</dd>
            </dl>
            <form action={rescoreAction.bind(null, app.id)} className="mt-2"><button className="btn btn-ghost btn-sm" type="submit">Re-score</button></form>
          </div>

          <div className="card card-flat mt-2">
            <h3>Team notes</h3>
            <form action={noteAction.bind(null, app.id)}>
              <textarea name="body" rows={3} placeholder="Add a note for your team…" maxLength={4000} required aria-label="Note" />
              <button className="btn btn-ghost btn-sm mt-1" type="submit">Add note</button>
            </form>
            <ul className="list-clean mt-1">{d.notes.length ? d.notes.map((n) => (
              <li key={n.id}><p className="mb-0"><Lines text={n.body} /></p><span className="small muted">{n.author} · {timeSince(n.createdAt)} ago</span></li>
            )) : <li className="small muted">No notes yet.</li>}</ul>
          </div>

          <div className="card card-flat mt-2">
            <h3>History</h3>
            <ul className="list-clean small">{d.events.length ? d.events.map((e) => (
              <li key={e.id}>{e.actor} moved to <strong>{label(STAGES, e.toStage)}</strong><br /><span className="muted">{formatDate(e.createdAt, config.timeZone, true)}</span></li>
            )) : <li className="muted">No stage changes yet.</li>}</ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
