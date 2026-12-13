import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { isRecruiter } from "@/server/accounts";
import { jobUrl, locationLabel } from "@/server/jobs";
import { currentUser } from "@/server/request";
import { jobDetail, savedResumes } from "@/server/web";

import { ApplyForm } from "./ApplyForm";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const data = await jobDetail((await params).slug, await currentUser());
  return pageMeta({ title: data ? `Apply: ${data.job.title} at ${data.org.name} | ${config.brandName}` : undefined, noindex: true });
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const user = await currentUser();
  const data = await jobDetail(slug, user);
  if (!data) notFound();
  const { job, org } = data;
  if (!data.isPublic || isRecruiter(user)) {
    // Flash messages can only be set from actions, so explain on the job page through the query string.
    redirect(`${jobUrl(job)}?apply=${data.isPublic ? "recruiter" : "closed"}`);
  }
  const saved = await savedResumes(user);
  const location = locationLabel(job);
  return (
    <div className="narrow">
      <nav className="breadcrumbs"><Link href={jobUrl(job)}>← {job.title}</Link></nav>
      <h1>Apply for {job.title}</h1>
      <p className="muted">{org.name}{location ? ` · ${location}` : ""}</p>
      {!user ? <div className="alert">Have an account? <Link href={`/accounts/login/?next=${encodeURIComponent(`${jobUrl(job)}apply/`)}`}>Log in</Link> to use a saved resume and track this application.</div> : null}
      <ApplyForm slug={slug} signedIn={!!user} jobTitle={job.title} orgName={org.name}
        initial={user ? { full_name: user.fullName, email: user.email, phone: user.phone } : {}}
        saved={saved.map((r) => [String(r.id), r.originalName])} />
    </div>
  );
}
