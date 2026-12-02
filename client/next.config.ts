import type { NextConfig } from "next";

// Rewrites are serialized at build time. Production ingress routes these paths
// directly; this upstream also supports running the client image on its own.
const apiBaseUrl = process.env.API_UPSTREAM_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${apiBaseUrl}/api/:path*` },
      // Keep the OAuth2 flow on the frontend origin (localhost:3000) and proxy it
      // to the Spring backend so the browser never navigates to :8080.
      { source: "/oauth2/:path*", destination: `${apiBaseUrl}/oauth2/:path*` },
      { source: "/login/oauth2/:path*", destination: `${apiBaseUrl}/login/oauth2/:path*` },
    ];
  },
};

export default nextConfig;
