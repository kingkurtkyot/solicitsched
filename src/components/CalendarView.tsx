"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react";
import {
  buildICS,
  formatDateDisplay,
  formatTimeDisplay,
  pad2,
  splitISO,
} from "@/lib/dates";
import { shareOrDownloadBlob } from "@/lib/exportEngine";
import { findConflictingRecordIds } from "@/lib/filters";
import type { DateFormatPref, Group, SolicitRecord } from "@/types/models";

interface CalendarViewProps {
  records: SolicitRecord[]; // all non-deleted records (active + archived)
  groupsById: Map<string, Group>;
  dateFormat: DateFormatPref;
  onSelectRecord: (record: SolicitRecord) => void;
}

type CalMode = "month" | "week" | "agenda";

function toYMD(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function CalendarView({
  records,
  groupsById,
  dateFormat,
  onSelectRecord,
}: CalendarViewProps) {
  const [calMode, setCalMode] = useState<CalMode>("month");
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [selectedDayKey, setSelectedDayKey] = useState(() => toYMD(new Date()));
  const [showArchived, setShowArchived] = useState(false);

  const visibleRecords = useMemo(() => {
    return records.filter((r) => {
      if (r.deletedAt) return false;
      if (!showArchived && r.lifecycle !== "active") return false;
      return true;
    });
  }, [records, showArchived]);

  const scheduled = useMemo(
    () => visibleRecords.filter((r) => Boolean(splitISO(r.startISO).date)),
    [visibleRecords]
  );

  const unscheduled = useMemo(
    () => visibleRecords.filter((r) => !splitISO(r.startISO).date),
    [visibleRecords]
  );

  const conflictIds = useMemo(
    () => findConflictingRecordIds(scheduled.filter((r) => r.lifecycle === "active")),
    [scheduled]
  );

  const eventsByDay = useMemo(() => {
    const map = new Map<string, SolicitRecord[]>();
    for (const r of scheduled) {
      const start = splitISO(r.startISO).date;
      const end = splitISO(r.endISO).date || start;
      if (!start) continue;

      const cur = new Date(`${start}T00:00:00`);
      const endDt = new Date(`${end}T00:00:00`);
      let guard = 0;
      while (cur <= endDt && guard < 60) {
        const key = toYMD(cur);
        const list = map.get(key) ?? [];
        list.push(r);
        map.set(key, list);
        cur.setDate(cur.getDate() + 1);
        guard += 1;
      }
    }
    return map;
  }, [scheduled]);

  const monthDays = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = first.getDay();
    const gridStart = new Date(year, month, 1 - startOffset);
    const cells: Date[] = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      cells.push(d);
    }
    return cells;
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const start = new Date(cursorDate);
    start.setDate(cursorDate.getDate() - cursorDate.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursorDate]);

  const navigate = (delta: number) => {
    const next = new Date(cursorDate);
    if (calMode === "month") next.setMonth(next.getMonth() + delta);
    else if (calMode === "week") next.setDate(next.getDate() + delta * 7);
    else next.setMonth(next.getMonth() + delta);
    setCursorDate(next);
  };

  const handleExportICS = async () => {
    const ics = buildICS(scheduled, groupsById);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    await shareOrDownloadBlob(blob, "solicitsched-calendar.ics");
  };

  const todayStr = toYMD(new Date());

  const renderChip = (r: SolicitRecord) => {
    const grp = r.groupId ? groupsById.get(r.groupId) : null;
    const color = grp?.color || (r.kind === "solicit" ? "#7c3aed" : "#2563eb");
    const isArchived = r.lifecycle !== "active";
    const isConflict = conflictIds.has(r.id);
    const timeStr = !r.allDay ? formatTimeDisplay(r.startISO) : "";

    return (
      <button
        key={r.id}
        type="button"
        onClick={() => onSelectRecord(r)}
        style={{ borderLeft: `3px solid ${isArchived ? "#94a3b8" : color}` }}
        className={`w-full text-left rounded-md px-1.5 py-1 text-[11px] leading-tight truncate transition ${
          isArchived
            ? "bg-slate-100 dark:bg-slate-800/70 text-slate-400 opacity-70"
            : isConflict
              ? "bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-200 ring-1 ring-red-400"
              : "bg-blue-50/70 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-blue-100 dark:hover:bg-slate-700"
        }`}
        title={`${r.title}${isConflict ? " (Time conflict)" : ""}`}
      >
        {isConflict && <AlertTriangle className="inline w-3 h-3 mr-0.5 text-red-600" />}
        {timeStr && <span className="font-semibold mr-1">{timeStr}</span>}
        <span className="font-medium">{r.title}</span>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="tap-target flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 px-2.5"
            aria-label="Previous period"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setCursorDate(new Date())}
            className="tap-target rounded-xl border border-slate-300 dark:border-slate-700 px-3 text-xs font-semibold"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => navigate(1)}
            className="tap-target flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 px-2.5"
            aria-label="Next period"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <h2 className="text-sm sm:text-base font-bold ml-1">
            {new Intl.DateTimeFormat(undefined, {
              month: "long",
              year: "numeric",
            }).format(cursorDate)}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded"
            />
            Show archived
          </label>

          <button
            type="button"
            onClick={handleExportICS}
            disabled={scheduled.length === 0}
            className="tap-target inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
          >
            <CalendarPlus className="w-4 h-4" />
            Export .ics
          </button>

          <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
            {(["month", "week", "agenda"] as CalMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setCalMode(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                  calMode === m
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      {conflictIds.size > 0 && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Overlapping event times detected (highlighted in red).
        </div>
      )}

      {/* Month View */}
      {calMode === "month" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 text-center text-[11px] sm:text-xs font-bold text-slate-500 py-2">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 auto-rows-fr">
              {monthDays.map((day) => {
                const key = toYMD(day);
                const inMonth = day.getMonth() === cursorDate.getMonth();
                const isToday = key === todayStr;
                const isSelected = key === selectedDayKey;
                const items = eventsByDay.get(key) ?? [];
                return (
                  <div
                    key={key}
                    onClick={() => setSelectedDayKey(key)}
                    className={`min-w-0 overflow-hidden min-h-[60px] sm:min-h-[110px] border-b border-r border-slate-200 dark:border-slate-800 p-1 space-y-1 cursor-pointer transition ${
                      !inMonth ? "bg-slate-50/70 dark:bg-slate-950/40 opacity-60" : ""
                    } ${isSelected ? "ring-2 ring-inset ring-blue-500 bg-blue-50/30 dark:bg-blue-950/20" : ""}`}
                  >
                    <div className="flex justify-between items-center px-0.5 sm:px-1">
                      <span
                        className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                          isToday ? "bg-blue-600 text-white" : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {day.getDate()}
                      </span>
                      {items.length > 0 && (
                        <span className="hidden sm:inline text-[10px] text-slate-400">
                          {items.length}
                        </span>
                      )}
                    </div>

                    {/* Mobile compact event dots */}
                    {items.length > 0 && (
                      <div className="flex sm:hidden flex-wrap gap-1 justify-center pt-0.5">
                        {items.slice(0, 4).map((r) => {
                          const grp = r.groupId ? groupsById.get(r.groupId) : null;
                          const color =
                            r.lifecycle !== "active"
                              ? "#94a3b8"
                              : conflictIds.has(r.id)
                                ? "#dc2626"
                                : grp?.color || (r.kind === "solicit" ? "#b45309" : "#2563eb");
                          return (
                            <span
                              key={r.id}
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                          );
                        })}
                      </div>
                    )}

                    {/* Tablet/Desktop event chips */}
                    <div className="hidden sm:block space-y-1">
                      {items.slice(0, 3).map(renderChip)}
                    </div>
                    {items.length > 3 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCalMode("agenda");
                        }}
                        className="hidden sm:inline text-[10px] font-semibold text-blue-600 px-1"
                      >
                        +{items.length - 3} more
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mobile Selected Day Agenda */}
          <div className="sm:hidden bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Events on {formatDateDisplay(selectedDayKey, dateFormat)}
            </h3>
            {(eventsByDay.get(selectedDayKey) ?? []).length === 0 ? (
              <p className="text-xs text-slate-400">No scheduled events on this date.</p>
            ) : (
              <div className="space-y-1.5">
                {(eventsByDay.get(selectedDayKey) ?? []).map(renderChip)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Week View */}
      {calMode === "week" && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
          {weekDays.map((day) => {
            const key = toYMD(day);
            const isToday = key === todayStr;
            const items = eventsByDay.get(key) ?? [];
            return (
              <div
                key={key}
                className={`rounded-2xl border p-2.5 space-y-2 bg-white dark:bg-slate-900 ${
                  isToday
                    ? "border-blue-500 ring-1 ring-blue-500"
                    : "border-slate-200 dark:border-slate-800"
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5">
                  <span className="text-xs font-bold uppercase text-slate-500">
                    {new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(day)}
                  </span>
                  <span className="text-sm font-extrabold">{day.getDate()}</span>
                </div>
                {items.length === 0 ? (
                  <p className="text-xs text-slate-400">No items</p>
                ) : (
                  <div className="space-y-1.5">{items.map(renderChip)}</div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Agenda View */}
      {calMode === "agenda" && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800">
          {scheduled.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">
              No scheduled events or deadlines yet.
            </p>
          ) : (
            [...scheduled]
              .sort((a, b) => (a.startISO || "").localeCompare(b.startISO || ""))
              .map((r) => {
                const grp = r.groupId ? groupsById.get(r.groupId) : null;
                const color = grp?.color || "#2563eb";
                const isConflict = conflictIds.has(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onSelectRecord(r)}
                    className={`w-full text-left p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                      r.lifecycle !== "active" ? "opacity-60" : ""
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="font-bold text-sm truncate">{r.title}</span>
                        {isConflict && (
                          <span className="text-[10px] font-bold bg-red-100 text-red-700 px-2 py-0.5 rounded-full">
                            Conflict
                          </span>
                        )}
                        {r.lifecycle !== "active" && (
                          <span className="text-[10px] font-semibold bg-slate-200 dark:bg-slate-700 px-2 py-0.5 rounded-full">
                            {r.lifecycle}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate">
                        Organized by: {grp?.name || r.organizerName || "Unspecified"}
                        {r.venue ? ` · ${r.venue}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right text-xs font-semibold text-slate-700 dark:text-slate-300">
                      <div>{formatDateDisplay(r.startISO, dateFormat)}</div>
                      {!r.allDay && (
                        <div className="text-slate-500">{formatTimeDisplay(r.startISO)}</div>
                      )}
                    </div>
                  </button>
                );
              })
          )}
        </div>
      )}

      {/* Unscheduled Tray */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber-600" />
          <h3 className="text-sm font-bold">
            Unscheduled Tray ({unscheduled.length})
          </h3>
        </div>
        {unscheduled.length === 0 ? (
          <p className="text-xs text-slate-500">
            All visible records have dates assigned.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {unscheduled.map((r) => {
              const grp = r.groupId ? groupsById.get(r.groupId) : null;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectRecord(r)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <p className="text-sm font-semibold truncate">{r.title}</p>
                  <p className="text-xs text-slate-500 truncate">
                    Organized by: {grp?.name || r.organizerName || "Unspecified"}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
