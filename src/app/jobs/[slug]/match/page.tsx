import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ScoreReport } from "@/components/ScoreReport";
import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { candidateMatch, NotFound } from "@/server/ats";
import { jobUrl } from "@/server/jobs";
import { requireCandidate } from "@/server/request";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const generateMetadata = () => pageMeta({ title: `Your match | ${config.brandName}`, noindex: true });

/** "Check my match": score the candidate's resume against an open job. Nothing is stored. */
export default async function Page({ params, searchParams }: Props) {
  const user = await requireCandidate();
  const { slug } = await params;
  const resumeId = Number((await searchParams).resume) || undefined;
  let data;
  try {
    data = await candidateMatch(user, slug, resumeId);
  } catch (err) {
    if (err instanceof NotFound) notFound();
    throw err;
  }
  if (!data) redirect("/me/?notice=upload-first");
  const { job, org, resume, result } = data;
  return (
    <div className="container">
      <nav className="breadcrumbs"><Link href={jobUrl(job)}>← {job.title} at {org.name}</Link></nav>
      <div className="page-head">
        <div><h1>Your match for {job.title}</h1><p className="muted mb-0">Using {resume.originalName} · this check is private and not shared with the employer.</p></div>
        <Link className="btn btn-primary" href={`${jobUrl(job)}apply/`}>Apply now</Link>
      </div>
      <ScoreReport r={result} audience="candidate" />
    </div>
  );
}
