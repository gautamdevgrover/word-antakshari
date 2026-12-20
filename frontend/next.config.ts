import type { NextConfig } from "next";

const config: NextConfig = {
  ...(process.env.VERCEL ? {} : { output: "standalone" }),
  poweredByHeader: false,
  async rewrites() {
    const backendOrigin = process.env.BACKEND_ORIGIN?.trim().replace(/\/+$/, "");
    if (!backendOrigin) return [];
    return [
      {
        source: "/api/:path*",
        destination: `${backendOrigin}/api/:path*`,
      },
    ];
  },
};

export default config;
