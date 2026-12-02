"use client";

import React, { useState } from "react";
import {
  Archive,
  CalendarPlus,
  CheckCircle,
  Copy,
  Edit3,
  ExternalLink,
  History,
  MapPin,
  RefreshCw,
  RotateCcw,
  Share2,
  Trash2,
  X,
  ImageOff,
} from "lucide-react";
import { ThumbPreview } from "@/components/ThumbPreview";
import { buildICS, formatDateDisplay, formatDateTimeRange, parseLocalDateTime } from "@/lib/dates";
import { shareOrDownloadBlob } from "@/lib/exportEngine";
import type { DateFormatPref, Group, SolicitRecord } from "@/types/models";

interface RecordDetailModalProps {
  record: SolicitRecord;
  group: Group | null;
  groupsById: Map<string, Group>;
  dateFormat: DateFormatPref;
  onClose: () => void;
  onEdit: (record: SolicitRecord) => void;
  onRescan: (record: SolicitRecord) => void;
  onDuplicate: (record: SolicitRecord) => void;
  onShareCard: (record: SolicitRecord) => void;
  onViewImage: (record: SolicitRecord) => void;
  onMarkDone: (record: SolicitRecord, note?: string) => void;
  onArchive: (record: SolicitRecord, note?: string) => void;
  onRestoreFromArchive: (record: SolicitRecord, openEditForNewDate?: boolean) => void;
  onTrash: (record: SolicitRecord) => void;
  onRestoreFromTrash: (record: SolicitRecord) => void;
  onDeletePermanent: (record: SolicitRecord) => void;
  onRemoveImage: (record: SolicitRecord) => void;
}

export function RecordDetailModal({
  record,
  group,
  groupsById,
  dateFormat,
  onClose,
  onEdit,
  onRescan,
  onDuplicate,
  onShareCard,
  onViewImage,
  onMarkDone,
  onArchive,
  onRestoreFromArchive,
  onTrash,
  onRestoreFromTrash,
  onDeletePermanent,
  onRemoveImage,
}: RecordDetailModalProps) {
  const [archiveNote, setArchiveNote] = useState("");
  const [showArchivePrompt, setShowArchivePrompt] = useState(false);
  const [showPastRestorePrompt, setShowPastRestorePrompt] = useState(false);

  const orgLabel = group?.name || record.organizerName || "Unspecified Organizer";
  const accent = group?.color || "#2563eb";

  const handleDownloadICS = async () => {
    const ics = buildICS([record], groupsById);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    await shareOrDownloadBlob(blob, `${record.title.slice(0, 32) || "event"}.ics`);
  };

  const handleRestoreClick = () => {
    const isSchedulePast = (() => {
      if (record.kind !== "schedule") return false;
      const ref = record.endISO || record.startISO;
      if (!ref) return false;
      const parsed = parseLocalDateTime(ref, true);
      return parsed ? parsed.getTime() < Date.now() : false;
    })();

    if (record.kind === "schedule" && isSchedulePast) {
      setShowPastRestorePrompt(true);
    } else {
      onRestoreFromArchive(record, false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={record.title}
    >
      <div className="bg-white dark:bg-slate-900 w-full sm:max-w-2xl max-h-[92dvh] rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden safe-bottom">
        {/* Top Accent Header */}
        <div
          className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3"
          style={{ borderTop: `5px solid ${accent}` }}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-full"
                style={{ backgroundColor: `${accent}20`, color: accent }}
              >
                {record.dualPurpose
                  ? "Event + Solicit"
                  : record.kind === "solicit"
                    ? "Solicit"
                    : "Schedule"}
              </span>
              {record.category && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {record.category}
                </span>
              )}
              {record.lifecycle !== "active" && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                  {record.lifecycle === "done" ? "Done" : "Archived"}
                  {record.archivedReason ? ` · ${record.archivedReason}` : ""}
                </span>
              )}
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white break-words">
              {record.title}
            </h2>
            <p className="text-sm font-bold" style={{ color: accent }}>
              Organized by: {orgLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tap-target shrink-0 flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close detail view"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
          {/* Source Thumbnail + Primary Dates */}
          <div className="flex gap-3 items-start">
            {(record.thumbId || record.imageId) && (
              <ThumbPreview
                imageId={record.thumbId || record.imageId}
                alt={record.title}
                className="w-24 h-24 shrink-0"
                onClick={() => onViewImage(record)}
              />
            )}
            <div className="flex-1 min-w-0 space-y-1.5">
              <div>
                <span className="text-xs font-semibold text-slate-500 block">Date & Time</span>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  {record.startISO ? formatDateTimeRange(record, dateFormat) : "Unscheduled"}
                </p>
              </div>
              {record.rsvpDeadlineISO && (
                <div>
                  <span className="text-xs font-semibold text-slate-500 block">
                    RSVP / Solicitation Deadline
                  </span>
                  <p className="font-medium">
                    {formatDateDisplay(record.rsvpDeadlineISO, dateFormat)}
                  </p>
                </div>
              )}
              {record.recurrence && (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Recurrence: {record.recurrence}
                </p>
              )}
              {record.archiveNote && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  Archive note: {record.archiveNote}
                </p>
              )}
            </div>
          </div>

          {record.summary && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
              <span className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                Summary
              </span>
              <p className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                {record.summary}
              </p>
            </div>
          )}

              {(record.venue || record.address || record.city || record.mapLink) && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
                Location
              </div>
              <p className="break-words">{[record.venue, record.address, record.city].filter(Boolean).join(", ")}</p>
              {record.mapLink && (
                <a
                  href={record.mapLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-blue-600 underline text-xs font-medium break-all"
                >
                  Open Map <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              )}
            </div>
          )}

          {record.contacts.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
              <span className="text-xs font-semibold text-slate-500 uppercase block">
                Contacts
              </span>
              {record.contacts.map((c, idx) => (
                <div key={idx} className="text-sm">
                  <span className="font-semibold">{c.name}</span>
                  {c.role && <span className="text-slate-500"> · {c.role}</span>}
                  {c.phone && <span className="ml-2 text-blue-600">{c.phone}</span>}
                  {c.email && <span className="ml-2 text-slate-600 dark:text-slate-300">{c.email}</span>}
                </div>
              ))}
            </div>
          )}

          {(record.fees || record.paymentInfo || record.dressCode || record.requirements) && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
              {record.fees && (
                <p>
                  <strong>Fees / Amount:</strong> {record.fees}
                </p>
              )}
              {record.paymentInfo && (
                <p>
                  <strong>Payment Info:</strong> {record.paymentInfo}
                </p>
              )}
              {record.dressCode && (
                <p>
                  <strong>Dress Code:</strong> {record.dressCode}
                </p>
              )}
              {record.requirements && (
                <p>
                  <strong>Requirements:</strong> {record.requirements}
                </p>
              )}
            </div>
          )}

          {record.sponsors.length > 0 && (
            <p>
              <strong>Sponsors:</strong> {record.sponsors.join(", ")}
            </p>
          )}

          {record.topics.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {record.topics.map((t, idx) => (
                <span
                  key={idx}
                  className="rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-200 px-2.5 py-0.5 text-xs font-medium"
                >
                  #{t}
                </span>
              ))}
            </div>
          )}

          {record.agenda && (
            <div>
              <span className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                Agenda / Program
              </span>
              <p className="whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                {record.agenda}
              </p>
            </div>
          )}

          {record.notes && (
            <div>
              <span className="text-xs font-semibold text-slate-500 uppercase block mb-1">
                Notes
              </span>
              <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                {record.notes}
              </p>
            </div>
          )}

          {record.rawText && (
            <details className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
              <summary className="text-xs font-semibold text-slate-500 cursor-pointer">
                Raw OCR Text
              </summary>
              <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-400">
                {record.rawText}
              </p>
            </details>
          )}

          {/* Archive note prompt */}
          {showArchivePrompt && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
              <p className="text-xs font-semibold">
                Archive note (optional — e.g. paid, declined, expired):
              </p>
              <input
                type="text"
                value={archiveNote}
                onChange={(e) => setArchiveNote(e.target.value)}
                placeholder="Reason or note..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-900"
              />
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setShowArchivePrompt(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onArchive(record, archiveNote.trim() || undefined);
                    setShowArchivePrompt(false);
                  }}
                  className="rounded-lg bg-amber-600 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Confirm Archive
                </button>
              </div>
            </div>
          )}

          {/* Past schedule restore prompt */}
          {showPastRestorePrompt && (
            <div className="rounded-xl border border-blue-300 bg-blue-50 dark:bg-blue-950/40 p-3 space-y-2">
              <p className="text-xs font-semibold">
                This schedule&apos;s date is already in the past. Restore as active, or keep it in
                History?
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowPastRestorePrompt(false);
                    onRestoreFromArchive(record, false);
                  }}
                  className="rounded-lg bg-blue-600 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Restore as active
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPastRestorePrompt(false);
                    onRestoreFromArchive(record, true);
                  }}
                  className="rounded-lg bg-slate-800 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Restore & set a new date
                </button>
                <button
                  type="button"
                  onClick={() => setShowPastRestorePrompt(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                >
                  Keep in History
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Action Toolbar */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 justify-between items-center bg-slate-50 dark:bg-slate-950/40">
          <div className="flex flex-wrap gap-2">
            {!record.deletedAt && (
              <>
                <button
                  type="button"
                  onClick={() => onEdit(record)}
                  className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit
                </button>
                {(record.imageId || record.thumbId) && (
                  <button
                    type="button"
                    onClick={() => onRescan(record)}
                    className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Rescan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onShareCard(record)}
                  className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-3 py-2 text-xs font-semibold"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share Card
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicate(record)}
                  className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Duplicate
                </button>
                {record.startISO && (
                  <button
                    type="button"
                    onClick={handleDownloadICS}
                    className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    .ics
                  </button>
                )}
                {(record.imageId || record.thumbId) && (
                  <button
                    type="button"
                    onClick={() => onRemoveImage(record)}
                    className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    <ImageOff className="w-3.5 h-3.5" />
                    Remove Image
                  </button>
                )}
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {record.deletedAt ? (
              <>
                <button
                  type="button"
                  onClick={() => onRestoreFromTrash(record)}
                  className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-3 py-2 text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore
                </button>
                <button
                  type="button"
                  onClick={() => onDeletePermanent(record)}
                  className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-red-600 text-white px-3 py-2 text-xs font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Forever
                </button>
              </>
            ) : (
              <>
                {record.lifecycle === "active" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onMarkDone(record)}
                      className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3 py-2 text-xs font-semibold"
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      Mark Done
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowArchivePrompt(true)}
                      className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-amber-600 text-white px-3 py-2 text-xs font-semibold"
                    >
                      {record.kind === "schedule" ? (
                        <History className="w-3.5 h-3.5" />
                      ) : (
                        <Archive className="w-3.5 h-3.5" />
                      )}
                      {record.kind === "schedule" ? "Move to History" : "Archive"}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleRestoreClick}
                    className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-3 py-2 text-xs font-semibold"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore to Active
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onTrash(record)}
                  className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 px-3 py-2 text-xs font-semibold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Trash
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
