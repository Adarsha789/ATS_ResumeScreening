import { downloadableResume } from "@/server/ats";
import { handler } from "@/server/http";
import { downloadResponse } from "@/server/storage";

/** Resumes are never public: every download is permission-checked here first. */
export const GET = handler(async (req, user, { pk }) => {
  const reveal = new URL(req.url).searchParams.get("reveal") === "1";
  const resume = await downloadableResume(user, Number(pk), reveal);
  return downloadResponse(resume.fileKey, resume.originalName);
});
