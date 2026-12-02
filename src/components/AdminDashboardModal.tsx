"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Brain,
  Check,
  Copy,
  KeyRound,
  Lock,
  LockOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { loadStoredAdminKey, saveStoredAdminKey } from "@/lib/accessClient";
import type { AccessRegistry, RenterRecord } from "@/types/access";

interface AdminSummary {
  totalRenters: number;
  activeRenters: number;
  inactiveRenters: number;
  expiredRenters: number;
  totalScans: number;
  todayScans: number;
  totalExports: number;
  totalSessions: number;
}

interface AdminDashboardModalProps {
  onClose: () => void;
  onAccessChanged?: () => void;
}

export function AdminDashboardModal({
  onClose,
  onAccessChanged,
}: AdminDashboardModalProps) {
  const [adminKey, setAdminKey] = useState(() => loadStoredAdminKey());
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registry, setRegistry] = useState<AccessRegistry | null>(null);
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [backend, setBackend] = useState<string>("memory");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [rootLearning, setRootLearning] = useState<{
    enabled: boolean;
    totalCount: number;
    totalContributions: number;
  } | null>(null);

  // New renter form
  const [newName, setNewName] = useState("");
  const [newContact, setNewContact] = useState("");
  const [newPlan, setNewPlan] = useState("");
  const [newExpires, setNewExpires] = useState("");
  const [newDailyLimit, setNewDailyLimit] = useState("25");
  const [newTotalLimit, setNewTotalLimit] = useState("");
  const [newAllowAI, setNewAllowAI] = useState(true);
  const [newAllowFallbackAI, setNewAllowFallbackAI] = useState(false);
  const [newAllowExport, setNewAllowExport] = useState(true);
  const [creating, setCreating] = useState(false);

  const [editingRenter, setEditingRenter] = useState<RenterRecord | null>(null);

  const fetchDashboard = useCallback(async (keyOverride?: string) => {
    const key = (keyOverride ?? adminKey).trim();
    if (!key) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/renters", {
        headers: { "x-admin-key": key },
      });
      const json = (await res.json()) as {
        registry?: AccessRegistry;
        summary?: AdminSummary;
        storageBackend?: string;
        error?: string;
      };
      if (!res.ok || !json.registry) {
        setAuthenticated(false);
        throw new Error(json.error || "Invalid Admin Key");
      }
      saveStoredAdminKey(key);
      setRegistry(json.registry);
      setSummary(json.summary ?? null);
      setBackend(json.storageBackend || "memory");
      setAuthenticated(true);

      // Fetch shared root learning snapshot for owner metrics
      const learnRes = await fetch("/api/learning", {
        headers: { "x-admin-key": key },
      });
      if (learnRes.ok) {
        const learnJson = (await learnRes.json()) as {
          enabled: boolean;
          totalCount: number;
          totalContributions: number;
        };
        setRootLearning(learnJson);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin dashboard.");
    } finally {
      setLoading(false);
    }
  }, [adminKey]);

  useEffect(() => {
    if (loadStoredAdminKey()) {
      const t = setTimeout(() => void fetchDashboard(), 0);
      return () => clearTimeout(t);
    }
  }, [fetchDashboard]);

  const applyServerState = (json: {
    registry?: AccessRegistry;
    summary?: AdminSummary;
    storageBackend?: string;
  }) => {
    if (json.registry) setRegistry(json.registry);
    if (json.summary) setSummary(json.summary);
    if (json.storageBackend) setBackend(json.storageBackend);
    onAccessChanged?.();
  };

  const handleToggleLock = async () => {
    if (!registry) return;
    const res = await fetch("/api/admin/renters", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-admin-key": adminKey,
      },
      body: JSON.stringify({
        action: "toggleLock",
        lockEnabled: !registry.lockEnabled,
      }),
    });
    if (res.ok) applyServerState(await res.json());
  };

  const handleCreateRenter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/renters", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": adminKey,
        },
        body: JSON.stringify({
          action: "createRenter",
          name: newName.trim(),
          contact: newContact.trim() || undefined,
          planLabel: newPlan.trim() || undefined,
          expiresAt: newExpires || null,
          maxScansDaily: newDailyLimit ? Number(newDailyLimit) : null,
          maxScansTotal: newTotalLimit ? Number(newTotalLimit) : null,
          allowAI: newAllowAI,
          allowFallbackAI: newAllowFallbackAI,
          allowExport: newAllowExport,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create renter.");
      applyServerState(json);
      setNewName("");
      setNewContact("");
      setNewPlan("");
      setNewExpires("");
      setNewTotalLimit("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create failed.");
    } finally {
      setCreating(false);
    }
  };

  const patchRenter = async (payload: Record<string, unknown>) => {
    const res = await fetch("/api/admin/renters", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-admin-key": adminKey,
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) applyServerState(await res.json());
  };

  const deleteRenter = async (id: string) => {
    const res = await fetch(`/api/admin/renters?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "x-admin-key": adminKey },
    });
    if (res.ok) applyServerState(await res.json());
  };

  const buildInviteUrl = (code: string) => {
    if (typeof window === "undefined") return `?code=${code}`;
    return `${window.location.origin}/?code=${encodeURIComponent(code)}`;
  };

  const copyInvite = async (renter: RenterRecord) => {
    const link = buildInviteUrl(renter.accessCode);
    await navigator.clipboard.writeText(
      `SolicitSched Invite for ${renter.name}\nLink: ${link}\nAccess Code: ${renter.accessCode}`
    );
    setCopiedId(renter.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const shareInvite = async (renter: RenterRecord) => {
    const link = buildInviteUrl(renter.accessCode);
    if (typeof navigator !== "undefined" && navigator.share) {
      await navigator.share({
        title: "SolicitSched Invite",
        text: `Here is your SolicitSched access link (${renter.name}). Code: ${renter.accessCode}`,
        url: link,
      });
    } else {
      await copyInvite(renter);
    }
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Owner Admin and Rental Statistics Dashboard"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-5xl max-h-[94dvh] rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden safe-bottom">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-blue-600" />
            <div>
              <h2 className="text-base font-bold">Owner Rental &amp; Usage Dashboard</h2>
              <p className="text-xs text-slate-500">
                Manage invite codes, turn access active/inactive, set limits, and view stats
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tap-target flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close admin dashboard"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {!authenticated ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void fetchDashboard();
              }}
              className="max-w-md mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 bg-slate-50 dark:bg-slate-950/40"
            >
              <div className="flex items-center gap-2 text-blue-600 font-bold">
                <KeyRound className="w-5 h-5" />
                <span>Owner Sign In</span>
              </div>
              <p className="text-xs text-slate-500">
                Enter your <code>ADMIN_ACCESS_KEY</code> (configured in Vercel Environment
                Variables; or <code>admin-dev</code> in local development).
              </p>
              <input
                type="password"
                required
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                placeholder="Enter Admin Key..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2.5 bg-white dark:bg-slate-900"
              />
              {error && (
                <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={loading}
                className="tap-target w-full rounded-xl bg-blue-600 text-white py-2.5 font-bold text-sm hover:bg-blue-700 disabled:opacity-50"
              >
                {loading ? "Verifying..." : "Unlock Admin Dashboard"}
              </button>
            </form>
          ) : (
            <>
              {/* Top Controls & Lock Mode */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-3.5">
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={handleToggleLock}
                    className={`tap-target inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold text-white ${
                      registry?.lockEnabled ? "bg-emerald-600" : "bg-amber-600"
                    }`}
                  >
                    {registry?.lockEnabled ? (
                      <>
                        <Lock className="w-4 h-4" />
                        Private Invite-Only: ON
                      </>
                    ) : (
                      <>
                        <LockOpen className="w-4 h-4" />
                        Open Access (Lock OFF)
                      </>
                    )}
                  </button>
                  <span className="text-xs text-slate-500">
                    Storage: <strong className="uppercase">{backend}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void fetchDashboard()}
                    className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                    Refresh Stats
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveStoredAdminKey("");
                      setAuthenticated(false);
                      setAdminKey("");
                    }}
                    className="tap-target rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Lock Admin
                  </button>
                </div>
              </div>

              {backend === "memory" && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Running in local memory mode. On Vercel, Private Blob (
                    <code>BLOB_READ_WRITE_TOKEN</code>) or Upstash Redis persists all renter
                    accounts and usage stats automatically.
                  </span>
                </div>
              )}

              {/* Usage Statistics Summary Cards */}
              {summary && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-500">
                      Active Renters
                    </span>
                    <p className="text-xl font-extrabold text-emerald-600">
                      {summary.activeRenters}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-500">
                      Inactive / Exp
                    </span>
                    <p className="text-xl font-extrabold text-amber-600">
                      {summary.inactiveRenters + summary.expiredRenters}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-500">
                      AI Scans Today
                    </span>
                    <p className="text-xl font-extrabold text-blue-600">
                      {summary.todayScans}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-500">
                      Total AI Scans
                    </span>
                    <p className="text-xl font-extrabold">{summary.totalScans}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-500">
                      Total Exports
                    </span>
                    <p className="text-xl font-extrabold">{summary.totalExports}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-500">
                      Total Opens
                    </span>
                    <p className="text-xl font-extrabold">{summary.totalSessions}</p>
                  </div>
                </div>
              )}

              {/* Shared Root AI Learning Telemetry */}
              {rootLearning && (
                <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/60 dark:bg-indigo-950/20 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Brain className="w-5 h-5 text-indigo-600 shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Root Shared AI Learning: {rootLearning.totalCount} active rules ({rootLearning.totalContributions} renter/owner edits absorbed)
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {rootLearning.enabled
                          ? "Active: Corrections made by renters automatically train your Root Gemini prompt without exposing private records."
                          : "Paused: Renter corrections stay local until you re-enable Root learning."}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch("/api/learning", {
                        method: "PATCH",
                        headers: {
                          "Content-Type": "application/json",
                          "x-admin-key": adminKey,
                        },
                        body: JSON.stringify({ enabled: !rootLearning.enabled }),
                      });
                      if (res.ok) {
                        const updated = (await res.json()) as {
                          enabled: boolean;
                          totalCount: number;
                          totalContributions: number;
                        };
                        setRootLearning(updated);
                      }
                    }}
                    className={`tap-target rounded-xl px-3 py-1.5 text-xs font-bold text-white ${
                      rootLearning.enabled ? "bg-indigo-600" : "bg-slate-600"
                    }`}
                  >
                    {rootLearning.enabled ? "Auto-Learn: ON" : "Auto-Learn: OFF"}
                  </button>
                </div>
              )}

              {/* Create Renter / Invite Form */}
              <form
                onSubmit={handleCreateRenter}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-blue-600" />
                  Add Renter / Generate Invite Link
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Renter name (e.g. Brgy. Council - Maria) *"
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="text"
                    value={newContact}
                    onChange={(e) => setNewContact(e.target.value)}
                    placeholder="Contact / FB / Phone (optional)"
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="text"
                    value={newPlan}
                    onChange={(e) => setNewPlan(e.target.value)}
                    placeholder="Rent plan note (e.g. Monthly ₱299)"
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                  />
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Expiry Date (optional)
                    </label>
                    <input
                      type="date"
                      value={newExpires}
                      onChange={(e) => setNewExpires(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Max AI Scans / Day (blank = unlimited)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={newDailyLimit}
                      onChange={(e) => setNewDailyLimit(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                      Max Total AI Scans (blank = unlimited)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={newTotalLimit}
                      onChange={(e) => setNewTotalLimit(e.target.value)}
                      placeholder="Unlimited"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                {newAllowAI && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-2.5 space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300 block">
                      Renter AI API Key Source
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setNewAllowFallbackAI(false)}
                        className={`text-left rounded-xl border px-3 py-2 transition ${
                          !newAllowFallbackAI
                            ? "border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-100 ring-1 ring-blue-500"
                            : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        <strong className="block">Must Create Own Free Gemini Key</strong>
                        <span className="text-[11px] opacity-80">
                          Protects your quota · Shows 4-step guide
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAllowFallbackAI(true)}
                        className={`text-left rounded-xl border px-3 py-2 transition ${
                          newAllowFallbackAI
                            ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-100 ring-1 ring-emerald-500"
                            : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        <strong className="block">Allow Owner&apos;s Fallback AI</strong>
                        <span className="text-[11px] opacity-80">
                          Connects directly to your GEMINI_API_KEY
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap gap-4 text-xs font-medium">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newAllowAI}
                        onChange={(e) => setNewAllowAI(e.target.checked)}
                        className="rounded"
                      />
                      Allow AI Scanning
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newAllowExport}
                        onChange={(e) => setNewAllowExport(e.target.checked)}
                        className="rounded"
                      />
                      Allow Export / Share
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={creating || !newName.trim()}
                    className="tap-target w-full sm:w-auto rounded-xl bg-blue-600 text-white px-4 py-2 text-xs font-bold hover:bg-blue-700 disabled:opacity-50"
                  >
                    {creating ? "Creating..." : "Create Access Code"}
                  </button>
                </div>
              </form>

              {/* Renters List */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Renters &amp; Usage ({registry?.renters.length ?? 0})
                </h3>
                {(registry?.renters.length ?? 0) === 0 ? (
                  <p className="text-sm text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-6 text-center">
                    No renters added yet. Create an invite code above to share SolicitSched.
                  </p>
                ) : (
                  registry?.renters.map((r) => {
                    const isExpired = Boolean(r.expiresAt && today > r.expiresAt);
                    const todayCount =
                      r.stats.todayDate === today ? r.stats.todayScans : 0;
                    return (
                      <div
                        key={r.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5 bg-white dark:bg-slate-900"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-extrabold text-sm">{r.name}</span>
                              {!r.active ? (
                                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300">
                                  Inactive
                                </span>
                              ) : isExpired ? (
                                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                  Expired
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                  Active
                                </span>
                              )}
                              {r.planLabel && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                                  {r.planLabel}
                                </span>
                              )}
                            </div>

                            <p className="text-xs font-mono text-slate-600 dark:text-slate-300">
                              Code: <strong>{r.accessCode}</strong>
                              {r.contact ? ` · ${r.contact}` : ""}
                              {r.expiresAt ? ` · Expires ${r.expiresAt}` : ""}
                            </p>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void patchRenter({ id: r.id, active: !r.active })
                              }
                              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold inline-flex items-center gap-1 ${
                                r.active
                                  ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                                  : "bg-emerald-600 text-white"
                              }`}
                            >
                              {r.active ? (
                                <>
                                  <UserX className="w-3.5 h-3.5" />
                                  Set Inactive
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" />
                                  Activate
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => void copyInvite(r)}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              {copiedId === r.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedId === r.id ? "Copied" : "Copy Link"}
                            </button>

                            <button
                              type="button"
                              onClick={() => void shareInvite(r)}
                              className="rounded-lg bg-blue-600 text-white px-2.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              Share
                            </button>
                          </div>
                        </div>

                        {/* Stats & Restrictions Row */}
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-xl bg-slate-50 dark:bg-slate-950/40 p-2.5 text-xs">
                          <div>
                            <span className="text-[10px] text-slate-500 block">
                              Scans Today
                            </span>
                            <strong>
                              {todayCount}
                              {r.maxScansDaily !== null ? ` / ${r.maxScansDaily}` : " / ∞"}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 block">
                              Total Scans
                            </span>
                            <strong>
                              {r.stats.totalScans}
                              {r.maxScansTotal !== null ? ` / ${r.maxScansTotal}` : ""}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 block">
                              Exports / Opens
                            </span>
                            <strong>
                              {r.stats.totalExports} / {r.stats.totalSessions}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 block">
                              Restrictions
                            </span>
                            <strong>
                              AI:{" "}
                              {!r.allowAI
                                ? "Off"
                                : r.allowFallbackAI !== false
                                  ? "Owner Fallback"
                                  : "Own Key Only"}{" "}
                              · Exp: {r.allowExport ? "On" : "Off"}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 block">
                              Last Active
                            </span>
                            <strong className="truncate block">
                              {r.stats.lastActiveAt
                                ? `${new Date(r.stats.lastActiveAt).toLocaleDateString()} (${
                                    r.stats.lastDevice || "?"
                                  })`
                                : "Never"}
                            </strong>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setEditingRenter(r)}
                            className="text-blue-600 font-semibold hover:underline"
                          >
                            Edit Limits / Restrictions
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void patchRenter({ id: r.id, regenerateCode: true })
                            }
                            className="text-slate-600 dark:text-slate-300 font-semibold hover:underline"
                          >
                            Regenerate Code
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void patchRenter({ id: r.id, resetStats: true })
                            }
                            className="text-slate-600 dark:text-slate-300 font-semibold hover:underline inline-flex items-center gap-0.5"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Reset Stats
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteRenter(r.id)}
                            className="text-red-600 font-semibold hover:underline ml-auto inline-flex items-center gap-0.5"
                          >
                            <Trash2 className="w-3 h-3" />
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Edit Renter Restrictions Modal */}
      {editingRenter && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center sm:p-4">
          <div className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl max-w-md w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-5 space-y-3 border border-slate-200 dark:border-slate-800 shadow-2xl safe-bottom">
            <h3 className="font-bold text-base break-words">Edit Renter: {editingRenter.name}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-500 mb-1">Name</label>
                <input
                  type="text"
                  value={editingRenter.name}
                  onChange={(e) =>
                    setEditingRenter({ ...editingRenter, name: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-500 mb-1">
                  Plan / Rent
                </label>
                <input
                  type="text"
                  value={editingRenter.planLabel ?? ""}
                  onChange={(e) =>
                    setEditingRenter({
                      ...editingRenter,
                      planLabel: e.target.value || null,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-500 mb-1">
                  Expires At
                </label>
                <input
                  type="date"
                  value={editingRenter.expiresAt ?? ""}
                  onChange={(e) =>
                    setEditingRenter({
                      ...editingRenter,
                      expiresAt: e.target.value || null,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-500 mb-1">
                  Daily Scan Limit
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  value={editingRenter.maxScansDaily ?? ""}
                  onChange={(e) =>
                    setEditingRenter({
                      ...editingRenter,
                      maxScansDaily: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-500 mb-1">
                  Total Scan Limit
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  value={editingRenter.maxScansTotal ?? ""}
                  onChange={(e) =>
                    setEditingRenter({
                      ...editingRenter,
                      maxScansTotal: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2.5 text-xs font-medium pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingRenter.allowAI}
                  onChange={(e) =>
                    setEditingRenter({ ...editingRenter, allowAI: e.target.checked })
                  }
                />
                Allow AI Scanning
              </label>
              {editingRenter.allowAI && (
                <label className="inline-flex items-center gap-2 cursor-pointer pl-4">
                  <input
                    type="checkbox"
                    checked={editingRenter.allowFallbackAI !== false}
                    onChange={(e) =>
                      setEditingRenter({
                        ...editingRenter,
                        allowFallbackAI: e.target.checked,
                      })
                    }
                  />
                  Allow Owner&apos;s Fallback AI (unchecked = renter must use own free Gemini key)
                </label>
              )}
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingRenter.allowExport}
                  onChange={(e) =>
                    setEditingRenter({
                      ...editingRenter,
                      allowExport: e.target.checked,
                    })
                  }
                />
                Allow Exports
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRenter(null)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await patchRenter({
                    id: editingRenter.id,
                    name: editingRenter.name,
                    planLabel: editingRenter.planLabel,
                    expiresAt: editingRenter.expiresAt,
                    maxScansDaily: editingRenter.maxScansDaily,
                    maxScansTotal: editingRenter.maxScansTotal,
                    allowAI: editingRenter.allowAI,
                    allowFallbackAI: editingRenter.allowFallbackAI !== false,
                    allowExport: editingRenter.allowExport,
                  });
                  setEditingRenter(null);
                }}
                className="rounded-xl bg-blue-600 text-white px-4 py-2 text-xs font-semibold"
              >
                Save Limits
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
