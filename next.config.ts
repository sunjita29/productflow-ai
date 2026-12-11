import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The local JSON store lives in .data/ — keep it out of the bundle.
  outputFileTracingExcludes: { "*": [".data/**"] },
};

export default nextConfig;
