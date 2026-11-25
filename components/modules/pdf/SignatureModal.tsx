"use client";

import React, { useEffect, useRef, useState } from "react";
import { PenTool, Type, Upload, Eraser, Check, X } from "lucide-react";
import { normalizeImageFileForPdf } from "@/lib/pdf/pdfClientRenderer";

export interface SignatureResult {
  bytes: Uint8Array;
  mimeType: "image/png" | "image/jpeg";
  aspectRatio: number; // width / height
}

interface SignatureModalProps {
  onClose: () => void;
  onConfirm: (sig: SignatureResult) => void;
}

const INK_COLORS = [
  { label: "Midnight Ink", value: "#0f172a" },
  { label: "Royal Blue", value: "#1d4ed8" },
  { label: "Emerald Sign", value: "#047857" },
  { label: "Crimson", value: "#b91c1c" },
];

export function SignatureModal({ onClose, onConfirm }: SignatureModalProps) {
  const [tab, setTab] = useState<"draw" | "type" | "upload">("draw");
  const [inkColor, setInkColor] = useState<string>("#0f172a");

  // Draw state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  // Type state
  const [typedText, setTypedText] = useState("Alex Morgan");
  const [fontStyle, setFontStyle] = useState<"script" | "serif" | "mono">(
    "script"
  );

  // Upload state
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    if (tab !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, [tab]);

  const getCanvasPoint = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const clientX =
      "touches" in e ? e.touches[0]?.clientX ?? 0 : e.clientX;
    const clientY =
      "touches" in e ? e.touches[0]?.clientY ?? 0 : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    isDrawingRef.current = true;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setHasDrawn(true);
  };

  const moveDraw = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const endDraw = () => {
    isDrawingRef.current = false;
  };

  const clearPad = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleConfirmDraw = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasDrawn) return;
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), "image/png")
    );
    if (!blob) return;
    onConfirm({
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType: "image/png",
      aspectRatio: canvas.width / canvas.height,
    });
  };

  const handleConfirmType = async () => {
    if (!typedText.trim()) return;
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 220;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = inkColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font =
      fontStyle === "script"
        ? "italic 64px Georgia, 'Times New Roman', serif"
        : fontStyle === "serif"
          ? "600 56px Georgia, serif"
          : "500 48px monospace";
    ctx.fillText(typedText.trim(), canvas.width / 2, canvas.height / 2);

    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), "image/png")
    );
    if (!blob) return;
    onConfirm({
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType: "image/png",
      aspectRatio: canvas.width / canvas.height,
    });
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadError(null);
      const norm = await normalizeImageFileForPdf(file);
      onConfirm({
        bytes: norm.bytes,
        mimeType: norm.mimeType,
        aspectRatio: norm.width / Math.max(1, norm.height),
      });
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : "Could not read signature image"
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-neutral-900 border border-neutral-800 rounded-2xl max-w-xl w-full p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">
            Add Digital Signature
          </h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-neutral-800 text-neutral-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 bg-neutral-950 border border-neutral-800 rounded-xl p-1">
          {(
            [
              { id: "draw", label: "Draw Ink", icon: PenTool },
              { id: "type", label: "Type Name", icon: Type },
              { id: "upload", label: "Upload Image", icon: Upload },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  tab === t.id
                    ? "bg-neutral-800 text-white"
                    : "text-neutral-400 hover:text-neutral-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Ink Color Swatches for Draw & Type */}
        {tab !== "upload" && (
          <div className="flex items-center justify-between">
            <span className="text-xs text-neutral-400">Signature Ink</span>
            <div className="flex items-center gap-2">
              {INK_COLORS.map((c) => (
                <button
                  key={c.value}
                  onClick={() => setInkColor(c.value)}
                  title={c.label}
                  className={`w-6 h-6 rounded-full border-2 transition-transform ${
                    inkColor === c.value
                      ? "border-white scale-110"
                      : "border-neutral-700"
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              ))}
            </div>
          </div>
        )}

        {tab === "draw" && (
          <div className="space-y-3">
            <div className="bg-white rounded-xl border border-neutral-700 overflow-hidden relative">
              <canvas
                ref={canvasRef}
                width={680}
                height={220}
                onMouseDown={startDraw}
                onMouseMove={moveDraw}
                onMouseUp={endDraw}
                onMouseLeave={endDraw}
                onTouchStart={startDraw}
                onTouchMove={moveDraw}
                onTouchEnd={endDraw}
                className="w-full h-44 cursor-crosshair touch-none block"
              />
              <div className="absolute bottom-3 inset-x-8 border-b border-dashed border-neutral-300 pointer-events-none" />
            </div>

            <div className="flex justify-between">
              <button
                onClick={clearPad}
                className="px-3 py-1.5 rounded-lg text-xs bg-neutral-800 text-neutral-300 hover:text-white flex items-center gap-1.5"
              >
                <Eraser className="w-3.5 h-3.5" /> Clear Pad
              </button>
              <button
                onClick={handleConfirmDraw}
                disabled={!hasDrawn}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-neutral-950 hover:bg-amber-400 disabled:opacity-40 flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" /> Place Signature
              </button>
            </div>
          </div>
        )}

        {tab === "type" && (
          <div className="space-y-3">
            <input
              type="text"
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder="Type full name..."
              className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500"
            />
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "script", label: "Italic Script", cls: "italic font-serif" },
                  { id: "serif", label: "Formal Serif", cls: "font-serif font-semibold" },
                  { id: "mono", label: "Technical", cls: "font-mono" },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  onClick={() => setFontStyle(st.id)}
                  className={`p-3 rounded-xl bg-white text-center border-2 ${
                    fontStyle === st.id ? "border-amber-500" : "border-transparent"
                  }`}
                >
                  <span
                    className={`text-lg block truncate ${st.cls}`}
                    style={{ color: inkColor }}
                  >
                    {typedText || "Signature"}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex justify-end">
              <button
                onClick={handleConfirmType}
                disabled={!typedText.trim()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-neutral-950 hover:bg-amber-400 disabled:opacity-40 flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" /> Place Signature
              </button>
            </div>
          </div>
        )}

        {tab === "upload" && (
          <div className="space-y-3">
            <label className="border-2 border-dashed border-neutral-700 hover:border-amber-500 rounded-xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
              <Upload className="w-8 h-8 text-neutral-400 mb-2" />
              <span className="text-sm font-medium text-neutral-200">
                Click to select PNG / JPG signature scan
              </span>
              <span className="text-xs text-neutral-500 mt-1">
                Transparent PNG recommended for crisp document stamping
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadFile}
                className="hidden"
              />
            </label>
            {uploadError && (
              <p className="text-xs text-red-400">{uploadError}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
