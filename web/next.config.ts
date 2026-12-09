import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  output: "standalone",
  // These two stop `next dev` writing an AGENTS.md into the repo.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    proxyClientMaxBodySize: 1073741824, // 1 GB — supports large backup imports
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
  // better-sqlite3 uses native C++ bindings and must not be bundled by Next.js.
  // Without this, the production build tries to inline it and the binary fails to load,
  // causing all DB calls (including auth) to throw silently.
  serverExternalPackages: ["better-sqlite3"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-XSS-Protection", value: "1; mode=block" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
