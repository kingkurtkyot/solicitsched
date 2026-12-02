"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  AlertTriangle,
  Bell,
  Bookmark,
  Brain,
  Calendar as CalendarIcon,
  Camera,
  CheckCircle,
  Download,
  FolderKanban,
  Home,
  Plus,
  Search,
  Settings as SettingsIcon,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { ArchiveView } from "@/components/ArchiveView";
import { CalendarView } from "@/components/CalendarView";
import { ExportModal } from "@/components/ExportModal";
import { GroupsView } from "@/components/GroupsView";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { LearningView } from "@/components/LearningView";
import { NotificationsModal } from "@/components/NotificationsModal";
import { RecordDetailModal } from "@/components/RecordDetailModal";
import { RecordForm } from "@/components/RecordForm";
import { RescanDiffModal } from "@/components/RescanDiffModal";
import { ScanQueueModal } from "@/components/ScanQueueModal";
import { SettingsView } from "@/components/SettingsView";
import { ThumbPreview } from "@/components/ThumbPreview";
import { CURATED_FALLBACK_MODELS } from "@/config/gemini";
import {
  applyAutoArchive,
  deriveArchiveFolder,
  isSolicitOverdue,
  restoreRecordsToActive,
} from "@/lib/archive";
import { formatDateTimeRange } from "@/lib/dates";
import {
  checkIndexedDBHealth,
  clearAllAppData,
  clearAllCorrections,
  deleteCorrection,
  deleteGroup,
  deletePreset,
  deleteRecordPermanently,
  deleteRecordsPermanentlyBatch,
  getAllCorrections,
  getAllGroups,
  getAllPresets,
  getAllRecords,
  loadApiKey,
  loadSettings,
  mergeGroups,
  putCorrection,
  putGroup,
  putPreset,
  putRecord,
  putRecordsBatch,
  recordCorrections,
  removeImagesForRecords,
  saveSettings,
} from "@/lib/db";
import { recordNeedsReview } from "@/lib/extraction";
import {
  computeQuickStats,
  DEFAULT_FILTER_STATE,
  filterAndSortRecords,
} from "@/lib/filters";
import { pickGroupColor } from "@/lib/fuzzy";
import {
  fetchRootLearning,
  getAccessAuthHeaders,
  loadStoredAdminKey,
  pushCorrectionsToRoot,
} from "@/lib/accessClient";
import { collectCorrectionsFromDiff, mergeCorrections } from "@/lib/learning";
import {
  dismissAlertKey,
  evaluateDueAlerts,
  loadDismissedAlertKeys,
  loadFiredAlertKeys,
  loadSnoozedAlerts,
  markAlertsFired,
  playAlertChime,
  registerNotificationWorker,
  sendBrowserNotification,
  snoozeAlertKey,
  type ReminderAlert,
} from "@/lib/notifications";
import type { AccessVerifyResponse } from "@/types/access";
import type {
  Correction,
  FilterPreset,
  Group,
  RecordFilterState,
  Settings,
  SolicitRecord,
} from "@/types/models";

type ActiveTab =
  | "home"
  | "calendar"
  | "archive"
  | "groups"
  | "learning"
  | "trash"
  | "settings";

interface UndoToastState {
  message: string;
  onUndo: () => Promise<void>;
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return <>{text}</>;
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + q.length);
  const after = text.slice(idx + q.length);
  return (
    <>
      {before}
      <mark className="bg-amber-200 dark:bg-amber-700/60 text-inherit rounded px-0.5">
        {match}
      </mark>
      {after}
    </>
  );
}

interface AppShellProps {
  access?: AccessVerifyResponse;
  onOpenAdmin?: () => void;
  onSignOutAccess?: () => void;
}

export function AppShell({ access, onOpenAdmin, onSignOutAccess }: AppShellProps) {
  const [tab, setTab] = useState<ActiveTab>("home");
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);

  const [records, setRecords] = useState<SolicitRecord[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [rootCorrections, setRootCorrections] = useState<Correction[]>([]);
  const [rootLearningEnabled, setRootLearningEnabled] = useState(true);
  const [rootTotalContributions, setRootTotalContributions] = useState(0);
  const [presets, setPresets] = useState<FilterPreset[]>([]);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [availableModels, setAvailableModels] = useState(CURATED_FALLBACK_MODELS);

  // Search & Filter state
  const [searchInput, setSearchInput] = useState("");
  const [searchScope, setSearchScope] = useState<"active" | "archive" | "all">("active");
  const [filters, setFilters] = useState<RecordFilterState>(DEFAULT_FILTER_STATE);
  const [showFilters, setShowFilters] = useState(false);
  const [presetName, setPresetName] = useState("");

  // Selection mode
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectByGroupId, setSelectByGroupId] = useState("");

  // Modals
  const [showScanModal, setShowScanModal] = useState(false);
  const [detailRecord, setDetailRecord] = useState<SolicitRecord | null>(null);
  const [editingRecord, setEditingRecord] = useState<SolicitRecord | null>(null);
  const [creatingBlank, setCreatingBlank] = useState(false);
  const [rescanRecord, setRescanRecord] = useState<SolicitRecord | null>(null);
  const [viewerImageTarget, setViewerImageTarget] = useState<SolicitRecord | null>(null);
  const [showNotificationsModal, setShowNotificationsModal] = useState(false);
  const [alerts, setAlerts] = useState<ReminderAlert[]>([]);
  const [exportTarget, setExportTarget] = useState<{
    records: SolicitRecord[];
    title?: string;
    initialMode?: "mobile" | "document";
  } | null>(null);

  // Confirmations & Undo Toast
  const [confirmBulkTrash, setConfirmBulkTrash] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showUndo = useCallback((message: string, onUndo: () => Promise<void>) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast({ message, onUndo });
    undoTimerRef.current = setTimeout(() => {
      setUndoToast(null);
    }, 10000);
  }, []);

  const openScanModal = () => {
    if (access && !access.permissions.allowAI) {
      showUndo("AI scanning is restricted on your current plan.", async () => {});
      return;
    }
    setShowScanModal(true);
  };

  const openExportModal = (target: {
    records: SolicitRecord[];
    title?: string;
    initialMode?: "mobile" | "document";
  }) => {
    if (access && !access.permissions.allowExport) {
      showUndo("Exporting and sharing are restricted on your current plan.", async () => {});
      return;
    }
    setExportTarget(target);
  };

  const reloadAllData = useCallback(async () => {
    const health = await checkIndexedDBHealth();
    if (!health.ok) {
      setStorageError(health.error || "Storage unavailable.");
      setLoading(false);
      return;
    }

    const [recs, grps, cors, prsts, rootSnap] = await Promise.all([
      getAllRecords(),
      getAllGroups(),
      getAllCorrections(),
      getAllPresets(),
      fetchRootLearning(),
    ]);

    const currentSettings = loadSettings();
    const { updatedRecords, archivedIds } = applyAutoArchive(recs, currentSettings);
    if (archivedIds.length > 0) {
      const changed = updatedRecords.filter((r) => archivedIds.includes(r.id));
      await putRecordsBatch(changed);
    }

    setRecords(updatedRecords);
    setGroups(grps);
    setCorrections(cors);
    if (rootSnap) {
      setRootCorrections(rootSnap.corrections);
      setRootLearningEnabled(rootSnap.enabled);
      setRootTotalContributions(rootSnap.totalContributions);
    }
    setPresets(prsts);
    setSettings(currentSettings);
    setLoading(false);
  }, []);

  const refreshModels = useCallback(async (apiKeyOverride?: string) => {
    const key = apiKeyOverride !== undefined ? apiKeyOverride : loadApiKey();
    try {
      const res = await fetch("/api/models", {
        headers: {
          ...getAccessAuthHeaders(),
          ...(key ? { "x-gemini-api-key": key } : {}),
        },
      });
      const json = (await res.json()) as {
        models?: Array<{ id: string; displayName: string }>;
        error?: string;
        keyConfigured?: boolean;
        fallbackBlocked?: boolean;
      };
      if (json.models && json.models.length > 0) {
        setAvailableModels(json.models);
      }
      if (!res.ok) {
        return { ok: false, message: json.error || `API error (${res.status})` };
      }
      if (!json.keyConfigured) {
        return {
          ok: false,
          message: json.fallbackBlocked
            ? "Your plan requires your own free Google Gemini API key. Follow the 4-step guide below to create and paste it."
            : "No API key set yet. Enter your Gemini API key above or configure GEMINI_API_KEY.",
        };
      }
      return {
        ok: true,
        message: `Connected! Loaded ${json.models?.length ?? 0} Gemini models.`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Network error reaching /api/models.",
      };
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void reloadAllData();
      void refreshModels();
    }, 0);
    return () => clearTimeout(timer);
  }, [reloadAllData, refreshModels]);

  // Register PWA notification worker & evaluate reminders on load / focus / 30s interval
  const evaluateAndDispatchAlerts = useCallback(
    async (dispatchOSAlerts: boolean) => {
      const { alerts: activeAlerts, newlyTriggered } = evaluateDueAlerts({
        records,
        settings,
        firedKeys: loadFiredAlertKeys(),
        dismissedKeys: loadDismissedAlertKeys(),
        snoozedUntil: loadSnoozedAlerts(),
      });
      setAlerts(activeAlerts);

      if (
        dispatchOSAlerts &&
        settings.notificationsEnabled &&
        newlyTriggered.length > 0
      ) {
        markAlertsFired(newlyTriggered.map((a) => a.alertKey));
        if (settings.notificationSound) {
          playAlertChime();
        }
        const first = newlyTriggered[0];
        showUndo(
          newlyTriggered.length === 1
            ? `Reminder: ${first.title} (${first.subtitle})`
            : `${newlyTriggered.length} reminders need your attention`,
          async () => {
            setShowNotificationsModal(true);
          }
        );
        for (const item of newlyTriggered.slice(0, 3)) {
          await sendBrowserNotification({
            title: item.title,
            body: item.subtitle,
            tag: item.alertKey,
          });
        }
      }
    },
    [records, settings, showUndo]
  );

  useEffect(() => {
    void registerNotificationWorker();
    const initialTimer = setTimeout(() => {
      void evaluateAndDispatchAlerts(true);
    }, 800);
    const interval = setInterval(() => {
      void evaluateAndDispatchAlerts(true);
    }, 30000);
    const onFocus = () => void evaluateAndDispatchAlerts(true);
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [evaluateAndDispatchAlerts]);

  // Evaluate auto-archive periodically (every 60s, no server cron)
  useEffect(() => {
    const interval = setInterval(async () => {
      const { updatedRecords, archivedIds } = applyAutoArchive(records, settings);
      if (archivedIds.length > 0) {
        const changed = updatedRecords.filter((r) => archivedIds.includes(r.id));
        await putRecordsBatch(changed);
        setRecords(updatedRecords);
      }
    }, 60000);
    return () => clearInterval(interval);
  }, [records, settings]);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((prev) => ({ ...prev, search: searchInput }));
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  const groupsById = useMemo(
    () => new Map(groups.map((g) => [g.id, g])),
    [groups]
  );

  const mergedCorrections = useMemo(
    () => mergeCorrections(corrections, rootCorrections),
    [corrections, rootCorrections]
  );

  const syncNewCorrectionsToRoot = useCallback(
    async (
      entries: Array<Omit<Correction, "id" | "createdAt" | "updatedAt" | "count">>
    ) => {
      if (entries.length === 0) return;
      const snap = await pushCorrectionsToRoot(entries);
      if (snap) {
        setRootCorrections(snap.corrections);
        setRootLearningEnabled(snap.enabled);
        setRootTotalContributions(snap.totalContributions);
      }
    },
    []
  );

  const handleUpdateSettings = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
  };

  const handleCreateGroup = async (name: string): Promise<Group> => {
    const existing = groups.find(
      (g) => g.name.toLowerCase() === name.trim().toLowerCase()
    );
    if (existing) return existing;
    const now = new Date().toISOString();
    const created: Group = {
      id: crypto.randomUUID(),
      name: name.trim(),
      aliases: [],
      color: pickGroupColor(name),
      usualVenue: null,
      typicalContact: null,
      dateFormatPref: "auto",
      createdAt: now,
      updatedAt: now,
    };
    await putGroup(created);
    setGroups((prev) => [...prev, created]);
    return created;
  };

  const ensureGroupFromRecord = async (rec: SolicitRecord): Promise<SolicitRecord> => {
    if (rec.groupId || !rec.organizerName?.trim()) return rec;
    const grp = await handleCreateGroup(rec.organizerName);
    return { ...rec, groupId: grp.id };
  };

  const handleSaveReviewedRecord = async (
    edited: SolicitRecord,
    originalAiSnapshot: SolicitRecord
  ) => {
    const finalRec = await ensureGroupFromRecord(edited);
    await putRecord(finalRec);
    setRecords((prev) => [finalRec, ...prev.filter((r) => r.id !== finalRec.id)]);

    const groupName = finalRec.groupId ? groupsById.get(finalRec.groupId)?.name : null;
    const newCorrections = collectCorrectionsFromDiff(
      originalAiSnapshot as unknown as Record<string, unknown>,
      finalRec,
      groupName
    );
    if (newCorrections.length > 0) {
      await recordCorrections(newCorrections);
      setCorrections(await getAllCorrections());
      void syncNewCorrectionsToRoot(newCorrections);
    }
  };

  const handleSaveEditedRecord = async (updated: SolicitRecord) => {
    const previous = records.find((r) => r.id === updated.id);
    const finalRec = await ensureGroupFromRecord(updated);
    await putRecord(finalRec);
    setRecords((prev) => {
      const exists = prev.some((r) => r.id === finalRec.id);
      return exists
        ? prev.map((r) => (r.id === finalRec.id ? finalRec : r))
        : [finalRec, ...prev];
    });
    if (detailRecord?.id === finalRec.id) {
      setDetailRecord(finalRec);
    }

    if (previous) {
      const groupName = finalRec.groupId ? groupsById.get(finalRec.groupId)?.name : null;
      const newCorrections = collectCorrectionsFromDiff(
        previous as unknown as Record<string, unknown>,
        finalRec,
        groupName
      );
      if (newCorrections.length > 0) {
        await recordCorrections(newCorrections);
        setCorrections(await getAllCorrections());
        void syncNewCorrectionsToRoot(newCorrections);
      }
    }
    setEditingRecord(null);
    setCreatingBlank(false);
  };

  const handleDuplicate = async (source: SolicitRecord) => {
    const now = new Date().toISOString();
    const copy: SolicitRecord = {
      ...source,
      id: crypto.randomUUID(),
      title: `${source.title} (Copy)`,
      lifecycle: "active",
      status: "pending",
      doneAt: null,
      archivedAt: null,
      archivedReason: null,
      archiveNote: null,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await putRecord(copy);
    setRecords((prev) => [copy, ...prev]);
    setDetailRecord(copy);
    setEditingRecord(copy);
  };

  const handleMarkDone = async (rec: SolicitRecord, note?: string) => {
    const prevSnapshot = { ...rec };
    const now = new Date().toISOString();
    const updated: SolicitRecord = {
      ...rec,
      lifecycle: "done",
      status: "done",
      doneAt: now,
      archivedAt: now,
      archivedReason: "done",
      archiveNote: note ?? rec.archiveNote ?? null,
      updatedAt: now,
    };
    await putRecord(updated);
    setRecords((prev) => prev.map((r) => (r.id === rec.id ? updated : r)));
    setDetailRecord(null);
    showUndo(`Marked "${rec.title}" as done`, async () => {
      await putRecord(prevSnapshot);
      setRecords((prev) => prev.map((r) => (r.id === rec.id ? prevSnapshot : r)));
    });
  };

  const handleArchive = async (rec: SolicitRecord, note?: string) => {
    const prevSnapshot = { ...rec };
    const now = new Date().toISOString();
    const updated: SolicitRecord = {
      ...rec,
      lifecycle: "archived",
      archivedAt: now,
      archivedReason: "manual",
      archiveNote: note ?? rec.archiveNote ?? null,
      updatedAt: now,
    };
    await putRecord(updated);
    setRecords((prev) => prev.map((r) => (r.id === rec.id ? updated : r)));
    setDetailRecord(null);
    showUndo(
      `Moved "${rec.title}" to ${rec.kind === "schedule" ? "History" : "Archive"}`,
      async () => {
        await putRecord(prevSnapshot);
        setRecords((prev) => prev.map((r) => (r.id === rec.id ? prevSnapshot : r)));
      }
    );
  };

  const handleRestoreBatch = async (ids: string[], openEditIfSingle = false) => {
    const { updatedRecords, restoredCount, previousSnapshots } =
      restoreRecordsToActive(records, ids);
    if (restoredCount === 0) return;

    const changed = updatedRecords.filter((r) => ids.includes(r.id));
    await putRecordsBatch(changed);
    setRecords(updatedRecords);
    setDetailRecord(null);

    if (openEditIfSingle && changed.length === 1) {
      setEditingRecord(changed[0]);
    }

    showUndo(`Restored ${restoredCount} record(s) to Active`, async () => {
      await putRecordsBatch(previousSnapshots);
      const snapMap = new Map(previousSnapshots.map((s) => [s.id, s]));
      setRecords((prev) => prev.map((r) => snapMap.get(r.id) ?? r));
    });
  };

  const handleTrashBatch = async (ids: string[]) => {
    if (ids.length === 0) return;
    const now = new Date().toISOString();
    const prevSnapshots = records.filter((r) => ids.includes(r.id));
    const updated = prevSnapshots.map((r) => ({
      ...r,
      deletedAt: now,
      updatedAt: now,
    }));
    await putRecordsBatch(updated);
    const idSet = new Set(ids);
    setRecords((prev) =>
      prev.map((r) => (idSet.has(r.id) ? { ...r, deletedAt: now, updatedAt: now } : r))
    );
    setSelectedIds(new Set());
    setDetailRecord(null);

    showUndo(`Moved ${ids.length} record(s) to Trash`, async () => {
      await putRecordsBatch(prevSnapshots);
      const snapMap = new Map(prevSnapshots.map((s) => [s.id, s]));
      setRecords((prev) => prev.map((r) => snapMap.get(r.id) ?? r));
    });
  };

  const handleRestoreFromTrash = async (rec: SolicitRecord) => {
    const updated = { ...rec, deletedAt: null, updatedAt: new Date().toISOString() };
    await putRecord(updated);
    setRecords((prev) => prev.map((r) => (r.id === rec.id ? updated : r)));
    setDetailRecord(null);
  };

  const handleDeletePermanent = async (rec: SolicitRecord) => {
    await deleteRecordPermanently(rec.id);
    setRecords((prev) => prev.filter((r) => r.id !== rec.id));
    setDetailRecord(null);
  };

  const handleDeleteFolderPermanent = async (ids: string[], folderLabel: string) => {
    await deleteRecordsPermanentlyBatch(ids);
    const idSet = new Set(ids);
    setRecords((prev) => prev.filter((r) => !idSet.has(r.id)));
    showUndo(`Permanently deleted "${folderLabel}" (${ids.length} records)`, async () => {
      // Permanent delete cannot be undone; toast serves as confirmation notice
    });
  };

  // Derived lists
  const activeRecords = useMemo(
    () => records.filter((r) => !r.deletedAt && r.lifecycle === "active"),
    [records]
  );

  const archivedRecords = useMemo(
    () => records.filter((r) => !r.deletedAt && r.lifecycle !== "active"),
    [records]
  );

  const trashedRecords = useMemo(
    () => records.filter((r) => Boolean(r.deletedAt)),
    [records]
  );

  const overdueSolicits = useMemo(
    () => activeRecords.filter((r) => isSolicitOverdue(r)),
    [activeRecords]
  );

  const quickStats = useMemo(() => computeQuickStats(records), [records]);

  const homeBaseRecords = useMemo(() => {
    if (searchScope === "archive") return archivedRecords;
    if (searchScope === "all") return records.filter((r) => !r.deletedAt);
    return activeRecords;
  }, [activeRecords, archivedRecords, records, searchScope]);

  const filteredHomeRecords = useMemo(
    () => filterAndSortRecords(homeBaseRecords, filters, groupsById),
    [homeBaseRecords, filters, groupsById]
  );

  const filteredArchiveRecords = useMemo(
    () => filterAndSortRecords(archivedRecords, filters, groupsById),
    [archivedRecords, filters, groupsById]
  );

  const allCategories = useMemo(
    () =>
      Array.from(
        new Set(records.map((r) => r.category).filter((c): c is string => Boolean(c)))
      ).sort(),
    [records]
  );

  const allTopics = useMemo(
    () =>
      Array.from(new Set(records.flatMap((r) => r.topics).filter(Boolean))).sort(),
    [records]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const makeBlankRecord = (): SolicitRecord => {
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      kind: "schedule",
      title: "",
      summary: null,
      category: null,
      topics: [],
      groupId: null,
      organizerName: null,
      startISO: null,
      endISO: null,
      allDay: true,
      timezone: settings.timezone,
      recurrence: null,
      rsvpDeadlineISO: null,
      venue: null,
      address: null,
      city: null,
      mapLink: null,
      contacts: [],
      socialLinks: [],
      website: null,
      fees: null,
      paymentInfo: null,
      dressCode: null,
      requirements: null,
      agenda: null,
      sponsors: [],
      notes: null,
      rawText: null,
      confidence: {},
      ambiguities: [],
      imageId: null,
      thumbId: null,
      status: "pending",
      lifecycle: "active",
      doneAt: null,
      archivedAt: null,
      archivedReason: null,
      archiveNote: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
  };

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "home", label: "Home", icon: Home, badge: activeRecords.length },
    { id: "calendar", label: "Calendar", icon: CalendarIcon },
    { id: "archive", label: "Archive", icon: Archive, badge: archivedRecords.length },
    { id: "groups", label: "Groups", icon: FolderKanban, badge: groups.length },
    { id: "learning", label: "Learning", icon: Brain, badge: corrections.length },
    { id: "trash", label: "Trash", icon: Trash2, badge: trashedRecords.length },
    { id: "settings", label: "Settings", icon: SettingsIcon },
  ];

  return (
    <div className="min-h-dvh-safe flex flex-col lg:flex-row bg-slate-50 dark:bg-slate-950">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 justify-between">
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-2">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-lg">
              S
            </div>
            <div>
              <h1 className="font-extrabold text-base leading-tight">SolicitSched</h1>
              <p className="text-[11px] text-slate-500">AI Flyer &amp; Event Organizer</p>
            </div>
          </div>

          <button
            type="button"
            onClick={openScanModal}
            className="tap-target w-full flex items-center justify-center gap-2 rounded-2xl bg-blue-600 text-white py-3 px-4 font-bold text-sm shadow-sm hover:bg-blue-700"
          >
            <Camera className="w-4 h-4" />
            Scan Flyer / Letter
          </button>

          <nav className="space-y-1" aria-label="Main navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`tap-target w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition ${
                    active
                      ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {typeof item.badge === "number" && item.badge > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2">
          {onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="tap-target w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white py-2.5 text-xs font-bold hover:bg-slate-800"
            >
              <ShieldCheck className="w-4 h-4 text-blue-400" />
              Owner Admin &amp; Stats
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreatingBlank(true)}
            className="tap-target w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Plus className="w-4 h-4" />
            New Blank Record
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pb-[calc(8.25rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
        {/* Mobile Top Header */}
        <header className="sticky top-0 z-20 safe-top bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 lg:hidden min-w-0">
            <div className="w-8 h-8 shrink-0 rounded-lg bg-blue-600 text-white flex items-center justify-center font-black">
              S
            </div>
            <span className="font-extrabold text-sm sm:text-base truncate">SolicitSched</span>
          </div>

          <div className="hidden lg:block min-w-0">
            <h2 className="text-lg font-extrabold capitalize truncate">
              {tab === "home" ? "Records & Notices" : tab}
            </h2>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowNotificationsModal(true)}
              className="tap-target relative inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 px-2 sm:px-2.5 text-xs font-semibold"
              aria-label="Notifications and reminders"
            >
              <Bell className="w-4 h-4 text-slate-700 dark:text-slate-200" />
              {alerts.length > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center">
                  {alerts.length}
                </span>
              )}
            </button>
            {onOpenAdmin && access?.role === "admin" && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="lg:hidden tap-target inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 dark:bg-slate-800 text-white px-2 sm:px-2.5 text-xs font-semibold"
                aria-label="Owner Admin Dashboard"
              >
                <ShieldCheck className="w-4 h-4 text-blue-400" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab("learning")}
              className="lg:hidden tap-target inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-2 sm:px-2.5 text-xs font-semibold"
              aria-label="Learning rules"
            >
              <Brain className="w-4 h-4 text-blue-600" />
            </button>
            <button
              type="button"
              onClick={() => setTab("trash")}
              className="lg:hidden tap-target inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-2 sm:px-2.5 text-xs font-semibold"
              aria-label="Trash"
            >
              <Trash2 className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              {trashedRecords.length > 0 && <span>{trashedRecords.length}</span>}
            </button>
            <button
              type="button"
              onClick={() => setCreatingBlank(true)}
              className="tap-target inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 sm:px-3 py-1.5 text-xs font-semibold"
              aria-label="Add blank record manually"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Manual Add</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-5 space-y-4 max-w-6xl w-full mx-auto min-w-0">
          {storageError && (
            <div className="rounded-2xl border border-red-300 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Browser Storage Warning</p>
                <p>{storageError}</p>
              </div>
            </div>
          )}

          {/* Global Search Bar on Home and Archive */}
          {(tab === "home" || tab === "archive") && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 space-y-3">
              <div className="flex flex-wrap gap-2 items-center">
                <div className="relative w-full sm:w-auto flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search title, group, venue, contacts, topics, OCR text..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-950"
                  />
                </div>

                {tab === "home" && (
                  <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
                    {(["active", "archive", "all"] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => setSearchScope(sc)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                          searchScope === sc
                            ? "bg-blue-600 text-white"
                            : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {sc}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowFilters((s) => !s)}
                  className={`tap-target inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                    showFilters
                      ? "bg-blue-50 border-blue-400 text-blue-700 dark:bg-blue-950 dark:text-blue-200"
                      : "border-slate-300 dark:border-slate-700"
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  Filters &amp; Sort
                </button>
              </div>

              {showFilters && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-xs">
                    <select
                      value={filters.kind}
                      onChange={(e) =>
                        setFilters((p) => ({
                          ...p,
                          kind: e.target.value as RecordFilterState["kind"],
                        }))
                      }
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-2 bg-white dark:bg-slate-950"
                    >
                      <option value="all">All Types</option>
                      <option value="schedule">Schedule</option>
                      <option value="solicit">Solicit</option>
                      <option value="both">Both (Event + Solicit)</option>
                    </select>

                    <select
                      value={filters.groupId}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, groupId: e.target.value }))
                      }
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-2 bg-white dark:bg-slate-950"
                    >
                      <option value="all">All Groups</option>
                      <option value="none">Unassigned</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={filters.category}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, category: e.target.value }))
                      }
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-2 bg-white dark:bg-slate-950"
                    >
                      <option value="all">All Categories</option>
                      {allCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>

                    <select
                      value={filters.topic}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, topic: e.target.value }))
                      }
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-2 bg-white dark:bg-slate-950"
                    >
                      <option value="all">All Topics</option>
                      {allTopics.map((t) => (
                        <option key={t} value={t}>
                          #{t}
                        </option>
                      ))}
                    </select>

                    <select
                      value={filters.timeBucket}
                      onChange={(e) =>
                        setFilters((p) => ({
                          ...p,
                          timeBucket: e.target.value as RecordFilterState["timeBucket"],
                        }))
                      }
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-2 bg-white dark:bg-slate-950"
                    >
                      <option value="all">Any Date</option>
                      <option value="upcoming">Upcoming</option>
                      <option value="past">Past</option>
                      <option value="unscheduled">Unscheduled</option>
                    </select>

                    <select
                      value={filters.status}
                      onChange={(e) =>
                        setFilters((p) => ({
                          ...p,
                          status: e.target.value as RecordFilterState["status"],
                        }))
                      }
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-2 bg-white dark:bg-slate-950"
                    >
                      <option value="all">All Statuses</option>
                      <option value="pending">Pending</option>
                      <option value="done">Done</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="date"
                      value={filters.dateFrom}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, dateFrom: e.target.value }))
                      }
                      aria-label="Date from"
                      className="flex-1 min-w-[130px] rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 bg-white dark:bg-slate-950"
                    />
                    <span className="text-slate-400">to</span>
                    <input
                      type="date"
                      value={filters.dateTo}
                      onChange={(e) =>
                        setFilters((p) => ({ ...p, dateTo: e.target.value }))
                      }
                      aria-label="Date to"
                      className="flex-1 min-w-[130px] rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 bg-white dark:bg-slate-950"
                    />

                    <select
                      value={filters.hasImage}
                      onChange={(e) =>
                        setFilters((p) => ({
                          ...p,
                          hasImage: e.target.value as RecordFilterState["hasImage"],
                        }))
                      }
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 bg-white dark:bg-slate-950"
                    >
                      <option value="all">Image: Any</option>
                      <option value="yes">Has Image</option>
                      <option value="no">No Image</option>
                    </select>

                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={filters.needsReview}
                        onChange={(e) =>
                          setFilters((p) => ({ ...p, needsReview: e.target.checked }))
                        }
                      />
                      Needs Review
                    </label>

                    <select
                      value={`${filters.sortBy}:${filters.sortDir}`}
                      onChange={(e) => {
                        const [sortBy, sortDir] = e.target.value.split(":") as [
                          RecordFilterState["sortBy"],
                          RecordFilterState["sortDir"],
                        ];
                        setFilters((p) => ({ ...p, sortBy, sortDir }));
                      }}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 bg-white dark:bg-slate-950"
                    >
                      <option value="date:asc">Sort: Date (Earliest)</option>
                      <option value="date:desc">Sort: Date (Latest)</option>
                      <option value="recent:desc">Sort: Recently Added</option>
                      <option value="title:asc">Sort: Title (A–Z)</option>
                      <option value="group:asc">Sort: Group (A–Z)</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        setFilters(DEFAULT_FILTER_STATE);
                        setSearchInput("");
                      }}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold"
                    >
                      Reset Filters
                    </button>
                  </div>

                  {/* Saved Filter Presets */}
                  <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                    <Bookmark className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      placeholder="Save current filter as preset..."
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      disabled={!presetName.trim()}
                      onClick={async () => {
                        const preset: FilterPreset = {
                          id: crypto.randomUUID(),
                          name: presetName.trim(),
                          filters,
                          createdAt: new Date().toISOString(),
                        };
                        await putPreset(preset);
                        setPresets((p) => [...p, preset]);
                        setPresetName("");
                      }}
                      className="rounded-xl bg-slate-800 dark:bg-slate-700 text-white px-2.5 py-1 font-semibold disabled:opacity-40"
                    >
                      Save Preset
                    </button>
                    {presets.map((p) => (
                      <span
                        key={p.id}
                        className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 px-2.5 py-1 font-semibold"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setFilters(p.filters);
                            setSearchInput(p.filters.search);
                          }}
                        >
                          {p.name}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deletePreset(p.id);
                            setPresets((prev) => prev.filter((x) => x.id !== p.id));
                          }}
                          aria-label={`Delete preset ${p.name}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Skeleton Loader */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-32 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {/* HOME TAB */}
              {tab === "home" && (
                <div className="space-y-4">
                  {/* Quick Stats Bar */}
                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    <div className="min-w-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 sm:p-3">
                      <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase block truncate">
                        This Week
                      </span>
                      <p className="text-lg sm:text-xl font-extrabold text-blue-600">
                        {quickStats.upcomingThisWeek}
                      </p>
                    </div>
                    <div className="min-w-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 sm:p-3">
                      <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase block truncate">
                        Total Active
                      </span>
                      <p className="text-lg sm:text-xl font-extrabold">{quickStats.totalActive}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((p) => ({ ...p, needsReview: !p.needsReview }))
                      }
                      className={`min-w-0 text-left rounded-2xl border p-2.5 sm:p-3 transition ${
                        filters.needsReview
                          ? "border-amber-500 bg-amber-50 dark:bg-amber-950/30"
                          : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      }`}
                    >
                      <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 uppercase block truncate">
                        Needs Review
                      </span>
                      <p className="text-lg sm:text-xl font-extrabold text-amber-600">
                        {quickStats.needsReview}
                      </p>
                    </button>
                  </div>

                  {/* Overdue Solicits Prompt */}
                  {overdueSolicits.length > 0 && (
                    <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3.5 space-y-2">
                      <p className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        Overdue Solicitations ({overdueSolicits.length}) — Deadline passed. Mark
                        done or archive?
                      </p>
                      <div className="space-y-1.5">
                        {overdueSolicits.slice(0, 4).map((sol) => (
                          <div
                            key={sol.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white dark:bg-slate-900 px-3 py-2 border border-amber-200 dark:border-amber-900 text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => setDetailRecord(sol)}
                              className="font-semibold hover:underline text-left truncate"
                            >
                              {sol.title}
                            </button>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleMarkDone(sol)}
                                className="rounded-lg bg-emerald-600 text-white px-2.5 py-1 font-semibold"
                              >
                                Mark Done
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleArchive(sol, "expired")}
                                className="rounded-lg bg-amber-600 text-white px-2.5 py-1 font-semibold"
                              >
                                Archive
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Selection Controls */}
                  {filteredHomeRecords.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedIds.size === filteredHomeRecords.length) {
                              setSelectedIds(new Set());
                            } else {
                              setSelectedIds(
                                new Set(filteredHomeRecords.map((r) => r.id))
                              );
                            }
                          }}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-semibold"
                        >
                          {selectedIds.size === filteredHomeRecords.length
                            ? "Deselect All"
                            : `Select All (${filteredHomeRecords.length})`}
                        </button>

                        {groups.length > 0 && (
                          <select
                            value={selectByGroupId}
                            onChange={(e) => {
                              const gid = e.target.value;
                              setSelectByGroupId(gid);
                              if (gid) {
                                setSelectedIds(
                                  new Set(
                                    filteredHomeRecords
                                      .filter((r) => r.groupId === gid)
                                      .map((r) => r.id)
                                  )
                                );
                              }
                            }}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 bg-white dark:bg-slate-950"
                          >
                            <option value="">Select by group...</option>
                            {groups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      {selectedIds.size > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-blue-600">
                            {selectedIds.size} selected
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              openExportModal({
                                records: filteredHomeRecords.filter((r) =>
                                  selectedIds.has(r.id)
                                ),
                                title: settings.exportDefaults.title,
                              })
                            }
                            className="rounded-lg bg-blue-600 text-white px-3 py-1.5 font-semibold inline-flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Export Selected
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBulkTrash(true)}
                            className="rounded-lg bg-red-600 text-white px-3 py-1.5 font-semibold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Trash Selected
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Cards List */}
                  {filteredHomeRecords.length === 0 ? (
                    <div className="rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-3 bg-white dark:bg-slate-900">
                      <Camera className="w-10 h-10 text-blue-600 mx-auto" />
                      <h3 className="text-base font-bold">No records match this view</h3>
                      <p className="text-sm text-slate-500 max-w-md mx-auto">
                        Scan a flyer, poster, or solicitation letter with your camera, or add a
                        blank record manually.
                      </p>
                      <div className="flex flex-wrap justify-center gap-2 pt-2">
                        <button
                          type="button"
                          onClick={openScanModal}
                          className="tap-target rounded-xl bg-blue-600 text-white px-4 py-2.5 text-sm font-semibold"
                        >
                          Scan First Document
                        </button>
                        <button
                          type="button"
                          onClick={() => setCreatingBlank(true)}
                          className="tap-target rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold"
                        >
                          Add Manually
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {filteredHomeRecords.map((r) => {
                        const grp = r.groupId ? groupsById.get(r.groupId) : null;
                        const accent = grp?.color || "#2563eb";
                        const orgLabel = grp?.name || r.organizerName || "Unspecified";
                        const needsRev = recordNeedsReview(r);
                        const folderInfo =
                          r.lifecycle !== "active"
                            ? deriveArchiveFolder(r, {
                                basis:
                                  r.kind === "schedule"
                                    ? "eventDate"
                                    : settings.solicitFolderBasis,
                                groupsById,
                                timezone: settings.timezone,
                              })
                            : null;

                        return (
                          <article
                            key={r.id}
                            className="min-w-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm flex flex-col justify-between gap-3"
                            style={{ borderTop: `4px solid ${accent}` }}
                          >
                            <div className="flex items-start gap-3">
                              <input
                                type="checkbox"
                                checked={selectedIds.has(r.id)}
                                onChange={() => toggleSelect(r.id)}
                                className="mt-1 w-5 h-5 rounded shrink-0"
                                aria-label={`Select ${r.title}`}
                              />

                              {(r.thumbId || r.imageId) && (
                                <ThumbPreview
                                  imageId={r.thumbId || r.imageId}
                                  alt={r.title}
                                  className="w-20 h-20 shrink-0"
                                  onClick={() => setViewerImageTarget(r)}
                                />
                              )}

                              <div className="flex-1 min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full"
                                    style={{
                                      backgroundColor: `${accent}20`,
                                      color: accent,
                                    }}
                                  >
                                    {r.dualPurpose
                                      ? "Event + Solicit"
                                      : r.kind === "solicit"
                                        ? "Solicit"
                                        : "Schedule"}
                                  </span>
                                  {r.category && (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800">
                                      {r.category}
                                    </span>
                                  )}
                                  {needsRev && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                      Review
                                    </span>
                                  )}
                                  {folderInfo && (
                                    <span className="text-[10px] font-mono bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full">
                                      📁 {folderInfo.segments.map((s) => s.label).join(" / ")}
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setDetailRecord(r)}
                                  className="text-left font-extrabold text-base text-slate-900 dark:text-white hover:text-blue-600 block w-full break-words"
                                >
                                  <HighlightText text={r.title} query={filters.search} />
                                </button>

                                <p className="text-xs font-bold" style={{ color: accent }}>
                                  Organized by:{" "}
                                  <HighlightText text={orgLabel} query={filters.search} />
                                </p>

                                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                                  {r.startISO
                                    ? formatDateTimeRange(r, settings.dateFormat)
                                    : "Date TBD"}
                                </p>

                                {r.venue && (
                                  <p className="text-xs text-slate-500 truncate">
                                    📍 <HighlightText text={r.venue} query={filters.search} />
                                  </p>
                                )}

                                {r.summary && (
                                  <p className="text-xs text-slate-500 line-clamp-2">
                                    <HighlightText text={r.summary} query={filters.search} />
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                              <div className="flex flex-wrap gap-1">
                                {r.topics.slice(0, 3).map((t, i) => (
                                  <span
                                    key={i}
                                    className="rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 px-2 py-0.5 text-[10px] font-semibold"
                                  >
                                    #{t}
                                  </span>
                                ))}
                              </div>
                              <div className="flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openExportModal({
                                      records: [r],
                                      title: r.title,
                                      initialMode: "mobile",
                                    })
                                  }
                                  className="rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-2.5 py-1 font-semibold inline-flex items-center gap-1"
                                  aria-label={`Share ${r.title}`}
                                >
                                  <Share2 className="w-3.5 h-3.5" />
                                  Share
                                </button>
                                {r.lifecycle === "active" && (
                                  <button
                                    type="button"
                                    onClick={() => void handleMarkDone(r)}
                                    className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 font-semibold inline-flex items-center gap-1"
                                  >
                                    <CheckCircle className="w-3.5 h-3.5" />
                                    Done
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setDetailRecord(r)}
                                  className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 font-semibold"
                                >
                                  Details
                                </button>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* CALENDAR TAB */}
              {tab === "calendar" && (
                <CalendarView
                  records={records}
                  groupsById={groupsById}
                  dateFormat={settings.dateFormat}
                  onSelectRecord={(r) => setDetailRecord(r)}
                />
              )}

              {/* ARCHIVE TAB */}
              {tab === "archive" && (
                <ArchiveView
                  records={filteredArchiveRecords}
                  allArchivedRecords={archivedRecords}
                  groupsById={groupsById}
                  settings={settings}
                  dateFormat={settings.dateFormat}
                  onUpdateSettings={handleUpdateSettings}
                  onSelectRecord={(r) => setDetailRecord(r)}
                  onViewImage={(r) => setViewerImageTarget(r)}
                  onRestoreBatch={handleRestoreBatch}
                  onExportRecords={(recs, title) =>
                    openExportModal({ records: recs, title })
                  }
                  onDeleteFolderPermanent={handleDeleteFolderPermanent}
                  onRemoveArchivedImages={async (ids) => {
                    const count = await removeImagesForRecords(ids);
                    await reloadAllData();
                    showUndo(
                      `Removed ${count} stored image(s) while keeping details`,
                      async () => {}
                    );
                  }}
                />
              )}

              {/* GROUPS TAB */}
              {tab === "groups" && (
                <GroupsView
                  groups={groups}
                  records={records}
                  onSaveGroup={async (g) => {
                    await putGroup(g);
                    setGroups(await getAllGroups());
                  }}
                  onDeleteGroup={async (id) => {
                    await deleteGroup(id);
                    setGroups(await getAllGroups());
                  }}
                  onMergeGroups={async (src, tgt) => {
                    await mergeGroups(src, tgt);
                    await reloadAllData();
                  }}
                  onFilterByGroup={(gid) => {
                    setFilters((p) => ({ ...p, groupId: gid }));
                    setShowFilters(true);
                    setTab("home");
                  }}
                  onExportGroup={(grp) => {
                    const recs = records.filter(
                      (r) => !r.deletedAt && r.groupId === grp.id
                    );
                    openExportModal({ records: recs, title: `Group: ${grp.name}` });
                  }}
                />
              )}

              {/* LEARNING TAB */}
              {tab === "learning" && (
                <LearningView
                  corrections={corrections}
                  rootCorrections={rootCorrections}
                  rootLearningEnabled={rootLearningEnabled}
                  rootTotalContributions={rootTotalContributions}
                  isAdmin={access?.role === "admin"}
                  groups={groups}
                  settings={settings}
                  onUpdateCorrection={async (c) => {
                    await putCorrection(c);
                    setCorrections(await getAllCorrections());
                  }}
                  onDeleteCorrection={async (id) => {
                    await deleteCorrection(id);
                    setCorrections(await getAllCorrections());
                  }}
                  onResetAll={async () => {
                    await clearAllCorrections();
                    setCorrections([]);
                  }}
                  onRefreshRootLearning={async () => {
                    const snap = await fetchRootLearning();
                    if (snap) {
                      setRootCorrections(snap.corrections);
                      setRootLearningEnabled(snap.enabled);
                      setRootTotalContributions(snap.totalContributions);
                    }
                  }}
                  onToggleRootLearning={async (enabled) => {
                    const adminKey = loadStoredAdminKey();
                    const res = await fetch("/api/learning", {
                      method: "PATCH",
                      headers: {
                        "Content-Type": "application/json",
                        ...getAccessAuthHeaders(),
                        ...(adminKey ? { "x-admin-key": adminKey } : {}),
                      },
                      body: JSON.stringify({ enabled }),
                    });
                    if (res.ok) {
                      const json = (await res.json()) as {
                        enabled: boolean;
                        corrections: Correction[];
                        totalContributions: number;
                      };
                      setRootLearningEnabled(json.enabled);
                      setRootCorrections(json.corrections);
                      setRootTotalContributions(json.totalContributions);
                    }
                  }}
                  onDeleteRootCorrection={async (id) => {
                    const adminKey = loadStoredAdminKey();
                    const res = await fetch(
                      `/api/learning?id=${encodeURIComponent(id)}`,
                      {
                        method: "DELETE",
                        headers: {
                          ...getAccessAuthHeaders(),
                          ...(adminKey ? { "x-admin-key": adminKey } : {}),
                        },
                      }
                    );
                    if (res.ok) {
                      const json = (await res.json()) as {
                        corrections: Correction[];
                        totalContributions: number;
                      };
                      setRootCorrections(json.corrections);
                      setRootTotalContributions(json.totalContributions);
                    }
                  }}
                  onResetRootLearning={async () => {
                    const adminKey = loadStoredAdminKey();
                    const res = await fetch("/api/learning?all=1", {
                      method: "DELETE",
                      headers: {
                        ...getAccessAuthHeaders(),
                        ...(adminKey ? { "x-admin-key": adminKey } : {}),
                      },
                    });
                    if (res.ok) {
                      setRootCorrections([]);
                    }
                  }}
                  onOpenSettings={() => setTab("settings")}
                />
              )}

              {/* TRASH TAB */}
              {tab === "trash" && (
                <div className="space-y-3">
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-bold">Trash ({trashedRecords.length})</h2>
                      <p className="text-xs text-slate-500">
                        Separate from Archive. Items here are pending permanent deletion.
                      </p>
                    </div>
                    {trashedRecords.length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteRecordsPermanentlyBatch(
                            trashedRecords.map((r) => r.id)
                          );
                          setRecords((prev) => prev.filter((r) => !r.deletedAt));
                        }}
                        className="tap-target rounded-xl bg-red-600 text-white px-3.5 py-2 text-xs font-semibold"
                      >
                        Empty Trash
                      </button>
                    )}
                  </div>
                  {trashedRecords.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                      Trash is empty.
                    </div>
                  ) : (
                    trashedRecords.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-sm truncate">{r.title}</p>
                          <p className="text-xs text-slate-500">
                            Deleted {new Date(r.deletedAt!).toLocaleString()}
                          </p>
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleRestoreFromTrash(r)}
                            className="rounded-xl bg-blue-600 text-white px-3 py-1.5 text-xs font-semibold"
                          >
                            Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePermanent(r)}
                            className="rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-3 py-1.5 text-xs font-semibold"
                          >
                            Delete Forever
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* SETTINGS TAB */}
              {tab === "settings" && (
                <SettingsView
                  settings={settings}
                  records={records}
                  availableModels={availableModels}
                  access={access}
                  onUpdateSettings={handleUpdateSettings}
                  onRefreshModels={refreshModels}
                  onDataReloaded={reloadAllData}
                  onClearAllData={async () => {
                    await clearAllAppData();
                    await reloadAllData();
                  }}
                  onOpenLearning={() => setTab("learning")}
                  onOpenAdmin={onOpenAdmin}
                  onSignOutAccess={onSignOutAccess}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Floating Scan Button (Mobile) */}
      <button
        type="button"
        onClick={openScanModal}
        className="lg:hidden fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-30 w-14 h-14 rounded-full bg-blue-600 text-white shadow-xl flex items-center justify-center hover:bg-blue-700 active:scale-95 transition"
        aria-label="Scan flyer or solicitation"
      >
        <Camera className="w-6 h-6" />
      </button>

      {/* Mobile Bottom Tab Bar */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 safe-bottom grid grid-cols-5"
        aria-label="Mobile navigation"
      >
        {(
          [
            { id: "home", label: "Home", icon: Home },
            { id: "calendar", label: "Calendar", icon: CalendarIcon },
            {
              id: "archive",
              label: "Archive",
              icon: Archive,
              badge: archivedRecords.length,
            },
            { id: "groups", label: "Groups", icon: FolderKanban },
            { id: "settings", label: "Settings", icon: SettingsIcon },
          ] as Array<{
            id: ActiveTab;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
            badge?: number;
          }>
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`tap-target relative flex flex-col items-center justify-center py-2 text-[11px] font-semibold ${
                active ? "text-blue-600" : "text-slate-500 dark:text-slate-400"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="mt-0.5">{item.label}</span>
              {typeof item.badge === "number" && item.badge > 0 && (
                <span className="absolute top-1 right-2 bg-blue-600 text-white text-[9px] font-bold rounded-full px-1.5 leading-4">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 10-Second Undo Toast */}
      {undoToast && (
        <div
          role="status"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 dark:bg-slate-800 text-white px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-3 text-sm border border-slate-700 max-w-[92vw]"
        >
          <span className="truncate">{undoToast.message}</span>
          <button
            type="button"
            onClick={async () => {
              const fn = undoToast.onUndo;
              setUndoToast(null);
              await fn();
            }}
            className="inline-flex items-center gap-1 font-bold text-amber-400 shrink-0"
          >
            <Undo2 className="w-4 h-4" />
            Undo
          </button>
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4 text-slate-400" />
          </button>
        </div>
      )}

      {/* Bulk Trash Confirm Dialog */}
      {confirmBulkTrash && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 space-y-3 border border-slate-200 dark:border-slate-800 shadow-xl">
            <h3 className="font-bold text-base">
              Move {selectedIds.size} record(s) to Trash?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              You can undo this for 10 seconds or restore them from Trash later.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmBulkTrash(false)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ids = Array.from(selectedIds);
                  setConfirmBulkTrash(false);
                  await handleTrashBatch(ids);
                }}
                className="rounded-xl bg-red-600 text-white px-3 py-2 text-xs font-semibold"
              >
                Move to Trash
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {showScanModal && (
        <ScanQueueModal
          groups={groups}
          corrections={mergedCorrections}
          settings={settings}
          access={access}
          onApiKeySaved={() => void refreshModels()}
          onCreateGroup={handleCreateGroup}
          onSaveReviewedRecord={handleSaveReviewedRecord}
          onClose={() => setShowScanModal(false)}
          onOpenSettings={() => {
            setShowScanModal(false);
            setTab("settings");
          }}
        />
      )}

      {detailRecord && (
        <RecordDetailModal
          record={detailRecord}
          group={detailRecord.groupId ? groupsById.get(detailRecord.groupId) ?? null : null}
          groupsById={groupsById}
          dateFormat={settings.dateFormat}
          onClose={() => setDetailRecord(null)}
          onEdit={(r) => {
            setDetailRecord(null);
            setEditingRecord(r);
          }}
          onRescan={(r) => {
            if (access && !access.permissions.allowAI) {
              showUndo("AI rescanning is restricted on your current plan.", async () => {});
              return;
            }
            setRescanRecord(r);
          }}
          onDuplicate={(r) => void handleDuplicate(r)}
          onShareCard={(r) =>
            openExportModal({
              records: [r],
              title: r.title,
              initialMode: "mobile",
            })
          }
          onViewImage={(r) => setViewerImageTarget(r)}
          onMarkDone={(r, note) => void handleMarkDone(r, note)}
          onArchive={(r, note) => void handleArchive(r, note)}
          onRestoreFromArchive={(r, openEdit) =>
            void handleRestoreBatch([r.id], openEdit)
          }
          onTrash={(r) => void handleTrashBatch([r.id])}
          onRestoreFromTrash={(r) => void handleRestoreFromTrash(r)}
          onDeletePermanent={(r) => void handleDeletePermanent(r)}
          onRemoveImage={async (r) => {
            await removeImagesForRecords([r.id]);
            await reloadAllData();
            setDetailRecord((curr) =>
              curr ? { ...curr, imageId: null, thumbId: null } : null
            );
          }}
        />
      )}

      {(editingRecord || creatingBlank) && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={creatingBlank ? "New Record" : "Edit Record"}
        >
          <div className="bg-white dark:bg-slate-900 w-full max-w-4xl max-h-[94dvh] rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden safe-bottom">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-bold">
                {creatingBlank ? "Create Blank Record" : `Edit: ${editingRecord?.title}`}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setEditingRecord(null);
                  setCreatingBlank(false);
                }}
                className="tap-target flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close edit dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              <RecordForm
                initialRecord={editingRecord || makeBlankRecord()}
                groups={groups}
                corrections={mergedCorrections}
                mode={creatingBlank ? "create" : "edit"}
                onCreateGroup={handleCreateGroup}
                onSave={handleSaveEditedRecord}
                onCancel={() => {
                  setEditingRecord(null);
                  setCreatingBlank(false);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {rescanRecord && (
        <RescanDiffModal
          record={rescanRecord}
          groups={groups}
          corrections={mergedCorrections}
          settings={settings}
          availableModels={availableModels}
          access={access}
          onApiKeySaved={() => void refreshModels()}
          onApply={async (updated, original) => {
            await putRecord(updated);
            setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
            if (detailRecord?.id === updated.id) setDetailRecord(updated);
            const grpName = updated.groupId
              ? groupsById.get(updated.groupId)?.name
              : null;
            const diffCorr = collectCorrectionsFromDiff(
              original as unknown as Record<string, unknown>,
              updated,
              grpName
            );
            if (diffCorr.length > 0) {
              await recordCorrections(diffCorr);
              setCorrections(await getAllCorrections());
              void syncNewCorrectionsToRoot(diffCorr);
            }
          }}
          onClose={() => setRescanRecord(null)}
        />
      )}

      {viewerImageTarget && (
        <ImageViewerModal
          imageId={viewerImageTarget.imageId}
          fallbackImageId={viewerImageTarget.thumbId}
          title={viewerImageTarget.title}
          onClose={() => setViewerImageTarget(null)}
        />
      )}

      {showNotificationsModal && (
        <NotificationsModal
          alerts={alerts}
          soundEnabled={settings.notificationSound}
          onOpenRecord={(r) => setDetailRecord(r)}
          onSnooze={(key, mins) => {
            snoozeAlertKey(key, mins);
            void evaluateAndDispatchAlerts(false);
          }}
          onDismiss={(key) => {
            dismissAlertKey(key);
            void evaluateAndDispatchAlerts(false);
          }}
          onClose={() => setShowNotificationsModal(false)}
        />
      )}

      {exportTarget && (
        <ExportModal
          records={exportTarget.records}
          groupsById={groupsById}
          settings={settings}
          defaultTitle={exportTarget.title}
          initialMode={exportTarget.initialMode}
          onClose={() => setExportTarget(null)}
        />
      )}
    </div>
  );
}
