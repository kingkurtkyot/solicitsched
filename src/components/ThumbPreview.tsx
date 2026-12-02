"use client";

import React, { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { getImageRecord } from "@/lib/db";

interface ThumbPreviewProps {
  imageId: string | null | undefined;
  alt: string;
  className?: string;
  onClick?: () => void;
}

export function ThumbPreview({ imageId, alt, className = "", onClick }: ThumbPreviewProps) {
  const [loaded, setLoaded] = useState<{ id: string; src: string } | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (!imageId) {
      return;
    }

    getImageRecord(imageId)
      .then((rec) => {
        if (!active || !rec) return;
        objectUrl = URL.createObjectURL(rec.blob);
        setLoaded({ id: imageId, src: objectUrl });
      })
      .catch(() => {
        if (active) setLoaded(null);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageId]);

  const url = imageId && loaded?.id === imageId ? loaded.src : null;

  if (!imageId || !url) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-400 rounded-lg ${className}`}
        aria-label="No image"
      >
        <ImageOff className="w-5 h-5" />
      </div>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        className={`overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 focus:outline-none ${className}`}
        aria-label={`View full image for ${alt}`}
      >
        <img src={url} alt={alt} className="w-full h-full object-contain bg-slate-50 dark:bg-slate-800/80" />
      </button>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      className={`object-contain bg-slate-50 dark:bg-slate-800/80 rounded-lg border border-slate-200 dark:border-slate-700 ${className}`}
    />
  );
}
