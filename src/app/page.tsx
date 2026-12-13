import Link from "next/link";

import { JobCard, JsonLd, pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { organizationLd, softwareLd, websiteLd } from "@/server/seo";
import { latestJobs } from "@/server/web";

export const generateMetadata = () => pageMeta({
  title: `${config.brandName}: AI applicant tracking system & free ATS resume checker`,
  description: `Hire faster with explainable AI resume screening. ${config.brandName} ranks candidates and shows why. ` +
    "Free ATS resume checker and job board for job seekers in Nepal, India and South Asia.",
});

export default async function Home() {
  const latest = await latestJobs(6);
  return (
    <>
      <JsonLd items={[organizationLd(), websiteLd(), softwareLd()]} />
      <section className="hero">
        <div className="container split">
          <div>
            <span className="eyebrow">Applicant tracking · Resume screening · Job board</span>
            <h1>Hire the right people. See exactly why they rank.</h1>
            <p className="lead">{config.brandName} reads every resume, ranks candidates against your job, and explains each
              score with evidence from the resume. No black box, and no guessing.</p>
            <div className="hero-actions">
              <Link className="btn btn-primary btn-lg" href="/accounts/signup/?type=recruiter">Start hiring free</Link>
              <Link className="btn btn-ghost btn-lg" href="/ats-resume-checker/">Check my resume free</Link>
            </div>
            <p className="small muted mt-2">Free during launch · No credit card · Built for Nepal, India and South Asia</p>
          </div>
          <div className="card" aria-label="Example match report">
            <div className="report-head">
              <div className="score-ring band-strong">86</div>
              <div><span className="pill band-strong">Strong match</span><p className="small muted mt-1 mb-0">Senior Backend Developer</p></div>
            </div>
            <div className="breakdown">
              <div className="breakdown-row"><span className="label">Must-have skills</span><progress max={100} value={100}>100%</progress><span className="pts">35 / 35</span></div>
              <div className="breakdown-row"><span className="label">Job requirements</span><progress max={100} value={78}>78%</progress><span className="pts">19.5 / 25</span></div>
              <div className="breakdown-row"><span className="label">Experience</span><progress max={100} value={100}>100%</progress><span className="pts">15 / 15</span></div>
            </div>
            <p className="evidence">“Reduced PostgreSQL query latency by 40% through indexing…” matched “Optimize PostgreSQL queries”</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <h2 className="center">One platform, both sides of hiring</h2>
          <p className="center muted narrow">Employers screen hundreds of resumes in minutes. Job seekers see how they match before they apply.</p>
          <div className="grid grid-3 mt-3">
            <div className="card"><div className="feature-icon">1</div><h3>Explainable ranking</h3><p className="muted mb-0">Every score is broken into must-have skills, requirement coverage, relevant experience, education and keywords, each with the line from the resume that supports it.</p></div>
            <div className="card"><div className="feature-icon">2</div><h3>Understands meaning, not just words</h3><p className="muted mb-0">A language model running on our own servers matches “built payment APIs in Django” to “REST API development”. A skills map knows that PostgreSQL counts toward SQL.</p></div>
            <div className="card"><div className="feature-icon">3</div><h3>Fair by design</h3><p className="muted mb-0">Blind screening hides names, photos, age, religion, caste and marital status, which South Asian CVs often include. None of these are ever scored.</p></div>
            <div className="card"><div className="feature-icon">4</div><h3>Bulk screening</h3><p className="muted mb-0">Drop in 100 PDFs or Word files. Duplicates are caught automatically and scores appear as each resume is analysed.</p></div>
            <div className="card"><div className="feature-icon">5</div><h3>Hiring pipeline</h3><p className="muted mb-0">Move candidates from New to Hired, leave team notes, export to CSV, and keep a full audit trail of every decision.</p></div>
            <div className="card"><div className="feature-icon">6</div><h3>Careers page and Google Jobs</h3><p className="muted mb-0">Every open job gets a fast, search-optimised page with Google for Jobs markup and one-click apply.</p></div>
          </div>
        </div>
      </section>

      <section className="section section-alt">
        <div className="container split">
          <div>
            <span className="eyebrow">For job seekers</span>
            <h2>Free ATS resume checker</h2>
            <p className="muted">Upload your resume and, optionally, paste a job description. You&apos;ll see what applicant tracking systems can read, your match score, the skills you&apos;re missing and exactly what to fix. Nothing is stored.</p>
            <Link className="btn btn-accent" href="/ats-resume-checker/">Check my resume</Link>
          </div>
          <div className="card">
            <ul className="list-clean">
              <li className="check-ok">Readable text: 612 words extracted</li>
              <li className="check-ok">Dated work history: 3 roles, 4.5 years</li>
              <li className="check-gap">Kubernetes is in your skills list but not shown in any role</li>
              <li className="check-tip">Add numbers: “Reduced processing time by 30%”</li>
            </ul>
          </div>
        </div>
      </section>

      {latest.length ? (
        <section className="section">
          <div className="container">
            <div className="flex between"><h2 className="mb-0">Latest jobs</h2><Link href="/jobs/">All jobs →</Link></div>
            <div className="mt-2">{latest.map(({ job, org }) => <JobCard key={job.id} job={job} org={org} />)}</div>
          </div>
        </section>
      ) : null}

      <section className="section">
        <div className="narrow center">
          <h2>Start hiring with clarity</h2>
          <p className="muted">Set up your careers page and screen your first batch of resumes in under ten minutes.</p>
          <Link className="btn btn-primary btn-lg" href="/accounts/signup/?type=recruiter">Create a free employer account</Link>
        </div>
      </section>
    </>
  );
}
