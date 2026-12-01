"use client";

import React, { useEffect, useState } from "react";
import { X, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { getImageRecord } from "@/lib/db";

interface ImageViewerModalProps {
  imageId: string | null;
  fallbackImageId?: string | null;
  title?: string;
  onClose: () => void;
}

export function ImageViewerModal({
  imageId,
  fallbackImageId,
  title,
  onClose,
}: ImageViewerModalProps) {
  const targetId = imageId || fallbackImageId || null;
  const [loaded, setLoaded] = useState<{ id: string; src: string } | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;

    if (!targetId) {
      return;
    }

    getImageRecord(targetId)
      .then((rec) => {
        if (!active || !rec) return;
        objUrl = URL.createObjectURL(rec.blob);
        setLoaded({ id: targetId, src: objUrl });
      })
      .catch(() => {
        if (active) setLoaded(null);
      });

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [targetId]);

  if (!targetId) return null;

  const url = loaded?.id === targetId ? loaded.src : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 flex flex-col safe-top safe-bottom"
      role="dialog"
      aria-modal="true"
      aria-label="Full screen image viewer"
    >
      <div className="flex items-center justify-between px-4 py-3 text-white border-b border-white/15">
        <p className="text-sm font-medium truncate pr-4">{title || "Source Image"}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
            className="tap-target flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 px-2.5"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="tap-target flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 px-2.5 text-xs font-semibold"
            aria-label="Reset zoom"
          >
            <RotateCcw className="w-4 h-4 mr-1" />
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
            className="tap-target flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 px-2.5"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="tap-target flex items-center justify-center rounded-lg bg-white/15 hover:bg-white/25 px-3"
            aria-label="Close image viewer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto pinch-zoom-surface flex items-center justify-center p-4">
        {url ? (
          <img
            src={url}
            alt={title || "Scanned notice"}
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: "center center",
              transition: "transform 0.15s ease-out",
            }}
            className="max-w-full max-h-full object-contain rounded"
          />
        ) : (
          <p className="text-slate-300 text-sm">Loading image...</p>
        )}
      </div>

      <div className="px-4 py-2 text-center text-xs text-slate-400">
        Pinch to zoom on touch devices or use + / - controls
      </div>
    </div>
  );
}
