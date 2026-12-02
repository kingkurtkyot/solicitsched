"use client";

import React, { useState } from "react";
import { RefreshCw, X, Check, ArrowRight } from "lucide-react";
import { GeminiKeyGuide } from "@/components/GeminiKeyGuide";
import { CURATED_FALLBACK_MODELS } from "@/config/gemini";
import { getAccessAuthHeaders } from "@/lib/accessClient";
import { getImageDataUrl, loadApiKey } from "@/lib/db";
import { normalizeExtractionDraft } from "@/lib/extraction";
import { buildLearningContextBlock } from "@/lib/learning";
import type { AccessVerifyResponse } from "@/types/access";
import type {
  Correction,
  ExtractionDraft,
  Group,
  Settings,
  SolicitRecord,
} from "@/types/models";

interface RescanDiffModalProps {
  record: SolicitRecord;
  groups: Group[];
  corrections: Correction[];
  settings: Settings;
  availableModels: Array<{ id: string; displayName: string }>;
  access?: AccessVerifyResponse;
  onApiKeySaved?: () => void;
  onApply: (updated: SolicitRecord, originalBeforeRescan: SolicitRecord) => Promise<void>;
  onClose: () => void;
}

type DiffFieldKey =
  | "kind"
  | "title"
  | "summary"
  | "category"
  | "organizerName"
  | "startISO"
  | "endISO"
  | "rsvpDeadlineISO"
  | "venue"
  | "address"
  | "city"
  | "fees"
  | "paymentInfo"
  | "dressCode"
  | "requirements"
  | "agenda"
  | "notes";

const DIFF_FIELDS: Array<{ key: DiffFieldKey; label: string }> = [
  { key: "kind", label: "Type" },
  { key: "title", label: "Title" },
  { key: "summary", label: "Summary" },
  { key: "category", label: "Category" },
  { key: "organizerName", label: "Organizer" },
  { key: "startISO", label: "Start Date/Time" },
  { key: "endISO", label: "End Date/Time" },
  { key: "rsvpDeadlineISO", label: "Deadline / RSVP" },
  { key: "venue", label: "Venue" },
  { key: "address", label: "Address" },
  { key: "city", label: "City" },
  { key: "fees", label: "Fees / Amount" },
  { key: "paymentInfo", label: "Payment Details" },
  { key: "dressCode", label: "Dress Code" },
  { key: "requirements", label: "Requirements" },
  { key: "agenda", label: "Agenda / Program" },
  { key: "notes", label: "Notes" },
];

export function RescanDiffModal({
  record,
  groups,
  corrections,
  settings,
  availableModels,
  access,
  onApiKeySaved,
  onApply,
  onClose,
}: RescanDiffModalProps) {
  const [selectedModel, setSelectedModel] = useState(settings.model);
  const [customModel, setCustomModel] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rescanned, setRescanned] = useState<SolicitRecord | null>(null);
  const [choices, setChoices] = useState<Record<string, "keep" | "new">>({});
  const [hasOwnKey, setHasOwnKey] = useState(() => Boolean(loadApiKey().trim()));

  const needsOwnKey = Boolean(
    access?.role === "renter" &&
      access.permissions.allowAI &&
      !access.permissions.allowFallbackAI &&
      !hasOwnKey
  );

  const modelsList =
    availableModels.length > 0 ? availableModels : CURATED_FALLBACK_MODELS;

  const runRescan = async () => {
    setLoading(true);
    setError(null);
    try {
      const targetId = record.imageId || record.thumbId;
      if (!targetId) {
        throw new Error("No stored image is attached to this record.");
      }
      const dataUrl = await getImageDataUrl(targetId);
      if (!dataUrl) {
        throw new Error("Stored image could not be loaded from browser storage.");
      }

      const currentGroup = record.groupId
        ? groups.find((g) => g.id === record.groupId)?.name
        : record.organizerName;

      const learningContext = buildLearningContextBlock({
        corrections,
        groups,
        targetGroupHint: currentGroup,
        customInstructions: settings.customInstructions,
        economyMode: settings.aiEconomyMode,
      });

      const modelToUse = customModel.trim() || selectedModel;
      const apiKey = loadApiKey();

      const res = await fetch("/api/extract", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAccessAuthHeaders(),
          ...(apiKey ? { "x-gemini-api-key": apiKey } : {}),
        },
        body: JSON.stringify({
          imageBase64: dataUrl,
          model: modelToUse,
          temperature: settings.temperature,
          learningContext,
          referenceDateISO: new Date().toISOString().slice(0, 10),
          defaultTimezone: settings.timezone,
          dateFormatPref: settings.dateFormat,
          economyMode: settings.aiEconomyMode,
        }),
      });

      const json = (await res.json()) as {
        extracted?: ExtractionDraft;
        error?: string;
      };

      if (!res.ok || !json.extracted) {
        throw new Error(json.error || `Rescan failed (${res.status})`);
      }

      const normalized = normalizeExtractionDraft({
        draft: json.extracted,
        groups,
        settings,
        imageId: record.imageId,
        thumbId: record.thumbId,
        existingRecordId: record.id,
      });

      const candidate = normalized.record;
      const initChoices: Record<string, "keep" | "new"> = {};
      for (const f of DIFF_FIELDS) {
        const curVal = String(record[f.key] ?? "");
        const newVal = String(candidate[f.key] ?? "");
        initChoices[f.key] = !curVal && newVal ? "new" : "keep";
      }
      // Also compare contacts/topics
      initChoices.contacts =
        record.contacts.length === 0 && candidate.contacts.length > 0 ? "new" : "keep";
      initChoices.topics =
        record.topics.length === 0 && candidate.topics.length > 0 ? "new" : "keep";

      setChoices(initChoices);
      setRescanned(candidate);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rescan failed.");
    } finally {
      setLoading(false);
    }
  };

  const applyAllNew = () => {
    const next: Record<string, "keep" | "new"> = {};
    for (const k of Object.keys(choices)) {
      next[k] = "new";
    }
    setChoices(next);
  };

  const handleConfirmApply = async () => {
    if (!rescanned) return;
    const merged: SolicitRecord = { ...record, updatedAt: new Date().toISOString() };
    for (const f of DIFF_FIELDS) {
      if (choices[f.key] === "new") {
        (merged as unknown as Record<string, unknown>)[f.key] = rescanned[f.key];
      }
    }
    if (choices.contacts === "new") merged.contacts = rescanned.contacts;
    if (choices.topics === "new") merged.topics = rescanned.topics;
    if (rescanned.rawText) merged.rawText = rescanned.rawText;

    await onApply(merged, record);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Rescan and compare"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full max-h-[90dvh] flex flex-col border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold">Rescan & Verify</h2>
            <p className="text-xs text-slate-500 truncate max-w-[260px] sm:max-w-md">
              {record.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tap-target flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close rescan modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 flex-1">
          {needsOwnKey && (
            <GeminiKeyGuide
              requiresOwnKey
              compact
              onKeySaved={() => {
                setHasOwnKey(true);
                setError(null);
                onApiKeySaved?.();
              }}
            />
          )}

          {/* Model comparison selector */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Model for Rescan
              </label>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-900"
              >
                {modelsList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName} ({m.id})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Or Custom Model Name
              </label>
              <input
                type="text"
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder="e.g. gemini-2.5-pro"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-900"
              />
            </div>
            <button
              type="button"
              onClick={runRescan}
              disabled={loading || (!record.imageId && !record.thumbId)}
              className="tap-target inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 text-white px-4 py-2.5 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              {loading ? "Rescanning..." : rescanned ? "Rescan Again" : "Run Rescan"}
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {rescanned && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  Side-by-Side Diff (choose Keep current or Use new)
                </p>
                <button
                  type="button"
                  onClick={applyAllNew}
                  className="tap-target rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 px-3 py-1.5 text-xs font-semibold"
                >
                  Select All New Values
                </button>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {DIFF_FIELDS.map(({ key, label }) => {
                  const oldStr = String(record[key] ?? "—");
                  const newStr = String(rescanned[key] ?? "—");
                  const changed = oldStr !== newStr;
                  const choice = choices[key] || "keep";
                  return (
                    <div
                      key={key}
                      className={`p-3 grid grid-cols-1 md:grid-cols-12 gap-2 items-start text-sm ${
                        changed ? "bg-amber-50/40 dark:bg-amber-950/15" : ""
                      }`}
                    >
                      <div className="md:col-span-2 font-semibold text-xs text-slate-500 uppercase">
                        {label}
                      </div>
                      <div className="md:col-span-4 break-words text-slate-700 dark:text-slate-300">
                        <span className="text-[10px] uppercase text-slate-400 block">Current</span>
                        {oldStr}
                      </div>
                      <div className="md:col-span-4 break-words text-slate-900 dark:text-slate-100">
                        <span className="text-[10px] uppercase text-blue-500 block">
                          Rescanned
                        </span>
                        {newStr}
                      </div>
                      <div className="md:col-span-2 flex gap-1 justify-end">
                        <button
                          type="button"
                          onClick={() => setChoices((p) => ({ ...p, [key]: "keep" }))}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                            choice === "keep"
                              ? "bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900"
                              : "border-slate-300 dark:border-slate-700"
                          }`}
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          onClick={() => setChoices((p) => ({ ...p, [key]: "new" }))}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                            choice === "new"
                              ? "bg-blue-600 text-white border-blue-600"
                              : "border-slate-300 dark:border-slate-700"
                          }`}
                        >
                          Use new
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="tap-target rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold"
          >
            Cancel
          </button>
          {rescanned && (
            <button
              type="button"
              onClick={handleConfirmApply}
              className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-semibold hover:bg-blue-700"
            >
              <Check className="w-4 h-4" />
              Apply Selected <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
