import type { NextConfig } from "next";

const secure = (process.env.SITE_URL ?? "").startsWith("https://");
const uploadMb = Number(process.env.MAX_UPLOAD_MB || 5);

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(secure ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: import.meta.dirname,
  poweredByHeader: false,
  // Same URLs as before (/jobs/, /app/jobs/1/). The proxy adds the slash so /healthz stays as it is.
  trailingSlash: true,
  skipTrailingSlashRedirect: true,
  // Native modules and large libraries are loaded from node_modules at runtime, not bundled.
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "unpdf", "mammoth", "@electric-sql/pglite",
    "bullmq", "ioredis", "pg", "nodemailer"],
  experimental: {
    // Resume uploads go through server actions (one file each).
    serverActions: { bodySizeLimit: `${uploadMb + 1}mb` },
    authInterrupts: true,
  },
  async rewrites() {
    return [{ source: "/sitemap-:section.xml", destination: "/sitemaps/:section/" }];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
