import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the MySQL driver as a runtime dependency rather than bundling it.
  serverExternalPackages: ["mysql2", "mongodb"],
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
