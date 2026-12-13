import { jobStatus } from "@/server/ats";
import { handler, json } from "@/server/http";

/** Polled by the pipeline page while resumes are being analysed. */
export const GET = handler(async (_req, user, { pk }) => json(await jobStatus(user, Number(pk))));
