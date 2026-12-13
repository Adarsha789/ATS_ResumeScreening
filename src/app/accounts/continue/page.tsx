import { redirect } from "next/navigation";

import { isRecruiter } from "@/server/accounts";
import { requireUser } from "@/server/request";

export default async function Page() {
  redirect(isRecruiter(await requireUser()) ? "/app/" : "/me/");
}
