import Link from "next/link";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

export const generateMetadata = () => pageMeta({
  title: `Pricing: free during launch | ${config.brandName}`,
  description: `${config.brandName} is free during launch: unlimited jobs, AI resume screening and a careers page. Job seekers are always free.`,
});

export default function Page() {
  return (
    <div className="container section">
      <div className="center narrow">
        <span className="eyebrow">Launch offer</span>
        <h1>Simple pricing</h1>
        <p className="lead muted">Everything is free while we launch. Early employers keep preferential pricing when paid plans arrive.</p>
      </div>
      <div className="grid grid-3 mt-3">
        <div className="card">
          <h3>Job seeker</h3><div className="price">Free</div><p className="muted">Always.</p>
          <ul className="ticks"><li>ATS resume checker</li><li>Match score before applying</li><li>One-click applications</li><li>Application tracking</li></ul>
          <Link className="btn btn-ghost" href="/accounts/signup/?type=candidate">Create account</Link>
        </div>
        <div className="card plan-featured">
          <span className="pill pill-brand">Launch offer</span>
          <h3 className="mt-1">Employer</h3><div className="price">Free</div><p className="muted">During launch.</p>
          <ul className="ticks"><li>Unlimited job posts</li><li>Explainable AI screening</li><li>Bulk resume upload</li><li>Careers page + Google for Jobs</li><li>Blind screening</li><li>CSV export</li></ul>
          <Link className="btn btn-primary" href="/accounts/signup/?type=recruiter">Start hiring</Link>
        </div>
        <div className="card">
          <h3>Agency &amp; enterprise</h3><div className="price">Talk to us</div><p className="muted">Custom setup.</p>
          <ul className="ticks"><li>Private deployment on your servers</li><li>Custom skills taxonomy</li><li>Single sign-on</li><li>Priority support</li></ul>
          <a className="btn btn-ghost" href={`mailto:${config.supportEmail}`}>Contact sales</a>
        </div>
      </div>
    </div>
  );
}
