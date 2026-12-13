import Link from "next/link";
import { redirect } from "next/navigation";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { currentUser, safeNext } from "@/server/request";

import { LoginForm } from "../forms";

export const generateMetadata = () => pageMeta({ title: `Log in | ${config.brandName}` });

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (await currentUser()) redirect("/accounts/continue/");
  const sp = await searchParams;
  return (
    <div className="form-card card">
      <h1>Log in</h1>
      <LoginForm next={safeNext(sp.next) ?? ""} />
      <p className="small mt-2 mb-0"><Link href="/accounts/password-reset/">Forgot your password?</Link></p>
      <p className="small muted mb-0">New here? <Link href="/accounts/signup/">Create a free account</Link></p>
    </div>
  );
}
