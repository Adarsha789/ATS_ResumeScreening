"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import type { FormState } from "@/lib/state";
import { createSession, deleteSession, SESSION_COOKIE, sessionCookieOptions } from "@/server/accounts";
import { adminSignIn, setJobStatus, setUserActive } from "@/server/admin";
import { hitLimit } from "@/server/ratelimit";
import { requestIp } from "@/server/request";

import { adminUrl, requireStaff } from "./session";

export async function adminLoginAction(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (await hitLimit(`admin-login:${await requestIp()}`, { limit: 10, window: 900 })) {
    return { message: "Too many attempts. Wait 15 minutes.", values: { email } };
  }
  const user = await adminSignIn(email, String(form.get("password") ?? ""), String(form.get("code") ?? ""));
  if (!user) return { message: "Email, password or authenticator code is incorrect.", values: { email } };
  const jar = await cookies();
  await deleteSession(jar.get(SESSION_COOKIE)?.value);
  jar.set(SESSION_COOKIE, await createSession(user.id, { otpVerified: true }), sessionCookieOptions());
  redirect(adminUrl());
}

export async function setUserActiveAction(userId: number, active: boolean) {
  const actor = await requireStaff();
  await setUserActive(actor, userId, active);
  redirect(adminUrl("users/"));
}

export async function setJobStatusAction(jobId: number, status: "open" | "closed") {
  await requireStaff();
  await setJobStatus(jobId, status);
  redirect(adminUrl("jobs/"));
}
