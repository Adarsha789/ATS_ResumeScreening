import { config } from "@/lib/config";

/**
 * The visitor's IP, read only from headers our own proxies set.
 *
 * TRUST_CLOUDFLARE: use CF-Connecting-IP (Caddy overwrites it, so clients cannot forge it). Otherwise each of the
 * TRUSTED_PROXY_COUNT proxies appends one X-Forwarded-For entry, so the client is that many entries from the
 * right; anything further left was sent by the client and is ignored.
 */
export function clientIp(headers: Headers, remote = "unknown"): string {
  if (config.trustCloudflare) return headers.get("cf-connecting-ip")?.trim() || remote;
  const count = config.trustedProxyCount;
  const hops = (headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  if (count <= 0 || hops.length < count) return remote;
  return hops[hops.length - count];
}
