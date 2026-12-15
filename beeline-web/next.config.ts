import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function config(phase: string): NextConfig {
  return {
    reactStrictMode: true,
    poweredByHeader: false,
    async rewrites() {
      return [{ source: "/app/beeline-push.js", destination: "/beeline-push.js" }];
    },
    async headers() {
      return [{ source: "/app/beeline-push.js", headers: [{ key: "Service-Worker-Allowed", value: "/app" }] }];
    },
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
  };
}
