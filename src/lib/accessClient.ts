"use client";

const ACCESS_CODE_KEY = "solicitsched_access_code";
const ADMIN_KEY_STORAGE = "solicitsched_admin_key";

export function loadStoredAccessCode(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(ACCESS_CODE_KEY) || "";
  } catch {
    return "";
  }
}

export function saveStoredAccessCode(code: string): void {
  if (typeof window === "undefined") return;
  try {
    const clean = code.trim().toUpperCase();
    if (!clean) window.localStorage.removeItem(ACCESS_CODE_KEY);
    else window.localStorage.setItem(ACCESS_CODE_KEY, clean);
  } catch {
    // ignore
  }
}

export function loadStoredAdminKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(ADMIN_KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

export function saveStoredAdminKey(key: string): void {
  if (typeof window === "undefined") return;
  try {
    const clean = key.trim();
    if (!clean) window.localStorage.removeItem(ADMIN_KEY_STORAGE);
    else window.localStorage.setItem(ADMIN_KEY_STORAGE, clean);
  } catch {
    // ignore
  }
}

export function getAccessAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const code = loadStoredAccessCode();
  const adminKey = loadStoredAdminKey();
  if (code) headers["x-access-code"] = code;
  if (adminKey) headers["x-admin-key"] = adminKey;
  return headers;
}

export async function trackExportUsage(): Promise<void> {
  const code = loadStoredAccessCode();
  if (!code) return;
  try {
    await fetch("/api/access/track", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-access-code": code,
      },
      body: JSON.stringify({ event: "export" }),
    });
  } catch {
    // non-blocking telemetry
  }
}
