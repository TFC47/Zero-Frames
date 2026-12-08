import type { MetadataRoute } from "next";
import { TOOL_LANDING_CATALOG } from "@/lib/seo/toolLandingCatalog";
import { TOP_LEVEL_TOOL_ROUTES } from "@/lib/seo/topLevelRoutes";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL || "https://zero-frames.vercel.app";
  const now = new Date();

  return [
    {
      url: baseUrl,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    ...TOP_LEVEL_TOOL_ROUTES.map((entry) => ({
      url: `${baseUrl}/${entry.slug}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.95,
    })),
    {
      url: `${baseUrl}/tools`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${baseUrl}/faq`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    ...TOOL_LANDING_CATALOG.map((entry) => ({
      url: `${baseUrl}/tools/${entry.slug}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
  ];
}
