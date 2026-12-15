import type { MetadataRoute } from "next";
import { getCategories, getSitemap, SITE } from "@/lib/api";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [categories, { products }] = await Promise.all([getCategories(), getSitemap()]);
  return [
    { url: SITE },
    ...["fashion", "beauty", ...categories.map((c) => c.slug)].map((slug) => ({ url: `${SITE}/c/${slug}` })),
    ...["contact", "returns", "terms", "privacy"].map((p) => ({ url: `${SITE}/${p}` })),
    ...products.map((p) => ({ url: `${SITE}/p/${p.slug}`, lastModified: p.updated_at })),
  ];
}
