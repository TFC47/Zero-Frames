import type { NextConfig } from "next";

const isStaticExport = process.env.NEXT_PUBLIC_STATIC_ONLY === "1";

const nextConfig: NextConfig = isStaticExport
  ? {
      output: "export",
      images: { unoptimized: true },
    }
  : {
      serverExternalPackages: ["sharp", "heic-convert"],
      async headers() {
        return [
          {
            source: "/(.*)",
            headers: [
              { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
              { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
            ],
          },
          {
            source: "/sw.js",
            headers: [
              { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
            ],
          },
          {
            source: "/vendor/:path*",
            headers: [
              { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
              {
                key: "Cache-Control",
                value: "public, max-age=3600, stale-while-revalidate=86400",
              },
            ],
          },
        ];
      },
    };

export default nextConfig;
