import { sitemapSection, xml } from "@/server/sitemaps";

/** Served as /sitemap-<section>.xml (see the rewrite in next.config.ts). */
export async function GET(_req: Request, { params }: { params: Promise<{ section: string }> }) {
  const body = await sitemapSection((await params).section);
  return body ? xml(body) : new Response("Not found", { status: 404 });
}
