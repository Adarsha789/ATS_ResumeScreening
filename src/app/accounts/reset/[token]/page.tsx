import Link from "next/link";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { resetTokenUser } from "@/server/accounts";

import { ResetConfirmForm } from "../../forms";

export const generateMetadata = () => pageMeta({ title: `Choose a new password | ${config.brandName}`, noindex: true });

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = Boolean(await resetTokenUser(token));
  return (
    <div className="form-card card">
      {valid ? <><h1>Choose a new password</h1><ResetConfirmForm token={token} /></>
        : <><h1>Link expired</h1><p className="muted">This reset link is invalid or has already been used.{" "}
          <Link href="/accounts/password-reset/">Request a new one</Link>.</p></>}
    </div>
  );
}
