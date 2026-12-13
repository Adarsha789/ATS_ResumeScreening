import { notFound } from "next/navigation";
import { cache } from "react";

import { JobCard, JsonLd, pageMeta, Paragraphs } from "@/components/site";
import { config } from "@/lib/config";
import { pluralize, truncateChars } from "@/lib/text";
import { companyUrl, initials } from "@/server/jobs";
import { breadcrumbsLd } from "@/server/seo";
import { company } from "@/server/web";

type Props = { params: Promise<{ slug: string }> };
const load = cache(company);

export async function generateMetadata({ params }: Props) {
  const data = await load((await params).slug);
  if (!data) return pageMeta({ noindex: true });
  const { org, jobs } = data;
  return pageMeta({
    title: `Careers at ${org.name}: ${jobs.length} open job${pluralize(jobs.length)} | ${config.brandName}`,
    description: `Work at ${org.name}${org.city ? ` in ${org.city}` : ""}. See open positions and apply online. ${truncateChars(org.about, 100)}`,
    noindex: !jobs.length && !org.about,
  });
}

export default async function Page({ params }: Props) {
  const data = await load((await params).slug);
  if (!data) notFound();
  const { org, jobs } = data;
  return (
    <>
      <JsonLd items={[breadcrumbsLd([["Companies", "/jobs/"], [org.name, companyUrl(org)]])]} />
      <section className="hero">
        <div className="container">
          <div className="flex">
            <div className="org-avatar" aria-hidden="true">{initials(org.name)}</div>
            <div><h1 className="mb-0">Careers at {org.name}</h1><p className="muted mb-0">{org.industry}{org.city ? ` · ${org.city}` : ""}
              {org.website ? <> · <a href={org.website} rel="nofollow noopener" target="_blank">Website</a></> : null}</p></div>
          </div>
          {org.about ? <div className="prose mt-2"><Paragraphs text={org.about} /></div> : null}
        </div>
      </section>
      <div className="container section">
        <h2>Open positions ({jobs.length})</h2>
        {jobs.length ? jobs.map(({ job }) => <JobCard key={job.id} job={job} org={org} />) : <p className="muted">No open positions right now. Check back soon.</p>}
      </div>
    </>
  );
}
