import type { Metadata, Viewport } from "next";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
};

export const metadata: Metadata = {
  title: "Zero-Frames — Open-Source Media & Document Toolkit | Nxt Apex",
  description:
    "Free, open-source toolkit by Nxt Apex for Audio/Video conversion, Image optimization, AI Background Removal, PDF Editing, PDF-to-Image export, and 2-pass GIF synthesis.",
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
