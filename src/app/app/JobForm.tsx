"use client";

import { useActionState } from "react";

import { DetectRequirements } from "@/components/client";
import { Checkbox, NonFieldErrors, SelectField, TextArea, TextField } from "@/components/forms";
import {
  COUNTRIES, CURRENCIES, EDUCATION_CHOICES, EMPLOYMENT_TYPES, JOB_STATUSES, SALARY_PERIODS, WORKPLACES,
} from "@/lib/choices";
import type { FormState } from "@/lib/state";

import { createJobAction, updateJobAction } from "./actions";

export function JobForm({ jobId, initial }: { jobId?: number; initial: Record<string, string> }) {
  const [state, action, pending] = useActionState(jobId ? updateJobAction : createJobAction, {} as FormState);
  const v = state.values ?? initial;
  const e = state.errors;
  return (
    <form action={action} className="card">
      {jobId ? <input type="hidden" name="job_id" value={jobId} /> : null}
      <NonFieldErrors errors={e} />
      <div className="form-grid">
        <div><TextField name="title" label="Title" value={v.title} errors={e} required maxLength={160} /></div>
        <div><TextField name="department" label="Department" value={v.department} errors={e} maxLength={120} /></div>
        <div><SelectField name="employment_type" label="Employment type" value={v.employment_type ?? "FULL_TIME"} choices={EMPLOYMENT_TYPES} errors={e} /></div>
        <div><SelectField name="workplace" label="Workplace" value={v.workplace ?? "onsite"} choices={WORKPLACES} errors={e} /></div>
        <div><TextField name="city" label="City" value={v.city} errors={e} maxLength={120} /></div>
        <div><SelectField name="country" label="Country" value={v.country ?? "NP"} choices={COUNTRIES} errors={e} /></div>
        <div className="full"><TextArea name="description" label="Description" rows={16} value={v.description} errors={e} required
          help="Paste the full job description. Use headings like 'Responsibilities', 'Requirements' and 'Nice to have'." /></div>
      </div>
      <h2 className="mt-2">Screening requirements</h2>
      <p className="muted small">These drive the match score. Click detect to fill them from the description, then edit.</p>
      <DetectRequirements url="/app/jobs/analyze/" />
      <div className="form-grid">
        <div><TextArea name="must_have" label="Must have" rows={2} value={v.must_have} errors={e} placeholder="e.g. Python, Django, PostgreSQL"
          help="Comma-separated. Leave empty to detect from the description." /></div>
        <div><TextArea name="nice_to_have" label="Nice to have" rows={2} value={v.nice_to_have} errors={e} placeholder="e.g. Docker, AWS"
          help="Comma-separated. Leave empty to detect from the description." /></div>
        <div><TextField name="min_years" type="number" step="0.1" min={0} label="Minimum years of experience" value={v.min_years} errors={e} /></div>
        <div><SelectField name="education_level" label="Minimum education" value={v.education_level} choices={EDUCATION_CHOICES} blank="---------" errors={e} /></div>
      </div>
      <h2 className="mt-2">Salary &amp; publishing</h2>
      <div className="form-grid">
        <div><TextField name="salary_min" type="number" min={0} label="Salary min" value={v.salary_min} errors={e} /></div>
        <div><TextField name="salary_max" type="number" min={0} label="Salary max" value={v.salary_max} errors={e} /></div>
        <div><SelectField name="salary_currency" label="Salary currency" value={v.salary_currency ?? "NPR"} choices={CURRENCIES} errors={e} /></div>
        <div><SelectField name="salary_period" label="Salary period" value={v.salary_period ?? "MONTH"} choices={SALARY_PERIODS} errors={e} /></div>
        <div><Checkbox name="show_salary" label="Show salary publicly" checked={v.show_salary === "on"} errors={e} /></div>
        <div><TextField name="valid_through" type="date" label="Apply before" value={v.valid_through} errors={e} /></div>
        <div><SelectField name="status" label="Status" value={v.status ?? "draft"} choices={JOB_STATUSES} errors={e} />
          <span className="helptext">Open jobs appear on your careers page, the job board and Google for Jobs.</span></div>
      </div>
      <button className="btn btn-primary btn-lg mt-2" type="submit" disabled={pending}>Save job</button>
    </form>
  );
}
