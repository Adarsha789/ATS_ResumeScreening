/** Explainable match report for an engine result. Audience "candidate" also shows improvement tips. */
import { pct } from "@/lib/text";

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const STATUS_PILL: Record<string, string> = { matched: "pill-ok", listed: "pill-brand", implied: "pill-warn",
  missing: "pill-bad", pass: "pill-ok", warn: "pill-warn", fail: "pill-bad" };
export const statusPill = (status: string) => STATUS_PILL[status] ?? "";

export function ScoreReport({ r, audience }: { r: R; audience: "recruiter" | "candidate" }) {
  const e: R = r.experience ?? {};
  const roles: R[] = e.roles ?? [];
  const requirements: R[] = [...(r.requirements ?? [])].sort((a, b) => b.score - a.score);
  return (
    <>
      <div className="card">
        <div className="report-head">
          <div className={`score-ring band-${r.band}`} aria-label={`Match score ${r.score} out of 100`}>{r.score}</div>
          <div>
            <span className={`pill band-${r.band}`}>{r.band_label}</span>
            {r.meets_all_must_haves ? <> <span className="pill pill-ok">Meets all must-haves</span></> : null}
            {" "}<span className="pill" title="How much text and structure the engine could read">Confidence: {r.confidence}</span>
            <p className="muted mt-1 mb-0 small">Score out of 100, built from the parts below. Each part shows the evidence it used.</p>
          </div>
        </div>
        <div className="breakdown">
          {(r.breakdown as R[]).map((b) => (
            <div className="breakdown-row" key={b.key}>
              <span className="label">{b.label}</span>
              <progress max={100} value={pct(b.score)} aria-label={`${b.label} ${pct(b.score)}%`}>{pct(b.score)}%</progress>
              <span className="pts">{b.points} / {b.weight}</span>
              <span className="summary">{b.summary}{b.method === "semantic" ? " · semantic match" : b.method === "overlap" ? " · word-overlap match" : ""}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-2 mt-2">
        <div className="card card-flat">
          <h3>Strengths</h3>
          <ul className="list-clean">{r.strengths.length ? (r.strengths as string[]).map((s) => <li key={s} className="check-ok">{s}</li>)
            : <li className="muted">No clear strengths found for this job.</li>}</ul>
        </div>
        <div className="card card-flat">
          <h3>Gaps</h3>
          <ul className="list-clean">{r.gaps.length ? (r.gaps as string[]).map((g) => <li key={g} className="check-gap">{g}</li>)
            : <li className="muted">No major gaps found.</li>}</ul>
        </div>
      </div>

      {r.must_have.length || r.nice_to_have.length ? (
        <div className="card card-flat mt-2">
          <h3>Skills</h3>
          {r.must_have.length ? <>
            <p className="small muted mb-1">Must-have</p>
            <ul className="list-clean">
              {(r.must_have as R[]).map((s) => (
                <li key={s.skill}>
                  <span className={`pill ${statusPill(s.status)}`}>{s.skill}</span>{" "}
                  <span className="small muted">{s.status === "matched" ? `used in ${s.section}`
                    : s.status === "listed" ? `listed in ${s.section} (not shown in work experience)`
                      : s.status === "implied" ? `not mentioned; partial credit from ${s.via}` : "not found"}</span>
                  {s.evidence ? <p className="evidence">{s.evidence}</p> : null}
                </li>
              ))}
            </ul>
          </> : null}
          {r.nice_to_have.length ? <>
            <p className="small muted mb-1 mt-2">Nice-to-have</p>
            <div className="pills">{(r.nice_to_have as R[]).map((s) =>
              <span key={s.skill} className={`pill ${statusPill(s.status)}`} title={s.status}>{s.skill}</span>)}</div>
          </> : null}
        </div>
      ) : null}

      {requirements.length ? (
        <div className="card card-flat mt-2">
          <h3>Requirement by requirement</h3>
          <p className="small muted">Each line from the job description, matched to the closest part of the resume.</p>
          <ul className="list-clean">
            {requirements.map((q, i) => (
              <li key={i}>
                <div className="flex between"><strong>{q.text}</strong>
                  <span className={`pill ${q.score >= 0.5 ? "pill-ok" : q.score >= 0.3 ? "pill-warn" : "pill-bad"}`}>{pct(q.score)}%</span></div>
                {q.score >= 0.3 ? <p className="evidence">{q.evidence}</p> : <p className="small muted mb-0">No clear evidence in the resume.</p>}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid grid-2 mt-2">
        <div className="card card-flat">
          <h3>Experience</h3>
          <p className="mb-1">
            {e.years !== null && e.years !== undefined ? <>
              <strong>{e.years} years</strong>{" "}
              {e.method === "timeline" ? `from ${roles.length} dated role${roles.length === 1 ? "" : "s"}` : "as stated"}
              {e.relevant_years !== null && e.relevant_years !== undefined ? <>, <strong>{e.relevant_years}</strong> relevant</> : null}
            </> : "No dated work history found"}
            {r.required_years ? ` · job asks for ${r.required_years}+` : null}
          </p>
          {roles.length ? <ul className="list-clean small">{roles.map((role, i) => (
            <li key={i}>{role.start} → {role.end} ({role.months} months){role.bs_converted ? <> <span className="pill">BS date converted</span></> : null}
              <br /><span className="muted">{role.line}</span></li>
          ))}</ul> : null}
        </div>
        <div className="card card-flat">
          <h3>Keywords</h3>
          {r.keywords.matched.length ? <><p className="small muted mb-1">Found</p>
            <div className="pills">{(r.keywords.matched as string[]).map((k) => <span key={k} className="pill pill-ok">{k}</span>)}</div></> : null}
          {r.keywords.missing.length ? <><p className="small muted mb-1 mt-2">Missing from resume</p>
            <div className="pills">{(r.keywords.missing as string[]).map((k) => <span key={k} className="pill">{k}</span>)}</div></> : null}
          <p className="small muted mt-2 mb-0">Education: {r.education.label}</p>
        </div>
      </div>

      {audience === "candidate" && r.tips.length ? (
        <div className="card card-flat mt-2">
          <h3>How to improve this match</h3>
          <ul className="list-clean">{(r.tips as string[]).map((t) => <li key={t} className="check-tip">{t}</li>)}</ul>
          <p className="small muted mb-0">Only add skills you actually have. Recruiters check.</p>
        </div>
      ) : null}
      <p className="small muted mt-2">Engine {r.engine} · Name, gender, age, religion, caste, photo and college name are never
        used in scoring. <a href="/how-scoring-works/">How scoring works</a></p>
    </>
  );
}
