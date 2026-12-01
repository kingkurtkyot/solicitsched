import { formatDateTimeRange, parseLocalDateTime, splitISO } from "@/lib/dates";
import type { Settings, SolicitRecord } from "@/types/models";

const FIRED_KEY = "solicitsched_fired_alerts_v1";
const DISMISSED_KEY = "solicitsched_dismissed_alerts_v1";
const SNOOZED_KEY = "solicitsched_snoozed_alerts_v1";

export type AlertSeverity = "urgent" | "upcoming" | "overdue";

export interface ReminderAlert {
  alertKey: string; // stable unique key per record + stage + targetISO
  recordId: string;
  record: SolicitRecord;
  title: string;
  subtitle: string;
  severity: AlertSeverity;
  targetMs: number;
  leadMinutes?: number;
}

function formatLeadLabel(minutes: number): string {
  if (minutes <= 0) return "Starting now";
  if (minutes < 60) return `In ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `In ${hours} hr${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `In ${days} day${days === 1 ? "" : "s"}`;
}

/**
 * Pure reminder evaluator:
 * - Evaluates active schedules & solicits for upcoming events, RSVP/solicitation deadlines, and overdue solicits.
 * - Filters out dismissed alerts and actively snoozed alerts.
 * - Flags which alerts are newly due for OS/sound notification (`newlyTriggered`).
 */
export function evaluateDueAlerts(params: {
  records: SolicitRecord[];
  settings: Pick<Settings, "reminderMinutesBefore" | "dateFormat">;
  now?: Date;
  firedKeys?: Record<string, number>;
  dismissedKeys?: Record<string, number>;
  snoozedUntil?: Record<string, number>;
}): {
  alerts: ReminderAlert[];
  newlyTriggered: ReminderAlert[];
} {
  const {
    records,
    settings,
    now = new Date(),
    firedKeys = {},
    dismissedKeys = {},
    snoozedUntil = {},
  } = params;

  const nowMs = now.getTime();
  const leadTimes = [...(settings.reminderMinutesBefore || [1440, 120, 15])].sort(
    (a, b) => a - b
  );
  const maxLeadMs = Math.max(...leadTimes, 1440) * 60 * 1000;

  const alerts: ReminderAlert[] = [];
  const newlyTriggered: ReminderAlert[] = [];

  for (const r of records) {
    if (r.deletedAt || r.lifecycle !== "active") continue;

    // 1. Event start reminder
    if (r.startISO) {
      const hasTime = !r.allDay && Boolean(splitISO(r.startISO).time);
      const startDt = parseLocalDateTime(
        r.startISO,
        false
      );
      // For all-day events, remind at 8:00 AM local time on the day
      if (startDt && !hasTime) {
        startDt.setHours(8, 0, 0, 0);
      }

      if (startDt) {
        const targetMs = startDt.getTime();
        const diffMs = targetMs - nowMs;

        // Window: within maxLeadMs before start, up to 2 hours after start
        if (diffMs <= maxLeadMs && diffMs >= -2 * 60 * 60 * 1000) {
          // Pick the tightest matching lead threshold
          const diffMin = Math.ceil(diffMs / 60000);
          let matchedLead = leadTimes[leadTimes.length - 1] ?? 1440;
          for (const lt of leadTimes) {
            if (diffMin <= lt) {
              matchedLead = lt;
              break;
            }
          }
          const stage = diffMin <= 15 ? "now" : `lead_${matchedLead}`;
          const alertKey = `${r.id}:start:${r.startISO}:${stage}`;

          if (!dismissedKeys[alertKey] && (!snoozedUntil[alertKey] || nowMs >= snoozedUntil[alertKey])) {
            const alert: ReminderAlert = {
              alertKey,
              recordId: r.id,
              record: r,
              title: r.title,
              subtitle: `${
                diffMin <= 0 ? "Happening now" : formatLeadLabel(Math.max(1, diffMin))
              } · ${formatDateTimeRange(r, settings.dateFormat)}`,
              severity: diffMin <= 120 ? "urgent" : "upcoming",
              targetMs,
              leadMinutes: diffMin,
            };
            alerts.push(alert);
            if (!firedKeys[alertKey]) {
              newlyTriggered.push(alert);
            }
          }
        }
      }
    }

    // 2. RSVP / Solicitation deadline reminder
    if (r.rsvpDeadlineISO) {
      const deadlineDt = parseLocalDateTime(r.rsvpDeadlineISO, true);
      if (deadlineDt) {
        const targetMs = deadlineDt.getTime();
        const diffMs = targetMs - nowMs;
        if (diffMs <= 48 * 60 * 60 * 1000 && diffMs >= 0) {
          const hoursLeft = Math.max(1, Math.ceil(diffMs / (60 * 60 * 1000)));
          const stage = hoursLeft <= 24 ? "deadline_24h" : "deadline_48h";
          const alertKey = `${r.id}:deadline:${r.rsvpDeadlineISO}:${stage}`;
          if (!dismissedKeys[alertKey] && (!snoozedUntil[alertKey] || nowMs >= snoozedUntil[alertKey])) {
            const alert: ReminderAlert = {
              alertKey,
              recordId: r.id,
              record: r,
              title: `Deadline: ${r.title}`,
              subtitle: `Due in ${hoursLeft} hr${hoursLeft === 1 ? "" : "s"} (${r.rsvpDeadlineISO.slice(0, 10)})`,
              severity: hoursLeft <= 24 ? "urgent" : "upcoming",
              targetMs,
            };
            alerts.push(alert);
            if (!firedKeys[alertKey]) {
              newlyTriggered.push(alert);
            }
          }
        }
      }
    }

    // 3. Overdue active solicit reminder
    if (r.kind === "solicit") {
      const refIso = r.rsvpDeadlineISO || r.endISO || r.startISO;
      const refDt = refIso ? parseLocalDateTime(refIso, true) : null;
      if (refDt && nowMs > refDt.getTime()) {
        const alertKey = `${r.id}:overdue:${refIso}`;
        if (!dismissedKeys[alertKey] && (!snoozedUntil[alertKey] || nowMs >= snoozedUntil[alertKey])) {
          const alert: ReminderAlert = {
            alertKey,
            recordId: r.id,
            record: r,
            title: `Overdue Solicit: ${r.title}`,
            subtitle: `Deadline (${refIso?.slice(0, 10)}) passed — mark done or archive`,
            severity: "overdue",
            targetMs: refDt.getTime(),
          };
          alerts.push(alert);
          if (!firedKeys[alertKey]) {
            newlyTriggered.push(alert);
          }
        }
      }
    }
  }

  alerts.sort((a, b) => a.targetMs - b.targetMs);
  return { alerts, newlyTriggered };
}

// ---------- Browser / LocalStorage Alert State ----------

function readMap(key: string): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeMap(key: string, map: Record<string, number>): void {
  if (typeof window === "undefined") return;
  try {
    // Keep map bounded to recent 500 entries
    const entries = Object.entries(map).slice(-500);
    window.localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore
  }
}

export function loadFiredAlertKeys(): Record<string, number> {
  return readMap(FIRED_KEY);
}

export function markAlertsFired(keys: string[]): void {
  if (keys.length === 0) return;
  const map = readMap(FIRED_KEY);
  const now = Date.now();
  for (const k of keys) map[k] = now;
  writeMap(FIRED_KEY, map);
}

export function loadDismissedAlertKeys(): Record<string, number> {
  return readMap(DISMISSED_KEY);
}

export function dismissAlertKey(alertKey: string): void {
  const map = readMap(DISMISSED_KEY);
  map[alertKey] = Date.now();
  writeMap(DISMISSED_KEY, map);
}

export function loadSnoozedAlerts(): Record<string, number> {
  return readMap(SNOOZED_KEY);
}

export function snoozeAlertKey(alertKey: string, minutes: number): void {
  const map = readMap(SNOOZED_KEY);
  map[alertKey] = Date.now() + minutes * 60 * 1000;
  // Also allow it to fire again once snooze expires
  const fired = readMap(FIRED_KEY);
  delete fired[alertKey];
  writeMap(FIRED_KEY, fired);
  writeMap(SNOOZED_KEY, map);
}

// ---------- PWA Service Worker & Native Browser Notifications ----------

export async function registerNotificationWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

export function getNotificationPermissionState(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | "unsupported"
> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  await registerNotificationWorker();
  return Notification.requestPermission();
}

export async function sendBrowserNotification(params: {
  title: string;
  body: string;
  tag?: string;
}): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;

  const options: NotificationOptions = {
    body: params.body,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: params.tag,
    data: { url: "/" },
  };

  try {
    // Service Worker showNotification is required on iOS Safari PWAs & Android Chrome
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      if (reg && "showNotification" in reg) {
        await reg.showNotification(params.title, options);
        return true;
      }
    }
    new Notification(params.title, options);
    return true;
  } catch {
    return false;
  }
}

export function playAlertChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playNote = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };

    playNote(659.25, 0, 0.16); // E5
    playNote(880.0, 0.14, 0.24); // A5
    setTimeout(() => void ctx.close().catch(() => {}), 700);
  } catch {
    // Ignore autoplay restriction if user hasn't interacted yet
  }
}
