import { sitemapIndex, xml } from "@/server/sitemaps";

export const dynamic = "force-dynamic";
export const GET = () => xml(sitemapIndex());
