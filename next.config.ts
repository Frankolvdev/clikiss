import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Verify a production build without replacing an active development server's files.
  distDir: process.env.CLIKISS_QA_BUILD === 'true' ? '.data/qa/next-build' : '.next',
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  serverExternalPackages: ['ffmpeg-static'],
  partialPrefetching: true,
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
