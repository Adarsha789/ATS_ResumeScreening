import { pageMeta } from "@/components/site";
import { ACCOUNT_TYPES, label } from "@/lib/choices";
import { config } from "@/lib/config";
import { formatDate } from "@/lib/text";
import { listUsers } from "@/server/admin";

import { setUserActiveAction } from "../actions";
import { AdminNav } from "../AdminNav";
import { requireStaff } from "../session";

export const generateMetadata = () => pageMeta({ title: `Users | ${config.brandName} admin`, noindex: true });

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const me = await requireStaff();
  const q = ((await searchParams).q ?? "").slice(0, 100);
  const rows = await listUsers(q);
  return (
    <div className="container">
      <div className="page-head"><h1>Users</h1></div>
      <AdminNav q={q} search />
      <div className="table-wrap mt-2"><table>
        <thead><tr><th>Email</th><th>Name</th><th>Type</th><th>Organization</th><th>Joined</th><th>Active</th><th></th></tr></thead>
        <tbody>{rows.map(({ user, orgName }) => (
          <tr key={user.id}>
            <td>{user.email}{user.isStaff ? <> <span className="pill pill-brand">staff</span></> : null}</td>
            <td>{user.fullName}</td><td>{label(ACCOUNT_TYPES, user.accountType)}</td><td>{orgName ?? ""}</td>
            <td className="small muted">{formatDate(user.dateJoined, config.timeZone)}</td>
            <td>{user.isActive ? "Yes" : "No"}</td>
            <td>{user.id !== me.id ? <form action={setUserActiveAction.bind(null, user.id, !user.isActive)}>
              <button className="btn btn-ghost btn-sm" type="submit">{user.isActive ? "Deactivate" : "Activate"}</button></form> : null}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
