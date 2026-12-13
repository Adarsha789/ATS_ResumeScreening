import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { requireRecruiter } from "@/server/request";

import { JobForm } from "../../JobForm";

export const generateMetadata = () => pageMeta({ title: `New job | ${config.brandName}`, noindex: true });

export default async function Page() {
  await requireRecruiter();
  return (
    <div className="container">
      <div className="page-head"><h1>New job</h1></div>
      <JobForm initial={{ show_salary: "on" }} />
    </div>
  );
}
