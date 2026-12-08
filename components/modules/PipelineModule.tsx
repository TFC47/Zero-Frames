"use client";

import React, { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  Workflow,
  Play,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  Archive,
  Download,
  Loader2,
  CheckCircle2,
  Share2,
  Check,
  ShieldCheck,
  AlertCircle,
  Wrench,
} from "lucide-react";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import {
  BUILT_IN_RECIPES,
  describePipelineStep,
  executePipelineBatch,
  type PipelineOutputArtifact,
  type PipelineRecipe,
  type PipelineStep,
} from "@/lib/pipeline/pipelineEngine";
import {
  decodeRecipeShareToken,
  encodeRecipeShareToken,
} from "@/lib/pipeline/recipeShareCodec";
import {
  auditFileAgainstRulebook,
  autoFixFileForRulebook,
  PORTAL_RULEBOOKS,
  type PreflightAuditReport,
} from "@/lib/pipeline/preflightValidator";
import type { ClientTargetImageFormat } from "@/lib/image/convertImageClient";
import { createBatchZip } from "@/lib/zip/batchZip";
import { formatBytes, triggerDownload, uid } from "@/lib/utils/formatters";

const STORAGE_KEY = "zf_custom_pipelines_v1";

function subscribeCustomRecipes(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener("zf-pipelines-updated", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("zf-pipelines-updated", cb);
  };
}

const getRawRecipes = () =>
  typeof window !== "undefined"
    ? window.localStorage.getItem(STORAGE_KEY) ?? "[]"
    : "[]";
const getServerRawRecipes = () => "[]";

function saveCustomRecipesList(next: PipelineRecipe[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event("zf-pipelines-updated"));
}

export function PipelineModule() {
  const rawSaved = useSyncExternalStore(
    subscribeCustomRecipes,
    getRawRecipes,
    getServerRawRecipes
  );

  const customRecipes = useMemo<PipelineRecipe[]>(() => {
    try {
      const parsed = JSON.parse(rawSaved);
      return Array.isArray(parsed) ? (parsed as PipelineRecipe[]) : [];
    } catch {
      return [];
    }
  }, [rawSaved]);

  const allRecipes = useMemo(
    () => [...BUILT_IN_RECIPES, ...customRecipes],
    [customRecipes]
  );

  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(
    BUILT_IN_RECIPES[0].id
  );
  const [draftName, setDraftName] = useState<string>("Custom Workflow");
  const [steps, setSteps] = useState<PipelineStep[]>(BUILT_IN_RECIPES[0].steps);
  const [newStepType, setNewStepType] =
    useState<PipelineStep["type"]>("image-convert");

  const [pipelineTab, setPipelineTab] = useState<"recipes" | "preflight">(
    "recipes"
  );
  const [inputFiles, setInputFiles] = useState<File[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [stageText, setStageText] = useState("");
  const [outputs, setOutputs] = useState<PipelineOutputArtifact[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  // Portal Pre-Flight Validator state (#9)
  const [selectedRulebookId, setSelectedRulebookId] = useState<string>(
    PORTAL_RULEBOOKS[0].id
  );
  const [auditReports, setAuditReports] = useState<PreflightAuditReport[]>([]);
  const [fixedFiles, setFixedFiles] = useState<File[]>([]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("recipe");
    if (token) {
      (async () => {
        const decoded = decodeRecipeShareToken(token);
        if (decoded && active) {
          setSelectedRecipeId(decoded.id);
          setDraftName(decoded.name);
          setSteps(decoded.steps);
        }
      })();
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const dirty =
      inputFiles.length > 0 ||
      outputs.length > 0 ||
      auditReports.length > 0 ||
      fixedFiles.length > 0;
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", { detail: { tool: "pipelines", dirty } })
    );
  }, [auditReports.length, fixedFiles.length, inputFiles.length, outputs.length]);

  const handleCopyShareLink = async () => {
    const token = encodeRecipeShareToken({
      id: selectedRecipeId,
      name: draftName || "Team Recipe",
      description: steps.map(describePipelineStep).join(" -> "),
      steps,
    });
    const shareUrl = `${window.location.origin}/?tool=pipelines&recipe=${token}`;
    await navigator.clipboard.writeText(shareUrl).catch(() => undefined);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 1800);
  };

  const selectedRulebook =
    PORTAL_RULEBOOKS.find((r) => r.id === selectedRulebookId) ??
    PORTAL_RULEBOOKS[0];

  const handleRunPreflightAudit = async (filesToAudit: File[]) => {
    if (filesToAudit.length === 0) return;
    setIsRunning(true);
    setErrorMsg(null);
    setFixedFiles([]);
    try {
      const reports = [];
      for (const f of filesToAudit) {
        reports.push(await auditFileAgainstRulebook(f, selectedRulebook));
      }
      setAuditReports(reports);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Pre-flight validation failed"
      );
    } finally {
      setIsRunning(false);
    }
  };

  const handleAutoFixAllFailures = async () => {
    const targets = auditReports;
    if (targets.length === 0) return;
    setIsRunning(true);
    setErrorMsg(null);
    try {
      const repaired: File[] = [];
      const reaudited: PreflightAuditReport[] = [];
      for (const rep of targets) {
        const nextFile = rep.passed
          ? rep.file
          : await autoFixFileForRulebook(rep.file, selectedRulebook);
        repaired.push(nextFile);
        reaudited.push(await auditFileAgainstRulebook(nextFile, selectedRulebook));
      }
      setFixedFiles(repaired);
      setAuditReports(reaudited);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Auto-fix failed");
    } finally {
      setIsRunning(false);
    }
  };

  const handleSelectRecipe = (recipe: PipelineRecipe) => {
    setSelectedRecipeId(recipe.id);
    setDraftName(recipe.builtIn ? `${recipe.name} (Copy)` : recipe.name);
    setSteps(recipe.steps.map((s) => ({ ...s })));
  };

  const handleAddStep = () => {
    const id = uid("step");
    let created: PipelineStep;
    switch (newStepType) {
      case "image-resize":
        created = { id, type: "image-resize", widthPx: 1600 };
        break;
      case "image-convert":
        created = { id, type: "image-convert", format: "webp", quality: 85 };
        break;
      case "image-target-budget":
        created = { id, type: "image-target-budget", format: "webp", maxKb: 200 };
        break;
      case "image-upscale":
        created = { id, type: "image-upscale", factor: 2 };
        break;
      case "bg-remove":
        created = { id, type: "bg-remove" };
        break;
      case "svg-optimize":
        created = { id, type: "svg-optimize" };
        break;
      case "pdf-to-images":
        created = { id, type: "pdf-to-images", format: "png", scale: 2 };
        break;
      case "images-to-pdf":
        created = { id, type: "images-to-pdf", pageSize: "a4" };
        break;
    }
    setSteps((prev) => [...prev, created]);
  };

  const moveStep = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleSaveCustomRecipe = () => {
    if (steps.length === 0) return;
    const recipe: PipelineRecipe = {
      id: uid("recipe"),
      name: draftName.trim() || "Saved Pipeline",
      description: steps.map(describePipelineStep).join(" → "),
      steps,
    };
    saveCustomRecipesList([...customRecipes, recipe]);
    setSelectedRecipeId(recipe.id);
  };

  const handleDeleteCustomRecipe = (id: string) => {
    saveCustomRecipesList(customRecipes.filter((r) => r.id !== id));
    if (selectedRecipeId === id) {
      handleSelectRecipe(BUILT_IN_RECIPES[0]);
    }
  };

  const handleExecute = async () => {
    if (inputFiles.length === 0 || steps.length === 0) return;
    setIsRunning(true);
    setErrorMsg(null);
    setOutputs([]);
    setProgressPct(2);
    setStageText("Starting chained pipeline...");
    try {
      const res = await executePipelineBatch(
        inputFiles,
        {
          id: selectedRecipeId,
          name: draftName,
          description: "",
          steps,
        },
        (pct, txt) => {
          setProgressPct(pct);
          setStageText(txt);
        }
      );
      setOutputs(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Pipeline execution failed."
      );
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Mode Switcher: Chained Recipes vs Portal Pre-Flight Validator (#7, #9) */}
      <div className="bg-[#060606] border border-white/10 rounded-2xl p-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setPipelineTab("recipes")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            pipelineTab === "recipes"
              ? "bg-cyan-400 text-black"
              : "text-white/65 hover:text-white"
          }`}
        >
          <Workflow className="w-4 h-4" />
          Chained Pipeline Recipes
        </button>
        <button
          type="button"
          onClick={() => setPipelineTab("preflight")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            pipelineTab === "preflight"
              ? "bg-cyan-400 text-black"
              : "text-white/65 hover:text-white"
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          Portal Pre-Flight Validator &amp; Auto-Fixer
        </button>
      </div>

      {errorMsg && (
        <div className="bg-[#081216] border border-cyan-400/45 rounded-xl p-3 text-xs text-white">
          {errorMsg}
        </div>
      )}

      {pipelineTab === "preflight" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
              Portal Rulebook Spec
            </h2>

            <div className="space-y-2">
              {PORTAL_RULEBOOKS.map((rb) => (
                <button
                  key={rb.id}
                  type="button"
                  onClick={() => {
                    setSelectedRulebookId(rb.id);
                    setAuditReports([]);
                    setFixedFiles([]);
                  }}
                  className={`w-full text-left p-3 rounded-xl border text-xs transition-all ${
                    selectedRulebookId === rb.id
                      ? "bg-[#080d0f] border-cyan-400 text-white"
                      : "bg-black border-white/10 text-white/70 hover:border-cyan-400/40"
                  }`}
                >
                  <p className="font-semibold">{rb.name}</p>
                  <p className="text-[11px] text-white/50 mt-0.5 font-mono">
                    Max {(rb.maxKb / 1024 >= 1 ? `${rb.maxKb / 1024} MB` : `${rb.maxKb} KB`)}
                    {rb.exactWidth ? ` • ${rb.exactWidth}×${rb.exactHeight}` : ""}
                    {rb.requireFlattenedPdf ? " • Flattened PDF" : ""}
                  </p>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleAutoFixAllFailures}
              disabled={auditReports.length === 0 || isRunning}
              className="w-full py-3 px-4 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-35 flex items-center justify-center gap-2"
            >
              {isRunning ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Repairing Files...</span>
                </>
              ) : (
                <>
                  <Wrench className="w-4 h-4" />
                  <span>Auto-Fix Failing Files &amp; Re-Verify</span>
                </>
              )}
            </button>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <DropzoneCard
              onFilesAccepted={(files) => void handleRunPreflightAudit(files)}
              multiple
              compact={auditReports.length > 0}
              maxSizeBytes={100 * 1024 * 1024}
              limitNote="Up to 100 MB per file · Audited & auto-repaired in browser memory"
              accent="cyan"
              accept={{
                "image/jpeg": [".jpg", ".jpeg"],
                "image/png": [".png"],
                "image/webp": [".webp"],
                "application/pdf": [".pdf"],
              }}
              title="Drop candidate photos or tender PDFs to audit"
              subtitle="Instant Pass/Fail specification audit + 1-click Auto-Fixer for strict upload portals"
              formatBadges={["JPG", "PNG", "WEBP", "PDF"]}
            />

            {auditReports.length > 0 && (
              <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    Audit Results: {auditReports.filter((r) => r.passed).length}/
                    {auditReports.length} Compliant
                  </span>
                  {fixedFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const zip = await createBatchZip(
                          fixedFiles.map((f) => ({ filename: f.name, data: f }))
                        );
                        triggerDownload(zip, "zero-frames-compliant-pack.zip");
                      }}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-cyan-300 inline-flex items-center gap-1.5"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      Download Fixed ZIP
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {auditReports.map((rep, idx) => (
                    <div
                      key={`${rep.filename}-${idx}`}
                      className="bg-black border border-white/15 rounded-xl p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-white truncate">
                          {rep.filename}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold inline-flex items-center gap-1 ${
                            rep.passed
                              ? "bg-cyan-400/20 border border-cyan-400/50 text-cyan-300"
                              : "bg-white/10 border border-white/25 text-white"
                          }`}
                        >
                          {rep.passed ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" /> PASS
                            </>
                          ) : (
                            <>
                              <AlertCircle className="w-3 h-3" /> FAIL
                            </>
                          )}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {rep.checks.map((c, cIdx) => (
                          <div
                            key={cIdx}
                            className="bg-[#060606] border border-white/10 rounded-lg px-2.5 py-1.5"
                          >
                            <p
                              className={`font-semibold ${
                                c.passed ? "text-cyan-300" : "text-white"
                              }`}
                            >
                              {c.passed ? "✓" : "✕"} {c.label}
                            </p>
                            <p className="text-[11px] font-mono text-white/55">
                              {c.detail}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Recipe Picker & Step Composer */}
      <div className="lg:col-span-5 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
            <Workflow className="w-4 h-4 text-cyan-400" />
            Pipeline Recipes
          </h2>
          <button
            type="button"
            onClick={handleCopyShareLink}
            disabled={steps.length === 0}
            className="text-xs font-mono text-cyan-300 bg-cyan-400/10 border border-cyan-400/35 hover:bg-cyan-400 hover:text-black transition-colors px-2.5 py-1 rounded-lg inline-flex items-center gap-1.5"
          >
            {copiedShare ? (
              <>
                <Check className="w-3 h-3" />
                Copied Share URL
              </>
            ) : (
              <>
                <Share2 className="w-3 h-3" />
                Share Link
              </>
            )}
          </button>
        </div>

        {/* Preset & Saved Recipes */}
        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
          {allRecipes.map((r) => {
            const active = r.id === selectedRecipeId;
            return (
              <div
                key={r.id}
                className={`rounded-xl border p-3 transition-all flex items-start justify-between gap-2 ${
                  active
                    ? "bg-[#080d0f] border-cyan-400"
                    : "bg-black border-white/10 hover:border-cyan-400/40"
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectRecipe(r)}
                  className="text-left flex-1 space-y-0.5"
                >
                  <p className="text-xs font-semibold text-white">{r.name}</p>
                  <p className="text-[11px] text-white/55 leading-snug">
                    {r.description}
                  </p>
                </button>
                {!r.builtIn && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomRecipe(r.id)}
                    className="p-1 text-white/45 hover:text-white"
                    title="Delete saved recipe"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Active Step Chain Builder */}
        <div className="space-y-3 pt-3 border-t border-white/10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono uppercase text-white/60">
              Active Chain ({steps.length} steps)
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Recipe name"
                className="w-32 bg-black border border-white/15 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                onClick={handleSaveCustomRecipe}
                disabled={steps.length === 0}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white/10 border border-white/20 text-white hover:border-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
              >
                <Save className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {steps.map((step, idx) => (
              <div
                key={step.id}
                className="bg-black border border-white/15 rounded-xl p-2.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-cyan-300 font-semibold">
                    {idx + 1}. {describePipelineStep(step)}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveStep(idx, -1)}
                      disabled={idx === 0}
                      className="p-1 text-white/55 hover:text-white disabled:opacity-25"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveStep(idx, 1)}
                      disabled={idx === steps.length - 1}
                      className="p-1 text-white/55 hover:text-white disabled:opacity-25"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSteps((prev) => prev.filter((s) => s.id !== step.id))
                      }
                      className="p-1 text-white/55 hover:text-white"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline step parameter controls */}
                {step.type === "image-resize" && (
                  <div className="flex items-center gap-2">
                    <span className="text-white/55">Max Width px:</span>
                    <input
                      type="number"
                      min={64}
                      max={8000}
                      value={step.widthPx}
                      onChange={(e) => {
                        const val = Math.max(64, Number(e.target.value) || 1280);
                        setSteps((prev) =>
                          prev.map((s) =>
                            s.id === step.id ? { ...step, widthPx: val } : s
                          )
                        );
                      }}
                      className="w-24 bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-white"
                    />
                  </div>
                )}

                {step.type === "image-convert" && (
                  <div className="flex items-center gap-2">
                    <select
                      value={step.format}
                      onChange={(e) => {
                        const fmt = e.target.value as ClientTargetImageFormat;
                        setSteps((prev) =>
                          prev.map((s) =>
                            s.id === step.id ? { ...step, format: fmt } : s
                          )
                        );
                      }}
                      className="bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-white"
                    >
                      <option value="webp">WEBP</option>
                      <option value="png">PNG</option>
                      <option value="jpeg">JPEG</option>
                      <option value="bmp">BMP</option>
                    </select>
                    <span className="text-white/55">Q:</span>
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={step.quality}
                      onChange={(e) => {
                        const q = Math.min(100, Math.max(10, Number(e.target.value) || 85));
                        setSteps((prev) =>
                          prev.map((s) =>
                            s.id === step.id ? { ...step, quality: q } : s
                          )
                        );
                      }}
                      className="w-16 bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-white"
                    />
                  </div>
                )}

                {step.type === "image-target-budget" && (
                  <div className="flex items-center gap-2">
                    <select
                      value={step.format}
                      onChange={(e) => {
                        const fmt = e.target.value as ClientTargetImageFormat;
                        setSteps((prev) =>
                          prev.map((s) =>
                            s.id === step.id ? { ...step, format: fmt } : s
                          )
                        );
                      }}
                      className="bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-white"
                    >
                      <option value="webp">WEBP</option>
                      <option value="jpeg">JPEG</option>
                    </select>
                    <span className="text-white/55">Max KB:</span>
                    <input
                      type="number"
                      min={10}
                      max={20480}
                      value={step.maxKb}
                      onChange={(e) => {
                        const kb = Math.max(10, Number(e.target.value) || 200);
                        setSteps((prev) =>
                          prev.map((s) =>
                            s.id === step.id ? { ...step, maxKb: kb } : s
                          )
                        );
                      }}
                      className="w-20 bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-white"
                    />
                  </div>
                )}

                {step.type === "image-upscale" && (
                  <div className="flex items-center gap-2">
                    <span className="text-white/55">Scale Factor:</span>
                    <select
                      value={step.factor}
                      onChange={(e) => {
                        const factor = Number(e.target.value) === 4 ? 4 : 2;
                        setSteps((prev) =>
                          prev.map((s) =>
                            s.id === step.id ? { ...step, factor } : s
                          )
                        );
                      }}
                      className="bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-white"
                    >
                      <option value={2}>2× Super-Res</option>
                      <option value={4}>4× Super-Res</option>
                    </select>
                  </div>
                )}

                {step.type === "pdf-to-images" && (
                  <div className="flex items-center gap-2">
                    <select
                      value={step.format}
                      onChange={(e) => {
                        const format = e.target.value as "png" | "jpeg" | "webp";
                        setSteps((prev) =>
                          prev.map((s) =>
                            s.id === step.id ? { ...step, format } : s
                          )
                        );
                      }}
                      className="bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-white"
                    >
                      <option value="png">PNG</option>
                      <option value="jpeg">JPEG</option>
                      <option value="webp">WEBP</option>
                    </select>
                    <span className="text-white/55">Render Scale:</span>
                    <select
                      value={step.scale}
                      onChange={(e) => {
                        const scale = Number(e.target.value);
                        setSteps((prev) =>
                          prev.map((s) =>
                            s.id === step.id ? { ...step, scale } : s
                          )
                        );
                      }}
                      className="bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-white"
                    >
                      <option value={1.5}>1.5× (108 DPI)</option>
                      <option value={2}>2× (144 DPI)</option>
                      <option value={3}>3× (216 DPI)</option>
                    </select>
                  </div>
                )}

                {step.type === "images-to-pdf" && (
                  <div className="flex items-center gap-2">
                    <span className="text-white/55">Page Geometry:</span>
                    <select
                      value={step.pageSize}
                      onChange={(e) => {
                        const pageSize = e.target.value as "fit" | "a4" | "letter";
                        setSteps((prev) =>
                          prev.map((s) =>
                            s.id === step.id ? { ...step, pageSize } : s
                          )
                        );
                      }}
                      className="bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-white"
                    >
                      <option value="fit">Fit Image</option>
                      <option value="a4">A4 Portrait</option>
                      <option value="letter">US Letter</option>
                    </select>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={newStepType}
              onChange={(e) =>
                setNewStepType(e.target.value as PipelineStep["type"])
              }
              className="flex-1 bg-black border border-white/15 rounded-xl px-2.5 py-2 text-xs text-white"
            >
              <option value="image-resize">Resize Image Width</option>
              <option value="image-convert">Convert Image Format</option>
              <option value="image-target-budget">Fit Under KB Budget</option>
              <option value="image-upscale">Local Upscaler (2×)</option>
              <option value="bg-remove">AI Background Remove</option>
              <option value="svg-optimize">Optimize SVG</option>
              <option value="pdf-to-images">PDF → Images</option>
              <option value="images-to-pdf">Bundle Images → PDF</option>
            </select>
            <button
              type="button"
              onClick={handleAddStep}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-white text-black hover:bg-cyan-300 inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Step
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExecute}
          disabled={inputFiles.length === 0 || steps.length === 0 || isRunning}
          className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-35 flex items-center justify-center gap-2"
        >
          {isRunning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Running Pipeline...</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4 fill-current" />
              <span>Run Pipeline on {inputFiles.length} File(s)</span>
            </>
          )}
        </button>
      </div>

      {/* Right Batch Queue & Pipeline Outputs */}
      <div className="lg:col-span-7 space-y-4">
        <DropzoneCard
          onFilesAccepted={(files) =>
            setInputFiles((prev) => [...prev, ...files])
          }
          multiple
          compact={inputFiles.length > 0}
          maxSizeBytes={100 * 1024 * 1024}
          limitNote="Up to 100 MB per file · Executes strictly inside browser memory"
          accent="cyan"
          accept={{
            "image/jpeg": [".jpg", ".jpeg"],
            "image/png": [".png"],
            "image/webp": [".webp"],
            "image/svg+xml": [".svg"],
            "application/pdf": [".pdf"],
          }}
          title={
            inputFiles.length > 0
              ? `${inputFiles.length} input file(s) staged — drop more`
              : "Drop batch files for chained pipeline execution"
          }
          subtitle="Files flow sequentially from Step 1 to Step N in memory with zero manual re-uploading"
          formatBadges={["PNG", "JPG", "WEBP", "SVG", "PDF"]}
        />

        {inputFiles.length > 0 && (
          <div className="bg-[#060606] border border-white/10 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-white/75 font-mono truncate max-w-md">
              Staged: {inputFiles.map((f) => f.name).join(", ")}
            </span>
            <button
              type="button"
              onClick={() => {
                setInputFiles([]);
                setOutputs([]);
                setErrorMsg(null);
              }}
              className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/15 text-white/70 hover:text-white inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Inputs
            </button>
          </div>
        )}

        {isRunning && (
          <div className="bg-[#060606] border border-cyan-400/40 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-white flex items-center gap-2">
                <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />
                {stageText}
              </span>
              <span className="font-mono text-cyan-300">{progressPct}%</span>
            </div>
            <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-cyan-400 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {outputs.length > 0 && (
          <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-cyan-400" />
                {outputs.length} Pipeline Output(s) Ready
              </span>
              {outputs.length > 1 && (
                <button
                  type="button"
                  onClick={async () => {
                    const zip = await createBatchZip(
                      outputs.map((o) => ({ filename: o.filename, data: o.blob }))
                    );
                    triggerDownload(zip, "zero-frames-pipeline-outputs.zip");
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-cyan-300 inline-flex items-center gap-1.5"
                >
                  <Archive className="w-3.5 h-3.5" />
                  Download All (.zip)
                </button>
              )}
            </div>

            <div className="space-y-2">
              {outputs.map((out, idx) => (
                <div
                  key={`${out.filename}-${idx}`}
                  className="bg-black border border-white/15 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-white truncate">{out.filename}</p>
                    <p className="text-[11px] font-mono text-white/50 truncate">
                      {formatBytes(out.blob.size)} • {out.summary}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => triggerDownload(out.blob, out.filename)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-400 text-black font-semibold hover:bg-cyan-300 shrink-0 inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Save
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
      )}
    </div>
  );
}
