import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL || "https://zero-frames.vercel.app";
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/tools", "/tools/"],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
