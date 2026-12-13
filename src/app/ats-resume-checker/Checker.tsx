"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Dropzone } from "@/components/client";
import { ScoreReport, statusPill } from "@/components/ScoreReport";

import { checkAction, type CheckerState } from "./actions";

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function Checker() {
  const [state, action, pending] = useActionState(checkAction, {} as CheckerState);
  const s = state as R;
  const q = s.quality as R | undefined;
  const p = s.profile as R | undefined;
  return (
    <>
      <section className="hero">
        <div className="container">
          <span className="eyebrow">Free · No sign-up · Nothing stored</span>
          <h1>Free ATS resume checker</h1>
          <p className="lead">See what applicant tracking systems can read in your resume, how well you match a job, and exactly what to fix.</p>
          {s.error ? <ul className="messages" role="status"><li className="alert alert-error">{s.error}</li></ul> : null}
          {s.info ? <ul className="messages" role="status"><li className="alert alert-info">{s.info}</li></ul> : null}
          <form action={action} className="card mt-3">
            <div className="grid grid-2">
              <div>
                <label htmlFor="id_resume">Your resume</label>
                <Dropzone id="id_resume" name="resume" required empty={s.filename || "Drag your resume here or choose a file"} help="PDF, DOCX or TXT · max 5 MB" />
              </div>
              <div>
                <label htmlFor="id_jd">Job description <span className="muted">(optional, for a match score)</span></label>
                <textarea id="id_jd" name="job_description" rows={8} placeholder="Paste the job description here…" defaultValue={s.jd ?? ""} />
              </div>
            </div>
            <button className="btn btn-primary btn-lg mt-2" type="submit" disabled={pending}>{pending ? "Checking…" : "Check my resume"}</button>
          </form>
        </div>
      </section>

      {q && p ? (
        <section className="section">
          <div className="container">
            <h2>Results for {s.filename}</h2>
            <div className="grid grid-2">
              <div className="card">
                <div className="report-head">
                  <div className={`score-ring ${q.score >= 75 ? "band-strong" : q.score >= 55 ? "band-partial" : "band-low"}`}>{q.score}</div>
                  <div><h3 className="mb-0">ATS readability</h3><p className="small muted mb-0">How easily applicant tracking software can read and understand your resume.</p></div>
                </div>
                <ul className="list-clean mt-2">
                  {(q.checks as R[]).map((c) => <li key={c.key}><span className={`pill ${statusPill(c.status)}`}>{c.status}</span> <strong>{c.label}</strong><br /><span className="small muted">{c.detail}</span></li>)}
                </ul>
              </div>
              <div className="card">
                <h3>What we read</h3>
                <dl className="kv">
                  <dt>Email</dt><dd>{p.email || "Not found"}</dd>
                  <dt>Phone</dt><dd>{p.phone || "Not found"}</dd>
                  <dt>Sections</dt><dd>{(p.sections as string[]).join(", ")}</dd>
                  <dt>Experience</dt><dd>{p.experience.years !== null ? `${p.experience.years} years` : "No dated roles found"}</dd>
                  <dt>Education</dt><dd>{p.education.label}</dd>
                </dl>
                <p className="small muted mt-2 mb-1">Skills recognised ({p.skills.length})</p>
                <div className="pills">{p.skills.length ? (p.skills as string[]).map((k) => <span key={k} className="pill">{k}</span>) : <span className="muted small">None recognised</span>}</div>
              </div>
            </div>
            {s.result ? <><h2 className="mt-4">Match against the job description</h2><ScoreReport r={s.result} audience="candidate" /></> : null}
            <div className="card mt-3 center">
              <h3>Track your applications</h3>
              <p className="muted">Create a free job-seeker account to save your resume, apply in one click and check your match before you apply.</p>
              <Link className="btn btn-primary" href="/accounts/signup/?type=candidate">Create free account</Link>
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}
