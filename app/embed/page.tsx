import type { Metadata } from "next";
import { ZeroFramesWorkspace } from "@/components/workspace/ZeroFramesWorkspace";

export const metadata: Metadata = {
  title: "Embed Zero-Frames Widget | Open-Source Toolkit",
  description:
    "Lightweight embeddable Zero-Frames media and document widget with local WASM processing.",
  robots: { index: false, follow: true },
};

export default function EmbedWidgetPage() {
  return <ZeroFramesWorkspace embedMode />;
}
