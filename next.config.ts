import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const config: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The samples hardly ever change, and the same photo is needed on both pages.
  headers: () => [{ source: "/samples/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=600" }] }],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default function nextConfig(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER) return config;
  // Files ending in .dev.tsx are pages only while developing, so a private page can't end up in a real build.
  return { ...config, pageExtensions: ["dev.tsx", "dev.ts", "tsx", "ts"] };
}
