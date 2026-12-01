"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  Clock,
  Volume2,
  X,
} from "lucide-react";
import {
  getNotificationPermissionState,
  playAlertChime,
  requestBrowserNotificationPermission,
  sendBrowserNotification,
  type ReminderAlert,
} from "@/lib/notifications";
import type { SolicitRecord } from "@/types/models";

interface NotificationsModalProps {
  alerts: ReminderAlert[];
  soundEnabled: boolean;
  onOpenRecord: (record: SolicitRecord) => void;
  onSnooze: (alertKey: string, minutes: number) => void;
  onDismiss: (alertKey: string) => void;
  onPermissionChanged?: () => void;
  onClose: () => void;
}

export function NotificationsModal({
  alerts,
  soundEnabled,
  onOpenRecord,
  onSnooze,
  onDismiss,
  onPermissionChanged,
  onClose,
}: NotificationsModalProps) {
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">(() =>
    getNotificationPermissionState()
  );
  const [testNotice, setTestNotice] = useState<string | null>(null);

  const handleEnable = async () => {
    const res = await requestBrowserNotificationPermission();
    setPerm(res);
    onPermissionChanged?.();
  };

  const handleTest = async () => {
    if (soundEnabled) playAlertChime();
    if (perm !== "granted") {
      const next = await requestBrowserNotificationPermission();
      setPerm(next);
    }
    const ok = await sendBrowserNotification({
      title: "SolicitSched Test Alert",
      body: "Notifications are working! You will get reminders for upcoming events and deadlines.",
      tag: "solicitsched-test",
    });
    setTestNotice(
      ok
        ? "Test notification dispatched!"
        : "Browser notification permission is not granted (in-app bell alerts & chimes still work)."
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Alerts and Reminders"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-2xl max-h-[92dvh] rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden safe-bottom">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <BellRing className="w-5 h-5 text-blue-600" />
            <div>
              <h2 className="text-base font-bold">
                Alerts &amp; Reminders ({alerts.length})
              </h2>
              <p className="text-xs text-slate-500">
                Upcoming schedules, deadlines &amp; overdue solicitations
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tap-target flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close alerts"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Browser / PWA Permission Banner */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs space-y-0.5">
                <p className="font-bold text-slate-800 dark:text-slate-100">
                  Web &amp; Phone Notification Status:{" "}
                  <span
                    className={
                      perm === "granted"
                        ? "text-emerald-600"
                        : perm === "denied"
                          ? "text-red-600"
                          : "text-amber-600"
                    }
                  >
                    {perm === "granted"
                      ? "Enabled"
                      : perm === "denied"
                        ? "Blocked in browser settings"
                        : perm === "unsupported"
                          ? "In-app only (browser unsupported)"
                          : "Not enabled yet"}
                  </span>
                </p>
                <p className="text-slate-500">
                  On iPhone, add SolicitSched to your Home Screen (iOS 16.4+) to receive OS
                  notification banners.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {perm !== "granted" && perm !== "unsupported" && (
                  <button
                    type="button"
                    onClick={() => void handleEnable()}
                    className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-3.5 py-2 text-xs font-bold"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    Enable Alerts
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleTest()}
                  className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                >
                  <Volume2 className="w-3.5 h-3.5 text-blue-600" />
                  Test Alert
                </button>
              </div>
            </div>

            {testNotice && (
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                {testNotice}
              </p>
            )}
          </div>

          {/* Active Alerts List */}
          {alerts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
              <Check className="w-8 h-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-bold">You&apos;re all caught up!</p>
              <p className="text-xs text-slate-500">
                No upcoming schedules within your reminder window or overdue solicitations right
                now.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {alerts.map((a) => (
                <div
                  key={a.alertKey}
                  className={`rounded-2xl border p-3.5 space-y-2.5 ${
                    a.severity === "overdue"
                      ? "border-red-300 bg-red-50/50 dark:border-red-900 dark:bg-red-950/20"
                      : a.severity === "urgent"
                        ? "border-amber-300 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/20"
                        : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        {a.severity === "overdue" ? (
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                        ) : (
                          <Clock className="w-4 h-4 text-blue-600 shrink-0" />
                        )}
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            a.severity === "overdue"
                              ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                              : a.severity === "urgent"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                : "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                          }`}
                        >
                          {a.severity}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenRecord(a.record);
                          onClose();
                        }}
                        className="text-left font-bold text-sm hover:underline block break-words"
                      >
                        {a.title}
                      </button>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {a.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onOpenRecord(a.record);
                        onClose();
                      }}
                      className="rounded-lg bg-blue-600 text-white px-3 py-1.5 text-xs font-semibold"
                    >
                      Open Details
                    </button>
                    <button
                      type="button"
                      onClick={() => onSnooze(a.alertKey, 15)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold"
                    >
                      Snooze 15m
                    </button>
                    <button
                      type="button"
                      onClick={() => onSnooze(a.alertKey, 60)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold"
                    >
                      Snooze 1h
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismiss(a.alertKey)}
                      className="rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold ml-auto"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
