import { get as blobGet, put as blobPut } from "@vercel/blob";

export type StorageBackend = "redis" | "blob" | "memory";

export function detectStorageBackend(): StorageBackend {
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    return "redis";
  }
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    return "blob";
  }
  return "memory";
}

function getMemoryStore(): Record<string, unknown> {
  const g = globalThis as unknown as { __solicitschedKV?: Record<string, unknown> };
  if (!g.__solicitschedKV) {
    g.__solicitschedKV = {};
  }
  return g.__solicitschedKV;
}

export async function readJsonKV<T>(options: {
  redisKey: string;
  blobPath: string;
  memoryKey: string;
}): Promise<T | null> {
  const backend = detectStorageBackend();

  if (backend === "redis") {
    const url = process.env.UPSTASH_REDIS_REST_URL!;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
    const res = await fetch(`${url}/get/${encodeURIComponent(options.redisKey)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: string | null };
    if (!data.result) return null;
    return JSON.parse(data.result) as T;
  }

  if (backend === "blob") {
    try {
      const res = await blobGet(options.blobPath, {
        access: "private",
        useCache: false,
      });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      const text = await new Response(res.stream).text();
      if (!text) return null;
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }

  return (getMemoryStore()[options.memoryKey] as T | undefined) ?? null;
}

export async function writeJsonKV<T>(options: {
  redisKey: string;
  blobPath: string;
  memoryKey: string;
  value: T;
}): Promise<void> {
  const backend = detectStorageBackend();

  if (backend === "redis") {
    const url = process.env.UPSTASH_REDIS_REST_URL!;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
    await fetch(`${url}/set/${encodeURIComponent(options.redisKey)}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(JSON.stringify(options.value)),
    });
    return;
  }

  if (backend === "blob") {
    await blobPut(options.blobPath, JSON.stringify(options.value), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
    });
    return;
  }

  getMemoryStore()[options.memoryKey] = options.value;
}
