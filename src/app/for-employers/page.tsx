import Link from "next/link";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

export const generateMetadata = () => pageMeta({
  title: `Applicant tracking system with AI resume screening for employers | ${config.brandName}`,
  description: "Screen hundreds of resumes in minutes with explainable AI ranking, blind screening, a hiring pipeline and " +
    "a free careers page. Built for employers and recruiters in Nepal, India and South Asia.",
});

export default function Page() {
  return (
    <>
      <section className="hero">
        <div className="container">
          <span className="eyebrow">For employers &amp; recruitment agencies</span>
          <h1>An ATS that shows its working</h1>
          <p className="lead">Post a job, collect applications or upload a folder of CVs, and get a ranked shortlist in minutes, with the evidence behind every score.</p>
          <div className="hero-actions"><Link className="btn btn-primary btn-lg" href="/accounts/signup/?type=recruiter">Start free</Link><Link className="btn btn-ghost btn-lg" href="/how-scoring-works/">How scoring works</Link></div>
        </div>
      </section>
      <section className="section">
        <div className="container grid grid-2">
          <div className="card"><h3>Rank 100 resumes before your tea gets cold</h3><p className="muted mb-0">Upload PDFs and Word files in bulk. Each resume is read, structured and scored in the background, and duplicates are caught automatically.</p></div>
          <div className="card"><h3>Scores your team can defend</h3><p className="muted mb-0">Each score is split into must-have skills, requirement coverage, relevant experience, education and keywords. Click any candidate to see the exact lines that earned the points.</p></div>
          <div className="card"><h3>Tune it to the role</h3><p className="muted mb-0">Requirements are detected from your description automatically, and you can edit them. Adjust how much each part counts; all candidates are re-scored instantly.</p></div>
          <div className="card"><h3>Blind screening</h3><p className="muted mb-0">One switch hides names, contact details, photos, age, religion, caste and marital status while you shortlist. Reduce bias and protect candidate privacy.</p></div>
          <div className="card"><h3>Pipeline and audit trail</h3><p className="muted mb-0">Move candidates through New → Screening → Shortlisted → Interview → Offer → Hired. Notes and every stage change are logged with who made it and when.</p></div>
          <div className="card"><h3>Your careers page, indexed by Google</h3><p className="muted mb-0">Each open job gets a fast page with Google for Jobs structured data, a sitemap entry and one-click apply, so you get more applicants without paying for ads.</p></div>
        </div>
      </section>
      <section className="section section-alt">
        <div className="narrow center">
          <h2>Private by default</h2>
          <p className="muted">Resumes are analysed on our own servers. No candidate data is sent to third-party AI services. Files are only available to your organisation.</p>
          <Link className="btn btn-primary btn-lg" href="/accounts/signup/?type=recruiter">Create employer account</Link>
        </div>
      </section>
    </>
  );
}
