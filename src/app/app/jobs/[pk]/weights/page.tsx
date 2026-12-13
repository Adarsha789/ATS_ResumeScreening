import Link from "next/link";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { currentWeights, orgJob, weightFields } from "@/server/ats";
import { requireRecruiter } from "@/server/request";

import { load } from "../../../load";
import { WeightsForm } from "./WeightsForm";

type Props = { params: Promise<{ pk: string }> };

export const generateMetadata = () => pageMeta({ title: `Scoring weights | ${config.brandName}`, noindex: true });

export default async function Page({ params }: Props) {
  const user = await requireRecruiter();
  const job = await load(async () => orgJob(user, Number((await params).pk)));
  const weights = currentWeights(job);
  return (
    <div className="narrow">
      <div className="page-head"><div><h1>Scoring weights</h1><p className="muted mb-0">{job.title}</p></div>
        <Link className="btn btn-ghost" href={`/app/jobs/${job.id}/`}>← Back</Link></div>
      <WeightsForm jobId={job.id} fields={weightFields()}
        initial={Object.fromEntries(Object.entries(weights).map(([k, w]) => [k, String(w)]))} />
    </div>
  );
}
