"use client";

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { DEFAULT_GEMINI_MODEL } from "@/config/gemini";
import { blobToDataUrl, recompressImageBlob } from "@/lib/imageProcessor";
import type {
  BackupPayload,
  Correction,
  FilterPreset,
  Group,
  ImageBlobRecord,
  Settings,
  SolicitRecord,
} from "@/types/models";

const DB_NAME = "solicitsched_db";
const DB_VERSION = 1;
const SETTINGS_KEY = "solicitsched_settings_v1";
const API_KEY_STORAGE_KEY = "solicitsched_gemini_api_key";

interface SolicitSchedDB extends DBSchema {
  records: {
    key: string;
    value: SolicitRecord;
    indexes: {
      "by-lifecycle": string;
      "by-kind": string;
      "by-groupId": string;
      "by-updatedAt": string;
    };
  };
  groups: {
    key: string;
    value: Group;
    indexes: { "by-name": string };
  };
  corrections: {
    key: string;
    value: Correction;
    indexes: { "by-field": string; "by-groupId": string };
  };
  images: {
    key: string;
    value: ImageBlobRecord;
    indexes: { "by-recordId": string };
  };
  presets: {
    key: string;
    value: FilterPreset;
  };
}

export function getDefaultSettings(): Settings {
  let detectedTz = "UTC";
  try {
    detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    detectedTz = "UTC";
  }

  return {
    model: DEFAULT_GEMINI_MODEL,
    temperature: 0.1,
    dateFormat: "locale",
    timezone: detectedTz,
    customInstructions: "",
    exportDefaults: {
      format: "pdf",
      layout: "card",
      includeThumbnail: true,
      paperSize: "letter",
      title: "SolicitSched Export",
    },
    imageMaxSize: 1400,
    imageQuality: 0.78,
    aiEconomyMode: true,
    notificationsEnabled: true,
    notificationSound: true,
    reminderMinutesBefore: [1440, 120, 15],
    autoArchive: true,
    autoArchiveGraceDays: 1,
    solicitFolderBasis: "archivedAt",
  };
}

let dbPromise: Promise<IDBPDatabase<SolicitSchedDB>> | null = null;

export async function getDB(): Promise<IDBPDatabase<SolicitSchedDB>> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    throw new Error("IndexedDB is not available in this environment.");
  }

  if (!dbPromise) {
    dbPromise = openDB<SolicitSchedDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("records")) {
          const recStore = db.createObjectStore("records", { keyPath: "id" });
          recStore.createIndex("by-lifecycle", "lifecycle");
          recStore.createIndex("by-kind", "kind");
          recStore.createIndex("by-groupId", "groupId");
          recStore.createIndex("by-updatedAt", "updatedAt");
        }
        if (!db.objectStoreNames.contains("groups")) {
          const grpStore = db.createObjectStore("groups", { keyPath: "id" });
          grpStore.createIndex("by-name", "name");
        }
        if (!db.objectStoreNames.contains("corrections")) {
          const corStore = db.createObjectStore("corrections", { keyPath: "id" });
          corStore.createIndex("by-field", "field");
          corStore.createIndex("by-groupId", "groupId");
        }
        if (!db.objectStoreNames.contains("images")) {
          const imgStore = db.createObjectStore("images", { keyPath: "id" });
          imgStore.createIndex("by-recordId", "recordId");
        }
        if (!db.objectStoreNames.contains("presets")) {
          db.createObjectStore("presets", { keyPath: "id" });
        }
      },
    }).catch((err) => {
      dbPromise = null;
      throw new Error(
        `Unable to open browser storage (Safari Private Browsing or blocked storage may be active): ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    });
  }
  return dbPromise;
}

export async function checkIndexedDBHealth(): Promise<{ ok: boolean; error?: string }> {
  try {
    const db = await getDB();
    // Perform a tiny read test to confirm Safari Private Mode doesn't fail lazily
    await db.getAllKeys("groups");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Storage unavailable. Disable Private Browsing to save records.",
    };
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

export async function getStorageEstimate(): Promise<{
  usage: number;
  quota: number;
  percentUsed: number;
  warning80: boolean;
  persisted: boolean;
}> {
  let usage = 0;
  let quota = 0;
  let persisted = false;
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      usage = est.usage ?? 0;
      quota = est.quota ?? 0;
    }
    if (typeof navigator !== "undefined" && navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // ignore
  }
  const percentUsed = quota > 0 ? Math.min(100, (usage / quota) * 100) : 0;
  return {
    usage,
    quota,
    percentUsed,
    warning80: quota > 0 && percentUsed >= 80,
    persisted,
  };
}

// ---------- Settings & API Key (localStorage) ----------

export function loadSettings(): Settings {
  const defaults = getDefaultSettings();
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...defaults,
      ...parsed,
      exportDefaults: {
        ...defaults.exportDefaults,
        ...(parsed.exportDefaults ?? {}),
      },
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: Settings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors on localStorage
  }
}

export function loadApiKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(API_KEY_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function saveApiKey(key: string): void {
  if (typeof window === "undefined") return;
  try {
    if (!key.trim()) {
      window.localStorage.removeItem(API_KEY_STORAGE_KEY);
    } else {
      window.localStorage.setItem(API_KEY_STORAGE_KEY, key.trim());
    }
  } catch {
    // ignore
  }
}

// ---------- Records ----------

export async function getAllRecords(): Promise<SolicitRecord[]> {
  const db = await getDB();
  const rows = await db.getAll("records");
  // Normalize older records seamlessly if needed
  return rows.map((r) => ({
    ...r,
    kind: r.kind || "schedule",
    dualPurpose: Boolean(r.dualPurpose),
    lifecycle: r.lifecycle || (r.status === "done" ? "done" : "active"),
    doneAt: r.doneAt ?? null,
    archivedAt: r.archivedAt ?? null,
    archivedReason: r.archivedReason ?? null,
    archiveNote: r.archiveNote ?? null,
    topics: Array.isArray(r.topics) ? r.topics : [],
    contacts: Array.isArray(r.contacts) ? r.contacts : [],
    socialLinks: Array.isArray(r.socialLinks) ? r.socialLinks : [],
    sponsors: Array.isArray(r.sponsors) ? r.sponsors : [],
    ambiguities: Array.isArray(r.ambiguities) ? r.ambiguities : [],
    confidence: r.confidence ?? {},
  }));
}

export async function putRecord(record: SolicitRecord): Promise<void> {
  const db = await getDB();
  await db.put("records", record);
}

export async function putRecordsBatch(records: SolicitRecord[]): Promise<void> {
  if (records.length === 0) return;
  const db = await getDB();
  const tx = db.transaction("records", "readwrite");
  for (const r of records) {
    await tx.store.put(r);
  }
  await tx.done;
}

export async function deleteRecordPermanently(id: string): Promise<void> {
  const db = await getDB();
  const imgs = await db.getAllFromIndex("images", "by-recordId", id);
  const tx = db.transaction(["records", "images"], "readwrite");
  await tx.objectStore("records").delete(id);
  for (const img of imgs) {
    await tx.objectStore("images").delete(img.id);
  }
  await tx.done;
}

export async function deleteRecordsPermanentlyBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  for (const id of ids) {
    await deleteRecordPermanently(id);
  }
}

// ---------- Groups ----------

export async function getAllGroups(): Promise<Group[]> {
  const db = await getDB();
  return db.getAll("groups");
}

export async function putGroup(group: Group): Promise<void> {
  const db = await getDB();
  await db.put("groups", group);
}

export async function deleteGroup(id: string): Promise<void> {
  const db = await getDB();
  await db.delete("groups", id);
}

export async function mergeGroups(sourceId: string, targetId: string): Promise<void> {
  if (sourceId === targetId) return;
  const db = await getDB();
  const source = await db.get("groups", sourceId);
  const target = await db.get("groups", targetId);
  if (!source || !target) return;

  const mergedAliases = Array.from(
    new Set([
      ...target.aliases,
      source.name,
      ...source.aliases,
    ].filter((a) => a && a.toLowerCase() !== target.name.toLowerCase()))
  );

  const updatedTarget: Group = {
    ...target,
    aliases: mergedAliases,
    usualVenue: target.usualVenue || source.usualVenue || null,
    typicalContact: target.typicalContact || source.typicalContact || null,
    updatedAt: new Date().toISOString(),
  };

  const allRecords = await db.getAllFromIndex("records", "by-groupId", sourceId);
  const allCorrections = await db.getAllFromIndex("corrections", "by-groupId", sourceId);

  const tx = db.transaction(["groups", "records", "corrections"], "readwrite");
  await tx.objectStore("groups").put(updatedTarget);
  await tx.objectStore("groups").delete(sourceId);
  for (const r of allRecords) {
    await tx.objectStore("records").put({
      ...r,
      groupId: targetId,
      updatedAt: new Date().toISOString(),
    });
  }
  for (const c of allCorrections) {
    await tx.objectStore("corrections").put({
      ...c,
      groupId: targetId,
      groupName: updatedTarget.name,
      updatedAt: new Date().toISOString(),
    });
  }
  await tx.done;
}

// ---------- Corrections ----------

export async function getAllCorrections(): Promise<Correction[]> {
  const db = await getDB();
  return db.getAll("corrections");
}

export async function recordCorrections(
  entries: Array<Omit<Correction, "id" | "createdAt" | "updatedAt" | "count">>
): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDB();
  const existing = await db.getAll("corrections");
  const now = new Date().toISOString();

  const tx = db.transaction("corrections", "readwrite");
  for (const entry of entries) {
    const match = existing.find(
      (c) =>
        c.field === entry.field &&
        c.aiValue === entry.aiValue &&
        c.correctedValue === entry.correctedValue &&
        (c.groupId ?? null) === (entry.groupId ?? null)
    );
    if (match) {
      const updated: Correction = {
        ...match,
        count: match.count + 1,
        context: entry.context || match.context,
        updatedAt: now,
      };
      await tx.store.put(updated);
    } else {
      const created: Correction = {
        ...entry,
        id: crypto.randomUUID(),
        count: 1,
        createdAt: now,
        updatedAt: now,
      };
      existing.push(created);
      await tx.store.put(created);
    }
  }
  await tx.done;
}

export async function putCorrection(correction: Correction): Promise<void> {
  const db = await getDB();
  await db.put("corrections", correction);
}

export async function deleteCorrection(id: string): Promise<void> {
  const db = await getDB();
  await db.delete("corrections", id);
}

export async function clearAllCorrections(): Promise<void> {
  const db = await getDB();
  await db.clear("corrections");
}

// ---------- Presets ----------

export async function getAllPresets(): Promise<FilterPreset[]> {
  const db = await getDB();
  return db.getAll("presets");
}

export async function putPreset(preset: FilterPreset): Promise<void> {
  const db = await getDB();
  await db.put("presets", preset);
}

export async function deletePreset(id: string): Promise<void> {
  const db = await getDB();
  await db.delete("presets", id);
}

// ---------- Images ----------

export async function saveImagePair(params: {
  recordId: string;
  fullBlob: Blob;
  fullWidth: number;
  fullHeight: number;
  thumbBlob: Blob;
  thumbWidth: number;
  thumbHeight: number;
}): Promise<{ imageId: string; thumbId: string }> {
  const db = await getDB();
  const now = new Date().toISOString();
  const imageId = crypto.randomUUID();
  const thumbId = crypto.randomUUID();

  const fullRec: ImageBlobRecord = {
    id: imageId,
    recordId: params.recordId,
    blob: params.fullBlob,
    mimeType: params.fullBlob.type || "image/jpeg",
    width: params.fullWidth,
    height: params.fullHeight,
    size: params.fullBlob.size,
    isThumb: false,
    createdAt: now,
  };
  const thumbRec: ImageBlobRecord = {
    id: thumbId,
    recordId: params.recordId,
    blob: params.thumbBlob,
    mimeType: params.thumbBlob.type || "image/jpeg",
    width: params.thumbWidth,
    height: params.thumbHeight,
    size: params.thumbBlob.size,
    isThumb: true,
    createdAt: now,
  };

  const tx = db.transaction("images", "readwrite");
  await tx.store.put(fullRec);
  await tx.store.put(thumbRec);
  await tx.done;

  return { imageId, thumbId };
}

export async function getImageRecord(imageId: string): Promise<ImageBlobRecord | undefined> {
  const db = await getDB();
  return db.get("images", imageId);
}

export async function getAllImageStats(): Promise<{
  totalBytes: number;
  fullCount: number;
  thumbCount: number;
  images: ImageBlobRecord[];
}> {
  const db = await getDB();
  const images = await db.getAll("images");
  let totalBytes = 0;
  let fullCount = 0;
  let thumbCount = 0;
  for (const img of images) {
    totalBytes += img.size || img.blob.size;
    if (img.isThumb) thumbCount += 1;
    else fullCount += 1;
  }
  return { totalBytes, fullCount, thumbCount, images };
}

export async function getImageDataUrl(imageId: string | null | undefined): Promise<string | null> {
  if (!imageId) return null;
  const rec = await getImageRecord(imageId);
  if (!rec) return null;
  return blobToDataUrl(rec.blob);
}

/**
 * Removes stored image(s) for specified records while preserving all record details.
 */
export async function removeImagesForRecords(recordIds: string[]): Promise<number> {
  if (recordIds.length === 0) return 0;
  const db = await getDB();
  let removedImages = 0;
  const now = new Date().toISOString();

  for (const recordId of recordIds) {
    const rec = await db.get("records", recordId);
    const imgs = await db.getAllFromIndex("images", "by-recordId", recordId);
    const tx = db.transaction(["images", "records"], "readwrite");
    for (const img of imgs) {
      await tx.objectStore("images").delete(img.id);
      removedImages += 1;
    }
    if (rec) {
      await tx.objectStore("records").put({
        ...rec,
        imageId: null,
        thumbId: null,
        updatedAt: now,
      });
    }
    await tx.done;
  }
  return removedImages;
}

/**
 * Re-compresses full images in small batches to stay safe within iOS Safari memory limits.
 */
export async function recompressStoredImages(options: {
  recordIds?: string[];
  maxSide: number;
  quality: number;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ processed: number; savedBytes: number }> {
  const db = await getDB();
  const allImages = await db.getAll("images");
  const targetSet = options.recordIds ? new Set(options.recordIds) : null;
  const targets = allImages.filter(
    (img) => !img.isThumb && (!targetSet || targetSet.has(img.recordId))
  );

  let processed = 0;
  let savedBytes = 0;
  const BATCH_SIZE = 3;

  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    for (const img of batch) {
      const oldSize = img.size || img.blob.size;
      const recompressed = await recompressImageBlob(
        img.blob,
        options.maxSide,
        options.quality
      );
      if (recompressed.blob.size < oldSize) {
        savedBytes += oldSize - recompressed.blob.size;
        await db.put("images", {
          ...img,
          blob: recompressed.blob,
          width: recompressed.width,
          height: recompressed.height,
          size: recompressed.blob.size,
        });
      }
      processed += 1;
      options.onProgress?.(processed, targets.length);
    }
    // Yield to browser GC between batches
    await new Promise((r) => setTimeout(r, 20));
  }

  return { processed, savedBytes };
}

// ---------- Backup / Restore / Clear ----------

export async function exportBackupJSON(includeImages: boolean): Promise<BackupPayload> {
  const db = await getDB();
  const [records, groups, corrections, presets] = await Promise.all([
    getAllRecords(),
    db.getAll("groups"),
    db.getAll("corrections"),
    db.getAll("presets"),
  ]);

  let imagesPayload: BackupPayload["images"] = undefined;
  if (includeImages) {
    const allImages = await db.getAll("images");
    imagesPayload = [];
    for (const img of allImages) {
      const dataUrl = await blobToDataUrl(img.blob);
      imagesPayload.push({
        id: img.id,
        recordId: img.recordId,
        mimeType: img.mimeType,
        width: img.width,
        height: img.height,
        size: img.size,
        isThumb: img.isThumb,
        createdAt: img.createdAt,
        dataUrl,
      });
    }
  }

  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    settings: loadSettings(),
    groups,
    records,
    corrections,
    presets,
    images: imagesPayload,
  };
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export async function importBackupJSON(payload: BackupPayload): Promise<{
  records: number;
  groups: number;
  corrections: number;
  images: number;
}> {
  if (!payload || !Array.isArray(payload.records) || !Array.isArray(payload.groups)) {
    throw new Error("Invalid backup file format.");
  }

  const db = await getDB();
  if (payload.settings) {
    saveSettings({
      ...getDefaultSettings(),
      ...payload.settings,
    });
  }

  const tx = db.transaction(
    ["records", "groups", "corrections", "presets"],
    "readwrite"
  );
  for (const g of payload.groups) {
    await tx.objectStore("groups").put(g);
  }
  for (const r of payload.records) {
    await tx.objectStore("records").put({
      ...r,
      kind: r.kind || "schedule",
      lifecycle: r.lifecycle || "active",
      doneAt: r.doneAt ?? null,
      archivedAt: r.archivedAt ?? null,
      archivedReason: r.archivedReason ?? null,
      archiveNote: r.archiveNote ?? null,
    });
  }
  for (const c of payload.corrections ?? []) {
    await tx.objectStore("corrections").put(c);
  }
  for (const p of payload.presets ?? []) {
    await tx.objectStore("presets").put(p);
  }
  await tx.done;

  let imgCount = 0;
  if (Array.isArray(payload.images)) {
    for (const img of payload.images) {
      const blob = await dataUrlToBlob(img.dataUrl);
      await db.put("images", {
        id: img.id,
        recordId: img.recordId,
        blob,
        mimeType: img.mimeType || blob.type || "image/jpeg",
        width: img.width,
        height: img.height,
        size: img.size || blob.size,
        isThumb: img.isThumb,
        createdAt: img.createdAt,
      });
      imgCount += 1;
    }
  }

  return {
    records: payload.records.length,
    groups: payload.groups.length,
    corrections: (payload.corrections ?? []).length,
    images: imgCount,
  };
}

export async function clearAllAppData(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ["records", "groups", "corrections", "images", "presets"],
    "readwrite"
  );
  await Promise.all([
    tx.objectStore("records").clear(),
    tx.objectStore("groups").clear(),
    tx.objectStore("corrections").clear(),
    tx.objectStore("images").clear(),
    tx.objectStore("presets").clear(),
  ]);
  await tx.done;
}
