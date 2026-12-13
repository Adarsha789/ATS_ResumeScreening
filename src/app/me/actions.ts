"use server";

import { redirect } from "next/navigation";

import { candidateDeleteResume, candidateUpload, NotFound } from "@/server/ats";
import { flash, requireCandidate, safeNext } from "@/server/request";
import { readUpload, UploadError } from "@/server/services";

export async function uploadResumeAction(form: FormData) {
  const user = await requireCandidate();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    await flash("error", "Choose a file to upload.");
  } else {
    try {
      const resume = await candidateUpload(user, await readUpload(file));
      if (resume.parseError) await flash("warning", `Saved, but we could not read the text: ${resume.parseError}`);
      else await flash("success", "Resume saved.");
    } catch (err) {
      if (!(err instanceof UploadError)) throw err;
      await flash("error", err.message);
    }
  }
  redirect(safeNext(form.get("next")) ?? "/me/");
}

export async function deleteResumeAction(id: number) {
  const user = await requireCandidate();
  try {
    if (await candidateDeleteResume(user, id)) await flash("success", "Resume deleted.");
    else await flash("error", "This resume is attached to an application and cannot be deleted.");
  } catch (err) {
    if (!(err instanceof NotFound)) throw err;
  }
  redirect("/me/");
}
