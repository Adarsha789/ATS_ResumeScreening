import Link from "next/link";

import { pageMeta } from "@/components/site";
import { ACCOUNT_TYPES, label } from "@/lib/choices";
import { config } from "@/lib/config";
import { isRecruiter, organizationOf } from "@/server/accounts";
import { companyUrl } from "@/server/jobs";
import { requireUser } from "@/server/request";

import { SettingsForm } from "../forms";

export const generateMetadata = () => pageMeta({ title: `Settings | ${config.brandName}` });

export default async function Page() {
  const user = await requireUser();
  const org = isRecruiter(user) ? await organizationOf(user) : null;
  return (
    <div className="narrow">
      <div className="page-head"><h1>Settings</h1></div>
      <SettingsForm initial={{
        "p-full_name": user.fullName, "p-phone": user.phone, email: user.email,
        accountLabel: label(ACCOUNT_TYPES, user.accountType),
        org: org ? { "o-name": org.name, "o-website": org.website, "o-industry": org.industry, "o-city": org.city,
          "o-country": org.country, "o-about": org.about, "o-blind_screening": org.blindScreening,
          careersUrl: config.siteUrl + companyUrl(org) } : null,
      }} />
      <p className="small muted mt-2"><Link href="/accounts/password-reset/">Change password</Link> · To delete your account,
        email {config.supportEmail}.</p>
    </div>
  );
}
