/** All deploy-specific settings come from environment variables, read on each access so tests can change them. */
const env = (name: string, fallback = "") => process.env[name] ?? fallback;
const bool = (name: string, fallback = false) =>
  ["1", "true", "yes", "on"].includes(env(name, String(fallback)).toLowerCase());
const int = (name: string, fallback: number) => {
  const n = Number.parseInt(env(name, String(fallback)), 10);
  return Number.isFinite(n) ? n : fallback;
};

export const config = {
  get brandName() { return env("BRAND_NAME", "IQ Hire"); },
  get companyName() { return env("COMPANY_NAME", "Unreal IQ Solutions"); },
  /** Letters in the logo badge. */
  get brandMark() { return env("BRAND_MARK", "IQ"); },
  /** Only say "by <company>" when the company name differs from the product name. */
  get showCompany() { return this.companyName !== this.brandName; },
  get siteUrl() { return env("SITE_URL", "http://localhost:3000").replace(/\/+$/, ""); },
  get supportEmail() { return env("SUPPORT_EMAIL", "support@example.com"); },
  /** Admin path without slashes; keep it unguessable in production. */
  get adminPath() { return env("ADMIN_URL", "admin").replace(/^\/+|\/+$/g, "") || "admin"; },
  get timeZone() { return env("TIME_ZONE", "Asia/Kathmandu"); },
  /** Secure cookies when the site is served over HTTPS. */
  get secureCookies() { return this.siteUrl.startsWith("https://"); },

  // Client IP for rate limiting (see server/clientIp.ts)
  get trustCloudflare() { return bool("TRUST_CLOUDFLARE"); },
  get trustedProxyCount() { return int("TRUSTED_PROXY_COUNT", 1); },

  get databaseUrl() { return env("DATABASE_URL", "pglite://.data/pglite"); },
  get redisUrl() { return env("REDIS_URL"); },

  get maxUploadMb() { return int("MAX_UPLOAD_MB", 5); },
  get maxBulkFiles() { return int("MAX_BULK_FILES", 100); },
  get maxBulkMb() { return int("MAX_BULK_MB", 100); },
  get mediaRoot() { return env("MEDIA_ROOT", ".data/media"); },

  // Optional private S3 media; credentials come from the instance role.
  get s3Bucket() { return env("AWS_STORAGE_BUCKET_NAME"); },
  get s3Region() { return env("AWS_S3_REGION_NAME", "ap-southeast-2"); },
  get s3Prefix() { return env("AWS_S3_MEDIA_PREFIX", "media").replace(/^\/+|\/+$/g, ""); },
  get s3UrlExpire() { return int("AWS_S3_URL_EXPIRE", 300); },

  // Email (password resets). Without SMTP_HOST, emails are printed to the log.
  get smtpHost() { return env("SMTP_HOST"); },
  get smtpPort() { return int("SMTP_PORT", 587); },
  get smtpUser() { return env("SMTP_USER"); },
  get smtpPassword() { return env("SMTP_PASSWORD"); },
  get defaultFromEmail() { return env("DEFAULT_FROM_EMAIL", `${this.brandName} <no-reply@example.com>`); },

  /** Git sha of the running image (IMAGE_TAG, appended to .env by the deploy scripts); "unknown" outside a deploy. */
  get release() { return env("IMAGE_TAG") || "unknown"; },

  get sentryDsn() { return env("SENTRY_DSN"); },
  get sentryEnvironment() { return env("SENTRY_ENVIRONMENT", "production"); },
  get sentryRelease() { return env("SENTRY_RELEASE"); },
  get sentryTracesSampleRate() { return Number(env("SENTRY_TRACES_SAMPLE_RATE", "0")) || 0; },
};
