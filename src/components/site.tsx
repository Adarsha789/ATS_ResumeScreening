/** Server components shared by pages. */
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";

import type { Job, Organization } from "@/db/schema";
import { EMPLOYMENT_TYPES, label } from "@/lib/choices";
import { config } from "@/lib/config";
import { timeSince } from "@/lib/text";
import { companyUrl, initials, jobUrl, locationLabel, salaryLabel } from "@/server/jobs";
import { toJsonLd } from "@/server/seo";

/** Page metadata like the Django base template: title, description, canonical or noindex, Open Graph. */
export async function pageMeta({ title, description, noindex = false, ogTitle, ogDescription, ogType = "website" }: {
  title?: string; description?: string; noindex?: boolean; ogTitle?: string; ogDescription?: string; ogType?: "website" | "article";
}): Promise<Metadata> {
  const path = ((await headers()).get("x-pathname") || "/").split("?")[0];
  const url = config.siteUrl + path;
  const desc = description ?? `${config.brandName} is an applicant tracking system with explainable AI resume screening ` +
    "for South Asian employers, plus a free ATS resume checker for job seekers.";
  return {
    title: title ?? `${config.brandName}: AI applicant tracking and resume screening`,
    description: desc,
    metadataBase: new URL(config.siteUrl),
    ...(noindex ? { robots: { index: false, follow: true } } : { alternates: { canonical: url } }),
    openGraph: {
      siteName: config.brandName, type: ogType, url, title: ogTitle ?? config.brandName,
      description: ogDescription ?? "Explainable AI resume screening and hiring pipeline. Free ATS resume checker for job seekers.",
      images: [`${config.siteUrl}/img/og.png`],
    },
    twitter: { card: "summary_large_image" },
    icons: { icon: { url: "/img/favicon.svg", type: "image/svg+xml" } },
  };
}

export async function JsonLd({ items }: { items: unknown[] }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <>{items.map((item, i) => (
    <script key={i} type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: toJsonLd(item) }} />
  ))}</>;
}

export function JobCard({ job, org }: { job: Job; org: Organization }) {
  const location = locationLabel(job);
  const salary = salaryLabel(job);
  return (
    <article className="card job-card">
      <div className="org-avatar" aria-hidden="true">{initials(org.name)}</div>
      <div>
        <h3 className="mb-0"><Link href={jobUrl(job)}>{job.title}</Link></h3>
        <div className="job-meta">
          <Link href={companyUrl(org)}>{org.name}</Link>
          {location ? <span>{location}</span> : null}
          <span>{label(EMPLOYMENT_TYPES, job.employmentType)}</span>
          {salary ? <span>{salary}</span> : null}
          {job.publishedAt ? <span>Posted {timeSince(job.publishedAt)} ago</span> : null}
        </div>
      </div>
    </article>
  );
}

/** Text with newlines kept, like Django's linebreaksbr. */
export function Lines({ text }: { text: string }) {
  const parts = text.split("\n");
  return <>{parts.map((p, i) => <span key={i}>{p}{i < parts.length - 1 ? <br /> : null}</span>)}</>;
}

/** Paragraphs on blank lines, like Django's linebreaks. */
export function Paragraphs({ text }: { text: string }) {
  return <>{text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p, i) => <p key={i}><Lines text={p} /></p>)}</>;
}
