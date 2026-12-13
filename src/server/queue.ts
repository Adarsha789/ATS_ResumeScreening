/**
 * Background scoring. With REDIS_URL, work goes to a BullMQ queue served by the worker process (src/worker.ts);
 * without it (development, tests) it runs inline before the request returns.
 */
import { Queue } from "bullmq";
import { eq } from "drizzle-orm";

import { db, schema } from "@/db";
import { config } from "@/lib/config";

import { scoreApplication } from "./services";

export const QUEUE_NAME = "scoring";
export type ScoringTask = { kind: "process"; applicationId: number } | { kind: "rescore"; jobId: number };

const state = globalThis as unknown as { __queue?: Queue<ScoringTask> };

export function connectionOptions() {
  const url = new URL(config.redisUrl);
  return { host: url.hostname, port: Number(url.port || 6379), password: url.password || undefined,
    username: url.username || undefined, db: Number(url.pathname.slice(1) || 0),
    tls: url.protocol === "rediss:" ? {} : undefined };
}

function queue(): Queue<ScoringTask> {
  state.__queue ??= new Queue<ScoringTask>(QUEUE_NAME, { connection: connectionOptions(),
    defaultJobOptions: { attempts: 2, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: 1000,
      removeOnFail: 1000 } });
  return state.__queue;
}

export async function runTask(task: ScoringTask) {
  if (task.kind === "process") {
    await scoreApplication(task.applicationId);
    return;
  }
  // Re-score every application after a job's requirements or weights change.
  const rows = await db().select({ id: schema.applications.id }).from(schema.applications)
    .where(eq(schema.applications.jobId, task.jobId));
  for (const { id } of rows) await scoreApplication(id, { countInCorpus: false });
}

async function dispatch(tasks: ScoringTask[]) {
  if (!tasks.length) return;
  if (!config.redisUrl) {
    for (const task of tasks) await runTask(task);
    return;
  }
  await queue().addBulk(tasks.map((data) => ({ name: data.kind, data })));
}

export const enqueueScoring = (applicationIds: number[]) =>
  dispatch(applicationIds.map((applicationId) => ({ kind: "process" as const, applicationId })));
export const enqueueRescore = (jobId: number) => dispatch([{ kind: "rescore", jobId }]);
