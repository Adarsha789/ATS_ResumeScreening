import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { JobCard, JsonLd, pageMeta, Paragraphs } from "@/components/site";
import { EMPLOYMENT_TYPES, label, WORKPLACES } from "@/lib/choices";
import { config } from "@/lib/config";
import { floatFormat, formatDate, truncateChars, truncateWords } from "@/lib/text";
import { isCandidate } from "@/server/accounts";
import { companyUrl, initials, jobUrl, locationLabel, salaryLabel } from "@/server/jobs";
import { currentUser } from "@/server/request";
import { breadcrumbsLd, jobPostingLd } from "@/server/seo";
import { jobDetail } from "@/server/web";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };

const APPLY_NOTICE: Record<string, string> = {
  closed: "This job is no longer accepting applications.",
  recruiter: "You are signed in as an employer. Sign in as a job seeker to apply.",
};

const load = cache(async (slug: string) => jobDetail(slug, await currentUser()));

export async function generateMetadata({ params }: Props) {
  const data = await load((await params).slug);
  if (!data) return pageMeta({ noindex: true });
  const { job, org } = data;
  const salary = salaryLabel(job);
  return pageMeta({
    title: `${job.title} at ${org.name}${job.city ? `, ${job.city}` : ""} | ${config.brandName}`,
    description: `${org.name} is hiring a ${job.title}${job.city ? ` in ${job.city}` : ""}. ` +
      `${label(EMPLOYMENT_TYPES, job.employmentType)}${salary ? `, ${salary}` : ""}. ${truncateChars(job.description, 110)}`,
    ogTitle: `${job.title} at ${org.name}`, ogDescription: truncateChars(job.description, 180), noindex: !data.isPublic,
  });
}

export default async function Page({ params, searchParams }: Props) {
  const notice = APPLY_NOTICE[(await searchParams).apply ?? ""];
  const data = await load((await params).slug);
  if (!data) notFound();
  const user = await currentUser();
  const { job, org } = data;
  const location = locationLabel(job);
  const salary = salaryLabel(job);
  const ld: unknown[] = [breadcrumbsLd([["Jobs", "/jobs/"], [job.title, jobUrl(job)]])];
  if (data.isPublic) ld.push(jobPostingLd(job, org));
  return (
    <div className="container">
      <JsonLd items={ld} />
      <nav className="breadcrumbs" aria-label="Breadcrumb"><Link href="/">Home</Link> / <Link href="/jobs/">Jobs</Link> / {job.title}</nav>
      {notice ? <ul className="messages" role="status"><li className="alert alert-info">{notice}</li></ul> : null}
      {!data.isPublic ? <div className="alert alert-warning">This job is {job.status === "draft"
        ? "a draft and is only visible to your team" : "closed and no longer accepting applications"}.</div> : null}
      <div className="layout-side mt-2">
        <article>
          <div className="flex">
            <div className="org-avatar" aria-hidden="true">{initials(org.name)}</div>
            <div>
              <h1 className="mb-0">{job.title}</h1>
              <div className="job-meta"><Link href={companyUrl(org)}>{org.name}</Link>{location ? <span>{location}</span> : null}
                <span>{label(EMPLOYMENT_TYPES, job.employmentType)}</span>{job.department ? <span>{job.department}</span> : null}</div>
            </div>
          </div>
          {data.skills.length ? <div className="pills mt-2">{data.skills.map((s) => <span key={s} className="pill pill-brand">{s}</span>)}</div> : null}
          <div className="job-body mt-3"><Paragraphs text={job.description} /></div>
        </article>
        <aside className="sticky-card">
          <div className="card">
            <dl className="kv">
              {salary ? <><dt>Salary</dt><dd>{salary}</dd></> : null}
              <dt>Type</dt><dd>{label(EMPLOYMENT_TYPES, job.employmentType)}</dd>
              <dt>Workplace</dt><dd>{label(WORKPLACES, job.workplace)}</dd>
              {location ? <><dt>Location</dt><dd>{location}</dd></> : null}
              {job.minYears ? <><dt>Experience</dt><dd>{floatFormat(job.minYears)}+ years</dd></> : null}
              {job.validThrough ? <><dt>Apply by</dt><dd>{formatDate(job.validThrough, config.timeZone)}</dd></> : null}
              {job.publishedAt ? <><dt>Posted</dt><dd>{formatDate(job.publishedAt, config.timeZone)}</dd></> : null}
            </dl>
            {data.isPublic ? <>
              <Link className="btn btn-primary btn-lg mt-2" href={`${jobUrl(job)}apply/`}>Apply now</Link>
              {isCandidate(user) ? <div className="mt-1"><Link className="btn btn-ghost" href={`${jobUrl(job)}match/`} prefetch={false}>Check my match first</Link></div>
                : !user ? <p className="small muted mt-2 mb-0"><Link href={`/accounts/signup/?type=candidate&next=${encodeURIComponent(jobUrl(job))}`}>Create a free account</Link> to see your match score before applying.</p> : null}
            </> : null}
            {user && user.organizationId === org.id ? <Link className="btn btn-ghost btn-sm mt-2" href={`/app/jobs/${job.id}/`}>Open in dashboard</Link> : null}
          </div>
          {org.about ? <div className="card card-flat mt-2"><h3>About {org.name}</h3><p className="small muted mb-1">{truncateWords(org.about, 60)}</p>
            <Link className="small" href={companyUrl(org)}>All jobs at {org.name} →</Link></div> : null}
        </aside>
      </div>
      {data.similar.length ? <section className="mt-4"><h2>More jobs at {org.name}</h2>
        {data.similar.map((s) => <JobCard key={s.job.id} job={s.job} org={s.org} />)}</section> : null}
    </div>
  );
}
