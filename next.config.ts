import type { NextConfig } from "next";
import { resolveBuildSha } from "./lib/buildInfo";

const nextConfig: NextConfig = {
  agentRules: false,
  env: {
    NEXT_PUBLIC_BUILD_SHA: resolveBuildSha(),
  },
};

export default nextConfig;
