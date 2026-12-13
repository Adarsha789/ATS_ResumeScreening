import Link from "next/link";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

export const generateMetadata = () => pageMeta({
  title: `For job seekers: free resume checker, job match scores & job board | ${config.brandName}`,
  description: "Know your match before you apply. Free ATS resume checker, match scores against real jobs, specific tips " +
    "and one-click applications. Free for job seekers.",
});

export default function Page() {
  return (
    <>
      <section className="hero">
        <div className="container">
          <span className="eyebrow">For job seekers · Always free</span>
          <h1>Know your match before you apply</h1>
          <p className="lead">See how employers&apos; screening software reads your resume, which skills a job wants that you&apos;re not showing, and what to change.</p>
          <div className="hero-actions"><Link className="btn btn-primary btn-lg" href="/ats-resume-checker/">Check my resume</Link><Link className="btn btn-ghost btn-lg" href="/jobs/">Browse jobs</Link></div>
        </div>
      </section>
      <section className="section">
        <div className="container grid grid-3">
          <div className="card"><div className="feature-icon">1</div><h3>Free ATS check</h3><p className="muted mb-0">Find out whether your resume can be read at all, then fix missing sections, dates and contact details.</p></div>
          <div className="card"><div className="feature-icon">2</div><h3>Match score per job</h3><p className="muted mb-0">The same explainable score employers see: must-have skills, requirement coverage and experience, with evidence.</p></div>
          <div className="card"><div className="feature-icon">3</div><h3>Track applications</h3><p className="muted mb-0">Save your resume once, apply in one click and see the status of every application.</p></div>
        </div>
        <div className="center mt-3"><Link className="btn btn-primary btn-lg" href="/accounts/signup/?type=candidate">Create free account</Link></div>
      </section>
    </>
  );
}
