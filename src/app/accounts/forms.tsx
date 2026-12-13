"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Checkbox, Errors, NonFieldErrors, SelectField, TextArea, TextField } from "@/components/forms";
import { ACCOUNT_TYPES, COUNTRIES } from "@/lib/choices";
import type { FormState } from "@/lib/state";

import { loginAction, resetConfirmAction, settingsAction, signupAction } from "./actions";

const Message = ({ state }: { state: FormState }) =>
  state.message ? <div className="alert alert-error" role="alert">{state.message}</div> : null;

export function SignupForm({ initialType, next }: { initialType: string; next: string }) {
  const [state, action, pending] = useActionState(signupAction, {});
  const v = state.values ?? {};
  const type = v.account_type ?? initialType;
  return (
    <form action={action} noValidate>
      <Message state={state} />
      <input type="hidden" name="next" value={next} />
      <NonFieldErrors errors={state.errors} />
      <div className="radio-cards field">
        <label className="sr-only">I am</label>
        <Errors errors={state.errors?.account_type} />
        <div><div>{ACCOUNT_TYPES.map(([k, l]) => (
          <div key={k}><label htmlFor={`id_account_type_${k}`}>
            <input type="radio" name="account_type" value={k} id={`id_account_type_${k}`} defaultChecked={type === k} required /> {l}
          </label></div>
        ))}</div></div>
      </div>
      <div className="field"><TextField name="full_name" label="Full name" value={v.full_name} errors={state.errors} required maxLength={150} autoComplete="name" /></div>
      <div className="field"><TextField name="email" type="email" label="Email" value={v.email} errors={state.errors} required autoComplete="email" /></div>
      <div className="field" id="company-field"><TextField name="company_name" label="Company name" value={v.company_name} errors={state.errors} maxLength={160} help="Required for employer accounts." /></div>
      <div className="field"><TextField name="password" type="password" label="Password" errors={state.errors} required autoComplete="new-password" help="At least 8 characters; avoid common passwords." /></div>
      <div className="field"><Errors errors={state.errors?.accept_terms} />
        <label><input type="checkbox" name="accept_terms" required defaultChecked={v.accept_terms === "on"} /> I agree to the{" "}
          <Link href="/terms/" target="_blank">Terms</Link> and <Link href="/privacy/" target="_blank">Privacy Policy</Link></label></div>
      <button className="btn btn-primary btn-lg" type="submit" disabled={pending}>Create account</button>
    </form>
  );
}

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(loginAction, {});
  return (
    <form action={action}>
      <Message state={state} />
      <input type="hidden" name="next" value={next} />
      <NonFieldErrors errors={state.errors} />
      <div className="field"><TextField name="email" type="email" label="Email" value={state.values?.email} errors={state.errors} required autoComplete="email" /></div>
      <div className="field"><TextField name="password" type="password" label="Password" errors={state.errors} required autoComplete="current-password" /></div>
      <button className="btn btn-primary btn-lg" type="submit" disabled={pending}>Log in</button>
    </form>
  );
}

export function ResetConfirmForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetConfirmAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="token" value={token} />
      <NonFieldErrors errors={state.errors} />
      <div className="field"><TextField name="new_password1" type="password" label="New password" errors={state.errors} required autoComplete="new-password" /></div>
      <div className="field"><TextField name="new_password2" type="password" label="New password confirmation" errors={state.errors} required autoComplete="new-password" /></div>
      <button className="btn btn-primary" type="submit" disabled={pending}>Set password</button>
    </form>
  );
}

export interface SettingsValues {
  "p-full_name": string; "p-phone": string;
  org: null | { "o-name": string; "o-website": string; "o-industry": string; "o-city": string; "o-country": string;
    "o-about": string; "o-blind_screening": boolean; careersUrl: string };
  email: string; accountLabel: string;
}

export function SettingsForm({ initial }: { initial: SettingsValues }) {
  const [state, action, pending] = useActionState(settingsAction, {});
  const v = (name: string) => state.values?.[name] ?? (name.startsWith("o-") ? String(initial.org?.[name as "o-name"] ?? "") : String(initial[name as "p-phone"] ?? ""));
  const org = initial.org;
  return (
    <form action={action} className="card">
      <h2>Your profile</h2>
      <p className="muted small">Signed in as {initial.email} · {initial.accountLabel}</p>
      <div className="form-grid">
        <div><TextField name="p-full_name" label="Full name" value={v("p-full_name")} errors={state.errors} required maxLength={150} /></div>
        <div><TextField name="p-phone" label="Phone" value={v("p-phone")} errors={state.errors} maxLength={32} /></div>
      </div>
      {org ? <>
        <h2 className="mt-3">Company</h2>
        <p className="muted small">Your public careers page: <a href={org.careersUrl}>{org.careersUrl}</a></p>
        <div className="form-grid">
          <div><TextField name="o-name" label="Name" value={v("o-name")} errors={state.errors} required maxLength={160} /></div>
          <div><TextField name="o-website" type="url" label="Website" value={v("o-website")} errors={state.errors} maxLength={200} /></div>
          <div><TextField name="o-industry" label="Industry" value={v("o-industry")} errors={state.errors} maxLength={120} /></div>
          <div><TextField name="o-city" label="City" value={v("o-city")} errors={state.errors} maxLength={120} /></div>
          <div><SelectField name="o-country" label="Country" value={v("o-country")} choices={COUNTRIES} errors={state.errors} /></div>
          <div className="full"><TextArea name="o-about" label="About" rows={5} value={v("o-about")} errors={state.errors} help="Shown on your public careers page." /></div>
          <div className="full"><Checkbox name="o-blind_screening" label="Blind screening"
            checked={state.values ? state.values["o-blind_screening"] === "on" : org["o-blind_screening"]}
            help="Hide names, contact details and personal attributes when reviewing candidates." /></div>
        </div>
      </> : null}
      <button className="btn btn-primary mt-2" type="submit" disabled={pending}>Save settings</button>
    </form>
  );
}
