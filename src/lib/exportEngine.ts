"use client";

import { jsPDF } from "jspdf";
import JSZip from "jszip";
import { domToCanvas } from "modern-screenshot";
import {
  formatDateDisplay,
  formatDateTimeRange,
  formatTimeDisplay,
  parseLocalDateTime,
  splitISO,
} from "@/lib/dates";
import { getImageDataUrl } from "@/lib/db";
import {
  getUsableBodyHeight,
  paginateMeasuredCards,
  PAPER_SPECS,
  type ExportPagePlan,
  type MeasuredCard,
  type MeasuredSection,
} from "@/lib/exportPagination";
import type { DateFormatPref, Group, SolicitRecord } from "@/types/models";

export interface ExportOptions {
  format: "pdf" | "png";
  layout: "card" | "compact" | "calendar";
  includeThumbnail: boolean;
  paperSize: "a4" | "letter";
  title: string;
  dateFormat: DateFormatPref;
  onePerPage?: boolean;
}

export interface ExportResult {
  format: "pdf" | "png";
  pdfBlob?: Blob;
  pngBlobs?: Array<{ filename: string; blob: Blob }>;
  zipBlob?: Blob;
  pageCount: number;
  previewDataUrls: string[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function splitLongTextChunks(text: string, maxChars = 360): string[] {
  const normalized = text.trim();
  if (normalized.length <= maxChars) return [normalized];

  const chunks: string[] = [];
  const paragraphs = normalized.split(/\n+/);
  let current = "";

  const flushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = "";
    }
  };

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      if (current && current.length + para.length + 1 > maxChars) {
        flushCurrent();
      }
      current = current ? `${current}\n${para}` : para;
      continue;
    }
    // Split very long single paragraphs on word boundaries
    const words = para.split(/\s+/);
    for (const w of words) {
      if (current && current.length + w.length + 1 > maxChars) {
        flushCurrent();
      }
      current = current ? `${current} ${w}` : w;
    }
    flushCurrent();
  }
  flushCurrent();
  return chunks.length > 0 ? chunks : [normalized];
}

function buildSectionBlocks(
  record: SolicitRecord,
  dateFormat: DateFormatPref
): Array<{ id: string; html: string }> {
  const sections: Array<{ id: string; html: string }> = [];
  const wrapStyle = "min-width:0;overflow-wrap:break-word;word-break:normal;";

  if (record.summary) {
    const summaryChunks = splitLongTextChunks(record.summary, 420);
    summaryChunks.forEach((chunk, idx) => {
      sections.push({
        id: idx === 0 ? "summary" : `summary_${idx}`,
        html: `<div data-sec="${idx === 0 ? "summary" : `summary_${idx}`}" style="${wrapStyle}font-size:12.5px;line-height:1.45;color:#1e293b;">
          ${
            idx === 0
              ? `<span style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;letter-spacing:0.04em;display:block;margin-bottom:2px;">Summary</span>`
              : ""
          }${escapeHtml(chunk)}
        </div>`,
      });
    });
  }

  // Schedule & location grid
  const metaItems: string[] = [];
  if (record.startISO) {
    metaItems.push(
      `<div style="${wrapStyle}"><strong>📅 Date & Time:</strong> ${escapeHtml(
        formatDateTimeRange(record, dateFormat)
      )}</div>`
    );
  }
  if (record.rsvpDeadlineISO) {
    metaItems.push(
      `<div style="${wrapStyle}"><strong>⏳ Deadline / RSVP:</strong> ${escapeHtml(
        formatDateDisplay(record.rsvpDeadlineISO, dateFormat)
      )}</div>`
    );
  }
  if (record.recurrence) {
    metaItems.push(
      `<div style="${wrapStyle}"><strong>🔁 Recurrence:</strong> ${escapeHtml(
        record.recurrence
      )}</div>`
    );
  }
  const locationParts = [record.venue, record.address, record.city].filter(Boolean);
  if (locationParts.length > 0) {
    metaItems.push(
      `<div style="${wrapStyle}"><strong>📍 Location:</strong> ${escapeHtml(
        locationParts.join(", ")
      )}</div>`
    );
  }
  if (record.mapLink) {
    metaItems.push(
      `<div style="${wrapStyle}overflow-wrap:anywhere;"><strong>🗺️ Map:</strong> ${escapeHtml(
        record.mapLink
      )}</div>`
    );
  }

  if (metaItems.length > 0) {
    sections.push({
      id: "schedule_location",
      html: `<div data-sec="schedule_location" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;font-size:12px;line-height:1.4;color:#0f172a;">
        ${metaItems.join("")}
      </div>`,
    });
  }

  // Contacts & Links
  if (record.contacts.length > 0 || record.website || record.socialLinks.length > 0) {
    const contactLines = record.contacts.map((c) => {
      const bits = [c.name];
      if (c.role) bits.push(`(${c.role})`);
      if (c.phone) bits.push(`📞 ${c.phone}`);
      if (c.email) bits.push(`✉️ ${c.email}`);
      return `<div style="${wrapStyle}">• ${escapeHtml(bits.join(" · "))}</div>`;
    });
    if (record.website) {
      contactLines.push(
        `<div style="min-width:0;overflow-wrap:anywhere;word-break:normal;">🌐 ${escapeHtml(record.website)}</div>`
      );
    }
    if (record.socialLinks.length > 0) {
      contactLines.push(
        `<div style="min-width:0;overflow-wrap:anywhere;word-break:normal;">🔗 ${escapeHtml(
          record.socialLinks.join(" | ")
        )}</div>`
      );
    }

    sections.push({
      id: "contacts",
      html: `<div data-sec="contacts" style="${wrapStyle}font-size:12px;line-height:1.45;color:#1e293b;">
        <span style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;letter-spacing:0.04em;display:block;margin-bottom:2px;">Contacts & Links</span>
        ${contactLines.join("")}
      </div>`,
    });
  }

  // Fees / Payment / Dress Code / Requirements / Sponsors
  const detailItems: string[] = [];
  if (record.fees) {
    detailItems.push(`<div><strong>💵 Fees / Amounts:</strong> ${escapeHtml(record.fees)}</div>`);
  }
  if (record.paymentInfo) {
    detailItems.push(
      `<div><strong>💳 Payment Details:</strong> ${escapeHtml(record.paymentInfo)}</div>`
    );
  }
  if (record.dressCode) {
    detailItems.push(`<div><strong>👔 Dress Code:</strong> ${escapeHtml(record.dressCode)}</div>`);
  }
  if (record.requirements) {
    detailItems.push(
      `<div><strong>📋 Requirements:</strong> ${escapeHtml(record.requirements)}</div>`
    );
  }
  if (record.sponsors.length > 0) {
    detailItems.push(
      `<div><strong>🤝 Sponsors:</strong> ${escapeHtml(record.sponsors.join(", "))}</div>`
    );
  }

  if (detailItems.length > 0) {
    sections.push({
      id: "logistics",
      html: `<div data-sec="logistics" style="display:flex;flex-direction:column;gap:4px;${wrapStyle}font-size:12px;line-height:1.45;color:#1e293b;">
        ${detailItems.join("")}
      </div>`,
    });
  }

  if (record.topics.length > 0) {
    sections.push({
      id: "topics",
      html: `<div data-sec="topics" style="display:flex;flex-wrap:wrap;gap:5px;min-width:0;">
        ${record.topics
          .map(
            (t) =>
              `<span style="background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;border-radius:999px;padding:2px 8px;font-size:10.5px;font-weight:600;max-width:100%;overflow-wrap:break-word;word-break:normal;">#${escapeHtml(
                t
              )}</span>`
          )
          .join("")}
      </div>`,
    });
  }

  if (record.agenda) {
    const agendaChunks = splitLongTextChunks(record.agenda, 420);
    agendaChunks.forEach((chunk, idx) => {
      const secId = idx === 0 ? "agenda" : `agenda_${idx}`;
      sections.push({
        id: secId,
        html: `<div data-sec="${secId}" style="${wrapStyle}font-size:12px;line-height:1.45;color:#1e293b;white-space:pre-wrap;">
          ${
            idx === 0
              ? `<span style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;letter-spacing:0.04em;display:block;margin-bottom:2px;">Agenda / Program</span>`
              : ""
          }${escapeHtml(chunk)}
        </div>`,
      });
    });
  }

  if (record.notes) {
    const notesChunks = splitLongTextChunks(record.notes, 420);
    notesChunks.forEach((chunk, idx) => {
      const secId = idx === 0 ? "notes" : `notes_${idx}`;
      sections.push({
        id: secId,
        html: `<div data-sec="${secId}" style="${wrapStyle}font-size:12px;line-height:1.45;color:#334155;white-space:pre-wrap;">
          ${
            idx === 0
              ? `<span style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;letter-spacing:0.04em;display:block;margin-bottom:2px;">Notes</span>`
              : ""
          }${escapeHtml(chunk)}
        </div>`,
      });
    });
  }

  return sections;
}

function buildCardHtml(params: {
  record: SolicitRecord;
  group: Group | null;
  thumbDataUrl: string | null;
  dateFormat: DateFormatPref;
  layout: "card" | "compact" | "calendar";
  continued: boolean;
  allowedSectionIds: string[] | null;
}): string {
  const { record, group, thumbDataUrl, dateFormat, layout, continued, allowedSectionIds } = params;
  const accent = group?.color || "#2563eb";
  const orgName = group?.name || record.organizerName || "Unspecified Organizer";
  const kindLabel = record.dualPurpose
    ? "Event + Solicitation"
    : record.kind === "solicit"
      ? "Solicitation"
      : "Schedule";
  const statusLabel =
    record.lifecycle !== "active"
      ? `${record.lifecycle.toUpperCase()}${record.archivedReason ? ` (${record.archivedReason})` : ""}`
      : record.status.toUpperCase();

  if (layout === "compact") {
    const contactsText = record.contacts
      .map((c) => [c.name, c.role, c.phone, c.email].filter(Boolean).join(" "))
      .join("; ");
    const location = [record.venue, record.address, record.city].filter(Boolean).join(", ");
    const extraBits: Array<{ id: string; text: string }> = [
      record.summary ? { id: "c_summary", text: record.summary } : null,
      record.rsvpDeadlineISO
        ? {
            id: "c_deadline",
            text: `⏳ Deadline: ${formatDateDisplay(record.rsvpDeadlineISO, dateFormat)}`,
          }
        : null,
      location ? { id: "c_loc", text: `📍 ${location}` } : null,
      contactsText ? { id: "c_contacts", text: `📞 ${contactsText}` } : null,
      record.website ? { id: "c_web", text: `🌐 ${record.website}` } : null,
      record.socialLinks.length
        ? { id: "c_social", text: `🔗 ${record.socialLinks.join(", ")}` }
        : null,
      record.fees ? { id: "c_fees", text: `💵 ${record.fees}` } : null,
      record.paymentInfo ? { id: "c_pay", text: `💳 ${record.paymentInfo}` } : null,
      record.dressCode ? { id: "c_dress", text: `👔 ${record.dressCode}` } : null,
      record.requirements ? { id: "c_req", text: `📋 Req: ${record.requirements}` } : null,
      record.sponsors.length
        ? { id: "c_sponsors", text: `🤝 Sponsors: ${record.sponsors.join(", ")}` }
        : null,
      record.topics.length ? { id: "c_topics", text: `🏷️ ${record.topics.join(", ")}` } : null,
      record.agenda ? { id: "c_agenda", text: `📋 Agenda: ${record.agenda}` } : null,
      record.notes ? { id: "c_notes", text: `📝 ${record.notes}` } : null,
    ].filter((x): x is { id: string; text: string } => Boolean(x));

    const visibleBits = allowedSectionIds
      ? extraBits.filter((b) => allowedSectionIds.includes(b.id))
      : extraBits;
    const showCompactThumb = Boolean(thumbDataUrl) && !continued;

    return `
      <div data-card-root="${record.id}" style="border:1px solid #cbd5e1;border-left:5px solid ${accent};border-radius:10px;background:#ffffff;padding:10px 12px;display:grid;grid-template-columns:${
      showCompactThumb ? "72px minmax(0,1fr)" : "minmax(0,1fr)"
    };gap:10px;box-sizing:border-box;width:100%;">
        ${
          showCompactThumb && thumbDataUrl
            ? `<div style="width:72px;height:72px;min-width:0;background:#f8fafc;border-radius:6px;border:1px solid #e2e8f0;padding:2px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;"><img src="${thumbDataUrl}" alt="" style="max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;display:block;" /></div>`
            : ""
        }
        <div style="min-width:0;display:flex;flex-direction:column;gap:4px;">
          <div data-card-header style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;min-width:0;">
            <div style="min-width:0;overflow-wrap:break-word;word-break:normal;">
              <div style="font-size:14px;font-weight:700;color:#0f172a;line-height:1.25;">${escapeHtml(
                record.title
              )}${continued ? ' <span style="color:#64748b;font-weight:500;">(continued)</span>' : ""}</div>
              <div style="font-size:11.5px;font-weight:600;color:${accent};margin-top:1px;">Organized by: ${escapeHtml(
      orgName
    )}${record.category ? ` · ${escapeHtml(record.category)}` : ""}</div>
            </div>
            <div style="flex-shrink:0;text-align:right;font-size:11px;font-weight:600;color:#334155;">
              ${escapeHtml(record.startISO ? formatDateTimeRange(record, dateFormat) : "Unscheduled")}
            </div>
          </div>
          ${visibleBits
            .map(
              (b) =>
                `<div data-sec="${b.id}" style="min-width:0;overflow-wrap:break-word;word-break:normal;font-size:11.5px;line-height:1.38;color:#334155;">${escapeHtml(
                  b.text
                )}</div>`
            )
            .join("")}
        </div>
      </div>
    `;
  }

  const allSections = buildSectionBlocks(record, dateFormat);
  const visibleSections = allowedSectionIds
    ? allSections.filter((s) => allowedSectionIds.includes(s.id))
    : allSections;

  const showThumb = Boolean(thumbDataUrl) && !continued;

  return `
    <div data-card-root="${record.id}" style="border:1px solid #cbd5e1;border-top:4px solid ${accent};border-radius:12px;background:#ffffff;padding:14px 16px;display:flex;flex-direction:column;gap:10px;box-sizing:border-box;width:100%;">
      <div data-card-header style="display:grid;grid-template-columns:${
        showThumb ? "minmax(0,1fr) 104px" : "minmax(0,1fr)"
      };gap:12px;align-items:start;min-width:0;">
        <div style="min-width:0;display:flex;flex-direction:column;gap:4px;">
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
            <span style="background:${accent}18;color:${accent};border:1px solid ${accent}44;border-radius:999px;padding:2px 8px;font-size:10px;font-weight:700;text-transform:uppercase;">${escapeHtml(
    kindLabel
  )}</span>
            ${
              record.category
                ? `<span style="background:#f1f5f9;color:#334155;border-radius:999px;padding:2px 8px;font-size:10px;font-weight:600;">${escapeHtml(
                    record.category
                  )}</span>`
                : ""
            }
            <span style="background:#f8fafc;color:#475569;border:1px solid #e2e8f0;border-radius:999px;padding:2px 8px;font-size:10px;font-weight:600;">${escapeHtml(
              statusLabel
            )}</span>
          </div>
          <div style="font-size:16.5px;font-weight:800;color:#0f172a;line-height:1.25;overflow-wrap:break-word;word-break:normal;">
            ${escapeHtml(record.title)}${
    continued
      ? ' <span style="font-size:13px;font-weight:600;color:#64748b;">(continued)</span>'
      : ""
  }
          </div>
          <div style="font-size:12.5px;font-weight:700;color:${accent};overflow-wrap:break-word;word-break:normal;">
            Organized by: ${escapeHtml(orgName)}
          </div>
        </div>
        ${
          showThumb && thumbDataUrl
            ? `<div style="width:104px;height:104px;min-width:0;background:#f8fafc;border-radius:8px;border:1px solid #cbd5e1;padding:3px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;"><img src="${thumbDataUrl}" alt="" style="max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;display:block;" /></div>`
            : ""
        }
      </div>
      ${visibleSections.map((s) => s.html).join("")}
    </div>
  `;
}

async function waitForImagesAndFonts(container: HTMLElement): Promise<void> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const imgs = Array.from(container.querySelectorAll("img"));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
      });
    })
  );
}

async function renderPageNodeToCanvas(node: HTMLElement): Promise<HTMLCanvasElement> {
  const rect = node.getBoundingClientRect();
  const scales = [2, 1.5, 1];
  let lastErr: unknown;

  for (const scale of scales) {
    // Enforce iOS canvas size cap (~4096x4096)
    if (rect.width * scale > 4096 || rect.height * scale > 4096) {
      continue;
    }
    try {
      const canvas = await domToCanvas(node, {
        scale,
        backgroundColor: "#ffffff",
      });
      return canvas;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error("Failed to render export page canvas.");
}

function createOffscreenHost(widthPx: number): HTMLDivElement {
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-10000px";
  host.style.top = "0";
  host.style.width = `${widthPx}px`;
  host.style.background = "#ffffff";
  host.style.color = "#0f172a";
  host.style.fontFamily =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  host.style.zIndex = "-1";
  host.style.pointerEvents = "none";
  document.body.appendChild(host);
  return host;
}

function buildPageShell(params: {
  title: string;
  generatedStr: string;
  pageNumber: number;
  totalPages: number;
  paperWidthPx: number;
  paperHeightPx: number;
  paddingPx: number;
  headerHeightPx: number;
  footerHeightPx: number;
  gutterPx: number;
  cardsHtml: string[];
}): HTMLDivElement {
  const page = document.createElement("div");
  page.style.width = `${params.paperWidthPx}px`;
  page.style.minHeight = `${params.paperHeightPx}px`;
  page.style.padding = `${params.paddingPx}px`;
  page.style.boxSizing = "border-box";
  page.style.background = "#ffffff";
  page.style.display = "flex";
  page.style.flexDirection = "column";
  page.style.justifyContent = "space-between";
  page.style.overflow = "visible";

  page.innerHTML = `
    <div style="min-height:${params.headerHeightPx}px;border-bottom:2px solid #e2e8f0;display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:10px;box-sizing:border-box;gap:12px;">
      <div style="min-width:0;overflow-wrap:break-word;word-break:normal;">
        <div style="font-size:18px;font-weight:800;color:#0f172a;line-height:1.2;">${escapeHtml(
          params.title
        )}</div>
        <div style="font-size:11px;color:#64748b;margin-top:2px;">SolicitSched Export · Generated ${escapeHtml(
          params.generatedStr
        )}</div>
      </div>
      <div style="font-size:11px;font-weight:700;color:#2563eb;flex-shrink:0;">
        Page ${params.pageNumber} of ${params.totalPages}
      </div>
    </div>
    <div style="flex:1;padding:12px 0;display:flex;flex-direction:column;gap:${params.gutterPx}px;min-height:0;">
      ${params.cardsHtml.join("")}
    </div>
    <div style="height:${params.footerHeightPx}px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center;font-size:10.5px;color:#64748b;">
      <span style="overflow-wrap:break-word;word-break:normal;">${escapeHtml(params.title)}</span>
      <span style="flex-shrink:0;">Page ${params.pageNumber} of ${params.totalPages}</span>
    </div>
  `;

  return page;
}

export async function generateExport(params: {
  records: SolicitRecord[];
  groupsById: Map<string, Group>;
  options: ExportOptions;
  onProgress?: (step: string, current: number, total: number) => void;
}): Promise<ExportResult> {
  const { records, groupsById, options, onProgress } = params;
  const paper = PAPER_SPECS[options.paperSize];
  const bodyWidth = paper.widthPx - paper.paddingPx * 2;
  const usableBodyHeight = getUsableBodyHeight(paper) - 36; // padding + safety buffer against clipping

  // Sort records chronologically for calendar layout
  const orderedRecords =
    options.layout === "calendar"
      ? [...records].sort((a, b) => (a.startISO || "9999").localeCompare(b.startISO || "9999"))
      : records;

  onProgress?.("Loading thumbnails...", 0, orderedRecords.length);

  // Preload thumbnails as data URLs in small batches
  const thumbMap = new Map<string, string>();
  if (options.includeThumbnail) {
    for (let i = 0; i < orderedRecords.length; i += 1) {
      const r = orderedRecords[i];
      const targetImgId = r.thumbId || r.imageId;
      if (targetImgId) {
        const dataUrl = await getImageDataUrl(targetImgId);
        if (dataUrl) thumbMap.set(r.id, dataUrl);
      }
    }
  }

  // Stage 1: Measure every card at fixed export width
  onProgress?.("Measuring layout...", 0, orderedRecords.length);
  const measureHost = createOffscreenHost(bodyWidth);
  const measuredCards: MeasuredCard[] = [];

  try {
    for (const r of orderedRecords) {
      const html = buildCardHtml({
        record: r,
        group: r.groupId ? groupsById.get(r.groupId) ?? null : null,
        thumbDataUrl: thumbMap.get(r.id) ?? null,
        dateFormat: options.dateFormat,
        layout: options.layout,
        continued: false,
        allowedSectionIds: null,
      });
      measureHost.innerHTML = html;
      await waitForImagesAndFonts(measureHost);
      const cardEl = measureHost.firstElementChild as HTMLElement | null;
      if (!cardEl) continue;

      const totalHeightPx = Math.ceil(cardEl.getBoundingClientRect().height);
      const headerEl = cardEl.querySelector("[data-card-header]") as HTMLElement | null;
      const headerHeightPx = headerEl
        ? Math.ceil(headerEl.getBoundingClientRect().height)
        : 60;
      const secEls = Array.from(cardEl.querySelectorAll("[data-sec]")) as HTMLElement[];
      const sections: MeasuredSection[] = secEls.map((el) => ({
        id: el.getAttribute("data-sec") || "sec",
        heightPx: Math.ceil(el.getBoundingClientRect().height),
      }));

      measuredCards.push({
        recordId: r.id,
        totalHeightPx,
        headerHeightPx,
        sections,
      });
    }
  } finally {
    measureHost.remove();
  }

  // Stage 2: Paginate deterministically
  const pages: ExportPagePlan[] = paginateMeasuredCards(
    measuredCards,
    usableBodyHeight,
    paper.gutterPx,
    Boolean(options.onePerPage)
  );

  const recordById = new Map(orderedRecords.map((r) => [r.id, r]));
  const generatedStr = new Date().toLocaleString();
  const totalPages = pages.length || 1;

  // Stage 3: Render each page individually to canvas
  const renderHost = createOffscreenHost(paper.widthPx);
  const previewDataUrls: string[] = [];
  const pngBlobs: Array<{ filename: string; blob: Blob }> = [];
  const pdf =
    options.format === "pdf"
      ? new jsPDF({
          orientation: "portrait",
          unit: "pt",
          format: options.paperSize,
        })
      : null;

  try {
    for (let i = 0; i < pages.length; i += 1) {
      onProgress?.(`Rendering page ${i + 1} of ${totalPages}...`, i + 1, totalPages);
      const plan = pages[i];
      const cardsHtml = plan.items
        .map((item) => {
          const r = recordById.get(item.recordId);
          if (!r) return "";
          return buildCardHtml({
            record: r,
            group: r.groupId ? groupsById.get(r.groupId) ?? null : null,
            thumbDataUrl: thumbMap.get(r.id) ?? null,
            dateFormat: options.dateFormat,
            layout: options.layout,
            continued: item.continued,
            allowedSectionIds: item.sectionIds,
          });
        })
        .filter(Boolean);

      const pageNode = buildPageShell({
        title: options.title || "SolicitSched Export",
        generatedStr,
        pageNumber: i + 1,
        totalPages,
        paperWidthPx: paper.widthPx,
        paperHeightPx: paper.heightPx,
        paddingPx: paper.paddingPx,
        headerHeightPx: paper.headerHeightPx,
        footerHeightPx: paper.footerHeightPx,
        gutterPx: paper.gutterPx,
        cardsHtml,
      });

      renderHost.innerHTML = "";
      renderHost.appendChild(pageNode);
      await waitForImagesAndFonts(pageNode);

      const canvas = await renderPageNodeToCanvas(pageNode);
      try {
        const previewUrl = canvas.toDataURL("image/png");
        previewDataUrls.push(previewUrl);

        if (pdf) {
          if (i > 0) pdf.addPage(options.paperSize, "portrait");
          const imgData = canvas.toDataURL("image/jpeg", 0.92);
          // Scale proportionally if page slightly exceeded paper height so text is never sliced
          const rawRatio = canvas.height / canvas.width;
          const paperRatio = paper.heightPt / paper.widthPt;
          if (rawRatio > paperRatio) {
            const fitWidth = paper.heightPt / rawRatio;
            const xOffset = (paper.widthPt - fitWidth) / 2;
            pdf.addImage(imgData, "JPEG", xOffset, 0, fitWidth, paper.heightPt);
          } else {
            pdf.addImage(imgData, "JPEG", 0, 0, paper.widthPt, paper.widthPt * rawRatio);
          }
        } else {
          const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error("PNG encoding failed."))),
              "image/png"
            );
          });
          pngBlobs.push({
            filename: `solicitsched-page-${String(i + 1).padStart(2, "0")}.png`,
            blob,
          });
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }

      // Yield between pages for iOS Safari memory stability
      await new Promise((r) => setTimeout(r, 25));
    }
  } finally {
    renderHost.remove();
  }

  if (pdf) {
    const pdfBlob = pdf.output("blob");
    return {
      format: "pdf",
      pdfBlob,
      pageCount: totalPages,
      previewDataUrls,
    };
  }

  let zipBlob: Blob | undefined;
  if (pngBlobs.length > 1) {
    const zip = new JSZip();
    for (const p of pngBlobs) {
      zip.file(p.filename, p.blob);
    }
    zipBlob = await zip.generateAsync({ type: "blob" });
  }

  return {
    format: "png",
    pngBlobs,
    zipBlob,
    pageCount: totalPages,
    previewDataUrls,
  };
}

/**
 * Generates a polished one-page Year Summary overview for the Archive views.
 */
export async function generateYearSummaryPDF(params: {
  yearLabel: string;
  totalArchived: number;
  byGroup: Array<{ name: string; count: number; color: string }>;
  byMonth: Array<{ month: string; count: number }>;
  paperSize: "a4" | "letter";
}): Promise<{ pdfBlob: Blob; previewUrl: string }> {
  const paper = PAPER_SPECS[params.paperSize];
  const host = createOffscreenHost(paper.widthPx);
  const generatedStr = new Date().toLocaleString();

  const summaryHtml = `
    <div style="display:flex;flex-direction:column;gap:14px;min-width:0;">
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;">
        <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:12px;">
          <div style="font-size:11px;font-weight:700;color:#1d4ed8;text-transform:uppercase;">Archive Scope</div>
          <div style="font-size:22px;font-weight:800;color:#0f172a;margin-top:4px;">${escapeHtml(
            params.yearLabel
          )}</div>
        </div>
        <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:12px;">
          <div style="font-size:11px;font-weight:700;color:#047857;text-transform:uppercase;">Total Archived</div>
          <div style="font-size:22px;font-weight:800;color:#0f172a;margin-top:4px;">${
            params.totalArchived
          }</div>
        </div>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;">
          <div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;">Groups Represented</div>
          <div style="font-size:22px;font-weight:800;color:#0f172a;margin-top:4px;">${
            params.byGroup.length
          }</div>
        </div>
      </div>

      <div style="border:1px solid #e2e8f0;border-radius:10px;padding:14px;">
        <div style="font-size:13px;font-weight:700;color:#0f172a;margin-bottom:8px;">Breakdown by Month</div>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;font-size:12px;">
          ${params.byMonth
            .map(
              (m) =>
                `<div style="background:#f8fafc;padding:6px 10px;border-radius:6px;display:flex;justify-content:space-between;"><span>${escapeHtml(
                  m.month
                )}</span><strong>${m.count}</strong></div>`
            )
            .join("")}
        </div>
      </div>

      <div style="border:1px solid #e2e8f0;border-radius:10px;padding:14px;">
        <div style="font-size:13px;font-weight:700;color:#0f172a;margin-bottom:8px;">Breakdown by Group</div>
        <div style="display:flex;flex-direction:column;gap:6px;font-size:12px;">
          ${params.byGroup
            .map(
              (g) =>
                `<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #f1f5f9;padding-bottom:4px;">
                  <span style="display:flex;align-items:center;gap:8px;min-width:0;overflow-wrap:anywhere;"><span style="width:10px;height:10px;border-radius:999px;background:${g.color};display:inline-block;"></span>${escapeHtml(
                  g.name
                )}</span>
                  <strong>${g.count}</strong>
                </div>`
            )
            .join("")}
        </div>
      </div>
    </div>
  `;

  try {
    const page = buildPageShell({
      title: `Archive Year Summary: ${params.yearLabel}`,
      generatedStr,
      pageNumber: 1,
      totalPages: 1,
      paperWidthPx: paper.widthPx,
      paperHeightPx: paper.heightPx,
      paddingPx: paper.paddingPx,
      headerHeightPx: paper.headerHeightPx,
      footerHeightPx: paper.footerHeightPx,
      gutterPx: paper.gutterPx,
      cardsHtml: [summaryHtml],
    });
    host.appendChild(page);
    await waitForImagesAndFonts(page);
    const canvas = await renderPageNodeToCanvas(page);
    try {
      const previewUrl = canvas.toDataURL("image/png");
      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "pt",
        format: params.paperSize,
      });
      pdf.addImage(
        canvas.toDataURL("image/jpeg", 0.92),
        "JPEG",
        0,
        0,
        paper.widthPt,
        paper.heightPt
      );
      return { pdfBlob: pdf.output("blob"), previewUrl };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    host.remove();
  }
}

/**
 * Generates ultra-clean mobile Share Cards (540px wide PNG per record),
 * optimized for instant OS share sheets (Messenger, WhatsApp, Viber, iOS Share).
 */
export async function generateMobileShareCards(params: {
  records: SolicitRecord[];
  groupsById: Map<string, Group>;
  includeThumbnail: boolean;
  dateFormat: DateFormatPref;
  onProgress?: (step: string, current: number, total: number) => void;
}): Promise<ExportResult> {
  const { records, groupsById, includeThumbnail, dateFormat, onProgress } = params;
  const CARD_WIDTH = 540;
  const host = createOffscreenHost(CARD_WIDTH);
  const pngBlobs: Array<{ filename: string; blob: Blob }> = [];
  const previewDataUrls: string[] = [];

  try {
    for (let i = 0; i < records.length; i += 1) {
      const r = records[i];
      onProgress?.(`Creating card ${i + 1} of ${records.length}...`, i + 1, records.length);

      const grp = r.groupId ? groupsById.get(r.groupId) ?? null : null;
      const orgName = grp?.name || r.organizerName || "SolicitSched";
      const tagRight =
        r.topics.length > 0
          ? `#${r.topics[0].replace(/\s+/g, "")}`
          : r.category || "";

      const bannerBg = r.dualPurpose
        ? "#1d4ed8"
        : r.kind === "solicit"
          ? "#b45309"
          : "#166534";
      const bannerText = r.dualPurpose
        ? "📅 EVENT + SOLICITATION"
        : r.kind === "solicit"
          ? "🤝 SOLICITATION REQUEST"
          : "📅 SCHEDULE EVENT";

      let thumbDataUrl: string | null = null;
      if (includeThumbnail && (r.thumbId || r.imageId)) {
        thumbDataUrl = await getImageDataUrl(r.thumbId || r.imageId);
      }

      const rows: Array<{ icon: string; label: string; value: string }> = [];

      if (r.startISO) {
        const dt = parseLocalDateTime(r.startISO, false);
        const weekday = dt
          ? new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(dt)
          : "";
        const dateStr = formatDateDisplay(r.startISO, dateFormat);
        rows.push({
          icon: "📅",
          label: "Date",
          value: weekday ? `${dateStr} (${weekday})` : dateStr,
        });

        if (!r.allDay && splitISO(r.startISO).time) {
          const tStart = formatTimeDisplay(r.startISO);
          const tEnd =
            r.endISO && !r.allDay && splitISO(r.endISO).time
              ? formatTimeDisplay(r.endISO)
              : "";
          rows.push({
            icon: "⏰",
            label: "Time",
            value: tEnd && tEnd !== tStart ? `${tStart} – ${tEnd}` : tStart,
          });
        }
      }

      if (r.rsvpDeadlineISO) {
        rows.push({
          icon: "⏳",
          label: "Deadline",
          value: formatDateDisplay(r.rsvpDeadlineISO, dateFormat),
        });
      }

      const location = [r.venue, r.address, r.city].filter(Boolean).join(", ");
      if (location) {
        rows.push({ icon: "📍", label: "Location", value: location });
      }

      const detailChunks = [r.summary, r.agenda, r.notes].filter(Boolean);
      if (detailChunks.length > 0) {
        rows.push({
          icon: "📄",
          label: "Details",
          value: detailChunks.join("\n\n"),
        });
      }

      if (r.fees) {
        rows.push({ icon: "💵", label: "Amount / Fees", value: r.fees });
      }
      if (r.paymentInfo) {
        rows.push({ icon: "💳", label: "Payment", value: r.paymentInfo });
      }
      if (r.dressCode) {
        rows.push({ icon: "👔", label: "Dress Code", value: r.dressCode });
      }
      if (r.requirements) {
        rows.push({ icon: "📋", label: "Requirements", value: r.requirements });
      }
      if (r.contacts.length > 0) {
        const contactLine = r.contacts
          .map((c) => [c.name, c.role, c.phone, c.email].filter(Boolean).join(" · "))
          .join("\n");
        rows.push({ icon: "📞", label: "Contact", value: contactLine });
      }
      if (r.sponsors.length > 0) {
        rows.push({ icon: "🤝", label: "Sponsors", value: r.sponsors.join(", ") });
      }
      if (r.website) {
        rows.push({ icon: "🌐", label: "Website", value: r.website });
      }

      const cardEl = document.createElement("div");
      cardEl.style.width = `${CARD_WIDTH}px`;
      cardEl.style.padding = "18px";
      cardEl.style.boxSizing = "border-box";
      cardEl.style.background = "#f1f5f9";

      cardEl.innerHTML = `
        <div style="background:#ffffff;border-radius:20px;padding:18px;box-shadow:0 4px 16px rgba(15,23,42,0.08);border:1px solid #e2e8f0;display:flex;flex-direction:column;gap:14px;box-sizing:border-box;">
          <div style="background:${bannerBg};color:#ffffff;border-radius:12px;padding:10px 14px;font-size:12.5px;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;">
            ${escapeHtml(bannerText)}
          </div>

          <div style="font-size:20px;font-weight:800;color:#0f172a;line-height:1.25;overflow-wrap:break-word;word-break:normal;">
            ${escapeHtml(r.title)}
          </div>

          ${
            thumbDataUrl
              ? `<div style="background:#f8fafc;border-radius:12px;border:1px solid #cbd5e1;padding:6px;display:flex;justify-content:center;align-items:center;"><img src="${thumbDataUrl}" alt="" style="max-width:100%;max-height:220px;width:auto;height:auto;object-fit:contain;border-radius:8px;display:block;" /></div>`
              : ""
          }

          <div style="display:flex;flex-direction:column;gap:9px;min-width:0;">
            ${rows
              .map(
                (row) => `
              <div style="display:grid;grid-template-columns:22px minmax(0,1fr);gap:8px;align-items:start;font-size:13.5px;line-height:1.45;color:#1e293b;">
                <span style="font-size:14px;line-height:1.3;">${row.icon}</span>
                <div style="min-width:0;overflow-wrap:break-word;word-break:normal;white-space:pre-wrap;"><span style="color:#64748b;font-weight:600;">${escapeHtml(
                  row.label
                )}:</span> <span style="color:#0f172a;font-weight:500;">${escapeHtml(
                  row.value
                )}</span></div>
              </div>
            `
              )
              .join("")}
          </div>

          <div style="border-top:1px solid #e2e8f0;padding-top:10px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px;color:#94a3b8;">
            <span style="font-weight:600;color:#64748b;overflow-wrap:break-word;word-break:normal;">${escapeHtml(
              orgName
            )}</span>
            ${
              tagRight
                ? `<span style="overflow-wrap:break-word;word-break:normal;">${escapeHtml(tagRight)}</span>`
                : ""
            }
          </div>
        </div>
      `;

      host.innerHTML = "";
      host.appendChild(cardEl);
      await waitForImagesAndFonts(cardEl);

      const canvas = await renderPageNodeToCanvas(cardEl);
      try {
        previewDataUrls.push(canvas.toDataURL("image/png"));
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error("PNG encoding failed."))),
            "image/png"
          );
        });
        const safeSlug = r.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 32);
        pngBlobs.push({
          filename: `${safeSlug || "card"}-${i + 1}.png`,
          blob,
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }

      if (i < records.length - 1) {
        await new Promise((res) => setTimeout(res, 20));
      }
    }
  } finally {
    host.remove();
  }

  let zipBlob: Blob | undefined;
  if (pngBlobs.length > 1) {
    const zip = new JSZip();
    for (const p of pngBlobs) {
      zip.file(p.filename, p.blob);
    }
    zipBlob = await zip.generateAsync({ type: "blob" });
  }

  return {
    format: "png",
    pngBlobs,
    zipBlob,
    pageCount: pngBlobs.length,
    previewDataUrls,
  };
}

/**
 * Triggers iOS-safe download or Web Share API sharing with file attachment.
 */
export async function shareOrDownloadBlob(
  blob: Blob,
  filename: string,
  preferShare = false
): Promise<"shared" | "downloaded"> {
  if (
    preferShare &&
    typeof navigator !== "undefined" &&
    "share" in navigator &&
    typeof navigator.canShare === "function"
  ) {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: filename,
      });
      return "shared";
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    return "downloaded";
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}
