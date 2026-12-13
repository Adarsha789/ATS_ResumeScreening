/** Shared Redis connection for the cache, rate limits and health checks. Null when REDIS_URL is unset. */
import { Redis } from "ioredis";

import { config } from "@/lib/config";

const state = globalThis as unknown as { __redis?: Redis | null; __redisUrl?: string };

export function redis(): Redis | null {
  const url = config.redisUrl;
  if (!url) return null;
  if (state.__redis && state.__redisUrl === url) return state.__redis;
  // Fail fast instead of hanging requests (and /healthz) when Redis is down.
  state.__redis = new Redis(url, { connectTimeout: 2000, commandTimeout: 2000, maxRetriesPerRequest: 1,
    enableOfflineQueue: true, lazyConnect: true });
  state.__redis.on("error", () => undefined); // reported by the callers that need it
  state.__redisUrl = url;
  return state.__redis;
}
