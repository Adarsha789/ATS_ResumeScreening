/** Fixed-window rate limiter in Redis, or in process memory without Redis (development, tests). */
import { redis } from "./redis";

const memory = new Map<string, { count: number; expires: number }>();

/** Record one hit; resolve true if the key is over its limit for this window. */
export async function hitLimit(key: string, { limit, window }: { limit: number; window: number }): Promise<boolean> {
  const full = `rl:${key}`;
  const r = redis();
  if (r) {
    try {
      const [[, , ], [, count]] = (await r.multi().set(full, 0, "EX", window, "NX").incr(full).exec()) as [
        [Error | null, unknown], [Error | null, number]];
      return count > limit;
    } catch (err) {
      console.error("rate limit check failed; allowing the request", err);
      return false;
    }
  }
  const now = Date.now();
  const entry = memory.get(full);
  if (!entry || entry.expires <= now) {
    memory.set(full, { count: 1, expires: now + window * 1000 });
    if (memory.size > 10_000) for (const [k, v] of memory) if (v.expires <= now) memory.delete(k);
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

export function resetRateLimits() {
  memory.clear();
}
