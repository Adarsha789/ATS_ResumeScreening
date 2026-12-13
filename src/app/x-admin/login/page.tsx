import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

import { AdminLoginForm } from "./LoginForm";

export const generateMetadata = () => pageMeta({ title: `${config.brandName} admin`, noindex: true });

export default function Page() {
  return (
    <div className="form-card card">
      <h1>{config.brandName} administration</h1>
      <p className="muted small">Staff only. You need the code from the authenticator app enrolled with the <code>totp-enroll</code> command.</p>
      <AdminLoginForm />
    </div>
  );
}
