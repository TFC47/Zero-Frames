"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Loader2, ArrowUpRight } from "lucide-react";
import type { StudioToolId } from "@/types/studio";
import type { SeoToolEntry } from "@/lib/seo/toolLandingCatalog";
import { StudioShell } from "@/components/layout/StudioShell";
import { dispatchIdleMemorySweep } from "@/lib/memory/objectUrlManager";

function ModuleLoadingSkeleton({ label }: { label: string }) {
  return (
    <div className="bg-[#060606] border border-white/10 rounded-2xl p-6 sm:p-8 space-y-6 animate-zf-fade-up">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-cyan-300 font-mono">
          <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />
          <span>Initializing {label} engine...</span>
        </div>
        <div className="h-5 w-24 rounded-full zf-skeleton-bar" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-3 bg-black border border-white/10 rounded-2xl p-5">
          <div className="h-4 w-32 rounded zf-skeleton-bar" />
          <div className="h-10 w-full rounded-xl zf-skeleton-bar" />
          <div className="h-10 w-full rounded-xl zf-skeleton-bar" />
          <div className="h-24 w-full rounded-xl zf-skeleton-bar" />
        </div>
        <div className="lg:col-span-8 bg-black border border-dashed border-white/15 rounded-2xl p-10 flex flex-col items-center justify-center gap-3 min-h-[260px]">
          <div className="w-14 h-14 rounded-2xl zf-skeleton-bar" />
          <div className="h-4 w-56 rounded zf-skeleton-bar" />
          <div className="h-3 w-72 rounded zf-skeleton-bar" />
        </div>
      </div>
    </div>
  );
}

const ImageConverterModule = dynamic(
  () =>
    import("@/components/modules/ImageConverterModule").then(
      (m) => m.ImageConverterModule
    ),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="Image Converter" /> }
);
const MediaConverterModule = dynamic(
  () =>
    import("@/components/modules/MediaConverterModule").then(
      (m) => m.MediaConverterModule
    ),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="Audio & Video" /> }
);
const GifStudioModule = dynamic(
  () =>
    import("@/components/modules/GifStudioModule").then((m) => m.GifStudioModule),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="GIF Engine" /> }
);
const PdfEditorModule = dynamic(
  () =>
    import("@/components/modules/PdfEditorModule").then((m) => m.PdfEditorModule),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="PDF Editor" /> }
);
const PdfToImageModule = dynamic(
  () =>
    import("@/components/modules/PdfToImageModule").then(
      (m) => m.PdfToImageModule
    ),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="PDF to Image" /> }
);
const BgRemoverModule = dynamic(
  () =>
    import("@/components/modules/BgRemoverModule").then((m) => m.BgRemoverModule),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="AI Background Remover" /> }
);
const OcrModule = dynamic(
  () => import("@/components/modules/OcrModule").then((m) => m.OcrModule),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="Local OCR" /> }
);
const SvgIconModule = dynamic(
  () =>
    import("@/components/modules/SvgIconModule").then((m) => m.SvgIconModule),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="SVG & App Icons" /> }
);
const PipelineModule = dynamic(
  () =>
    import("@/components/modules/PipelineModule").then((m) => m.PipelineModule),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="Pipelines" /> }
);
const LaunchKitModule = dynamic(
  () =>
    import("@/components/modules/LaunchKitModule").then((m) => m.LaunchKitModule),
  { ssr: false, loading: () => <ModuleLoadingSkeleton label="Launch & Mockups" /> }
);

const VALID_TOOLS = new Set<StudioToolId>([
  "image-converter",
  "media-converter",
  "gif-studio",
  "pdf-editor",
  "pdf-to-image",
  "bg-remover",
  "ocr-tool",
  "svg-icons",
  "pipelines",
  "launch-kit",
]);

export interface ZeroFramesWorkspaceProps {
  initialTool?: StudioToolId;
  embedMode?: boolean;
  seoEntry?: SeoToolEntry;
}

export function ZeroFramesWorkspace({
  initialTool = "image-converter",
  embedMode = false,
  seoEntry,
}: ZeroFramesWorkspaceProps) {
  const [activeTool, setActiveTool] = useState<StudioToolId>(initialTool);
  // Track only modules with active queues/work so clean inactive tabs unmount (Remedy #6)
  const [dirtyTools, setDirtyTools] = useState<Set<StudioToolId>>(() => new Set());

  useEffect(() => {
    let mounted = true;
    const params = new URLSearchParams(window.location.search);
    const qTool = params.get("tool") as StudioToolId | null;
    if (qTool && VALID_TOOLS.has(qTool)) {
      Promise.resolve().then(() => {
        if (mounted) setActiveTool(qTool);
      });
    }

    const onDirty = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tool?: StudioToolId; dirty?: boolean }>)
        .detail;
      if (!detail?.tool || !VALID_TOOLS.has(detail.tool)) return;
      setDirtyTools((prev) => {
        const has = prev.has(detail.tool!);
        if (Boolean(detail.dirty) === has) return prev;
        const next = new Set(prev);
        if (detail.dirty) next.add(detail.tool!);
        else next.delete(detail.tool!);
        return next;
      });
    };

    window.addEventListener("zf:tool-dirty", onDirty);
    return () => {
      mounted = false;
      window.removeEventListener("zf:tool-dirty", onDirty);
    };
  }, []);

  const handleSelectTool = (nextTool: StudioToolId) => {
    setActiveTool(nextTool);
    if (dirtyTools.size === 0) {
      dispatchIdleMemorySweep();
    }
  };

  const shouldMount = (id: StudioToolId) =>
    activeTool === id || dirtyTools.has(id);

  const workspaceBody = (
    <>
      {shouldMount("image-converter") && (
        <div className={activeTool === "image-converter" ? "block animate-zf-fade-up" : "hidden"}>
          <ImageConverterModule />
        </div>
      )}
      {shouldMount("media-converter") && (
        <div className={activeTool === "media-converter" ? "block animate-zf-fade-up" : "hidden"}>
          <MediaConverterModule />
        </div>
      )}
      {shouldMount("gif-studio") && (
        <div className={activeTool === "gif-studio" ? "block animate-zf-fade-up" : "hidden"}>
          <GifStudioModule />
        </div>
      )}
      {shouldMount("pdf-editor") && (
        <div className={activeTool === "pdf-editor" ? "block animate-zf-fade-up" : "hidden"}>
          <PdfEditorModule />
        </div>
      )}
      {shouldMount("pdf-to-image") && (
        <div className={activeTool === "pdf-to-image" ? "block animate-zf-fade-up" : "hidden"}>
          <PdfToImageModule />
        </div>
      )}
      {shouldMount("bg-remover") && (
        <div className={activeTool === "bg-remover" ? "block animate-zf-fade-up" : "hidden"}>
          <BgRemoverModule isActive={activeTool === "bg-remover"} />
        </div>
      )}
      {shouldMount("ocr-tool") && (
        <div className={activeTool === "ocr-tool" ? "block animate-zf-fade-up" : "hidden"}>
          <OcrModule />
        </div>
      )}
      {shouldMount("svg-icons") && (
        <div className={activeTool === "svg-icons" ? "block animate-zf-fade-up" : "hidden"}>
          <SvgIconModule />
        </div>
      )}
      {shouldMount("pipelines") && (
        <div className={activeTool === "pipelines" ? "block animate-zf-fade-up" : "hidden"}>
          <PipelineModule />
        </div>
      )}
      {shouldMount("launch-kit") && (
        <div className={activeTool === "launch-kit" ? "block animate-zf-fade-up" : "hidden"}>
          <LaunchKitModule />
        </div>
      )}
    </>
  );

  if (embedMode) {
    return (
      <div className="min-h-screen bg-black text-white p-3 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#060606] border border-white/10 rounded-xl px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-bold">
            <span>
              Zero<span className="text-cyan-400">-Frames</span>
            </span>
            <span className="font-mono text-[11px] text-cyan-300 border border-cyan-400/35 bg-cyan-400/10 px-2 py-0.5 rounded">
              Open Source Widget
            </span>
          </div>
          <a
            href="https://nxt-apex.vercel.app"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-300 hover:text-white inline-flex items-center gap-1 font-mono"
          >
            <span>Powered by Zero-Frames · Nxt Apex</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>
        {workspaceBody}
      </div>
    );
  }

  return (
    <StudioShell
      activeTool={activeTool}
      dirtyTools={dirtyTools}
      onSelectTool={handleSelectTool}
      seoEntry={seoEntry}
    >
      {workspaceBody}
    </StudioShell>
  );
}
