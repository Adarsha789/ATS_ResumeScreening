import "./globals.css";

import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { FlashSeen, NavToggle } from "@/components/client";
import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { isRecruiter } from "@/server/accounts";
import { currentPath, currentUser, readFlash } from "@/server/request";

import { logout } from "./accounts/actions";

export const generateMetadata = (): Promise<Metadata> => pageMeta({});
export const viewport: Viewport = { themeColor: "#4f46e5", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [user, messages, path] = await Promise.all([currentUser(), readFlash(), currentPath()]);
  const active = (match: boolean) => (match ? "active" : undefined);
  const year = new Date().getFullYear();
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <header className="site-header">
          <div className="container">
            <Link className="logo" href="/" aria-label={`${config.brandName} home`}>
              <span className="logo-mark" aria-hidden="true">{config.brandMark}</span>
              <span>{config.brandName}{config.showCompany ? <small>{`by ${config.companyName}`}</small> : null}</span>
            </Link>
            <NavToggle />
            <nav className="nav" aria-label="Main">
              <Link href="/jobs/" className={active(path.startsWith("/jobs/"))}>Jobs</Link>
              <Link href="/ats-resume-checker/" className={active(path.startsWith("/ats-resume-checker/"))}>Resume checker</Link>
              <Link href="/for-employers/" className={active(path.startsWith("/for-employers/"))}>For employers</Link>
              <Link href="/pricing/" className={active(path.startsWith("/pricing/"))}>Pricing</Link>
            </nav>
            <div className="nav-right">
              {user ? <>
                {isRecruiter(user) ? <Link className="btn btn-ghost btn-sm" href="/app/">Dashboard</Link>
                  : <Link className="btn btn-ghost btn-sm" href="/me/">My applications</Link>}
                <Link className="btn btn-ghost btn-sm" href="/accounts/settings/">Settings</Link>
                <form action={logout} className="inline-form"><button className="btn btn-ghost btn-sm" type="submit">Log out</button></form>
              </> : <>
                <Link className="btn btn-ghost btn-sm" href="/accounts/login/">Log in</Link>
                <Link className="btn btn-primary btn-sm" href="/accounts/signup/?type=recruiter">Start hiring free</Link>
              </>}
            </div>
          </div>
        </header>
        <main id="main">
          {messages.length ? (
            <div className="container"><ul className="messages" role="status">
              {messages.map((m, i) => <li key={i} className={`alert alert-${m.level}`}>{m.text}</li>)}
            </ul><FlashSeen /></div>
          ) : null}
          {children}
        </main>
        <footer className="site-footer">
          <div className="container">
            <div className="footer-grid">
              <div>
                <Link className="logo" href="/"><span className="logo-mark" aria-hidden="true">{config.brandMark}</span><span>{config.brandName}</span></Link>
                <p className="muted mt-1">Explainable AI hiring for South Asia.{config.showCompany ? ` Developed by ${config.companyName}.` : ""}</p>
              </div>
              <div>
                <h4>Job seekers</h4>
                <ul>
                  <li><Link href="/jobs/">Browse jobs</Link></li>
                  <li><Link href="/ats-resume-checker/">Free ATS resume checker</Link></li>
                  <li><Link href="/for-job-seekers/">How it helps you</Link></li>
                </ul>
              </div>
              <div>
                <h4>Employers</h4>
                <ul>
                  <li><Link href="/for-employers/">Applicant tracking</Link></li>
                  <li><Link href="/how-scoring-works/">How scoring works</Link></li>
                  <li><Link href="/pricing/">Pricing</Link></li>
                </ul>
              </div>
              <div>
                <h4>Company</h4>
                <ul>
                  <li><Link href="/about/">About {config.companyName}</Link></li>
                  <li><Link href="/privacy/">Privacy</Link></li>
                  <li><Link href="/terms/">Terms</Link></li>
                  <li><a href={`mailto:${config.supportEmail}`}>Contact</a></li>
                </ul>
              </div>
            </div>
            <div className="footer-bottom">
              <span>© {year} {config.companyName}. All rights reserved.</span>
              {config.showCompany ? <span>{config.brandName} is developed by {config.companyName}.</span> : null}
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
