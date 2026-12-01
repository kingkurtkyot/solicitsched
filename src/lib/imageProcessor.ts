"use client";

export interface ProcessedImageBundle {
  fullBlob: Blob;
  fullWidth: number;
  fullHeight: number;
  fullDataUrl: string;
  thumbBlob: Blob;
  thumbWidth: number;
  thumbHeight: number;
}

export function isHeicFile(file: File | Blob, fileName?: string): boolean {
  const type = (file.type || "").toLowerCase();
  if (type.includes("heic") || type.includes("heif")) return true;
  const name = (fileName || (file instanceof File ? file.name : "") || "").toLowerCase();
  return name.endsWith(".heic") || name.endsWith(".heif");
}

export async function convertHeicIfNeeded(blob: Blob, fileName?: string): Promise<Blob> {
  if (!isHeicFile(blob, fileName)) {
    return blob;
  }
  const heic2anyModule = await import("heic2any");
  const heic2any = heic2anyModule.default;
  const converted = await heic2any({
    blob,
    toType: "image/jpeg",
    quality: 0.9,
  });
  return Array.isArray(converted) ? converted[0] : converted;
}

function loadImageFromBlob(blob: Blob): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image. It may be corrupted or in an unsupported format."));
    };
    img.src = url;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (!b) {
          reject(new Error("Canvas failed to encode JPEG."));
          return;
        }
        resolve(b);
      },
      "image/jpeg",
      quality
    );
  });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read image data."));
    reader.readAsDataURL(blob);
  });
}

function renderResized(
  img: HTMLImageElement,
  maxSide: number,
  quality: number
): Promise<{ blob: Blob; width: number; height: number }> {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error("Image has zero dimensions.");
  }

  const longest = Math.max(srcW, srcH);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable.");
  }

  // White background in case of PNG transparency
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  return canvasToJpegBlob(canvas, quality).finally(() => {
    // Release GPU/RAM backing store immediately (critical on iOS Safari)
    canvas.width = 0;
    canvas.height = 0;
  }).then((blob) => ({ blob, width: targetW, height: targetH }));
}

/**
 * Processes an uploaded or captured image file:
 * 1. Converts HEIC/HEIF to JPEG via heic2any
 * 2. Browser-decoded image preserves EXIF orientation automatically
 * 3. Resizes longest side to maxSize (default 1600px) at JPEG quality (default 0.8)
 * 4. Creates a ~300px thumbnail for lists and exports
 */
export async function processImageFile(
  file: File | Blob,
  options?: { maxSize?: number; quality?: number; thumbSize?: number }
): Promise<ProcessedImageBundle> {
  const maxSize = options?.maxSize ?? 1600;
  const quality = options?.quality ?? 0.8;
  const thumbSize = options?.thumbSize ?? 300;

  const workingBlob = await convertHeicIfNeeded(
    file,
    file instanceof File ? file.name : undefined
  );
  const { img, url } = await loadImageFromBlob(workingBlob);

  try {
    const full = await renderResized(img, maxSize, quality);
    const thumb = await renderResized(img, thumbSize, 0.72);
    const fullDataUrl = await blobToDataUrl(full.blob);

    return {
      fullBlob: full.blob,
      fullWidth: full.width,
      fullHeight: full.height,
      fullDataUrl,
      thumbBlob: thumb.blob,
      thumbWidth: thumb.width,
      thumbHeight: thumb.height,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Re-compresses an already stored image blob to save IndexedDB space.
 */
export async function recompressImageBlob(
  blob: Blob,
  maxSide: number,
  quality: number
): Promise<{ blob: Blob; width: number; height: number }> {
  const { img, url } = await loadImageFromBlob(blob);
  try {
    return await renderResized(img, maxSide, quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}
