"""Small cache-based rate limiter (fixed window)."""
from django.conf import settings
from django.core.cache import cache


def client_ip(request) -> str:
    """The visitor's IP, read only from headers our own proxies set.

    TRUST_CLOUDFLARE: use CF-Connecting-IP (the reverse proxy must overwrite it so clients cannot forge it).
    Otherwise each of the TRUSTED_PROXY_COUNT proxies appends one X-Forwarded-For entry, so the client is that
    many entries from the right; anything further left was sent by the client and is ignored.
    """
    remote = request.META.get("REMOTE_ADDR", "unknown")
    if settings.TRUST_CLOUDFLARE:
        return request.META.get("HTTP_CF_CONNECTING_IP", "").strip() or remote
    count = settings.TRUSTED_PROXY_COUNT
    hops = [h.strip() for h in request.META.get("HTTP_X_FORWARDED_FOR", "").split(",") if h.strip()]
    if count <= 0 or len(hops) < count:
        return remote
    return hops[-count]


def hit_limit(key: str, *, limit: int, window: int) -> bool:
    """Record one hit; return True if the key is over its limit for this window."""
    full = f"rl:{key}"
    added = cache.add(full, 1, timeout=window)
    if added:
        return False
    try:
        count = cache.incr(full)
    except ValueError:
        cache.set(full, 1, timeout=window)
        return False
    return count > limit
