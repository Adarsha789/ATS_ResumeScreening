import Link from "next/link";
import { notFound } from "next/navigation";

import { AutoSubmit } from "@/components/client";
import { JobCard, pageMeta } from "@/components/site";
import { EMPLOYMENT_TYPES, WORKPLACES } from "@/lib/choices";
import { config } from "@/lib/config";
import { pluralize } from "@/lib/text";
import { jobList } from "@/server/web";

type Params = Record<string, string | undefined>;

export async function jobListMeta(params: Params, citySlug?: string) {
  const data = await jobList(params, citySlug);
  if (!data) return pageMeta({ noindex: true });
  const title = (data.city ? `Jobs in ${data.city}` : "Latest jobs in Nepal, India & South Asia") +
    (data.page > 1 ? ` (page ${data.page})` : "") + ` | ${config.brandName}`;
  return pageMeta({ title, noindex: data.noindex, description: (data.city ? `Browse open jobs in ${data.city}. ` : "") +
    `Find jobs from verified employers, check your match score before applying and apply in one click on ${config.brandName}.` });
}

export async function JobList({ params, citySlug }: { params: Params; citySlug?: string }) {
  const data = await jobList(params, citySlug);
  if (!data) notFound();
  const pageHref = (page: number) => `?${new URLSearchParams({ ...(data.q ? { q: data.q } : {}), page: String(page) })}`;
  return (
    <div className="container">
      <nav className="breadcrumbs" aria-label="Breadcrumb"><Link href="/">Home</Link> / {data.city
        ? <><Link href="/jobs/">Jobs</Link> / {data.city}</> : "Jobs"}</nav>
      <div className="page-head">
        <div>
          <h1>{data.city ? `Jobs in ${data.city}` : "Find your next job"}</h1>
          <p className="muted mb-0">{data.count} open position{pluralize(data.count)}</p>
        </div>
      </div>
      <form method="get" className="toolbar card card-flat" role="search">
        <label className="sr-only" htmlFor="q">Search jobs</label>
        <input id="q" type="search" name="q" defaultValue={data.q} placeholder="Job title, skill or company" />
        <AutoSubmit>
          <label className="sr-only" htmlFor="type">Job type</label>
          <select id="type" name="type" defaultValue={data.etype}>
            <option value="">Any type</option>
            {EMPLOYMENT_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <label className="sr-only" htmlFor="workplace">Workplace</label>
          <select id="workplace" name="workplace" defaultValue={data.workplace}>
            <option value="">Any workplace</option>
            {WORKPLACES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </AutoSubmit>
        <button className="btn btn-primary" type="submit">Search</button>
      </form>

      {data.jobs.length ? data.jobs.map(({ job, org }) => <JobCard key={job.id} job={job} org={org} />) : (
        <div className="empty card card-flat"><p>No jobs match your search right now.</p><Link href="/ats-resume-checker/">Meanwhile, check your resume →</Link></div>
      )}

      {data.numPages > 1 ? (
        <nav className="flex mt-3" aria-label="Pagination">
          {data.page > 1 ? <a className="btn btn-ghost btn-sm" rel="prev" href={pageHref(data.page - 1)}>← Previous</a> : null}
          <span className="muted small">Page {data.page} of {data.numPages}</span>
          {data.page < data.numPages ? <a className="btn btn-ghost btn-sm" rel="next" href={pageHref(data.page + 1)}>Next →</a> : null}
        </nav>
      ) : null}

      {data.cities.length ? (
        <div className="mt-4">
          <h2>Jobs by city</h2>
          <div className="pills">{data.cities.map(([name, slug]) => <Link key={slug} className="pill" href={`/jobs/in/${slug}/`}>Jobs in {name}</Link>)}</div>
        </div>
      ) : null}
    </div>
  );
}
