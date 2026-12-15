import type { MetadataRoute } from "next";
import { SITE } from "@/lib/api";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: ["/admin", "/api/", "/cart", "/checkout", "/order/", "/account"] },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
