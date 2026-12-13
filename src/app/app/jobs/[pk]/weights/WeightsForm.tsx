"use client";

import { useActionState } from "react";

import { NonFieldErrors, TextField } from "@/components/forms";
import type { FormState } from "@/lib/state";

import { weightsAction } from "../../../actions";

export function WeightsForm({ jobId, fields, initial }: { jobId: number; fields: { key: string; label: string }[];
  initial: Record<string, string> }) {
  const [state, action, pending] = useActionState(weightsAction, {} as FormState);
  const v = state.values ?? initial;
  return (
    <form action={action} className="card">
      <input type="hidden" name="job_id" value={jobId} />
      <p className="muted small">How much each part counts in the final score. Weights are relative (they don&apos;t need to add up to 100). Set a part to 0 to ignore it. Saving re-scores every candidate.</p>
      <NonFieldErrors errors={state.errors} />
      <div className="form-grid">{fields.map((f) => (
        <div key={f.key}><TextField name={f.key} type="number" min={0} max={100} label={f.label} value={v[f.key]} errors={state.errors} required /></div>
      ))}</div>
      <button className="btn btn-primary mt-2" type="submit" disabled={pending}>Save and re-score</button>
    </form>
  );
}
