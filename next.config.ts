import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Verify a production build without replacing an active development server's files.
  distDir: process.env.CLIKISS_QA_BUILD === 'true' ? '.data/qa/next-build' : '.next',
  /* config options here */
  experimental: {
    agentFeedback: true,
    // Reusing development compiler artifacts caused recurring HMR hash mismatches
    // and full-page reload loops on Windows. Keep production build caching enabled.
    turbopackFileSystemCacheForDev: false,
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
