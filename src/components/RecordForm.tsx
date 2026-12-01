"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  CheckCircle2,
  ZoomIn,
} from "lucide-react";
import { combineDateAndTimeISO, splitISO } from "@/lib/dates";
import { getOverallConfidence, LOW_CONFIDENCE_THRESHOLD } from "@/lib/extraction";
import type { ContactPerson, Correction, Group, SolicitRecord } from "@/types/models";

interface RecordFormProps {
  initialRecord: SolicitRecord;
  groups: Group[];
  corrections?: Correction[];
  mode: "review" | "edit" | "create";
  imageDataUrl?: string | null;
  suggestedGroupName?: string | null;
  onOpenImageViewer?: () => void;
  onCreateGroup: (name: string) => Promise<Group>;
  onSave: (record: SolicitRecord) => Promise<void>;
  onCancel: () => void;
  submitLabel?: string;
}

export function RecordForm({
  initialRecord,
  groups,
  corrections = [],
  mode,
  imageDataUrl,
  suggestedGroupName,
  onOpenImageViewer,
  onCreateGroup,
  onSave,
  onCancel,
  submitLabel,
}: RecordFormProps) {
  const draftKey = `solicitsched_draft_${initialRecord.id}`;

  const [initialResolved] = useState<{
    record: SolicitRecord;
    restored: boolean;
  }>(() => {
    if (mode === "edit" && typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem(draftKey);
        if (saved) {
          const parsed = JSON.parse(saved) as SolicitRecord;
          if (
            parsed &&
            parsed.id === initialRecord.id &&
            parsed.updatedAt >= initialRecord.updatedAt
          ) {
            return { record: parsed, restored: true };
          }
        }
      } catch {
        // ignore
      }
    }
    return { record: initialRecord, restored: false };
  });

  const [form, setForm] = useState<SolicitRecord>(initialResolved.record);
  const [undoStack, setUndoStack] = useState<SolicitRecord[]>([]);
  const [newTopic, setNewTopic] = useState("");
  const [newSponsor, setNewSponsor] = useState("");
  const [newSocial, setNewSocial] = useState("");
  const [newGroupName, setNewGroupName] = useState(suggestedGroupName || "");
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftRestored, setDraftRestored] = useState(initialResolved.restored);

  const startSplit = splitISO(form.startISO);
  const endSplit = splitISO(form.endISO);

  const [startDate, setStartDate] = useState(startSplit.date);
  const [startTime, setStartTime] = useState(startSplit.time);
  const [endDate, setEndDate] = useState(endSplit.date);
  const [endTime, setEndTime] = useState(endSplit.time);

  const isFirstRender = useRef(true);

  // Autosave draft on changes in edit/create mode
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (mode === "review") return;
    const t = setTimeout(() => {
      try {
        window.localStorage.setItem(draftKey, JSON.stringify(form));
      } catch {
        // ignore
      }
    }, 400);
    return () => clearTimeout(t);
  }, [draftKey, form, mode]);

  const updateForm = (updater: (prev: SolicitRecord) => SolicitRecord) => {
    setForm((prev) => {
      setUndoStack((s) => [...s.slice(-19), prev]);
      return updater(prev);
    });
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setForm(last);
      const s = splitISO(last.startISO);
      const e = splitISO(last.endISO);
      setStartDate(s.date);
      setStartTime(s.time);
      setEndDate(e.date);
      setEndTime(e.time);
      return prev.slice(0, -1);
    });
  };

  const syncDates = (sDate: string, sTime: string, eDate: string, eTime: string) => {
    const startComb = combineDateAndTimeISO(sDate, sTime);
    const endComb = combineDateAndTimeISO(eDate || (eTime ? sDate : ""), eTime);
    updateForm((prev) => ({
      ...prev,
      startISO: startComb.iso,
      endISO: endComb.iso,
      allDay: startComb.allDay,
    }));
  };

  const isLowConf = (fieldKey: string) => {
    const score = form.confidence?.[fieldKey];
    return typeof score === "number" && score < LOW_CONFIDENCE_THRESHOLD;
  };

  const inputClass = (fieldKey?: string) =>
    `w-full rounded-xl border px-3 py-2.5 text-base bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
      fieldKey && isLowConf(fieldKey)
        ? "border-amber-500 bg-amber-50/70 dark:bg-amber-950/30"
        : "border-slate-300 dark:border-slate-700"
    }`;

  const selectedGroup = groups.find((g) => g.id === form.groupId) || null;
  const overallConf = getOverallConfidence(form, groups, corrections);

  const handleQuickCreateGroup = async () => {
    const clean = newGroupName.trim();
    if (!clean) return;
    setCreatingGroup(true);
    try {
      const grp = await onCreateGroup(clean);
      updateForm((prev) => ({
        ...prev,
        groupId: grp.id,
        organizerName: prev.organizerName || grp.name,
      }));
      setNewGroupName("");
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const finalRecord: SolicitRecord = {
        ...form,
        title: form.title.trim() || "Untitled Notice",
        updatedAt: new Date().toISOString(),
      };
      try {
        window.localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
      await onSave(finalRecord);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Confidence & Review Banner */}
      {mode === "review" && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <span className="text-sm font-semibold">
                AI Confidence: {Math.round(overallConf * 100)}%
              </span>
            </div>
            <span
              className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                overallConf >= 0.8
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                  : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
              }`}
            >
              {overallConf >= 0.8 ? "High confidence" : "Needs review (amber fields)"}
            </span>
          </div>
          {form.ambiguities.length > 0 && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-2.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Ambiguities / Notes to Verify
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {form.ambiguities.map((amb, idx) => (
                  <li key={idx}>{amb}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {draftRestored && (
        <div className="flex items-center justify-between rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-3 py-2 text-xs text-blue-800 dark:text-blue-200">
          <span>Restored unsaved local draft.</span>
          <button
            type="button"
            onClick={() => {
              window.localStorage.removeItem(draftKey);
              setForm(initialRecord);
              const s = splitISO(initialRecord.startISO);
              const e = splitISO(initialRecord.endISO);
              setStartDate(s.date);
              setStartTime(s.time);
              setEndDate(e.date);
              setEndTime(e.time);
              setDraftRestored(false);
            }}
            className="underline font-semibold"
          >
            Discard draft
          </button>
        </div>
      )}

      <div className={imageDataUrl ? "grid grid-cols-1 lg:grid-cols-12 gap-5 items-start" : ""}>
        {imageDataUrl && (
          <div className="lg:col-span-5 lg:sticky lg:top-4 space-y-2">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-100 dark:bg-slate-900">
              <img
                src={imageDataUrl}
                alt="Scanned source"
                className="w-full max-h-[420px] object-contain mx-auto"
              />
            </div>
            {onOpenImageViewer && (
              <button
                type="button"
                onClick={onOpenImageViewer}
                className="tap-target w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ZoomIn className="w-4 h-4" />
                Open Full-Screen Pinch Zoom
              </button>
            )}
          </div>
        )}

        <div className={imageDataUrl ? "lg:col-span-7 space-y-4" : "space-y-4"}>
          {/* Undo & Allocation toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Record Type
              </label>
              <div className="inline-flex flex-wrap rounded-xl border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() =>
                    updateForm((p) => ({ ...p, kind: "schedule", dualPurpose: false }))
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition ${
                    form.kind === "schedule" && !form.dualPurpose
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  Schedule / Event
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateForm((p) => ({ ...p, kind: "solicit", dualPurpose: false }))
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition ${
                    form.kind === "solicit" && !form.dualPurpose
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  Solicit / Request
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateForm((p) => ({
                      ...p,
                      kind: p.kind || "solicit",
                      dualPurpose: true,
                    }))
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition ${
                    form.dualPurpose
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  Both (Event + Solicit)
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-sm font-medium disabled:opacity-40"
            >
              <Undo2 className="w-4 h-4" />
              Undo
            </button>
          </div>

          {/* Title & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Title * {isLowConf("title") && <span className="text-amber-600">(Check)</span>}
              </label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => updateForm((p) => ({ ...p, title: e.target.value }))}
                className={inputClass("title")}
                placeholder="Event or solicitation title"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Category
              </label>
              <input
                type="text"
                value={form.category ?? ""}
                onChange={(e) =>
                  updateForm((p) => ({ ...p, category: e.target.value || null }))
                }
                className={inputClass("category")}
                placeholder="Event, Fundraising, Meeting..."
              />
            </div>
          </div>

          {/* Summary */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Summary
            </label>
            <textarea
              rows={3}
              value={form.summary ?? ""}
              onChange={(e) => updateForm((p) => ({ ...p, summary: e.target.value || null }))}
              className={inputClass("summary")}
              placeholder="What this notice is about..."
            />
          </div>

          {/* Group & Organizer */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-3 bg-slate-50/70 dark:bg-slate-900/40">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Group / Organization
                </label>
                <select
                  value={form.groupId ?? ""}
                  onChange={(e) => {
                    const gid = e.target.value || null;
                    const grp = groups.find((g) => g.id === gid);
                    updateForm((p) => ({
                      ...p,
                      groupId: gid,
                      organizerName: p.organizerName || grp?.name || null,
                    }));
                  }}
                  className={inputClass("groupName")}
                >
                  <option value="">-- Unassigned --</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                {!form.groupId && (suggestedGroupName || form.organizerName) && (
                  <p className="text-[11px] text-blue-600 dark:text-blue-400 mt-1 font-medium">
                    Will auto-create &amp; link group &ldquo;
                    {suggestedGroupName || form.organizerName}&rdquo; on save
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Organizer Name
                </label>
                <input
                  type="text"
                  value={form.organizerName ?? ""}
                  onChange={(e) =>
                    updateForm((p) => ({ ...p, organizerName: e.target.value || null }))
                  }
                  className={inputClass()}
                  placeholder="Committee, club, or person"
                />
              </div>
            </div>

            {/* Inline quick-create group */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="New group name..."
                className="flex-1 min-w-[160px] rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-900"
              />
              <button
                type="button"
                onClick={handleQuickCreateGroup}
                disabled={creatingGroup || !newGroupName.trim()}
                className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-slate-800 dark:bg-slate-700 text-white px-3.5 py-2 text-sm font-semibold disabled:opacity-40"
              >
                <Plus className="w-4 h-4" />
                Create & Assign Group
              </button>
            </div>

            {/* Per-group autofill suggestions */}
            {selectedGroup && (selectedGroup.usualVenue || selectedGroup.typicalContact?.name) && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <span className="font-semibold text-slate-500">Group Profile Suggestions:</span>
                {selectedGroup.usualVenue && !form.venue && (
                  <button
                    type="button"
                    onClick={() =>
                      updateForm((p) => ({ ...p, venue: selectedGroup.usualVenue || null }))
                    }
                    className="rounded-full bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 px-2.5 py-1 font-medium"
                  >
                    + Use usual venue: {selectedGroup.usualVenue}
                  </button>
                )}
                {selectedGroup.typicalContact?.name && form.contacts.length === 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      updateForm((p) => ({
                        ...p,
                        contacts: selectedGroup.typicalContact
                          ? [selectedGroup.typicalContact]
                          : p.contacts,
                      }))
                    }
                    className="rounded-full bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 px-2.5 py-1 font-medium"
                  >
                    + Use typical contact: {selectedGroup.typicalContact.name}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Dates & Times */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Start Date {isLowConf("startDate") && <span className="text-amber-600">(Check)</span>}
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  syncDates(e.target.value, startTime, endDate, endTime);
                }}
                className={inputClass("startDate")}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Start Time
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => {
                  setStartTime(e.target.value);
                  syncDates(startDate, e.target.value, endDate, endTime);
                }}
                className={inputClass("startTime")}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                End Date
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  syncDates(startDate, startTime, e.target.value, endTime);
                }}
                className={inputClass()}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                End Time
              </label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => {
                  setEndTime(e.target.value);
                  syncDates(startDate, startTime, endDate, e.target.value);
                }}
                className={inputClass()}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                RSVP / Solicitation Deadline
              </label>
              <input
                type="date"
                value={(form.rsvpDeadlineISO || "").slice(0, 10)}
                onChange={(e) =>
                  updateForm((p) => ({ ...p, rsvpDeadlineISO: e.target.value || null }))
                }
                className={inputClass()}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Timezone
              </label>
              <input
                type="text"
                value={form.timezone ?? ""}
                onChange={(e) =>
                  updateForm((p) => ({ ...p, timezone: e.target.value || null }))
                }
                className={inputClass()}
                placeholder="e.g. Asia/Manila, EST"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Recurrence
              </label>
              <input
                type="text"
                value={form.recurrence ?? ""}
                onChange={(e) =>
                  updateForm((p) => ({ ...p, recurrence: e.target.value || null }))
                }
                className={inputClass()}
                placeholder="Weekly, First Sunday..."
              />
            </div>
          </div>

          {/* Location */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Venue
              </label>
              <input
                type="text"
                value={form.venue ?? ""}
                onChange={(e) => updateForm((p) => ({ ...p, venue: e.target.value || null }))}
                className={inputClass("venue")}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                City
              </label>
              <input
                type="text"
                value={form.city ?? ""}
                onChange={(e) => updateForm((p) => ({ ...p, city: e.target.value || null }))}
                className={inputClass()}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Full Address
              </label>
              <input
                type="text"
                value={form.address ?? ""}
                onChange={(e) => updateForm((p) => ({ ...p, address: e.target.value || null }))}
                className={inputClass()}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Map Link
              </label>
              <input
                type="url"
                value={form.mapLink ?? ""}
                onChange={(e) => updateForm((p) => ({ ...p, mapLink: e.target.value || null }))}
                className={inputClass()}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Website
              </label>
              <input
                type="url"
                value={form.website ?? ""}
                onChange={(e) => updateForm((p) => ({ ...p, website: e.target.value || null }))}
                className={inputClass()}
              />
            </div>
          </div>

          {/* Contacts */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Contact Persons
              </span>
              <button
                type="button"
                onClick={() =>
                  updateForm((p) => ({
                    ...p,
                    contacts: [...p.contacts, { name: "", role: "", phone: "", email: "" }],
                  }))
                }
                className="tap-target inline-flex items-center gap-1 rounded-lg bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 px-2.5 py-1 text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Contact
              </button>
            </div>
            {form.contacts.map((c, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center border-t border-slate-200 dark:border-slate-800 pt-2"
              >
                <input
                  type="text"
                  value={c.name}
                  placeholder="Name"
                  onChange={(e) => {
                    const next: ContactPerson[] = [...form.contacts];
                    next[idx] = { ...next[idx], name: e.target.value };
                    updateForm((p) => ({ ...p, contacts: next }));
                  }}
                  className={inputClass("contacts")}
                />
                <input
                  type="text"
                  value={c.role ?? ""}
                  placeholder="Role"
                  onChange={(e) => {
                    const next = [...form.contacts];
                    next[idx] = { ...next[idx], role: e.target.value || null };
                    updateForm((p) => ({ ...p, contacts: next }));
                  }}
                  className={inputClass()}
                />
                <input
                  type="text"
                  value={c.phone ?? ""}
                  placeholder="Phone"
                  onChange={(e) => {
                    const next = [...form.contacts];
                    next[idx] = { ...next[idx], phone: e.target.value || null };
                    updateForm((p) => ({ ...p, contacts: next }));
                  }}
                  className={inputClass()}
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="email"
                    value={c.email ?? ""}
                    placeholder="Email"
                    onChange={(e) => {
                      const next = [...form.contacts];
                      next[idx] = { ...next[idx], email: e.target.value || null };
                      updateForm((p) => ({ ...p, contacts: next }));
                    }}
                    className={inputClass()}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateForm((p) => ({
                        ...p,
                        contacts: p.contacts.filter((_, i) => i !== idx),
                      }))
                    }
                    className="tap-target shrink-0 flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 px-2"
                    aria-label="Remove contact"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Fees / Payment / Dress Code / Requirements */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Fees / Donation Amounts
              </label>
              <input
                type="text"
                value={form.fees ?? ""}
                onChange={(e) => updateForm((p) => ({ ...p, fees: e.target.value || null }))}
                className={inputClass("fees")}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Payment Details (Bank / E-Wallet)
              </label>
              <input
                type="text"
                value={form.paymentInfo ?? ""}
                onChange={(e) =>
                  updateForm((p) => ({ ...p, paymentInfo: e.target.value || null }))
                }
                className={inputClass("paymentDetails")}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Dress Code
              </label>
              <input
                type="text"
                value={form.dressCode ?? ""}
                onChange={(e) => updateForm((p) => ({ ...p, dressCode: e.target.value || null }))}
                className={inputClass()}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Requirements
              </label>
              <input
                type="text"
                value={form.requirements ?? ""}
                onChange={(e) =>
                  updateForm((p) => ({ ...p, requirements: e.target.value || null }))
                }
                className={inputClass()}
              />
            </div>
          </div>

          {/* Topics, Sponsors, Social Links */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 space-y-2">
              <span className="text-xs font-semibold text-slate-500">Topics / Tags</span>
              <div className="flex flex-wrap gap-1.5">
                {form.topics.map((t, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-200 px-2.5 py-0.5 text-xs font-medium"
                  >
                    #{t}
                    <button
                      type="button"
                      onClick={() =>
                        updateForm((p) => ({
                          ...p,
                          topics: p.topics.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label={`Remove topic ${t}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newTopic.trim()) {
                      e.preventDefault();
                      updateForm((p) => ({
                        ...p,
                        topics: Array.from(new Set([...p.topics, newTopic.trim()])),
                      }));
                      setNewTopic("");
                    }
                  }}
                  placeholder="Add topic"
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-base bg-white dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newTopic.trim()) return;
                    updateForm((p) => ({
                      ...p,
                      topics: Array.from(new Set([...p.topics, newTopic.trim()])),
                    }));
                    setNewTopic("");
                  }}
                  className="rounded-lg bg-slate-200 dark:bg-slate-700 px-2.5 text-xs font-semibold"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 space-y-2">
              <span className="text-xs font-semibold text-slate-500">Sponsors</span>
              <div className="flex flex-wrap gap-1.5">
                {form.sponsors.map((s, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs"
                  >
                    {s}
                    <button
                      type="button"
                      onClick={() =>
                        updateForm((p) => ({
                          ...p,
                          sponsors: p.sponsors.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label={`Remove sponsor ${s}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={newSponsor}
                  onChange={(e) => setNewSponsor(e.target.value)}
                  placeholder="Add sponsor"
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-base bg-white dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newSponsor.trim()) return;
                    updateForm((p) => ({
                      ...p,
                      sponsors: [...p.sponsors, newSponsor.trim()],
                    }));
                    setNewSponsor("");
                  }}
                  className="rounded-lg bg-slate-200 dark:bg-slate-700 px-2.5 text-xs font-semibold"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 space-y-2">
              <span className="text-xs font-semibold text-slate-500">Social Links</span>
              <div className="flex flex-wrap gap-1.5">
                {form.socialLinks.map((s, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs max-w-full truncate"
                  >
                    {s}
                    <button
                      type="button"
                      onClick={() =>
                        updateForm((p) => ({
                          ...p,
                          socialLinks: p.socialLinks.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label="Remove social link"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={newSocial}
                  onChange={(e) => setNewSocial(e.target.value)}
                  placeholder="Add URL / handle"
                  className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-base bg-white dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newSocial.trim()) return;
                    updateForm((p) => ({
                      ...p,
                      socialLinks: [...p.socialLinks, newSocial.trim()],
                    }));
                    setNewSocial("");
                  }}
                  className="rounded-lg bg-slate-200 dark:bg-slate-700 px-2.5 text-xs font-semibold"
                >
                  Add
                </button>
              </div>
            </div>
          </div>

          {/* Agenda & Notes & Raw Text */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Agenda / Program
            </label>
            <textarea
              rows={3}
              value={form.agenda ?? ""}
              onChange={(e) => updateForm((p) => ({ ...p, agenda: e.target.value || null }))}
              className={inputClass("agenda")}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={form.notes ?? ""}
              onChange={(e) => updateForm((p) => ({ ...p, notes: e.target.value || null }))}
              className={inputClass()}
            />
          </div>

          {form.rawText && (
            <details className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
              <summary className="text-xs font-semibold text-slate-500 cursor-pointer">
                Raw OCR Transcript
              </summary>
              <textarea
                rows={4}
                value={form.rawText}
                onChange={(e) =>
                  updateForm((p) => ({ ...p, rawText: e.target.value || null }))
                }
                className="mt-2 w-full rounded-lg border border-slate-300 dark:border-slate-700 p-2 text-sm bg-white dark:bg-slate-900"
              />
            </details>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={onCancel}
          className="tap-target rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="tap-target inline-flex items-center gap-2 rounded-xl bg-blue-600 text-white px-5 py-2.5 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
        >
          <CheckCircle2 className="w-4 h-4" />
          {saving ? "Saving..." : submitLabel || (mode === "review" ? "Confirm & Save" : "Save Changes")}
        </button>
      </div>
    </form>
  );
}
