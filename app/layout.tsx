import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zero Frames — All-in-One Media & Document Studio",
  description:
    "High-performance studio for Audio/Video conversion, Image optimization, AI Background Removal, Complete PDF Editing, and 2-pass GIF synthesis.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased bg-neutral-950 text-neutral-50 selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
