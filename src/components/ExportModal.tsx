"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Share2,
  Smartphone,
  X,
} from "lucide-react";
import {
  generateExport,
  generateMobileShareCards,
  shareOrDownloadBlob,
  type ExportResult,
} from "@/lib/exportEngine";
import { trackExportUsage } from "@/lib/accessClient";
import type { Group, Settings, SolicitRecord } from "@/types/models";

interface ExportModalProps {
  records: SolicitRecord[];
  groupsById: Map<string, Group>;
  settings: Settings;
  defaultTitle?: string;
  initialMode?: "mobile" | "document";
  onClose: () => void;
}

export function ExportModal({
  records,
  groupsById,
  settings,
  defaultTitle,
  initialMode,
  onClose,
}: ExportModalProps) {
  const [exportMode, setExportMode] = useState<"mobile" | "document">(
    initialMode ?? (records.length === 1 ? "mobile" : "document")
  );
  const [format, setFormat] = useState<"pdf" | "png">(settings.exportDefaults.format);
  const [layout, setLayout] = useState<"card" | "compact" | "calendar">(
    settings.exportDefaults.layout
  );
  const [includeThumbnail, setIncludeThumbnail] = useState(
    initialMode === "mobile" || records.length === 1
      ? false
      : settings.exportDefaults.includeThumbnail
  );
  const [paperSize, setPaperSize] = useState<"a4" | "letter">(
    settings.exportDefaults.paperSize
  );
  const [onePerPage, setOnePerPage] = useState(false);
  const [title, setTitle] = useState(
    defaultTitle || settings.exportDefaults.title || "SolicitSched Export"
  );

  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<{
    step: string;
    cur: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);

  const runGenerate = useCallback(
    async (
      modeOverride?: "mobile" | "document",
      thumbOverride?: boolean
    ): Promise<ExportResult | null> => {
      const targetMode = modeOverride ?? exportMode;
      const useThumb = thumbOverride ?? includeThumbnail;
      setGenerating(true);
      setError(null);
      setResult(null);
      try {
        const res =
          targetMode === "mobile"
            ? await generateMobileShareCards({
                records,
                groupsById,
                includeThumbnail: useThumb,
                dateFormat: settings.dateFormat,
                onProgress: (step, cur, total) => setProgress({ step, cur, total }),
              })
            : await generateExport({
                records,
                groupsById,
                options: {
                  format,
                  layout,
                  includeThumbnail: useThumb,
                  paperSize,
                  title: title.trim() || "SolicitSched Export",
                  dateFormat: settings.dateFormat,
                  onePerPage: layout === "card" ? onePerPage : false,
                },
                onProgress: (step, cur, total) => setProgress({ step, cur, total }),
              });
        setResult(res);
        void trackExportUsage();
        return res;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Export generation failed.");
        return null;
      } finally {
        setGenerating(false);
      }
    },
    [
      exportMode,
      format,
      groupsById,
      includeThumbnail,
      layout,
      onePerPage,
      paperSize,
      records,
      settings.dateFormat,
      title,
    ]
  );

  // Auto-render immediately for fast mobile workflow when <= 10 records
  useEffect(() => {
    if (records.length === 0 || records.length > 10) return;
    const t = setTimeout(() => {
      void runGenerate();
    }, 50);
    return () => clearTimeout(t);
    // Intentionally run once on open so user gets instant preview
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canShareFiles =
    typeof navigator !== "undefined" &&
    "share" in navigator &&
    typeof navigator.canShare === "function";

  const handleShareAllPngs = async () => {
    if (!result?.pngBlobs || result.pngBlobs.length === 0) return;
    if (canShareFiles) {
      const files = result.pngBlobs.map(
        (p) => new File([p.blob], p.filename, { type: "image/png" })
      );
      if (navigator.canShare({ files })) {
        await navigator.share({
          files,
          title: records.length === 1 ? records[0].title : title,
        });
        return;
      }
    }
    // Fallback to direct download
    if (result.zipBlob) {
      await shareOrDownloadBlob(
        result.zipBlob,
        `${title.slice(0, 32) || "export"}-cards.zip`,
        false
      );
    } else {
      await shareOrDownloadBlob(
        result.pngBlobs[0].blob,
        result.pngBlobs[0].filename,
        false
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export records"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl max-h-[94dvh] rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden safe-bottom">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold">
              Export / Share {records.length} Record{records.length === 1 ? "" : "s"}
            </h2>
            <p className="text-xs text-slate-500">
              Quick Mobile Share Card or multi-page Printable PDF
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tap-target flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close export modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
          {/* Streamlined 2-Mode Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => {
                setExportMode("mobile");
                void runGenerate("mobile");
              }}
              className={`tap-target rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition ${
                exportMode === "mobile"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>Mobile Share Card (PNG)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setExportMode("document");
                setResult(null);
              }}
              className={`tap-target rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition ${
                exportMode === "document"
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span>Print / Multi-Page PDF</span>
            </button>
          </div>

          {exportMode === "mobile" ? (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/40 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeThumbnail}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeThumbnail(checked);
                    void runGenerate("mobile", checked);
                  }}
                  className="rounded w-4 h-4"
                />
                Include scan photo thumbnail
              </label>

              <button
                type="button"
                onClick={() => void runGenerate("mobile")}
                disabled={generating}
                className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold"
              >
                {generating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5" />
                )}
                Refresh Card
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-950/40 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Export Title / Header
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Format
                  </label>
                  <select
                    value={format}
                    onChange={(e) => {
                      setFormat(e.target.value as "pdf" | "png");
                      setResult(null);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-900"
                  >
                    <option value="pdf">PDF Document</option>
                    <option value="png">PNG Pages</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Layout
                  </label>
                  <select
                    value={layout}
                    onChange={(e) => {
                      setLayout(e.target.value as "card" | "compact" | "calendar");
                      setResult(null);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-900"
                  >
                    <option value="card">Detailed Cards</option>
                    <option value="compact">Compact List</option>
                    <option value="calendar">Calendar Summary</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Paper Size
                  </label>
                  <select
                    value={paperSize}
                    onChange={(e) => {
                      setPaperSize(e.target.value as "a4" | "letter");
                      setResult(null);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-900"
                  >
                    <option value="letter">Letter (8.5 × 11 in)</option>
                    <option value="a4">A4 (210 × 297 mm)</option>
                  </select>
                </div>

                <div className="flex flex-col justify-center gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeThumbnail}
                      onChange={(e) => {
                        setIncludeThumbnail(e.target.checked);
                        setResult(null);
                      }}
                      className="rounded"
                    />
                    Include scan thumbnail
                  </label>
                  {layout === "card" && (
                    <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onePerPage}
                        onChange={(e) => {
                          setOnePerPage(e.target.checked);
                          setResult(null);
                        }}
                        className="rounded"
                      />
                      One record per page
                    </label>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void runGenerate("document")}
                  disabled={generating || records.length === 0}
                  className="tap-target inline-flex items-center gap-2 rounded-xl bg-blue-600 text-white px-5 py-2.5 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
                >
                  {generating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : format === "pdf" ? (
                    <FileText className="w-4 h-4" />
                  ) : (
                    <ImageIcon className="w-4 h-4" />
                  )}
                  {generating ? "Rendering Preview..." : "Generate Live Preview"}
                </button>
              </div>
            </div>
          )}

          {progress && generating && (
            <div className="flex items-center gap-2 text-xs font-medium text-blue-600">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                {progress.step} ({progress.cur}/{progress.total})
              </span>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Live Preview & 1-Tap Mobile Share Actions */}
          {result && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3">
                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  Ready: {result.pageCount}{" "}
                  {exportMode === "mobile" ? "share card(s)" : "page(s)"}
                </span>

                <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                  {result.pdfBlob && (
                    <>
                      {canShareFiles && (
                        <button
                          type="button"
                          onClick={() =>
                            void shareOrDownloadBlob(
                              result.pdfBlob!,
                              `${title.slice(0, 32) || "export"}.pdf`,
                              true
                            )
                          }
                          className="tap-target flex-1 sm:flex-none justify-center inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-4 py-2 text-xs font-bold"
                        >
                          <Share2 className="w-4 h-4 shrink-0" />
                          Share PDF
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void shareOrDownloadBlob(
                            result.pdfBlob!,
                            `${title.slice(0, 32) || "export"}.pdf`,
                            false
                          )
                        }
                        className="tap-target flex-1 sm:flex-none justify-center inline-flex items-center gap-1.5 rounded-xl bg-slate-800 text-white px-4 py-2 text-xs font-bold"
                      >
                        <Download className="w-4 h-4 shrink-0" />
                        Save PDF
                      </button>
                    </>
                  )}

                  {result.pngBlobs && result.pngBlobs.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleShareAllPngs()}
                        className="tap-target flex-1 sm:flex-none justify-center inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-4 py-2 text-xs font-bold"
                      >
                        <Share2 className="w-4 h-4 shrink-0" />
                        {canShareFiles
                          ? `Share ${result.pngBlobs.length} Image${
                              result.pngBlobs.length > 1 ? "s" : ""
                            }`
                          : "Save Image"}
                      </button>

                      {result.zipBlob && (
                        <button
                          type="button"
                          onClick={() =>
                            void shareOrDownloadBlob(
                              result.zipBlob!,
                              `${title.slice(0, 32) || "export"}-images.zip`,
                              false
                            )
                          }
                          className="tap-target flex-1 sm:flex-none justify-center inline-flex items-center gap-1.5 rounded-xl bg-slate-800 text-white px-4 py-2 text-xs font-bold"
                        >
                          <Download className="w-4 h-4 shrink-0" />
                          ZIP ({result.pageCount})
                        </button>
                      )}

                      {result.pngBlobs.length === 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            void shareOrDownloadBlob(
                              result.pngBlobs![0].blob,
                              result.pngBlobs![0].filename,
                              false
                            )
                          }
                          className="tap-target flex-1 sm:flex-none justify-center inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold"
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" />
                          Save PNG
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div
                className={`grid gap-4 bg-slate-100 dark:bg-slate-950 p-2.5 sm:p-3 rounded-xl border border-slate-200 dark:border-slate-800 ${
                  exportMode === "mobile" && result.previewDataUrls.length === 1
                    ? "grid-cols-1 max-w-md mx-auto"
                    : "grid-cols-1 md:grid-cols-2"
                }`}
              >
                {result.previewDataUrls.map((url, idx) => (
                  <div key={idx} className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                      <span>
                        {exportMode === "mobile" ? `Card ${idx + 1}` : `Page ${idx + 1}`} of{" "}
                        {result.pageCount}
                      </span>
                      {result.pngBlobs && result.pngBlobs.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            void shareOrDownloadBlob(
                              result.pngBlobs![idx].blob,
                              result.pngBlobs![idx].filename,
                              canShareFiles
                            )
                          }
                          className="text-blue-600 hover:underline"
                        >
                          Save / Share
                        </button>
                      )}
                    </div>
                    <img
                      src={url}
                      alt={`Export preview ${idx + 1}`}
                      className="w-full h-auto rounded-xl border border-slate-300 bg-white shadow-sm block"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
