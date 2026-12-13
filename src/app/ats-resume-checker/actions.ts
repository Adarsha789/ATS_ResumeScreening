"use server";

import { hitLimit } from "@/server/ratelimit";
import { requestIp } from "@/server/request";
import { checkResume } from "@/server/web";

export type CheckerState = Awaited<ReturnType<typeof checkResume>> | { error: string; jd: string } | Record<string, never>;

export async function checkAction(_prev: CheckerState, form: FormData): Promise<CheckerState> {
  const jd = String(form.get("job_description") ?? "");
  if (await hitLimit(`checker:${await requestIp()}`, { limit: 20, window: 3600 })) {
    return { error: "You have reached the hourly limit. Try again in a while.", jd };
  }
  const file = form.get("resume");
  return checkResume(file instanceof File ? file : null, jd);
}
