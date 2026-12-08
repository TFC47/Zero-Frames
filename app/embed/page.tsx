import type { Metadata } from "next";
import { ZeroFramesWorkspace } from "@/components/workspace/ZeroFramesWorkspace";

export const metadata: Metadata = {
  title: "Embed Zero-Frames Widget | Nxt Apex Open-Source Toolkit",
  description:
    "Lightweight embeddable Zero-Frames utility widget powered locally in browser memory by Nxt Apex.",
  robots: { index: false, follow: true },
};

export default function EmbedWidgetPage() {
  return <ZeroFramesWorkspace embedMode />;
}
