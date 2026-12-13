import Link from "next/link";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { orgJob } from "@/server/ats";
import { requireRecruiter } from "@/server/request";

import { JobForm } from "../../../JobForm";
import { load } from "../../../load";

type Props = { params: Promise<{ pk: string }> };

export const generateMetadata = () => pageMeta({ title: `Edit job | ${config.brandName}`, noindex: true });

export default async function Page({ params }: Props) {
  const user = await requireRecruiter();
  const job = await load(async () => orgJob(user, Number((await params).pk)));
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return (
    <div className="container">
      <div className="page-head"><h1>Edit job</h1><Link className="btn btn-ghost" href={`/app/jobs/${job.id}/`}>← Back to candidates</Link></div>
      <JobForm jobId={job.id} initial={{
        title: job.title, department: job.department, employment_type: job.employmentType, workplace: job.workplace,
        city: job.city, country: job.country, description: job.description, must_have: job.mustHave,
        nice_to_have: job.niceToHave, min_years: s(job.minYears), education_level: s(job.educationLevel),
        salary_min: s(job.salaryMin), salary_max: s(job.salaryMax), salary_currency: job.salaryCurrency,
        salary_period: job.salaryPeriod, show_salary: job.showSalary ? "on" : "", valid_through: s(job.validThrough),
        status: job.status,
      }} />
    </div>
  );
}
