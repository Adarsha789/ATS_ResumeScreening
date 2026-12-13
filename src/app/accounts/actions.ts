"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { config } from "@/lib/config";
import { echo, type FormState } from "@/lib/state";
import {
  authenticate, createSession, isRecruiter, deleteSession, requestPasswordReset, resetPassword, SESSION_COOKIE, sessionCookieOptions,
  shortName, signup, updateSettings,
} from "@/server/accounts";
import { hitLimit } from "@/server/ratelimit";
import { flash, requestIp, requireUser, safeNext } from "@/server/request";

/** Straight to the user's home: an extra redirect hop would use up the flash message. */
const homeFor = (user: Parameters<typeof isRecruiter>[0]) => (isRecruiter(user) ? "/app/" : "/me/");

async function startSession(userId: number) {
  (await cookies()).set(SESSION_COOKIE, await createSession(userId), sessionCookieOptions());
}

export async function logout() {
  const jar = await cookies();
  await deleteSession(jar.get(SESSION_COOKIE)?.value);
  jar.delete(SESSION_COOKIE);
  redirect("/");
}

export async function signupAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (await hitLimit(`signup:${await requestIp()}`, { limit: 10, window: 3600 })) {
    return { message: "Too many sign-up attempts. Try again later.", values: echo(form) };
  }
  const { user, errors } = await signup(form);
  if (!user) return { errors, values: echo(form) };
  await startSession(user.id);
  await flash("success", `Welcome, ${shortName(user)}!`);
  redirect(safeNext(form.get("next")) ?? homeFor(user));
}

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (await hitLimit(`login:${await requestIp()}:${email}`, { limit: 8, window: 900 })) {
    return { message: "Too many login attempts. Wait 15 minutes or reset your password.", values: echo(form) };
  }
  const user = email ? await authenticate(email, String(form.get("password") ?? "")) : null;
  if (!user) return { errors: { __all__: ["Email or password is incorrect."] }, values: echo(form) };
  await startSession(user.id);
  redirect(safeNext(form.get("next")) ?? homeFor(user));
}

export async function passwordResetAction(form: FormData) {
  const email = String(form.get("email") ?? "").trim();
  if (email && !(await hitLimit(`reset:${await requestIp()}`, { limit: 5, window: 3600 }))) {
    await requestPasswordReset(email, config.siteUrl);
  }
  redirect("/accounts/password-reset/sent/");
}

// Ids travel in a hidden field: a bound argument plus useActionState hangs no-JavaScript submits in Next 16.5.
export async function resetConfirmAction(_prev: FormState, form: FormData): Promise<FormState> {
  const token = String(form.get("token") ?? "");
  const { ok, errors } = await resetPassword(token, form);
  if (!ok) return { errors };
  redirect("/accounts/reset/done/");
}

export async function settingsAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const errors = await updateSettings(user, form);
  if (Object.keys(errors).length) return { errors, values: echo(form) };
  await flash("success", "Settings saved.");
  redirect("/accounts/settings/");
}
