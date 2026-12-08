"use client";

import React, { useState } from "react";
import type { StudioToolId } from "@/types/studio";
import { StudioShell } from "@/components/layout/StudioShell";
import { ImageConverterModule } from "@/components/modules/ImageConverterModule";
import { MediaConverterModule } from "@/components/modules/MediaConverterModule";
import { GifStudioModule } from "@/components/modules/GifStudioModule";
import { PdfEditorModule } from "@/components/modules/PdfEditorModule";
import { PdfToImageModule } from "@/components/modules/PdfToImageModule";
import { BgRemoverModule } from "@/components/modules/BgRemoverModule";
import { OcrModule } from "@/components/modules/OcrModule";
import { SvgIconModule } from "@/components/modules/SvgIconModule";
import { PipelineModule } from "@/components/modules/PipelineModule";

export default function ZeroFramesToolkitPage() {
  const [activeTool, setActiveTool] = useState<StudioToolId>("image-converter");

  return (
    <StudioShell activeTool={activeTool} onSelectTool={setActiveTool}>
      <div className={activeTool === "image-converter" ? "block animate-zf-fade-up" : "hidden"}>
        <ImageConverterModule />
      </div>
      <div className={activeTool === "media-converter" ? "block animate-zf-fade-up" : "hidden"}>
        <MediaConverterModule />
      </div>
      <div className={activeTool === "gif-studio" ? "block animate-zf-fade-up" : "hidden"}>
        <GifStudioModule />
      </div>
      <div className={activeTool === "pdf-editor" ? "block animate-zf-fade-up" : "hidden"}>
        <PdfEditorModule />
      </div>
      <div className={activeTool === "pdf-to-image" ? "block animate-zf-fade-up" : "hidden"}>
        <PdfToImageModule />
      </div>
      <div className={activeTool === "bg-remover" ? "block animate-zf-fade-up" : "hidden"}>
        <BgRemoverModule isActive={activeTool === "bg-remover"} />
      </div>
      <div className={activeTool === "ocr-tool" ? "block animate-zf-fade-up" : "hidden"}>
        <OcrModule />
      </div>
      <div className={activeTool === "svg-icons" ? "block animate-zf-fade-up" : "hidden"}>
        <SvgIconModule />
      </div>
      <div className={activeTool === "pipelines" ? "block animate-zf-fade-up" : "hidden"}>
        <PipelineModule />
      </div>
    </StudioShell>
  );
}
