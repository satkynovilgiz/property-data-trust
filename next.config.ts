import type { NextConfig } from "next";

const config: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
  // The sample CSV is read at runtime by the "Load sample file" button.
  outputFileTracingIncludes: { "/": ["./data/**"] },
};
export default config;
