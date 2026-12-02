"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Sparkles,
} from "lucide-react";
import { saveApiKey } from "@/lib/db";

interface GeminiKeyGuideProps {
  requiresOwnKey?: boolean;
  compact?: boolean;
  onKeySaved?: (key: string) => void;
}

export function GeminiKeyGuide({
  requiresOwnKey = false,
  compact = false,
  onKeySaved,
}: GeminiKeyGuideProps) {
  const [quickKey, setQuickKey] = useState("");
  const [showQuickKey, setShowQuickKey] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleQuickSave = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickKey.trim();
    if (!clean) return;
    saveApiKey(clean);
    setSavedNotice(true);
    onKeySaved?.(clean);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div
      className={`rounded-2xl border p-3.5 sm:p-4 space-y-3 ${
        requiresOwnKey
          ? "border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30"
          : "border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/20"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Sparkles
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              requiresOwnKey ? "text-amber-600" : "text-blue-600"
            }`}
          />
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
              {requiresOwnKey
                ? "How to Create Your Own Free Gemini AI Key (Required for Scanning)"
                : "How to Get Your Own Free Gemini AI Key (Optional · ~1 Minute)"}
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
              100% free with any Gmail/Google account · No credit card needed · Saved privately only on this device.
            </p>
          </div>
        </div>

        <a
          href="https://aistudio.google.com/apikey"
          target="_blank"
          rel="noopener noreferrer"
          className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-blue-700 shrink-0"
        >
          Open Google AI Studio
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      <ol
        className={`grid gap-2 text-xs text-slate-700 dark:text-slate-200 ${
          compact ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-2"
        }`}
      >
        <li className="rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 p-2.5 flex gap-2">
          <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
            1
          </span>
          <span>
            Tap <strong>Open Google AI Studio</strong> above and sign in with your normal{" "}
            <strong>Google / Gmail</strong> account.
          </span>
        </li>
        <li className="rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 p-2.5 flex gap-2">
          <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
            2
          </span>
          <span>
            Tap the blue <strong>Create API key</strong> button (if asked, choose{" "}
            <strong>Create API key in new project</strong>).
          </span>
        </li>
        <li className="rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 p-2.5 flex gap-2">
          <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
            3
          </span>
          <span>
            Tap <strong>Copy</strong> on the code shown (it always starts with{" "}
            <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">
              AIza...
            </code>
            ).
          </span>
        </li>
        <li className="rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 p-2.5 flex gap-2">
          <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
            4
          </span>
          <span>
            Come back here, paste it into the <strong>Gemini API Key</strong> box, and save — you&apos;re ready to scan flyers!
          </span>
        </li>
      </ol>

      {onKeySaved && (
        <form onSubmit={handleQuickSave} className="flex flex-wrap items-center gap-2 pt-1">
          <div className="relative flex-1 min-w-[200px]">
            <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type={showQuickKey ? "text" : "password"}
              value={quickKey}
              onChange={(e) => setQuickKey(e.target.value)}
              placeholder="Paste your AIza... Gemini key here"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 pl-8 pr-9 py-2 text-xs bg-white dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={() => setShowQuickKey((s) => !s)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500"
              aria-label={showQuickKey ? "Hide API key" : "Show API key"}
            >
              {showQuickKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={!quickKey.trim()}
            className="tap-target rounded-xl bg-emerald-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
          >
            Save Key
          </button>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Saved!
            </span>
          )}
        </form>
      )}
    </div>
  );
}
