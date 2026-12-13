import { notFound } from "next/navigation";

import { NotFound } from "@/server/ats";

/** Run a tenant-scoped loader; objects of other organizations are 404s. */
export async function load<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof NotFound) notFound();
    throw err;
  }
}
