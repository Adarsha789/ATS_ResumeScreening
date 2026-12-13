import Link from "next/link";
import { redirect } from "next/navigation";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { currentUser, safeNext } from "@/server/request";

import { SignupForm } from "../forms";

export const generateMetadata = () => pageMeta({ title: `Create your free account | ${config.brandName}` });

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (await currentUser()) redirect("/accounts/continue/");
  const sp = await searchParams;
  return (
    <div className="form-card card">
      <h1>Create your free account</h1>
      <SignupForm initialType={sp.type === "recruiter" ? "recruiter" : "candidate"} next={safeNext(sp.next) ?? ""} />
      <p className="small muted mt-2 mb-0">Already have an account? <Link href="/accounts/login/">Log in</Link></p>
    </div>
  );
}
