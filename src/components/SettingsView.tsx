"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { CURATED_FALLBACK_MODELS } from "@/config/gemini";
import { GeminiKeyGuide } from "@/components/GeminiKeyGuide";
import {
  exportBackupJSON,
  getAllImageStats,
  getStorageEstimate,
  importBackupJSON,
  loadApiKey,
  recompressStoredImages,
  removeImagesForRecords,
  requestPersistentStorage,
  saveApiKey,
} from "@/lib/db";
import { shareOrDownloadBlob } from "@/lib/exportEngine";
import {
  getNotificationPermissionState,
  playAlertChime,
  requestBrowserNotificationPermission,
  sendBrowserNotification,
} from "@/lib/notifications";
import type { AccessVerifyResponse } from "@/types/access";
import type {
  BackupPayload,
  DateFormatPref,
  Settings,
  SolicitRecord,
} from "@/types/models";

interface SettingsViewProps {
  settings: Settings;
  records: SolicitRecord[];
  availableModels: Array<{ id: string; displayName: string }>;
  access?: AccessVerifyResponse;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onRefreshModels: (apiKeyOverride?: string) => Promise<{ ok: boolean; message: string }>;
  onDataReloaded: () => Promise<void>;
  onClearAllData: () => Promise<void>;
  onOpenLearning: () => void;
  onOpenAdmin?: () => void;
  onSignOutAccess?: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let v = bytes;
  while (v >= 1024 && idx < units.length - 1) {
    v /= 1024;
    idx += 1;
  }
  return `${v.toFixed(1)} ${units[idx]}`;
}

export function SettingsView({
  settings,
  records,
  availableModels,
  access,
  onUpdateSettings,
  onRefreshModels,
  onDataReloaded,
  onClearAllData,
  onOpenLearning,
  onOpenAdmin,
  onSignOutAccess,
}: SettingsViewProps) {
  const [apiKey, setApiKey] = useState(() => loadApiKey());
  const [showKey, setShowKey] = useState(false);
  const [testStatus, setTestStatus] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [testing, setTesting] = useState(false);
  const [customModel, setCustomModel] = useState(
    availableModels.some((m) => m.id === settings.model) ? "" : settings.model
  );

  const [storageInfo, setStorageInfo] = useState<{
    usage: number;
    quota: number;
    percentUsed: number;
    warning80: boolean;
    persisted: boolean;
    imageBytes: number;
    fullImagesCount: number;
  } | null>(null);

  const [includeBackupImages, setIncludeBackupImages] = useState(true);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [clearStep, setClearStep] = useState<0 | 1 | 2>(0);
  const [storageWorking, setStorageWorking] = useState(false);

  const refreshStorageStats = async () => {
    const [est, imgStats] = await Promise.all([getStorageEstimate(), getAllImageStats()]);
    setStorageInfo({
      ...est,
      imageBytes: imgStats.totalBytes,
      fullImagesCount: imgStats.fullCount,
    });
  };

  useEffect(() => {
    let active = true;
    Promise.all([getStorageEstimate(), getAllImageStats()])
      .then(([est, imgStats]) => {
        if (!active) return;
        setStorageInfo({
          ...est,
          imageBytes: imgStats.totalBytes,
          fullImagesCount: imgStats.fullCount,
        });
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [records.length]);

  const modelsList =
    availableModels.length > 0 ? availableModels : CURATED_FALLBACK_MODELS;

  const handleSaveKeyAndTest = async () => {
    saveApiKey(apiKey);
    setTesting(true);
    setTestStatus(null);
    try {
      const res = await onRefreshModels(apiKey);
      setTestStatus(res);
    } finally {
      setTesting(false);
    }
  };

  const handleExportBackup = async () => {
    setBackupMessage("Preparing backup...");
    try {
      const payload = await exportBackupJSON(includeBackupImages);
      const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
      await shareOrDownloadBlob(
        blob,
        `solicitsched-backup-${new Date().toISOString().slice(0, 10)}.json`,
        true
      );
      setBackupMessage(
        `Backup exported (${payload.records.length} records, ${
          payload.images?.length ?? 0
        } image blobs).`
      );
    } catch (err) {
      setBackupMessage(
        err instanceof Error ? `Backup failed: ${err.message}` : "Backup failed."
      );
    }
  };

  const handleImportBackup = async (file: File) => {
    setBackupMessage("Importing backup...");
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      const res = await importBackupJSON(parsed);
      await onDataReloaded();
      await refreshStorageStats();
      setBackupMessage(
        `Restored ${res.records} records, ${res.groups} groups, ${res.corrections} corrections, and ${res.images} images.`
      );
    } catch (err) {
      setBackupMessage(
        err instanceof Error ? `Restore failed: ${err.message}` : "Restore failed."
      );
    }
  };

  const archivedRecordIds = records
    .filter((r) => !r.deletedAt && r.lifecycle !== "active" && (r.imageId || r.thumbId))
    .map((r) => r.id);

  const allImageRecordIds = records
    .filter((r) => r.imageId || r.thumbId)
    .map((r) => r.id);

  return (
    <div className="space-y-5 max-w-3xl">
      {/* Rental Access & Owner Admin Dashboard */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600" />
            <div>
              <h2 className="text-base font-bold">Access &amp; Rental Plan</h2>
              <p className="text-xs text-slate-500">
                {access?.role === "admin"
                  ? "Signed in as Owner (Admin)"
                  : access?.renterName
                    ? `Active Renter: ${access.renterName}${
                        access.planLabel ? ` · ${access.planLabel}` : ""
                      }${access.expiresAt ? ` · Expires ${access.expiresAt}` : ""}`
                    : access?.lockEnabled
                      ? "Invite-only access active"
                      : "Open Access mode"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-blue-700"
              >
                <ShieldCheck className="w-4 h-4" />
                Owner Admin &amp; Stats
              </button>
            )}
            {onSignOutAccess && access?.lockEnabled && (
              <button
                type="button"
                onClick={onSignOutAccess}
                className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
              >
                <LogOut className="w-3.5 h-3.5" />
                Switch / Lock
              </button>
            )}
          </div>
        </div>

        {access?.role === "renter" && (
          <div className="flex flex-wrap gap-3 text-xs bg-slate-50 dark:bg-slate-950/40 rounded-xl p-2.5 border border-slate-200 dark:border-slate-800">
            <span>
              AI Scanning:{" "}
              <strong>
                {access.permissions.allowAI
                  ? access.permissions.scansRemainingToday !== null
                    ? `${access.permissions.scansRemainingToday} left today`
                    : "Allowed"
                  : "Restricted"}
              </strong>
            </span>
            {access.permissions.scansRemainingTotal !== null && (
              <span>
                Total Remaining: <strong>{access.permissions.scansRemainingTotal}</strong>
              </span>
            )}
            <span>
              Exports:{" "}
              <strong>{access.permissions.allowExport ? "Allowed" : "Restricted"}</strong>
            </span>
            {access.permissions.allowAI && (
              <span>
                AI Connection:{" "}
                <strong
                  className={
                    access.permissions.allowFallbackAI
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-amber-600 dark:text-amber-400"
                  }
                >
                  {access.permissions.allowFallbackAI
                    ? "Owner Fallback AI Allowed (or Own Key)"
                    : "Own Free Gemini Key Required"}
                </strong>
              </span>
            )}
          </div>
        )}
      </section>

      {/* Gemini API & Model */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-blue-600" />
            <h2 className="text-base font-bold">Gemini AI Configuration</h2>
          </div>
          {access?.role === "renter" && access.permissions.allowAI && (
            <span
              className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                access.permissions.allowFallbackAI
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
              }`}
            >
              {access.permissions.allowFallbackAI
                ? "Connected to Owner's Fallback AI"
                : "Own Gemini Key Required"}
            </span>
          )}
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
            Gemini API Key (stored only in your browser&apos;s localStorage)
          </label>
          <div className="flex flex-wrap gap-2">
            <div className="relative w-full sm:w-auto flex-1 min-w-0">
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  saveApiKey(e.target.value);
                }}
                placeholder={
                  access?.role === "renter" && !access.permissions.allowFallbackAI
                    ? "AIza... (Required — paste your free Google Gemini key)"
                    : "AIza... (or leave blank to use owner's fallback AI)"
                }
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2.5 pr-11 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500"
                aria-label={showKey ? "Hide API key" : "Show API key"}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="button"
              onClick={handleSaveKeyAndTest}
              disabled={testing}
              className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-4 py-2.5 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${testing ? "animate-spin" : ""}`} />
              {testing ? "Testing..." : "Test Connection"}
            </button>
          </div>
          {testStatus && (
            <p
              className={`text-xs font-medium flex items-center gap-1.5 ${
                testStatus.ok
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-red-600 dark:text-red-400"
              }`}
            >
              {testStatus.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              {testStatus.message}
            </p>
          )}
        </div>

        <GeminiKeyGuide
          requiresOwnKey={Boolean(
            access?.role === "renter" &&
              access.permissions.allowAI &&
              !access.permissions.allowFallbackAI &&
              !apiKey.trim()
          )}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Gemini Model
            </label>
            <select
              value={modelsList.some((m) => m.id === settings.model) ? settings.model : "__custom__"}
              onChange={(e) => {
                if (e.target.value !== "__custom__") {
                  setCustomModel("");
                  onUpdateSettings({ model: e.target.value });
                }
              }}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2.5 bg-white dark:bg-slate-950"
            >
              {modelsList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.id})
                </option>
              ))}
              <option value="__custom__">Custom model ID...</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Custom Model Name (overrides dropdown)
            </label>
            <input
              type="text"
              value={customModel}
              onChange={(e) => {
                setCustomModel(e.target.value);
                if (e.target.value.trim()) {
                  onUpdateSettings({ model: e.target.value.trim() });
                }
              }}
              placeholder="e.g. gemini-2.5-flash"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2.5 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Temperature ({settings.temperature})
            </label>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={settings.temperature}
              onChange={(e) =>
                onUpdateSettings({ temperature: Number(e.target.value) })
              }
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Image Max Side (px)
            </label>
            <input
              type="number"
              min={600}
              max={2400}
              step={100}
              value={settings.imageMaxSize}
              onChange={(e) =>
                onUpdateSettings({
                  imageMaxSize: Math.min(2400, Math.max(600, Number(e.target.value) || 1600)),
                })
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              JPEG Quality ({settings.imageQuality})
            </label>
            <input
              type="range"
              min="0.4"
              max="0.95"
              step="0.05"
              value={settings.imageQuality}
              onChange={(e) =>
                onUpdateSettings({ imageQuality: Number(e.target.value) })
              }
              className="w-full"
            />
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 space-y-1">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <span className="text-sm font-semibold block">
                Free-Tier AI Economy Mode (Recommended)
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-400">
                Caps thinking &amp; output tokens, trims prompt context, paces multi-scan queues,
                and caches duplicate scans to stretch Gemini free-tier limits.
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.aiEconomyMode}
              onChange={(e) => onUpdateSettings({ aiEconomyMode: e.target.checked })}
              className="w-5 h-5 rounded shrink-0"
            />
          </label>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Custom Extraction Instructions (appended to every scan prompt)
            </label>
            <button
              type="button"
              onClick={onOpenLearning}
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              View Learned Rules →
            </button>
          </div>
          <textarea
            rows={3}
            value={settings.customInstructions}
            onChange={(e) => onUpdateSettings({ customInstructions: e.target.value })}
            placeholder='e.g. "Dates in my region are DD/MM/YYYY", "Always capture GCash numbers"'
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
          />
        </div>
      </section>

      {/* Date, Timezone, Archive & Export Defaults */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
        <h2 className="text-base font-bold">Locale, Auto-Archive & Export Defaults</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Default Date Format
            </label>
            <select
              value={settings.dateFormat}
              onChange={(e) =>
                onUpdateSettings({ dateFormat: e.target.value as DateFormatPref })
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2.5 bg-white dark:bg-slate-950"
            >
              <option value="locale">Device Locale</option>
              <option value="MM/DD/YYYY">MM/DD/YYYY</option>
              <option value="DD/MM/YYYY">DD/MM/YYYY</option>
              <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Default Timezone
            </label>
            <input
              type="text"
              value={settings.timezone}
              onChange={(e) => onUpdateSettings({ timezone: e.target.value })}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2.5 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        {/* Auto-archive Schedule History */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-sm font-semibold">
              Auto-archive completed schedules to History
            </span>
            <input
              type="checkbox"
              checked={settings.autoArchive}
              onChange={(e) => onUpdateSettings({ autoArchive: e.target.checked })}
              className="w-5 h-5 rounded"
            />
          </label>
          {settings.autoArchive && (
            <div className="flex items-center gap-3 pt-1">
              <span className="text-xs text-slate-500">Grace period after end time:</span>
              <select
                value={settings.autoArchiveGraceDays}
                onChange={(e) =>
                  onUpdateSettings({ autoArchiveGraceDays: Number(e.target.value) })
                }
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-sm bg-white dark:bg-slate-950"
              >
                <option value={0}>Immediately</option>
                <option value={1}>1 day</option>
                <option value={7}>7 days</option>
              </select>
            </div>
          )}
        </div>

        {/* Web & Phone Notification Alerts */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-600" />
              <span className="text-sm font-semibold">Web &amp; PWA Notification Alerts</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await requestBrowserNotificationPermission();
                  setBackupMessage(
                    res === "granted"
                      ? "Browser notifications enabled!"
                      : `Notification permission: ${res}`
                  );
                }}
                className="rounded-xl bg-blue-600 text-white px-3 py-1.5 text-xs font-semibold"
              >
                {getNotificationPermissionState() === "granted"
                  ? "Alerts Enabled"
                  : "Enable Browser Alerts"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (settings.notificationSound) playAlertChime();
                  await sendBrowserNotification({
                    title: "SolicitSched Reminder Test",
                    body: "Your event and deadline alerts are active!",
                    tag: "solicitsched-settings-test",
                  });
                }}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
              >
                Test Alert
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs font-medium">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.notificationsEnabled}
                onChange={(e) =>
                  onUpdateSettings({ notificationsEnabled: e.target.checked })
                }
                className="rounded"
              />
              Enable automatic reminders
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.notificationSound}
                onChange={(e) =>
                  onUpdateSettings({ notificationSound: e.target.checked })
                }
                className="rounded"
              />
              Play alert sound chime
            </label>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-500 block">
              Remind me before scheduled events:
            </span>
            <div className="flex flex-wrap gap-2 text-xs">
              {[
                { mins: 15, label: "15 min" },
                { mins: 60, label: "1 hr" },
                { mins: 120, label: "2 hrs" },
                { mins: 1440, label: "1 day" },
              ].map((opt) => {
                const active = (settings.reminderMinutesBefore || []).includes(opt.mins);
                return (
                  <button
                    key={opt.mins}
                    type="button"
                    onClick={() => {
                      const curr = settings.reminderMinutesBefore || [];
                      const next = active
                        ? curr.filter((m) => m !== opt.mins)
                        : [...curr, opt.mins].sort((a, b) => b - a);
                      onUpdateSettings({
                        reminderMinutesBefore: next.length > 0 ? next : [15],
                      });
                    }}
                    className={`rounded-full px-3 py-1 font-semibold border ${
                      active
                        ? "bg-blue-600 text-white border-blue-600"
                        : "border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Export defaults */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Default Export Format
            </label>
            <select
              value={settings.exportDefaults.format}
              onChange={(e) =>
                onUpdateSettings({
                  exportDefaults: {
                    ...settings.exportDefaults,
                    format: e.target.value as "pdf" | "png",
                  },
                })
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
            >
              <option value="pdf">PDF</option>
              <option value="png">PNG</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Default Layout
            </label>
            <select
              value={settings.exportDefaults.layout}
              onChange={(e) =>
                onUpdateSettings({
                  exportDefaults: {
                    ...settings.exportDefaults,
                    layout: e.target.value as "card" | "compact" | "calendar",
                  },
                })
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
            >
              <option value="card">Detailed Cards</option>
              <option value="compact">Compact List</option>
              <option value="calendar">Calendar Summary</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Default Paper Size
            </label>
            <select
              value={settings.exportDefaults.paperSize}
              onChange={(e) =>
                onUpdateSettings({
                  exportDefaults: {
                    ...settings.exportDefaults,
                    paperSize: e.target.value as "a4" | "letter",
                  },
                })
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
            >
              <option value="letter">Letter</option>
              <option value="a4">A4</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Default Export Title
            </label>
            <input
              type="text"
              value={settings.exportDefaults.title}
              onChange={(e) =>
                onUpdateSettings({
                  exportDefaults: {
                    ...settings.exportDefaults,
                    title: e.target.value,
                  },
                })
              }
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer pt-4">
            <input
              type="checkbox"
              checked={settings.exportDefaults.includeThumbnail}
              onChange={(e) =>
                onUpdateSettings({
                  exportDefaults: {
                    ...settings.exportDefaults,
                    includeThumbnail: e.target.checked,
                  },
                })
              }
              className="w-4 h-4 rounded"
            />
            Include scan thumbnails in exports by default
          </label>
        </div>
      </section>

      {/* Storage Guard */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-blue-600" />
            <h2 className="text-base font-bold">On-Device Storage Safety</h2>
          </div>
          {storageInfo && (
            <span className="text-xs font-semibold text-slate-500">
              {storageInfo.persisted ? "Persistent storage enabled" : "Best-effort storage"}
            </span>
          )}
        </div>

        {storageInfo && (
          <div className="space-y-2">
            <div className="flex justify-between text-xs font-semibold">
              <span>
                Used: {formatBytes(storageInfo.usage)} (Images:{" "}
                {formatBytes(storageInfo.imageBytes)} across {storageInfo.fullImagesCount}{" "}
                scans)
              </span>
              <span>
                Quota: {storageInfo.quota ? formatBytes(storageInfo.quota) : "Unknown"}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  storageInfo.warning80 ? "bg-red-600" : "bg-blue-600"
                }`}
                style={{ width: `${Math.max(2, storageInfo.percentUsed)}%` }}
              />
            </div>
            {storageInfo.warning80 && (
              <p className="text-xs font-semibold text-red-600 flex items-center gap-1">
                <AlertTriangle className="w-4 h-4" />
                Storage is above 80% capacity. Consider re-compressing or removing old images.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={storageWorking}
            onClick={async () => {
              await requestPersistentStorage();
              await refreshStorageStats();
            }}
            className="tap-target rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
          >
            Request Persistent Storage
          </button>

          <button
            type="button"
            disabled={storageWorking || allImageRecordIds.length === 0}
            onClick={async () => {
              setStorageWorking(true);
              try {
                const res = await recompressStoredImages({
                  maxSide: Math.min(1200, settings.imageMaxSize),
                  quality: Math.min(0.65, settings.imageQuality),
                });
                await refreshStorageStats();
                setBackupMessage(
                  `Re-compressed ${res.processed} images, saved ${formatBytes(
                    res.savedBytes
                  )}.`
                );
              } finally {
                setStorageWorking(false);
              }
            }}
            className="tap-target rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold disabled:opacity-40"
          >
            Re-compress All Images
          </button>

          <button
            type="button"
            disabled={storageWorking || archivedRecordIds.length === 0}
            onClick={async () => {
              setStorageWorking(true);
              try {
                const res = await recompressStoredImages({
                  recordIds: archivedRecordIds,
                  maxSide: 900,
                  quality: 0.55,
                });
                await refreshStorageStats();
                setBackupMessage(
                  `Compressed ${res.processed} archived images further, saved ${formatBytes(
                    res.savedBytes
                  )}.`
                );
              } finally {
                setStorageWorking(false);
              }
            }}
            className="tap-target rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold disabled:opacity-40"
          >
            Compress Archived Images Further
          </button>

          <button
            type="button"
            disabled={storageWorking || archivedRecordIds.length === 0}
            onClick={async () => {
              setStorageWorking(true);
              try {
                await removeImagesForRecords(archivedRecordIds);
                await onDataReloaded();
                await refreshStorageStats();
                setBackupMessage(
                  "Removed archived images while keeping all record details."
                );
              } finally {
                setStorageWorking(false);
              }
            }}
            className="tap-target rounded-xl border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 px-3 py-2 text-xs font-semibold disabled:opacity-40"
          >
            Remove Archived Images (Keep Details)
          </button>
        </div>
      </section>

      {/* Backup & Restore + Clear All */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-5 h-5 text-blue-600" />
          <h2 className="text-base font-bold">Backup, Restore & Reset</h2>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={includeBackupImages}
            onChange={(e) => setIncludeBackupImages(e.target.checked)}
            className="rounded"
          />
          Include compressed images in JSON backup
        </label>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportBackup}
            className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-slate-800 dark:bg-slate-700 text-white px-4 py-2 text-xs font-semibold"
          >
            <Download className="w-4 h-4" />
            Export JSON Backup
          </button>

          <label className="tap-target cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold">
            <Upload className="w-4 h-4" />
            Import JSON Backup
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportBackup(file);
                e.target.value = "";
              }}
            />
          </label>

          {clearStep === 0 && (
            <button
              type="button"
              onClick={() => setClearStep(1)}
              className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 px-4 py-2 text-xs font-semibold ml-auto"
            >
              <Trash2 className="w-4 h-4" />
              Clear All Data
            </button>
          )}
        </div>

        {clearStep > 0 && (
          <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 space-y-2">
            <p className="text-xs font-bold text-red-700 dark:text-red-300">
              {clearStep === 1
                ? "Step 1 of 2: Are you sure you want to delete ALL records, groups, archive history, corrections, and images?"
                : "Step 2 of 2: Final confirmation — this permanently wipes all local data!"}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setClearStep(0)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
              >
                Cancel
              </button>
              {clearStep === 1 ? (
                <button
                  type="button"
                  onClick={() => setClearStep(2)}
                  className="rounded-lg bg-red-600 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Continue
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    await onClearAllData();
                    await refreshStorageStats();
                    setClearStep(0);
                    setBackupMessage("All local data cleared.");
                  }}
                  className="rounded-lg bg-red-700 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Confirm Wipe Everything
                </button>
              )}
            </div>
          </div>
        )}

        {backupMessage && (
          <p className="text-xs font-medium text-blue-700 dark:text-blue-300">
            {backupMessage}
          </p>
        )}
      </section>
    </div>
  );
}
