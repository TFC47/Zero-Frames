import type { Metadata, Viewport } from "next";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
};

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://zero-frames.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Zero-Frames — Open-Source Media, PDF, OCR & AI Toolkit",
  description:
    "Free open-source toolkit for Image conversion & upscaling, Audio/Video transcoding, PDF merging/signing/redaction, AI background removal, OCR to CSV, SVG bundles, and chained pipelines — with clear per-tool privacy & limits.",
  openGraph: {
    type: "website",
    siteName: "Zero-Frames",
    title: "Zero-Frames — Open-Source Media, PDF, OCR & AI Toolkit",
    description:
      "7 strictly in-browser document, OCR, AI cutout & pipeline tools plus optional local/stateless media conversion — free, open source, zero watermarks.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Zero-Frames Open-Source Media & Document Toolkit",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Zero-Frames — Open-Source Media, PDF, OCR & AI Toolkit",
    description:
      "Free open-source Image, Audio/Video, GIF, PDF Editor/Redact, AI Background Remover, OCR & Chained Pipelines.",
    images: ["/og-image.png"],
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/icons/icon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Zero-Frames",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased bg-black text-white selection:bg-cyan-400/30 selection:text-cyan-200">
        {children}
      </body>
    </html>
  );
}
