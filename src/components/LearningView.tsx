"use client";

import React, { useState } from "react";
import { Brain, Edit3, Trash2, RotateCcw } from "lucide-react";
import { buildLearningContextBlock } from "@/lib/learning";
import type { Correction, Group, Settings } from "@/types/models";

interface LearningViewProps {
  corrections: Correction[];
  groups: Group[];
  settings: Settings;
  onUpdateCorrection: (c: Correction) => Promise<void>;
  onDeleteCorrection: (id: string) => Promise<void>;
  onResetAll: () => Promise<void>;
  onOpenSettings: () => void;
}

export function LearningView({
  corrections,
  groups,
  settings,
  onUpdateCorrection,
  onDeleteCorrection,
  onResetAll,
  onOpenSettings,
}: LearningViewProps) {
  const [editing, setEditing] = useState<Correction | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const previewContext = buildLearningContextBlock({
    corrections,
    groups,
    customInstructions: settings.customInstructions,
  });

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Brain className="w-5 h-5 text-blue-600" />
          <div>
            <h2 className="text-base font-bold">Learned Corrections & Adaptation</h2>
            <p className="text-xs text-slate-500">
              Every edit you make teaches Gemini AI for future scans (capped to ~1,500 tokens per
              prompt)
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="tap-target rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
          >
            Edit Custom Instructions
          </button>
          {corrections.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="tap-target inline-flex items-center gap-1 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 px-3 py-2 text-xs font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Learned Rules
            </button>
          )}
        </div>
      </div>

      {/* Prompt Preview */}
      <details className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
        <summary className="text-xs font-bold uppercase tracking-wide text-slate-500 cursor-pointer">
          Preview Injected Gemini Prompt Context (~{Math.ceil(previewContext.length / 4)} tokens)
        </summary>
        <pre className="mt-3 whitespace-pre-wrap text-xs bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
          {previewContext || "No learned corrections or custom instructions yet."}
        </pre>
      </details>

      {/* Corrections List */}
      <div className="space-y-2">
        {corrections.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
            No corrections recorded yet. Whenever you edit an extracted field on the Review
            screen or Detail form, SolicitSched learns from it automatically.
          </div>
        ) : (
          corrections.map((c) => (
            <div
              key={c.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-full">
                    {c.field}
                  </span>
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    {c.groupName || c.organizerName || "Global"}
                  </span>
                  <span className="text-slate-400">· seen {c.count}×</span>
                </div>
                <p className="break-words">
                  <span className="line-through text-red-600 dark:text-red-400 mr-2">
                    {c.aiValue}
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                    → {c.correctedValue}
                  </span>
                </p>
                {c.context && <p className="text-slate-400 truncate">Context: {c.context}</p>}
              </div>

              <div className="flex gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditing(c)}
                  className="tap-target flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 px-2"
                  aria-label="Edit correction"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteCorrection(c.id)}
                  className="tap-target flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 px-2"
                  aria-label="Delete correction"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Edit Correction Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 space-y-3 border border-slate-200 dark:border-slate-800">
            <h3 className="font-bold text-base">Edit Learned Correction</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                AI Value
              </label>
              <input
                type="text"
                value={editing.aiValue}
                onChange={(e) => setEditing({ ...editing, aiValue: e.target.value })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Corrected Value
              </label>
              <input
                type="text"
                value={editing.correctedValue}
                onChange={(e) =>
                  setEditing({ ...editing, correctedValue: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onUpdateCorrection({
                    ...editing,
                    updatedAt: new Date().toISOString(),
                  });
                  setEditing(null);
                }}
                className="rounded-xl bg-blue-600 text-white px-4 py-2 text-xs font-semibold"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmReset && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 space-y-3 border border-red-300 dark:border-red-900">
            <h3 className="font-bold text-base text-red-600">Reset all learned corrections?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              This clears all saved AI corrections. Your records and groups will not be affected.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onResetAll();
                  setConfirmReset(false);
                }}
                className="rounded-xl bg-red-600 text-white px-3 py-2 text-xs font-semibold"
              >
                Reset All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
