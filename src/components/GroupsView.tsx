"use client";

import React, { useMemo, useState } from "react";
import { GitMerge, Plus, Trash2, Filter, Download, Edit3, Sparkles } from "lucide-react";
import { findDuplicateGroupCandidates, pickGroupColor } from "@/lib/fuzzy";
import type { Group, SolicitRecord } from "@/types/models";

interface GroupsViewProps {
  groups: Group[];
  records: SolicitRecord[];
  onSaveGroup: (group: Group) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
  onMergeGroups: (sourceId: string, targetId: string) => Promise<void>;
  onFilterByGroup: (groupId: string) => void;
  onExportGroup: (group: Group) => void;
}

export function GroupsView({
  groups,
  records,
  onSaveGroup,
  onDeleteGroup,
  onMergeGroups,
  onFilterByGroup,
  onExportGroup,
}: GroupsViewProps) {
  const [newGroupName, setNewGroupName] = useState("");
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [mergeSource, setMergeSource] = useState<string>("");
  const [mergeTarget, setMergeTarget] = useState<string>("");

  const counts = useMemo(() => {
    const map = new Map<string, { active: number; archived: number }>();
    for (const r of records) {
      if (r.deletedAt || !r.groupId) continue;
      const cur = map.get(r.groupId) ?? { active: 0, archived: 0 };
      if (r.lifecycle === "active") cur.active += 1;
      else cur.archived += 1;
      map.set(r.groupId, cur);
    }
    return map;
  }, [records]);

  const duplicatePairs = useMemo(() => findDuplicateGroupCandidates(groups), [groups]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newGroupName.trim();
    if (!name) return;
    const now = new Date().toISOString();
    await onSaveGroup({
      id: crypto.randomUUID(),
      name,
      aliases: [],
      color: pickGroupColor(name),
      usualVenue: null,
      typicalContact: null,
      dateFormatPref: "auto",
      createdAt: now,
      updatedAt: now,
    });
    setNewGroupName("");
  };

  return (
    <div className="space-y-4">
      {/* Create Group */}
      <form
        onSubmit={handleCreate}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap gap-2 items-center"
      >
        <input
          type="text"
          value={newGroupName}
          onChange={(e) => setNewGroupName(e.target.value)}
          placeholder="Add new organization, church, school, or sponsor group..."
          className="w-full sm:w-auto flex-1 min-w-0 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2.5 bg-white dark:bg-slate-950"
        />
        <button
          type="submit"
          disabled={!newGroupName.trim()}
          className="tap-target w-full sm:w-auto justify-center inline-flex items-center gap-1.5 rounded-xl bg-blue-600 text-white px-4 py-2.5 text-sm font-semibold disabled:opacity-40"
        >
          <Plus className="w-4 h-4" />
          Add Group
        </button>
      </form>

      {/* Suggested Fuzzy Duplicate Merges */}
      {duplicatePairs.length > 0 && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
            <Sparkles className="w-4 h-4" />
            Possible Duplicate Groups Detected
          </div>
          <div className="space-y-2">
            {duplicatePairs.map(({ a, b, score }) => (
              <div
                key={`${a.id}_${b.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white dark:bg-slate-900 p-2.5 border border-amber-200 dark:border-amber-900 text-xs"
              >
                <span>
                  <strong>{a.name}</strong> &amp; <strong>{b.name}</strong> (
                  {Math.round(score * 100)}% match)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void onMergeGroups(b.id, a.id)}
                    className="rounded-lg bg-amber-600 text-white px-2.5 py-1 font-semibold"
                  >
                    Merge into &ldquo;{a.name}&rdquo;
                  </button>
                  <button
                    type="button"
                    onClick={() => void onMergeGroups(a.id, b.id)}
                    className="rounded-lg bg-slate-800 text-white px-2.5 py-1 font-semibold"
                  >
                    Merge into &ldquo;{b.name}&rdquo;
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manual Merge Tool */}
      {groups.length >= 2 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap gap-2 items-center">
          <GitMerge className="w-4 h-4 text-slate-500" />
          <span className="text-xs font-bold uppercase text-slate-500">Manual Merge:</span>
          <select
            value={mergeSource}
            onChange={(e) => setMergeSource(e.target.value)}
            className="w-full sm:w-auto min-w-0 max-w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 bg-white dark:bg-slate-950"
          >
            <option value="">Source group (will be merged)...</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500">into</span>
          <select
            value={mergeTarget}
            onChange={(e) => setMergeTarget(e.target.value)}
            className="w-full sm:w-auto min-w-0 max-w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 bg-white dark:bg-slate-950"
          >
            <option value="">Target group (kept)...</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!mergeSource || !mergeTarget || mergeSource === mergeTarget}
            onClick={async () => {
              await onMergeGroups(mergeSource, mergeTarget);
              setMergeSource("");
              setMergeTarget("");
            }}
            className="tap-target rounded-xl bg-slate-800 dark:bg-slate-700 text-white px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
          >
            Merge Groups
          </button>
        </div>
      )}

      {/* Group Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {groups.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
            No groups yet. Groups are created automatically as you scan notices, or you can add
            one above.
          </div>
        ) : (
          groups.map((g) => {
            const c = counts.get(g.id) ?? { active: 0, archived: 0 };
            return (
              <div
                key={g.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                style={{ borderLeft: `5px solid ${g.color}` }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-bold text-base truncate">{g.name}</h3>
                    <p className="text-xs text-slate-500">
                      {c.active} active · {c.archived} archived
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditingGroup(g)}
                      className="tap-target flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 px-2"
                      aria-label={`Edit ${g.name}`}
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteGroup(g.id)}
                      className="tap-target flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 px-2"
                      aria-label={`Delete ${g.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {(g.aliases.length > 0 || g.usualVenue || g.dateFormatPref !== "auto") && (
                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                    {g.aliases.length > 0 && <p>Aliases: {g.aliases.join(", ")}</p>}
                    {g.usualVenue && <p>Usual venue: {g.usualVenue}</p>}
                    {g.dateFormatPref && g.dateFormatPref !== "auto" && (
                      <p>Date format: {g.dateFormatPref}</p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onFilterByGroup(g.id)}
                    className="rounded-xl bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Filter className="w-3.5 h-3.5" />
                    View Records
                  </button>
                  <button
                    type="button"
                    onClick={() => onExportGroup(g)}
                    disabled={c.active + c.archived === 0}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Group
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Edit Group Profile Modal */}
      {editingGroup && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-5 space-y-3 border border-slate-200 dark:border-slate-800 shadow-xl">
            <h3 className="font-bold text-base">Edit Group Profile</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Name</label>
              <input
                type="text"
                value={editingGroup.name}
                onChange={(e) =>
                  setEditingGroup({ ...editingGroup, name: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Accent Color
                </label>
                <input
                  type="color"
                  value={editingGroup.color}
                  onChange={(e) =>
                    setEditingGroup({ ...editingGroup, color: e.target.value })
                  }
                  className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Date Preference
                </label>
                <select
                  value={editingGroup.dateFormatPref || "auto"}
                  onChange={(e) =>
                    setEditingGroup({
                      ...editingGroup,
                      dateFormatPref: e.target.value as "auto" | "MM/DD" | "DD/MM",
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-2 py-2 bg-white dark:bg-slate-950"
                >
                  <option value="auto">Auto</option>
                  <option value="MM/DD">MM/DD</option>
                  <option value="DD/MM">DD/MM</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Aliases (comma-separated)
              </label>
              <input
                type="text"
                value={editingGroup.aliases.join(", ")}
                onChange={(e) =>
                  setEditingGroup({
                    ...editingGroup,
                    aliases: e.target.value
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Usual Venue
              </label>
              <input
                type="text"
                value={editingGroup.usualVenue || ""}
                onChange={(e) =>
                  setEditingGroup({
                    ...editingGroup,
                    usualVenue: e.target.value || null,
                  })
                }
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Typical Contact Name
                </label>
                <input
                  type="text"
                  value={editingGroup.typicalContact?.name || ""}
                  onChange={(e) =>
                    setEditingGroup({
                      ...editingGroup,
                      typicalContact: e.target.value
                        ? {
                            ...(editingGroup.typicalContact ?? { name: "" }),
                            name: e.target.value,
                          }
                        : null,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Typical Contact Phone/Email
                </label>
                <input
                  type="text"
                  value={editingGroup.typicalContact?.phone || ""}
                  onChange={(e) =>
                    setEditingGroup({
                      ...editingGroup,
                      typicalContact: editingGroup.typicalContact
                        ? {
                            ...editingGroup.typicalContact,
                            phone: e.target.value || null,
                          }
                        : { name: "Primary Contact", phone: e.target.value || null },
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingGroup(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onSaveGroup({
                    ...editingGroup,
                    updatedAt: new Date().toISOString(),
                  });
                  setEditingGroup(null);
                }}
                className="rounded-xl bg-blue-600 text-white px-4 py-2 text-xs font-semibold"
              >
                Save Group
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
