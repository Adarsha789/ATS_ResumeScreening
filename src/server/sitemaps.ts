import { config } from "@/lib/config";

import { sitemapData } from "./web";

export const SECTIONS = ["static", "jobs", "companies", "cities"] as const;
const STATIC_PATHS = ["/", "/ats-resume-checker/", "/jobs/", "/for-employers/", "/for-job-seekers/", "/how-scoring-works/",
  "/pricing/", "/about/", "/privacy/", "/terms/"];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const urlset = (entries: { loc: string; lastmod?: Date; changefreq: string; priority: number }[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  entries.map((e) => `<url><loc>${esc(config.siteUrl + e.loc)}</loc>` +
    (e.lastmod ? `<lastmod>${e.lastmod.toISOString().slice(0, 10)}</lastmod>` : "") +
    `<changefreq>${e.changefreq}</changefreq><priority>${e.priority}</priority></url>`).join("\n") + "\n</urlset>\n";

export function sitemapIndex(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    SECTIONS.map((s) => `<sitemap><loc>${esc(`${config.siteUrl}/sitemap-${s}.xml`)}</loc></sitemap>`).join("\n") + "\n</sitemapindex>\n";
}

export async function sitemapSection(section: string): Promise<string | null> {
  if (section === "static") return urlset(STATIC_PATHS.map((loc) => ({ loc, changefreq: "weekly", priority: 0.8 })));
  if (!(SECTIONS as readonly string[]).includes(section)) return null;
  const data = await sitemapData();
  if (section === "jobs") return urlset(data.jobs.map((j) => ({ loc: `/jobs/${j.slug}/`, lastmod: j.updatedAt, changefreq: "daily", priority: 0.9 })));
  if (section === "companies") return urlset(data.companies.map((slug) => ({ loc: `/companies/${slug}/`, changefreq: "weekly", priority: 0.6 })));
  return urlset(data.cities.map((slug) => ({ loc: `/jobs/in/${slug}/`, changefreq: "daily", priority: 0.7 })));
}

export const xml = (body: string) =>
  new Response(body, { headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" } });
