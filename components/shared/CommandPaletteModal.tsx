"use client";

import React, { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Code2, Layers, Search, Sparkles, X } from "lucide-react";
import type { StudioToolId, ToolNavMeta } from "@/types/studio";
import { TOOL_LANDING_CATALOG } from "@/lib/seo/toolLandingCatalog";
import { useModalFocusTrap } from "@/lib/ui/useModalFocusTrap";

export interface CommandPaletteModalProps {
  tools: ToolNavMeta[];
  toolIcons: Record<StudioToolId, React.ComponentType<{ className?: string }>>;
  dirtyTools?: Set<StudioToolId>;
  onSelectToolAndScroll: (tool: StudioToolId) => void;
  onOpenEmbed: () => void;
  onClose: () => void;
}

type PaletteEntry =
  | {
      kind: "tool";
      key: string;
      toolId: StudioToolId;
      title: string;
      subtitle: string;
      badge: string;
      shortcut: string;
    }
  | {
      kind: "workflow";
      key: string;
      slug: string;
      toolId: StudioToolId;
      title: string;
      subtitle: string;
      badge: string;
    }
  | {
      kind: "embed";
      key: string;
      title: string;
      subtitle: string;
      badge: string;
    };

export function CommandPaletteModal({
  tools,
  toolIcons,
  dirtyTools,
  onSelectToolAndScroll,
  onOpenEmbed,
  onClose,
}: CommandPaletteModalProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);

  useModalFocusTrap(true, dialogRef, onClose, inputRef);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteEntry[] = [];

    for (const t of tools) {
      const hay = `${t.name} ${t.shortName} ${t.tagline} ${t.badge}`.toLowerCase();
      if (!q || hay.includes(q)) {
        out.push({
          kind: "tool",
          key: `tool_${t.id}`,
          toolId: t.id,
          title: t.name,
          subtitle: t.tagline,
          badge: t.badge,
          shortcut: t.shortcut,
        });
      }
    }

    if (!q || "embed widget iframe code html".includes(q)) {
      out.push({
        kind: "embed",
        key: "action_embed",
        title: "Generate Embeddable Widget Code",
        subtitle: "Copy clean HTML iframe code to embed Zero-Frames on your site",
        badge: "HTML Widget",
      });
    }

    const matchingWorkflows = TOOL_LANDING_CATALOG.filter((wf) => {
      if (!q) return false;
      const hay = `${wf.h1} ${wf.presetLabel} ${wf.slug} ${wf.description}`.toLowerCase();
      return hay.includes(q);
    }).slice(0, 8);

    for (const wf of matchingWorkflows) {
      out.push({
        kind: "workflow",
        key: `wf_${wf.slug}`,
        slug: wf.slug,
        toolId: wf.toolId,
        title: wf.h1,
        subtitle: wf.presetLabel,
        badge: `/tools/${wf.slug}`,
      });
    }

    return out;
  }, [query, tools]);

  const safeIdx = entries.length > 0 ? Math.min(selectedIdx, entries.length - 1) : 0;

  const activateEntry = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    if (entry.kind === "tool") {
      onSelectToolAndScroll(entry.toolId);
      onClose();
    } else if (entry.kind === "embed") {
      onClose();
      onOpenEmbed();
    } else {
      onClose();
      router.push(`/tools/${entry.slug}`);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-start justify-center pt-[10vh] px-4 animate-zf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Tool and Workflow Switcher"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-zf-scale-in w-full max-w-2xl bg-[#060606] border border-cyan-400/45 rounded-2xl overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
      >
        {/* Search Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10 bg-black/80">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => (entries.length ? (i + 1) % entries.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) =>
                  entries.length ? (i - 1 + entries.length) % entries.length : 0
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                activateEntry(entries[safeIdx]);
              }
            }}
            placeholder="Search any tool or workflow (e.g., HEIC, compress, redact, invoice, ICO)..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-white/55 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="min-h-0 p-1.5 rounded-lg bg-white/5 border border-white/15 text-white/70 hover:text-white"
            aria-label="Close quick switcher"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Results List */}
        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
          {entries.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <p className="text-sm font-medium text-white/70">
                No matching tools or workflows
              </p>
              <p className="text-xs text-white/60 font-mono">
                Try searching &quot;pdf&quot;, &quot;webp&quot;, &quot;ocr&quot;, &quot;svg&quot;, or &quot;video&quot;
              </p>
            </div>
          ) : (
            entries.map((entry, idx) => {
              const isSelected = idx === safeIdx;
              const Icon =
                entry.kind === "tool"
                  ? toolIcons[entry.toolId]
                  : entry.kind === "embed"
                    ? Code2
                    : Sparkles;
              const isDirty =
                entry.kind === "tool" && dirtyTools?.has(entry.toolId);

              return (
                <button
                  key={entry.key}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => activateEntry(entry)}
                  className={`min-h-0 w-full text-left px-3 py-2.5 rounded-xl border flex items-center justify-between gap-3 transition-all ${
                    isSelected
                      ? "bg-[#080d0f] border-cyan-400/70 text-white shadow-[0_0_16px_rgba(34,211,238,0.12)]"
                      : "bg-transparent border-transparent text-white/75 hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isSelected
                          ? "bg-cyan-400 text-black"
                          : "bg-black border border-white/15 text-cyan-300"
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-white truncate">
                          {entry.title}
                        </p>
                        {isDirty && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-400/15 text-cyan-300 border border-cyan-400/35 shrink-0">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-white/65 truncate">
                        {entry.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="hidden sm:inline-block text-[11px] font-mono px-2 py-0.5 rounded bg-black border border-white/15 text-cyan-300">
                      {entry.kind === "tool" ? entry.shortcut : entry.badge}
                    </span>
                    <ArrowRight
                      className={`w-3.5 h-3.5 transition-transform ${
                        isSelected ? "text-cyan-300 translate-x-0.5" : "text-white/30"
                      }`}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 border-t border-white/10 bg-black flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-white/60">
          <span className="inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
            10 Engines • 36 SEO Presets
          </span>
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Launch</span>
            <span>ESC Close</span>
          </div>
        </div>
      </div>
    </div>
  );
}
