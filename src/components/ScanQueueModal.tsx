"use client";

import React, { useState } from "react";
import {
  Camera,
  Upload,
  X,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Loader2,
  FileImage,
} from "lucide-react";
import { GeminiKeyGuide } from "@/components/GeminiKeyGuide";
import { RecordForm } from "@/components/RecordForm";
import { getAccessAuthHeaders } from "@/lib/accessClient";
import { loadApiKey, saveImagePair } from "@/lib/db";
import { normalizeExtractionDraft } from "@/lib/extraction";
import { processImageFile, type ProcessedImageBundle } from "@/lib/imageProcessor";
import { buildLearningContextBlock } from "@/lib/learning";
import type { AccessVerifyResponse } from "@/types/access";
import type {
  Correction,
  ExtractionDraft,
  Group,
  Settings,
  SolicitRecord,
} from "@/types/models";

interface QueueItem {
  id: string;
  fileName: string;
  file: File;
  status: "queued" | "compressing" | "extracting" | "review" | "saved" | "error";
  error?: string;
  bundle?: ProcessedImageBundle;
  draftRecord?: SolicitRecord;
  originalAiSnapshot?: SolicitRecord;
  suggestedGroupName?: string | null;
}

interface ScanQueueModalProps {
  groups: Group[];
  corrections: Correction[];
  settings: Settings;
  access?: AccessVerifyResponse;
  onApiKeySaved?: () => void;
  onCreateGroup: (name: string) => Promise<Group>;
  onSaveReviewedRecord: (
    record: SolicitRecord,
    originalAiRecord: SolicitRecord
  ) => Promise<void>;
  onClose: () => void;
  onOpenSettings: () => void;
}

const extractionCache = new Map<string, ExtractionDraft>();

async function hashExtractionInput(text: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return `${text.length}:${text.slice(0, 64)}:${text.slice(-64)}`;
}

export function ScanQueueModal({
  groups,
  corrections,
  settings,
  access,
  onApiKeySaved,
  onCreateGroup,
  onSaveReviewedRecord,
  onClose,
  onOpenSettings,
}: ScanQueueModalProps) {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [activeReviewId, setActiveReviewId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [hasOwnKey, setHasOwnKey] = useState(() => Boolean(loadApiKey().trim()));

  const needsOwnKey = Boolean(
    access?.role === "renter" &&
      access.permissions.allowAI &&
      !access.permissions.allowFallbackAI &&
      !hasOwnKey
  );

  const updateItem = (id: string, patch: Partial<QueueItem>) => {
    setQueue((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const processSingleItem = async (item: QueueItem): Promise<boolean> => {
    let usedNetwork = false;
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error("You appear to be offline. Reconnect to extract with Gemini AI.");
      }

      updateItem(item.id, { status: "compressing", error: undefined });
      const bundle =
        item.bundle ??
        (await processImageFile(item.file, {
          maxSize: settings.imageMaxSize,
          quality: settings.imageQuality,
        }));

      updateItem(item.id, { status: "extracting", bundle });

      const learningContext = buildLearningContextBlock({
        corrections,
        groups,
        customInstructions: settings.customInstructions,
        economyMode: settings.aiEconomyMode,
      });

      const cacheKey = await hashExtractionInput(
        `${bundle.fullDataUrl}|${settings.model}|${settings.aiEconomyMode}|${learningContext}`
      );

      let extractedDraft = extractionCache.get(cacheKey);
      if (!extractedDraft) {
        usedNetwork = true;
        const apiKey = loadApiKey();
        const payloadStr = JSON.stringify({
          imageBase64: bundle.fullDataUrl,
          model: settings.model,
          temperature: settings.temperature,
          learningContext,
          referenceDateISO: new Date().toISOString().slice(0, 10),
          defaultTimezone: settings.timezone,
          dateFormatPref: settings.dateFormat,
          economyMode: settings.aiEconomyMode,
        });

        let res = await fetch("/api/extract", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...getAccessAuthHeaders(),
            ...(apiKey ? { "x-gemini-api-key": apiKey } : {}),
          },
          body: payloadStr,
        });

        // Automatic free-tier 429 cooldown retry once (skip retry if quota limit reached)
        if (res.status === 429) {
          const cloneText = await res.clone().text();
          if (!cloneText.toLowerCase().includes("limit") && !cloneText.toLowerCase().includes("quota")) {
            await new Promise((r) => setTimeout(r, 3000));
            res = await fetch("/api/extract", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...getAccessAuthHeaders(),
                ...(apiKey ? { "x-gemini-api-key": apiKey } : {}),
              },
              body: payloadStr,
            });
          }
        }

        const json = (await res.json()) as {
          extracted?: ExtractionDraft;
          error?: string;
        };

        if (!res.ok || !json.extracted) {
          throw new Error(
            res.status === 429
              ? "Free-tier rate limit reached. Wait a few seconds and click Retry."
              : json.error || `Extraction failed (${res.status})`
          );
        }

        extractedDraft = json.extracted;
        extractionCache.set(cacheKey, extractedDraft);
      }

      const normalized = normalizeExtractionDraft({
        draft: extractedDraft,
        groups,
        settings,
      });

      updateItem(item.id, {
        status: "review",
        draftRecord: normalized.record,
        originalAiSnapshot: { ...normalized.record },
        suggestedGroupName: normalized.suggestedGroupName,
      });

      setActiveReviewId((curr) => curr ?? item.id);
      return usedNetwork;
    } catch (err) {
      updateItem(item.id, {
        status: "error",
        error: err instanceof Error ? err.message : "Failed to process image.",
      });
      return usedNetwork;
    }
  };

  const enqueueFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith("image/") || /\.(heic|heif|jpg|jpeg|png|webp)$/i.test(f.name)
    );
    if (files.length === 0) return;

    const newItems: QueueItem[] = files.map((file) => ({
      id: crypto.randomUUID(),
      fileName: file.name || "Captured image",
      file,
      status: "queued",
    }));

    setQueue((prev) => [...prev, ...newItems]);

    // Process sequentially with polite free-tier pacing to avoid iOS memory spikes and RPM limits
    for (let i = 0; i < newItems.length; i += 1) {
      const usedNet = await processSingleItem(newItems[i]);
      if (usedNet && i < newItems.length - 1) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  };

  const activeItem = queue.find((it) => it.id === activeReviewId) ||
    queue.find((it) => it.status === "review") ||
    null;

  const handleConfirmReview = async (edited: SolicitRecord) => {
    if (!activeItem || !activeItem.bundle || !activeItem.originalAiSnapshot) return;

    const { imageId, thumbId } = await saveImagePair({
      recordId: edited.id,
      fullBlob: activeItem.bundle.fullBlob,
      fullWidth: activeItem.bundle.fullWidth,
      fullHeight: activeItem.bundle.fullHeight,
      thumbBlob: activeItem.bundle.thumbBlob,
      thumbWidth: activeItem.bundle.thumbWidth,
      thumbHeight: activeItem.bundle.thumbHeight,
    });

    const recordWithImages: SolicitRecord = {
      ...edited,
      imageId,
      thumbId,
    };

    await onSaveReviewedRecord(recordWithImages, activeItem.originalAiSnapshot);

    updateItem(activeItem.id, { status: "saved" });
    const remaining = queue.filter(
      (q) => q.id !== activeItem.id && q.status === "review"
    );
    setActiveReviewId(remaining[0]?.id ?? null);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scan and extract"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-5xl max-h-[94dvh] rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden safe-bottom">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold">Scan Flyer, Poster, or Solicitation</h2>
            <p className="text-xs text-slate-500">
              HEIC/EXIF auto-corrected & compressed on-device before Gemini AI extraction
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tap-target flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close scan modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {needsOwnKey && (
            <GeminiKeyGuide
              requiresOwnKey
              compact
              onKeySaved={() => {
                setHasOwnKey(true);
                onApiKeySaved?.();
              }}
            />
          )}

          {/* Upload & Camera Controls */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files) void enqueueFiles(e.dataTransfer.files);
            }}
            className={`rounded-2xl border-2 border-dashed p-5 text-center transition ${
              dragOver
                ? "border-blue-500 bg-blue-50 dark:bg-blue-950/30"
                : "border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/30"
            }`}
          >
            <div className="flex flex-wrap items-center justify-center gap-3">
              {/* Camera Capture Input */}
              <label className="tap-target cursor-pointer inline-flex items-center gap-2 rounded-xl bg-blue-600 text-white px-4 py-3 text-sm font-semibold hover:bg-blue-700">
                <Camera className="w-4 h-4" />
                Take Photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void enqueueFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>

              {/* Multi-file Gallery Input */}
              <label className="tap-target cursor-pointer inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-700">
                <Upload className="w-4 h-4" />
                Choose Photos / Files
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void enqueueFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Drag & drop images here or queue multiple flyers at once (HEIC, JPG, PNG supported)
            </p>
          </div>

          {/* Queue Status Strip */}
          {queue.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Scan Queue ({queue.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {queue.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 text-xs ${
                      activeItem?.id === item.id
                        ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/30"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileImage className="w-4 h-4 shrink-0 text-slate-400" />
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{item.fileName}</p>
                        <p className="text-slate-500">
                          {item.status === "queued" && "Waiting..."}
                          {item.status === "compressing" && "Compressing & orienting..."}
                          {item.status === "extracting" && "Extracting with Gemini..."}
                          {item.status === "review" && "Ready for review"}
                          {item.status === "saved" && "Saved"}
                          {item.status === "error" && (
                            <span className="text-red-600 dark:text-red-400">{item.error}</span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1">
                      {(item.status === "compressing" || item.status === "extracting") && (
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      )}
                      {item.status === "saved" && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      )}
                      {item.status === "review" && (
                        <button
                          type="button"
                          onClick={() => setActiveReviewId(item.id)}
                          className="rounded-lg bg-blue-600 text-white px-2.5 py-1 font-semibold"
                        >
                          Review
                        </button>
                      )}
                      {item.status === "error" && (
                        <>
                          <button
                            type="button"
                            onClick={() => void processSingleItem(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-600 text-white px-2 py-1 font-semibold"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Retry
                          </button>
                          {(item.error?.toLowerCase().includes("api key") ||
                            item.error?.toLowerCase().includes("gemini")) && (
                            <button
                              type="button"
                              onClick={onOpenSettings}
                              className="rounded-lg border border-slate-300 px-2 py-1 font-semibold"
                            >
                              Settings
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Review Screen */}
          {activeItem && activeItem.status === "review" && activeItem.draftRecord && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-200 dark:border-slate-800">
                <AlertCircle className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-bold">
                  Review Extracted Details: {activeItem.fileName}
                </h3>
              </div>
              <RecordForm
                key={activeItem.id}
                initialRecord={activeItem.draftRecord}
                groups={groups}
                corrections={corrections}
                mode="review"
                imageDataUrl={activeItem.bundle?.fullDataUrl}
                suggestedGroupName={activeItem.suggestedGroupName}
                onCreateGroup={onCreateGroup}
                onSave={handleConfirmReview}
                onCancel={() => {
                  updateItem(activeItem.id, { status: "saved" });
                  setActiveReviewId(null);
                }}
                submitLabel="Confirm & Save Record"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
