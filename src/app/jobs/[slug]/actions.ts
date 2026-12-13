"use server";

import { redirect } from "next/navigation";

import { echo, type FormState } from "@/lib/state";
import { jobUrl } from "@/server/jobs";
import { hitLimit } from "@/server/ratelimit";
import { currentUser, flash, requestIp } from "@/server/request";
import { apply, jobDetail } from "@/server/web";

export type ApplyState = FormState & { done?: boolean };

export async function applyAction(_prev: ApplyState, form: FormData): Promise<ApplyState> {
  const slug = String(form.get("slug") ?? "");
  const user = await currentUser();
  const data = await jobDetail(slug, user);
  if (!data) redirect("/jobs/");
  if (await hitLimit(`apply:${await requestIp()}`, { limit: 20, window: 3600 })) {
    return { message: "Too many applications from this network. Try again later.", values: echo(form) };
  }
  const outcome = await apply(data.job, user, form);
  switch (outcome.status) {
    case "done":
      return { done: true };
    case "invalid":
      return { errors: outcome.errors, values: echo(form) };
    case "duplicate":
      await flash("info", "You have already applied to this job with this resume.");
      break;
    case "closed":
      await flash("info", "This job is no longer accepting applications.");
      break;
    case "recruiter":
      await flash("info", "You are signed in as an employer. Sign in as a job seeker to apply.");
      break;
  }
  redirect(jobUrl(data.job));
}
