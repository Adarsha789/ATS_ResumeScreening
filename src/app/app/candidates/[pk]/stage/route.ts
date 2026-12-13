import { moveStage } from "@/server/ats";
import { handler, json, redirectTo } from "@/server/http";

export const POST = handler(async (req, user, { pk }) => {
  const form = await req.formData();
  const stageLabel = await moveStage(user, Number(pk), String(form.get("stage") ?? ""));
  if (req.headers.get("x-requested-with") === "fetch") return json({ ok: true, stage: stageLabel });
  const back = String(form.get("back") ?? "");
  const safe = back.startsWith("/") && !back.startsWith("//") ? back : `/app/candidates/${Number(pk)}/`;
  return redirectTo(safe, [{ level: "success", text: `Moved to ${stageLabel}.` }]);
}, { post: true });
