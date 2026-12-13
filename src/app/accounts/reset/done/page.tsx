import Link from "next/link";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

export const generateMetadata = () => pageMeta({ title: `Password updated | ${config.brandName}`, noindex: true });

export default function Page() {
  return <div className="form-card card"><h1>Password updated</h1><Link className="btn btn-primary" href="/accounts/login/">Log in</Link></div>;
}
