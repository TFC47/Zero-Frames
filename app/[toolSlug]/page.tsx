import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getTopLevelToolRoute,
  TOP_LEVEL_TOOL_ROUTES,
} from "@/lib/seo/topLevelRoutes";
import { ZeroFramesWorkspace } from "@/components/workspace/ZeroFramesWorkspace";

export const dynamicParams = false;

export async function generateStaticParams() {
  return TOP_LEVEL_TOOL_ROUTES.map((entry) => ({ toolSlug: entry.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ toolSlug: string }>;
}): Promise<Metadata> {
  const { toolSlug } = await params;
  const entry = getTopLevelToolRoute(toolSlug);
  if (!entry) return {};
  return {
    title: entry.title,
    description: entry.description,
    alternates: { canonical: `/${entry.slug}` },
    openGraph: {
      title: entry.title,
      description: entry.description,
      images: [{ url: "/og-image.png", width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title: entry.title,
      description: entry.description,
      images: ["/og-image.png"],
    },
  };
}

export default async function TopLevelToolPage({
  params,
}: {
  params: Promise<{ toolSlug: string }>;
}) {
  const { toolSlug } = await params;
  const entry = getTopLevelToolRoute(toolSlug);
  if (!entry) {
    notFound();
  }

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: entry.h1,
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Any",
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        description: entry.description,
      },
      {
        "@type": "FAQPage",
        mainEntity: entry.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.q,
          acceptedAnswer: { "@type": "Answer", text: faq.a },
        })),
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <ZeroFramesWorkspace initialTool={entry.toolId} seoEntry={entry} />
    </>
  );
}
