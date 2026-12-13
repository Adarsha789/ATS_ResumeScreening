"use server";

import { notFound, redirect } from "next/navigation";

import { echo, type FormState } from "@/lib/state";
import { addNote, createJob, NotFound, rescoreApplication, saveWeights, updateJob } from "@/server/ats";
import { isPublic } from "@/server/jobs";
import { flash, requireRecruiter } from "@/server/request";

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof NotFound) notFound();
    throw err;
  }
}

export async function createJobAction(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireRecruiter();
  const { job, errors } = await createJob(user, form);
  if (!job) return { errors, values: echo(form) };
  await flash("success", "Job created." + (isPublic(job) ? " It is live on your careers page." : ""));
  redirect(`/app/jobs/${job.id}/`);
}

// Ids travel in a hidden field: a bound argument plus useActionState hangs no-JavaScript submits in Next 16.5.
export async function updateJobAction(_prev: FormState, form: FormData): Promise<FormState> {
  const id = Number(form.get("job_id"));
  const user = await requireRecruiter();
  const { job, errors, rescored } = await guard(() => updateJob(user, id, form));
  if (!job) return { errors, values: echo(form) };
  if (rescored) await flash("info", "Requirements changed: all candidates are being re-scored.");
  await flash("success", "Job saved.");
  redirect(`/app/jobs/${job.id}/`);
}

export async function weightsAction(_prev: FormState, form: FormData): Promise<FormState> {
  const id = Number(form.get("job_id"));
  const user = await requireRecruiter();
  const errors = await guard(() => saveWeights(user, id, form));
  if (Object.keys(errors).length) return { errors, values: echo(form) };
  await flash("success", "Scoring weights saved. Candidates are being re-scored.");
  redirect(`/app/jobs/${id}/`);
}

export async function noteAction(id: number, form: FormData) {
  const user = await requireRecruiter();
  await guard(() => addNote(user, id, String(form.get("body") ?? "")));
  redirect(`/app/candidates/${id}/`);
}

export async function rescoreAction(id: number) {
  const user = await requireRecruiter();
  await guard(() => rescoreApplication(user, id));
  redirect(`/app/candidates/${id}/`);
}
