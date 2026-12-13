import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

import { passwordResetAction } from "../actions";

export const generateMetadata = () => pageMeta({ title: `Reset password | ${config.brandName}` });

export default function Page() {
  return (
    <div className="form-card card">
      <h1>Reset your password</h1>
      <p className="muted">Enter your email and we&apos;ll send you a reset link.</p>
      <form action={passwordResetAction}>
        <div className="field"><label htmlFor="id_email">Email:</label><input id="id_email" type="email" name="email" required autoComplete="email" /></div>
        <button className="btn btn-primary" type="submit">Send reset link</button>
      </form>
    </div>
  );
}
