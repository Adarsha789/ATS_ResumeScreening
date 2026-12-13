import Link from "next/link";

import { AutoSubmit, Dropzone, PendingPoller, StageSelect } from "@/components/client";
import { pageMeta } from "@/components/site";
import { APP_STATUSES, EDUCATION_CHOICES, JOB_STATUSES, label, SOURCES, STAGES } from "@/lib/choices";
import { config } from "@/lib/config";
import { floatFormat } from "@/lib/text";
import { pipeline } from "@/server/ats";
import { isPublic, jobUrl, locationLabel } from "@/server/jobs";
import { requireRecruiter } from "@/server/request";

import { load } from "../../load";

type Props = { params: Promise<{ pk: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const generateMetadata = () => pageMeta({ title: `Candidates | ${config.brandName}`, noindex: true });

const statusPill = (s: string) => (s === "open" ? "pill-ok" : s === "draft" ? "pill-warn" : "");

export default async function Page({ params, searchParams }: Props) {
  const user = await requireRecruiter();
  const sp = await searchParams;
  const data = await load(async () => pipeline(user, Number((await params).pk), sp));
  const { job, jobDoc: doc } = data;
  const location = locationLabel(job);
  const query = (changes: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => !!e[1]));
    for (const [k, v] of Object.entries(changes)) if (v) p.set(k, v); else p.delete(k);
    p.delete("page");
    const s = p.toString();
    return s ? `?${s}` : "?";
  };
  const filtered = Boolean(data.stage || data.minScore || data.mustOnly);
  return (
    <div className="container">
      <div className="page-head">
        <div>
          <h1>{job.title}</h1>
          <div className="flex small muted">
            <span className={`pill ${statusPill(job.status)}`}>{label(JOB_STATUSES, job.status)}</span>
            {location ? <span>{location}</span> : null}
            <Link href={jobUrl(job)}>Public page ↗</Link>
          </div>
        </div>
        <div className="flex">
          <Link className="btn btn-ghost btn-sm" href={`/app/jobs/${job.id}/weights/`}>Scoring weights</Link>
          <a className="btn btn-ghost btn-sm" href={`/app/jobs/${job.id}/export.csv`}>Export CSV</a>
          <Link className="btn btn-ghost btn-sm" href={`/app/jobs/${job.id}/edit/`}>Edit job</Link>
        </div>
      </div>

      <div className="grid grid-2">
        <form method="post" encType="multipart/form-data" action={`/app/jobs/${job.id}/upload/`} className="card card-flat">
          <Dropzone name="files" multiple required empty="Drop resumes here or choose files"
            help={`PDF, DOCX or TXT · up to ${config.maxBulkFiles} files · duplicates are skipped`} />
          <button className="btn btn-primary mt-2" type="submit">Upload and screen</button>
        </form>
        <div className="card card-flat">
          <h3>Screening for</h3>
          {doc.mustHave.length ? <><p className="small muted mb-1">Must-have</p><div className="pills">{doc.mustHave.map((s) => <span key={s} className="pill pill-brand">{s}</span>)}</div></> : null}
          {doc.niceToHave.length ? <><p className="small muted mb-1 mt-1">Nice-to-have</p><div className="pills">{doc.niceToHave.map((s) => <span key={s} className="pill">{s}</span>)}</div></> : null}
          <p className="small muted mt-1 mb-0">{doc.minYears ? `${floatFormat(doc.minYears)}+ years · ` : ""}
            {job.educationLevel ? `${label(EDUCATION_CHOICES, String(job.educationLevel))}+ · ` : ""}
            <Link href={`/app/jobs/${job.id}/edit/`}>Edit requirements</Link></p>
          {data.blind ? <p className="mt-1 mb-0"><span className="pill pill-brand">Blind screening on</span></p> : null}
        </div>
      </div>

      {data.pending ? <PendingPoller url={`/app/jobs/${job.id}/status/`} initial={data.pending}>Analysing</PendingPoller> : null}

      <nav className="tabs mt-3" aria-label="Stages">
        <Link href={query({ stage: "" })} className={!data.stage ? "active" : undefined}>All <span className="count">{data.total}</span></Link>
        {STAGES.map(([key, l]) => (
          <Link key={key} href={query({ stage: key })} className={data.stage === key ? "active" : undefined}>{l} <span className="count">{data.counts[key] ?? 0}</span></Link>
        ))}
      </nav>

      <form method="get" className="toolbar">
        {data.stage ? <input type="hidden" name="stage" value={data.stage} /> : null}
        <AutoSubmit>
          <label htmlFor="min" className="small mb-0">Minimum score</label>
          <select id="min" name="min" defaultValue={data.minScore}>
            <option value="">Any</option><option value="40">40+</option><option value="60">60+</option><option value="75">75+</option>
          </select>
          <label className="small mb-0"><input type="checkbox" name="must" value="1" defaultChecked={data.mustOnly} /> Meets all must-haves</label>
        </AutoSubmit>
        <noscript><button className="btn btn-ghost btn-sm" type="submit">Filter</button></noscript>
        <span className="spacer" />
        <span className="small muted">{data.applications.length} shown · ranked by score</span>
      </form>

      {data.applications.length ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Candidate</th><th>Score</th><th>Match</th><th>Must-haves</th><th>Experience</th><th>Stage</th><th>Source</th></tr></thead>
            <tbody>{data.applications.map((a, i) => (
              <tr key={a.id}>
                <td className="num muted">{i + 1}</td>
                <td><Link className="row-link" href={`/app/candidates/${a.id}/`}>{a.name}</Link>
                  {a.email ? <><br /><span className="small muted">{a.email}</span></> : null}</td>
                {a.status === "done" ? <>
                  <td className="num"><span className={`score-chip band-${a.band}`}>{a.score}</span></td>
                  <td><span className={`pill band-${a.band}`}>{a.bandLabel}</span></td>
                  <td className="num">{a.mustSummary || "—"}</td>
                  <td className="num">{a.years !== null && a.years !== undefined ? `${a.years} yrs` : "—"}</td>
                </> : a.status === "failed" ? (
                  <td colSpan={4}><span className="pill pill-bad">Failed</span> <span className="small muted">{a.error}</span></td>
                ) : <td colSpan={4}><span className="small muted">{label(APP_STATUSES, a.status)}…</span></td>}
                <td>
                  <label className="sr-only" htmlFor={`stage-${a.id}`}>Stage</label>
                  <StageSelect id={`stage-${a.id}`} url={`/app/candidates/${a.id}/stage/`} value={a.stage} stages={STAGES as [string, string][]} />
                </td>
                <td className="small muted">{label(SOURCES, a.source)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className="card empty">
          <p>No candidates {filtered ? "match these filters" : "yet"}.</p>
          {!filtered ? <p className="small">Upload resumes above{isPublic(job) ? <>, or share your <Link href={jobUrl(job)}>job page</Link></>
            : ", or set the job to Open to receive applications"}.</p> : null}
        </div>
      )}
    </div>
  );
}
