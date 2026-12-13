/** Background worker: scores applications from the BullMQ queue (needs REDIS_URL). */
import { writeFileSync } from "node:fs";

import { Worker } from "bullmq";

import { closeDb, initDb } from "@/db";
import { config } from "@/lib/config";
import { getEmbedder } from "@/engine";
import { connectionOptions, QUEUE_NAME, runTask, type ScoringTask } from "@/server/queue";
import { initSentry } from "@/server/sentry";

async function main() {
  if (!config.redisUrl) throw new Error("REDIS_URL is required for the worker");
  await initDb();
  await initSentry();
  await getEmbedder(); // load the model once, before taking work
  const worker = new Worker<ScoringTask>(QUEUE_NAME, async (job) => runTask(job.data), {
    connection: connectionOptions(), concurrency: Number(process.env.WORKER_CONCURRENCY || 2),
    lockDuration: 300_000,
  });
  worker.on("failed", (job, err) => console.error(`task ${job?.id} failed`, err));
  // Docker healthcheck: the heartbeat file stays fresh while the worker is connected and running.
  const heartbeat = process.env.WORKER_HEARTBEAT_FILE || "/tmp/worker-heartbeat";
  const beat = () => { if (worker.isRunning()) writeFileSync(heartbeat, String(Date.now())); };
  await worker.waitUntilReady();
  beat();
  setInterval(beat, 30_000).unref();
  console.info(`worker ready (queue ${QUEUE_NAME})`);
  const stop = async () => {
    await worker.close();
    await closeDb();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
