export const dynamic = "force-dynamic";

import { config } from "@/lib/config";

export function GET() {
  const lines = ["User-agent: *", "Disallow: /app/", "Disallow: /me/", "Disallow: /accounts/", "Disallow: /files/",
    `Disallow: /${config.adminPath}/`, "Disallow: /jobs/*/apply/", "Disallow: /jobs/*/match/", "Allow: /", "",
    `Sitemap: ${config.siteUrl}/sitemap.xml`];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain", "Cache-Control": "public, max-age=86400" } });
}
