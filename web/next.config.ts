import type { NextConfig } from "next";

const api = process.env.API_URL ?? "http://127.0.0.1:8080";
const mediaHost = process.env.MEDIA_HOST; // e.g. cdn.yourdomain.com, when images live on R2

const nextConfig: NextConfig = {
  cacheComponents: true,
  // partialPrefetching stays off: with it on, the first visitor after a product changes still gets the old page.
  // The browser only ever talks to this site; API calls are passed on to Rust.
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${api}/api/:path*` },
      { source: "/media/:path*", destination: `${api}/media/:path*` },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          // Order links carry an access token, so never pass them to other sites.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      // These addresses hold secret tokens. Keep them out of the referrer, which scripts on the next page can read.
      ...["/order/:path*", "/reset-password"].map((source) => ({
        source,
        headers: [{ key: "Referrer-Policy", value: "strict-origin" }],
      })),
    ];
  },
  images: {
    minimumCacheTTL: 2678400,
    remotePatterns: mediaHost ? [{ protocol: "https", hostname: mediaHost }] : [],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
