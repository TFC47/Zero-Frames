import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getSeoToolBySlug,
  TOOL_LANDING_CATALOG,
} from "@/lib/seo/toolLandingCatalog";
import { ZeroFramesWorkspace } from "@/components/workspace/ZeroFramesWorkspace";

export const dynamicParams = false;

export async function generateStaticParams() {
  return TOOL_LANDING_CATALOG.map((entry) => ({ slug: entry.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = getSeoToolBySlug(slug);
  if (!entry) return {};
  return {
    title: entry.title,
    description: entry.description,
    alternates: { canonical: `/tools/${entry.slug}` },
  };
}

export default async function SeoToolLandingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const entry = getSeoToolBySlug(slug);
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
        creator: {
          "@type": "Organization",
          name: "Nxt Apex",
          url: "https://nxt-apex.vercel.app",
        },
      },
      {
        "@type": "FAQPage",
        mainEntity: entry.faqs.map((faq) => ({
          "@type": "Question",
          name: faq.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.a,
          },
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
