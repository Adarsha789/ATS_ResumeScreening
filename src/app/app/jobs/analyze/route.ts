import { analyzeDescription, requireRecruiterUser } from "@/server/ats";
import { handler, json } from "@/server/http";

/** Auto-fill must-have/nice-to-have/years/education from a pasted description. */
export const POST = handler(async (req, user) => {
  requireRecruiterUser(user);
  const form = await req.formData();
  const out = analyzeDescription(String(form.get("description") ?? ""), String(form.get("title") ?? ""));
  return json(out, out.ok ? 200 : 400);
}, { post: true });
