import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { overview } from "@/server/admin";

import { AdminNav } from "./AdminNav";
import { requireStaff } from "./session";

export const generateMetadata = () => pageMeta({ title: `${config.brandName} admin`, noindex: true });

export default async function Page() {
  await requireStaff();
  const counts = await overview();
  return (
    <div className="container">
      <div className="page-head"><h1>{config.brandName} administration</h1></div>
      <AdminNav />
      <div className="grid grid-2 mt-2">{Object.entries(counts).map(([k, n]) => (
        <div key={k} className="card"><h3 className="mb-0">{n}</h3><p className="muted mb-0">{k}</p></div>
      ))}</div>
    </div>
  );
}
