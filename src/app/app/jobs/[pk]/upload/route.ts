import { config } from "@/lib/config";
import { orgJob, uploadResumes } from "@/server/ats";
import { handler, redirectTo } from "@/server/http";
import { readUpload } from "@/server/services";

/** Bulk upload (a route handler, not a server action, so many files fit in one request). */
export const POST = handler(async (req, user, { pk }) => {
  const job = await orgJob(user, Number(pk));
  const back = `/app/jobs/${job.id}/`;
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > config.maxBulkMb * 1024 * 1024) {
    return redirectTo(back, [{ level: "error", text: `Upload at most ${config.maxBulkMb} MB at a time.` }]);
  }
  const files = (await req.formData()).getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return redirectTo(back, [{ level: "error", text: "Choose at least one resume file." }]);
  if (files.length > config.maxBulkFiles) {
    return redirectTo(back, [{ level: "error", text: `Upload at most ${config.maxBulkFiles} files at a time.` }]);
  }
  const { created, skipped, errors } = await uploadResumes(user, job.id, await Promise.all(files.map(readUpload)));
  const messages = [];
  if (created) messages.push({ level: "success", text: `${created} resume(s) added. Scores appear as each one is analysed.` });
  if (skipped) messages.push({ level: "info", text: `${skipped} duplicate resume(s) skipped: already in this job.` });
  for (const e of errors.slice(0, 5)) messages.push({ level: "error", text: e });
  return redirectTo(back, messages);
}, { post: true });
