import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

export const generateMetadata = () => pageMeta({ title: `Check your email | ${config.brandName}`, noindex: true });

export default function Page() {
  return <div className="form-card card"><h1>Check your email</h1><p className="muted mb-0">If an account exists for that address, a password reset link is on its way.</p></div>;
}
