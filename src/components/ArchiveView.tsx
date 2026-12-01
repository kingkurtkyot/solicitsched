"use client";

import React, { useMemo, useState } from "react";
import {
  Archive,
  CheckSquare,
  ChevronRight,
  Download,
  FileBarChart,
  Folder,
  FolderOpen,
  History,
  ImageOff,
  List,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { ThumbPreview } from "@/components/ThumbPreview";
import {
  buildArchiveFolderTree,
  deriveArchiveFolder,
  formatMonthLabel,
  getRecordsInFolder,
  type ArchiveFolderNode,
} from "@/lib/archive";
import { formatDateDisplay, formatDateTimeRange, parseLocalDateTime } from "@/lib/dates";
import { generateYearSummaryPDF, shareOrDownloadBlob } from "@/lib/exportEngine";
import type {
  DateFormatPref,
  Group,
  Settings,
  SolicitFolderBasis,
  SolicitRecord,
} from "@/types/models";

interface ArchiveViewProps {
  records: SolicitRecord[]; // filtered archived records (already matching global search/filters when active)
  allArchivedRecords: SolicitRecord[]; // unfiltered archived records for accurate tab counts & stats
  groupsById: Map<string, Group>;
  settings: Settings;
  dateFormat: DateFormatPref;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onSelectRecord: (record: SolicitRecord) => void;
  onViewImage: (record: SolicitRecord) => void;
  onRestoreBatch: (ids: string[], openEditIfSingle?: boolean) => Promise<void>;
  onExportRecords: (records: SolicitRecord[], title: string) => void;
  onDeleteFolderPermanent: (ids: string[], folderLabel: string) => Promise<void>;
  onRemoveArchivedImages: (ids: string[]) => Promise<void>;
}

export function ArchiveView({
  records,
  allArchivedRecords,
  groupsById,
  settings,
  dateFormat,
  onUpdateSettings,
  onSelectRecord,
  onViewImage,
  onRestoreBatch,
  onExportRecords,
  onDeleteFolderPermanent,
  onRemoveArchivedImages,
}: ArchiveViewProps) {
  const [subTab, setSubTab] = useState<"history" | "solicits">("history");
  const [viewMode, setViewMode] = useState<"folders" | "flat">("folders");
  const [currentPath, setCurrentPath] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingDeleteFolder, setPendingDeleteFolder] = useState<{
    label: string;
    ids: string[];
    step: 1 | 2;
  } | null>(null);
  const [pastScheduleRestoreIds, setPastScheduleRestoreIds] = useState<string[] | null>(null);
  const [summaryPreview, setSummaryPreview] = useState<{
    url: string;
    blob: Blob;
    yearLabel: string;
  } | null>(null);

  const historyAllCount = useMemo(
    () =>
      allArchivedRecords.filter(
        (r) => r.kind === "schedule" || (r.dualPurpose && Boolean(r.startISO))
      ).length,
    [allArchivedRecords]
  );
  const solicitsAllCount = useMemo(
    () =>
      allArchivedRecords.filter((r) => r.kind === "solicit" || Boolean(r.dualPurpose))
        .length,
    [allArchivedRecords]
  );

  const scopedRecords = useMemo(
    () =>
      records.filter((r) =>
        subTab === "history"
          ? r.kind === "schedule" || (r.dualPurpose && Boolean(r.startISO))
          : r.kind === "solicit" || Boolean(r.dualPurpose)
      ),
    [records, subTab]
  );

  const basis: SolicitFolderBasis =
    subTab === "history" ? "eventDate" : settings.solicitFolderBasis;

  const tree = useMemo(
    () =>
      buildArchiveFolderTree(scopedRecords, {
        basis,
        groupsById,
        timezone: settings.timezone,
      }),
    [scopedRecords, basis, groupsById, settings.timezone]
  );

  const pathSegments = useMemo(
    () => (currentPath ? currentPath.split("/") : []),
    [currentPath]
  );

  // Locate current folder children from tree
  const activeNodes: ArchiveFolderNode[] = (() => {
    if (pathSegments.length === 0) return tree;
    let nodes = tree;
    for (const seg of pathSegments) {
      const found = nodes.find((n) => n.id === seg);
      if (!found) return [];
      nodes = found.children;
    }
    return nodes;
  })();

  const activeFolderRecords = useMemo(() => {
    if (!currentPath) return [];
    return getRecordsInFolder(scopedRecords, currentPath, {
      basis,
      groupsById,
      timezone: settings.timezone,
    });
  }, [scopedRecords, currentPath, basis, groupsById, settings.timezone]);

  const breadcrumbLabels = useMemo(() => {
    const out: Array<{ path: string; label: string }> = [
      { path: "", label: subTab === "history" ? "History" : "Solicits" },
    ];
    let nodes = tree;
    let acc = "";
    for (const seg of pathSegments) {
      acc = acc ? `${acc}/${seg}` : seg;
      const found = nodes.find((n) => n.id === seg);
      out.push({ path: acc, label: found?.label || seg });
      nodes = found?.children ?? [];
    }
    return out;
  }, [pathSegments, subTab, tree]);

  const headerTitleForPath = (path: string) => {
    if (!path) return subTab === "history" ? "History Archive" : "Solicit Archive";
    const labels = path
      .split("/")
      .map((seg, i) => (i === 1 && /^\d{2}$/.test(seg) ? formatMonthLabel(seg) : seg));
    return `${subTab === "history" ? "History" : "Solicits"}: ${labels.join(" / ")}`;
  };

  // Archive stats
  const stats = useMemo(() => {
    const byYear = new Map<string, number>();
    const byGroup = new Map<string, { name: string; count: number; color: string }>();
    for (const r of scopedRecords) {
      const { segments } = deriveArchiveFolder(r, {
        basis: "eventDate",
        groupsById,
        timezone: settings.timezone,
      });
      const yr = segments[0]?.id || "Undated";
      byYear.set(yr, (byYear.get(yr) ?? 0) + 1);

      const grp = r.groupId ? groupsById.get(r.groupId) : null;
      const gKey = grp?.id || r.organizerName || "Ungrouped";
      const gName = grp?.name || r.organizerName || "Ungrouped";
      const gColor = grp?.color || "#2563eb";
      const cur = byGroup.get(gKey) ?? { name: gName, count: 0, color: gColor };
      cur.count += 1;
      byGroup.set(gKey, cur);
    }
    return {
      total: scopedRecords.length,
      byYear: Array.from(byYear.entries()).sort((a, b) => b[0].localeCompare(a[0])),
      byGroup: Array.from(byGroup.values()).sort((a, b) => b.count - a.count),
    };
  }, [scopedRecords, groupsById, settings.timezone]);

  const triggerRestore = async (ids: string[]) => {
    if (ids.length === 0) return;
    if (subTab === "history") {
      const nowMs = Date.now();
      const hasPast = scopedRecords.some((r) => {
        if (!ids.includes(r.id)) return false;
        const ref = r.endISO || r.startISO;
        const dt = ref ? parseLocalDateTime(ref, true) : null;
        return dt ? dt.getTime() < nowMs : false;
      });
      if (hasPast) {
        setPastScheduleRestoreIds(ids);
        return;
      }
    }
    await onRestoreBatch(ids, false);
    setSelectedIds(new Set());
  };

  const handleGenerateYearSummary = async () => {
    const yearLabel =
      pathSegments[0] && /^\d{4}$/.test(pathSegments[0])
        ? pathSegments[0]
        : stats.byYear[0]?.[0] || String(new Date().getFullYear());

    const yearRecords = scopedRecords.filter((r) => {
      const { segments } = deriveArchiveFolder(r, {
        basis: "eventDate",
        groupsById,
        timezone: settings.timezone,
      });
      return yearLabel === "All" || segments[0]?.id === yearLabel;
    });

    const monthCounts = new Map<string, number>();
    const groupCounts = new Map<string, { name: string; count: number; color: string }>();
    for (const r of yearRecords) {
      const { segments } = deriveArchiveFolder(r, {
        basis: "eventDate",
        groupsById,
        timezone: settings.timezone,
      });
      const mLabel = segments[1]?.label || "Undated";
      monthCounts.set(mLabel, (monthCounts.get(mLabel) ?? 0) + 1);

      const grp = r.groupId ? groupsById.get(r.groupId) : null;
      const key = grp?.id || r.organizerName || "Ungrouped";
      const cur = groupCounts.get(key) ?? {
        name: grp?.name || r.organizerName || "Ungrouped",
        count: 0,
        color: grp?.color || "#2563eb",
      };
      cur.count += 1;
      groupCounts.set(key, cur);
    }

    const res = await generateYearSummaryPDF({
      yearLabel: `${subTab === "history" ? "History" : "Solicits"} ${yearLabel}`,
      totalArchived: yearRecords.length,
      byGroup: Array.from(groupCounts.values()).sort((a, b) => b.count - a.count),
      byMonth: Array.from(monthCounts.entries()).map(([month, count]) => ({
        month,
        count,
      })),
      paperSize: settings.exportDefaults.paperSize,
    });

    setSummaryPreview({
      url: res.previewUrl,
      blob: res.pdfBlob,
      yearLabel,
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderRecordRow = (r: SolicitRecord, showFolderPath = false) => {
    const grp = r.groupId ? groupsById.get(r.groupId) : null;
    const accent = grp?.color || "#2563eb";
    const checked = selectedIds.has(r.id);
    const folder = deriveArchiveFolder(r, {
      basis,
      groupsById,
      timezone: settings.timezone,
    });

    return (
      <div
        key={r.id}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col sm:flex-row sm:items-start gap-3"
      >
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <input
            type="checkbox"
            checked={checked}
            onChange={() => toggleSelect(r.id)}
            className="mt-1 w-5 h-5 rounded shrink-0"
            aria-label={`Select ${r.title}`}
          />

          {(r.thumbId || r.imageId) && (
            <ThumbPreview
              imageId={r.thumbId || r.imageId}
              alt={r.title}
              className="w-16 h-16 shrink-0"
              onClick={() => onViewImage(r)}
            />
          )}

          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                  r.lifecycle === "done"
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                }`}
              >
                {r.lifecycle === "done" ? "Done" : "Archived"}
                {r.archivedReason ? ` · ${r.archivedReason}` : ""}
              </span>
              {r.archiveNote && (
                <span className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full">
                  {r.archiveNote}
                </span>
              )}
              {showFolderPath && (
                <span className="text-[10px] text-slate-500 font-mono">
                  📁 {folder.segments.map((s) => s.label).join(" / ")}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => onSelectRecord(r)}
              className="text-left font-bold text-sm text-slate-900 dark:text-white hover:underline block break-words w-full"
            >
              {r.title}
            </button>

            <p className="text-xs font-semibold" style={{ color: accent }}>
              Organized by: {grp?.name || r.organizerName || "Unspecified"}
            </p>

            <div className="text-xs text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
              <span>{r.startISO ? formatDateTimeRange(r, dateFormat) : "Undated"}</span>
              {r.archivedAt && (
                <span>Archived: {formatDateDisplay(r.archivedAt, dateFormat)}</span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void triggerRestore([r.id])}
          className="tap-target self-end sm:self-start shrink-0 inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restore
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Sub-tabs: History (Schedules) vs Solicits */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3">
        <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => {
              setSubTab("history");
              setCurrentPath("");
              setSelectedIds(new Set());
            }}
            className={`tap-target inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-semibold ${
              subTab === "history"
                ? "bg-blue-600 text-white"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            <History className="w-4 h-4" />
            History ({historyAllCount})
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab("solicits");
              setCurrentPath("");
              setSelectedIds(new Set());
            }}
            className={`tap-target inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-semibold ${
              subTab === "solicits"
                ? "bg-blue-600 text-white"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            <Archive className="w-4 h-4" />
            Solicits ({solicitsAllCount})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === "solicits" && (
            <select
              value={settings.solicitFolderBasis}
              onChange={(e) => {
                setCurrentPath("");
                onUpdateSettings({
                  solicitFolderBasis: e.target.value as SolicitFolderBasis,
                });
              }}
              aria-label="Group folders by"
              className="w-full sm:w-auto min-w-0 max-w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-sm bg-white dark:bg-slate-900"
            >
              <option value="archivedAt">Group by: Date Archived</option>
              <option value="eventDate">Group by: Deadline / Event Date</option>
              <option value="group">Group by: Group Name</option>
            </select>
          )}

          <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode("folders")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                viewMode === "folders"
                  ? "bg-white dark:bg-slate-900 shadow-sm"
                  : "text-slate-500"
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
              Folders
            </button>
            <button
              type="button"
              onClick={() => setViewMode("flat")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                viewMode === "flat"
                  ? "bg-white dark:bg-slate-900 shadow-sm"
                  : "text-slate-500"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Flat List
            </button>
          </div>

          <button
            type="button"
            onClick={handleGenerateYearSummary}
            disabled={scopedRecords.length === 0}
            className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
          >
            <FileBarChart className="w-4 h-4 text-blue-600" />
            Export Year Summary
          </button>
        </div>
      </div>

      {/* Archive Stats Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
          <span className="text-[11px] font-semibold text-slate-500 uppercase">
            Total {subTab === "history" ? "History" : "Solicits"}
          </span>
          <p className="text-xl font-extrabold">{stats.total}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
          <span className="text-[11px] font-semibold text-slate-500 uppercase">Years</span>
          <p className="text-xs font-semibold mt-1 truncate">
            {stats.byYear.map(([y, c]) => `${y} (${c})`).join(" · ") || "—"}
          </p>
        </div>
        <div className="col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
          <span className="text-[11px] font-semibold text-slate-500 uppercase">Top Groups</span>
          <p className="text-xs font-semibold mt-1 truncate">
            {stats.byGroup
              .slice(0, 3)
              .map((g) => `${g.name} (${g.count})`)
              .join(" · ") || "—"}
          </p>
        </div>
      </div>

      {/* Multi-selection Action Bar */}
      {selectedIds.size > 0 && (
        <div className="sticky top-2 z-20 rounded-xl bg-blue-600 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
          <span className="text-sm font-bold">{selectedIds.size} selected</span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void triggerRestore(Array.from(selectedIds))}
              className="rounded-lg bg-white text-blue-700 px-3 py-1.5 text-xs font-bold"
            >
              Restore Selected
            </button>
            <button
              type="button"
              onClick={() => {
                const chosen = scopedRecords.filter((r) => selectedIds.has(r.id));
                onExportRecords(chosen, headerTitleForPath(currentPath));
              }}
              className="rounded-lg bg-blue-800 text-white px-3 py-1.5 text-xs font-bold"
            >
              Export Selected
            </button>
            <button
              type="button"
              onClick={() => void onRemoveArchivedImages(Array.from(selectedIds))}
              className="rounded-lg bg-blue-800 text-white px-3 py-1.5 text-xs font-bold"
            >
              Remove Images
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="rounded-lg border border-white/40 px-2.5 py-1.5 text-xs font-semibold"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Folder View */}
      {viewMode === "folders" ? (
        <div className="space-y-3">
          {/* Breadcrumbs */}
          <div className="flex flex-wrap items-center gap-1 text-sm bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
            {breadcrumbLabels.map((b, idx) => (
              <React.Fragment key={b.path}>
                {idx > 0 && <ChevronRight className="w-4 h-4 text-slate-400" />}
                <button
                  type="button"
                  onClick={() => {
                    setCurrentPath(b.path);
                    setSelectedIds(new Set());
                  }}
                  className={`px-2 py-1 rounded-lg font-semibold ${
                    idx === breadcrumbLabels.length - 1
                      ? "bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300"
                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {b.label}
                </button>
              </React.Fragment>
            ))}
          </div>

          {/* Subfolder Grid (Year / Month / Day) */}
          {activeNodes.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {activeNodes.map((node) => (
                <div
                  key={node.path}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-col justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentPath(node.path);
                      setSelectedIds(new Set());
                    }}
                    className="text-left space-y-2 group"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <FolderOpen className="w-5 h-5 text-amber-500 shrink-0" />
                        <span className="font-extrabold text-base group-hover:text-blue-600">
                          {node.label}
                        </span>
                      </div>
                      <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-bold">
                        {node.count}
                      </span>
                    </div>
                    <ul className="text-xs text-slate-500 space-y-0.5">
                      {node.previewTitles.map((title, i) => (
                        <li key={i} className="truncate">
                          • {title}
                        </li>
                      ))}
                    </ul>
                  </button>

                  {/* Folder-level Actions */}
                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => void triggerRestore(node.recordIds)}
                      className="rounded-lg bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 px-2 py-1 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restore all
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const folderRecs = scopedRecords.filter((r) =>
                          node.recordIds.includes(r.id)
                        );
                        onExportRecords(folderRecs, headerTitleForPath(node.path));
                      }}
                      className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" />
                      Export
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set(node.recordIds))}
                      className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <CheckSquare className="w-3 h-3" />
                      Select
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingDeleteFolder({
                          label: node.label,
                          ids: node.recordIds,
                          step: 1,
                        })
                      }
                      className="rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-2 py-1 text-[11px] font-semibold inline-flex items-center gap-1 ml-auto"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Leaf Folder Records */}
          {currentPath && activeFolderRecords.length > 0 && activeNodes.length === 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <span className="text-xs font-bold uppercase text-slate-500">
                  {activeFolderRecords.length} record(s) in this folder
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(new Set(activeFolderRecords.map((r) => r.id)))
                    }
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onExportRecords(activeFolderRecords, headerTitleForPath(currentPath))
                    }
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold"
                  >
                    Export Folder
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onRemoveArchivedImages(activeFolderRecords.map((r) => r.id))
                    }
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <ImageOff className="w-3.5 h-3.5" />
                    Remove Folder Images
                  </button>
                </div>
              </div>
              {activeFolderRecords.map((r) => renderRecordRow(r, false))}
            </div>
          )}

          {scopedRecords.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              No archived {subTab === "history" ? "schedules" : "solicits"} yet.
            </div>
          )}
        </div>
      ) : (
        /* Flat List View */
        <div className="space-y-2">
          {scopedRecords.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              No archived {subTab === "history" ? "schedules" : "solicits"} yet.
            </div>
          ) : (
            scopedRecords.map((r) => renderRecordRow(r, true))
          )}
        </div>
      )}

      {/* Past Schedule Restore Confirmation Modal */}
      {pastScheduleRestoreIds && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 space-y-3 border border-slate-200 dark:border-slate-800 shadow-xl">
            <h3 className="text-base font-bold">Schedule Date is in the Past</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {pastScheduleRestoreIds.length === 1
                ? "This schedule's date has already passed. Restore as active, or keep it in History?"
                : `${pastScheduleRestoreIds.length} selected schedules have dates in the past. Restore them as active?`}
            </p>
            <div className="flex flex-wrap gap-2 justify-end pt-2">
              <button
                type="button"
                onClick={() => setPastScheduleRestoreIds(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
              >
                Keep in History
              </button>
              {pastScheduleRestoreIds.length === 1 && (
                <button
                  type="button"
                  onClick={async () => {
                    const ids = pastScheduleRestoreIds;
                    setPastScheduleRestoreIds(null);
                    await onRestoreBatch(ids, true);
                    setSelectedIds(new Set());
                  }}
                  className="rounded-xl bg-slate-800 text-white px-3 py-2 text-xs font-semibold"
                >
                  Restore & set a new date
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const ids = pastScheduleRestoreIds;
                  setPastScheduleRestoreIds(null);
                  await onRestoreBatch(ids, false);
                  setSelectedIds(new Set());
                }}
                className="rounded-xl bg-blue-600 text-white px-3 py-2 text-xs font-semibold"
              >
                Restore as active
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Double-Confirm Permanent Folder Delete Modal */}
      {pendingDeleteFolder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 space-y-3 border border-red-300 dark:border-red-900 shadow-xl">
            <h3 className="text-base font-bold text-red-700 dark:text-red-400">
              {pendingDeleteFolder.step === 1
                ? `Delete folder "${pendingDeleteFolder.label}" permanently?`
                : `Final Confirmation: Permanently erase ${pendingDeleteFolder.ids.length} record(s)?`}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {pendingDeleteFolder.step === 1
                ? `This will permanently delete ${pendingDeleteFolder.ids.length} record(s) and their stored images, bypassing Trash.`
                : "This action cannot be undone."}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteFolder(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              {pendingDeleteFolder.step === 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setPendingDeleteFolder({ ...pendingDeleteFolder, step: 2 })
                  }
                  className="rounded-xl bg-red-600 text-white px-3 py-2 text-xs font-semibold"
                >
                  Continue
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    const { ids, label } = pendingDeleteFolder;
                    setPendingDeleteFolder(null);
                    await onDeleteFolderPermanent(ids, label);
                    setCurrentPath("");
                  }}
                  className="rounded-xl bg-red-700 text-white px-3 py-2 text-xs font-semibold"
                >
                  Yes, Delete Permanently
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Year Summary One-Page Preview */}
      {summaryPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-800 shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-bold text-sm">
                Archive Year Summary Preview ({summaryPreview.yearLabel})
              </h3>
              <button
                type="button"
                onClick={() => setSummaryPreview(null)}
                className="text-sm font-semibold px-2 py-1"
              >
                Close
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1 bg-slate-100 dark:bg-slate-950">
              <img
                src={summaryPreview.url}
                alt="Year summary preview"
                className="w-full rounded-lg shadow border border-slate-200"
              />
            </div>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  void shareOrDownloadBlob(
                    summaryPreview.blob,
                    `solicitsched-summary-${summaryPreview.yearLabel}.pdf`,
                    true
                  )
                }
                className="tap-target rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-semibold"
              >
                Save / Share PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
