import "server-only";

import { redirect } from "next/navigation";

import type { User } from "@/db/schema";
import { config } from "@/lib/config";
import { getSession } from "@/server/request";

export const adminUrl = (path = "") => `/${config.adminPath}/${path}`;

/** Staff who signed in with password and authenticator code. Everyone else goes to the admin sign-in. */
export async function requireStaff(): Promise<User> {
  const session = await getSession();
  if (!session || !session.user.isStaff || !session.otpVerified) redirect(adminUrl("login/"));
  return session.user;
}
