"use client";

import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, Lock, ShieldCheck, Loader2 } from "lucide-react";
import { AdminDashboardModal } from "@/components/AdminDashboardModal";
import {
  loadStoredAccessCode,
  loadStoredAdminKey,
  saveStoredAccessCode,
  saveStoredAdminKey,
} from "@/lib/accessClient";
import type { AccessVerifyResponse } from "@/types/access";

interface AccessGateProps {
  children: (ctx: {
    access: AccessVerifyResponse;
    openAdmin: () => void;
    signOutAccess: () => void;
    refreshAccess: () => Promise<void>;
  }) => React.ReactNode;
}

export function AccessGate({ children }: AccessGateProps) {
  const [status, setStatus] = useState<AccessVerifyResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [inputCode, setInputCode] = useState("");
  const [isOwnerMode, setIsOwnerMode] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);

  const verify = useCallback(async (countSession = false, overrideCode?: string) => {
    setChecking(true);
    try {
      let codeToSend = overrideCode ?? loadStoredAccessCode();
      const adminKey = loadStoredAdminKey();

      // Auto-capture ?code=... invite link from URL
      if (!overrideCode && typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const urlCode = params.get("code")?.trim();
        if (urlCode) {
          codeToSend = urlCode.toUpperCase();
          saveStoredAccessCode(codeToSend);
          params.delete("code");
          const nextSearch = params.toString();
          const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
          window.history.replaceState({}, "", cleanUrl);
        }
      }

      const res = await fetch("/api/access/verify", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(codeToSend ? { "x-access-code": codeToSend } : {}),
          ...(adminKey ? { "x-admin-key": adminKey } : {}),
        },
        body: JSON.stringify({ code: codeToSend, countSession }),
      });
      const json = (await res.json()) as AccessVerifyResponse;
      if (json.valid && json.role === "admin" && codeToSend && !adminKey) {
        saveStoredAdminKey(codeToSend);
      }
      setStatus(json);
    } catch {
      // Allow graceful offline fallback only if already verified previously
      setStatus((prev) =>
        prev ?? {
          valid: false,
          role: "renter",
          lockEnabled: true,
          message: "Unable to verify access. Check your internet connection.",
          permissions: {
            allowAI: false,
            allowFallbackAI: false,
            allowExport: false,
            scansRemainingToday: 0,
            scansRemainingTotal: 0,
          },
        }
      );
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void verify(true), 0);
    const onFocus = () => void verify(false);
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [verify]);

  const handleSubmitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputCode.trim();
    if (!clean) return;
    if (isOwnerMode) {
      saveStoredAdminKey(clean);
    } else {
      saveStoredAccessCode(clean.toUpperCase());
    }
    await verify(true, clean);
  };

  const signOutAccess = () => {
    saveStoredAccessCode("");
    saveStoredAdminKey("");
    setInputCode("");
    void verify(false, "");
  };

  if (!status && checking) {
    return (
      <div className="min-h-dvh-safe flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-950 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
        <p className="text-sm font-medium text-slate-500">Verifying access...</p>
      </div>
    );
  }

  if (status && !status.valid) {
    return (
      <div className="min-h-dvh-safe flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
        <div className="max-w-md w-full rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">SolicitSched Access</h1>
              <p className="text-xs text-slate-500">
                Private invite-only scheduler &amp; solicitation organizer
              </p>
            </div>
          </div>

          {status.message && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs font-medium text-amber-900 dark:text-amber-200">
              {status.message}
            </div>
          )}

          <form onSubmit={handleSubmitCode} className="space-y-3">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {isOwnerMode ? "Owner Admin Key" : "Invite / Access Code"}
            </label>
            <input
              type={isOwnerMode ? "password" : "text"}
              required
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              placeholder={isOwnerMode ? "Enter ADMIN_ACCESS_KEY..." : "e.g. SOL-A4K9-72XP"}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-3 bg-slate-50 dark:bg-slate-950 font-mono"
            />
            <button
              type="submit"
              disabled={checking}
              className="tap-target w-full rounded-xl bg-blue-600 text-white py-3 font-bold text-sm hover:bg-blue-700 disabled:opacity-50"
            >
              {checking
                ? "Checking..."
                : isOwnerMode
                  ? "Sign In as Owner"
                  : "Unlock SolicitSched"}
            </button>
          </form>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => {
                setIsOwnerMode((m) => !m);
                setInputCode("");
              }}
              className="inline-flex items-center gap-1.5 text-slate-500 hover:text-blue-600 font-semibold"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {isOwnerMode ? "Use Renter Invite Code" : "Owner Sign In"}
            </button>

            <button
              type="button"
              onClick={() => setShowAdminModal(true)}
              className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin Dashboard
            </button>
          </div>
        </div>

        {showAdminModal && (
          <AdminDashboardModal
            onClose={() => setShowAdminModal(false)}
            onAccessChanged={() => void verify(false)}
          />
        )}
      </div>
    );
  }

  const activeAccess: AccessVerifyResponse = status ?? {
    valid: true,
    role: "open",
    lockEnabled: false,
    permissions: {
      allowAI: true,
      allowFallbackAI: true,
      allowExport: true,
      scansRemainingToday: null,
      scansRemainingTotal: null,
    },
  };

  return (
    <>
      {children({
        access: activeAccess,
        openAdmin: () => setShowAdminModal(true),
        signOutAccess,
        refreshAccess: () => verify(false),
      })}
      {showAdminModal && (
        <AdminDashboardModal
          onClose={() => setShowAdminModal(false)}
          onAccessChanged={() => void verify(false)}
        />
      )}
    </>
  );
}
