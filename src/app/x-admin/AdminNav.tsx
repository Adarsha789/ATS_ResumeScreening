import Link from "next/link";

import { adminUrl } from "./session";

export function AdminNav({ q, search }: { q?: string; search?: boolean }) {
  return (
    <>
      <nav className="tabs" aria-label="Admin">
        <Link href={adminUrl()}>Overview</Link>
        <Link href={adminUrl("users/")}>Users</Link>
        <Link href={adminUrl("organizations/")}>Organizations</Link>
        <Link href={adminUrl("jobs/")}>Jobs</Link>
        <Link href={adminUrl("applications/")}>Applications</Link>
      </nav>
      {search ? <form method="get" className="toolbar mt-2" role="search"><input type="search" name="q" defaultValue={q} placeholder="Search" aria-label="Search" />
        <button className="btn btn-ghost btn-sm" type="submit">Search</button></form> : null}
    </>
  );
}
