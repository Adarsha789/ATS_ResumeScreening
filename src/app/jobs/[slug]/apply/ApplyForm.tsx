"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Errors, NonFieldErrors, SelectField, TextArea, TextField } from "@/components/forms";

import { applyAction, type ApplyState } from "../actions";

export function ApplyForm({ slug, initial, saved, signedIn, jobTitle, orgName }: {
  slug: string; initial: Record<string, string>; saved: [string, string][]; signedIn: boolean; jobTitle: string; orgName: string;
}) {
  const [state, action, pending] = useActionState(applyAction, {} as ApplyState);
  if (state.done) {
    return (
      <div className="narrow center section">
        <div className="score-ring band-strong" aria-hidden="true">✓</div>
        <h1 className="mt-2">Application sent</h1>
        <p className="muted">Your application for <strong>{jobTitle}</strong> at {orgName} has been received.</p>
        {signedIn ? <Link className="btn btn-primary" href="/me/">Track my applications</Link> : <>
          <p>Create a free account with the same email to track this application and apply faster next time.</p>
          <Link className="btn btn-primary" href="/accounts/signup/?type=candidate">Create free account</Link>
        </>}
        <p className="mt-3"><Link href="/jobs/">Browse more jobs →</Link></p>
      </div>
    );
  }
  const v = { ...initial, ...(state.values ?? {}) };
  return (
    <form action={action} className="card mt-2">
      <input type="hidden" name="slug" value={slug} />
      {state.message ? <div className="alert alert-error" role="alert">{state.message}</div> : null}
      <NonFieldErrors errors={state.errors} />
      <div className="form-grid">
        <div><TextField name="full_name" label="Full name" value={v.full_name} errors={state.errors} required maxLength={150} autoComplete="name" /></div>
        <div><TextField name="email" type="email" label="Email" value={v.email} errors={state.errors} required autoComplete="email" /></div>
        <div><TextField name="phone" label="Phone" value={v.phone} errors={state.errors} maxLength={32} autoComplete="tel" /></div>
        {saved.length ? <div><SelectField name="saved_resume" label="Or use a saved resume" value={v.saved_resume}
          choices={saved} blank="— Upload a new file —" errors={state.errors} /></div> : null}
        <div className="full">
          <label htmlFor="id_resume_file">Resume (PDF, DOCX or TXT):</label>
          <Errors errors={state.errors?.resume_file} />
          <input id="id_resume_file" type="file" name="resume_file" accept=".pdf,.docx,.txt" />
        </div>
        <div className="full"><TextArea name="cover_letter" label="Cover letter (optional)" rows={4} value={v.cover_letter} errors={state.errors} maxLength={5000} /></div>
        <div className="full"><Errors errors={state.errors?.consent} />
          <label><input type="checkbox" name="consent" id="id_consent" required defaultChecked={v.consent === "on"} /> I agree that this employer
            may process my application data for this job, as described in the Privacy Policy.{" "}
            <Link href="/privacy/" target="_blank" rel="noopener">Privacy Policy</Link></label></div>
      </div>
      <button className="btn btn-primary btn-lg mt-2" type="submit" disabled={pending}>Submit application</button>
    </form>
  );
}
