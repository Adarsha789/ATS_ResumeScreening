"use client";

import { useActionState } from "react";

import { TextField } from "@/components/forms";
import type { FormState } from "@/lib/state";

import { adminLoginAction } from "../actions";

export function AdminLoginForm() {
  const [state, action, pending] = useActionState(adminLoginAction, {} as FormState);
  return (
    <form action={action}>
      {state.message ? <div className="alert alert-error" role="alert">{state.message}</div> : null}
      <div className="field"><TextField name="email" type="email" label="Email" value={state.values?.email} required autoComplete="username" /></div>
      <div className="field"><TextField name="password" type="password" label="Password" required autoComplete="current-password" /></div>
      <div className="field"><TextField name="code" label="Authenticator code" required autoComplete="one-time-code" maxLength={6} /></div>
      <button className="btn btn-primary btn-lg" type="submit" disabled={pending}>Sign in</button>
    </form>
  );
}
