# SolicitSched

**SolicitSched** is a mobile-first, iPhone/Safari-friendly scheduler and solicitation/event organizer powered by Next.js (App Router, TypeScript), Tailwind CSS, IndexedDB (`idb`), and Gemini AI.

Scan or upload photos/screenshots of flyers, posters, solicitation letters, or event notices — including iPhone HEIC photos — and Gemini AI extracts structured details into an editable, searchable, calendar-ready record stored privately on your device.

---

## Features

- **Scan, Compress & Extract**:
  - Camera capture (`capture="environment"`), multi-file gallery picker, and drag-and-drop queue.
  - Client-side HEIC/HEIF conversion (`heic2any`), EXIF orientation preservation, resizing (default ~1600px longest side, JPEG 0.8), and ~300px thumbnail generation.
  - Stateless `/api/extract` route using Gemini structured output (`responseMimeType: "application/json"` with `responseSchema`). Never logs or stores API keys or images.
  - Side-by-side Review screen with confidence score indicators, amber highlights on low-confidence fields, and ambiguity notes.
- **Learn & Adapt**:
  - Records user corrections in IndexedDB (`corrections` store) and injects relevant few-shot examples (prioritizing matching group/organizer, capped to ~1,500 tokens) into future prompts.
  - Per-group profiles (aliases, accent color, usual venue, typical contact, MM/DD vs DD/MM date preference) + custom extraction instructions in Settings.
  - Dedicated **Learning** view to inspect, edit, delete, or reset learned corrections.
- **Rescan & Verify**:
  - Re-run Gemini extraction on any stored image using the same or a different model for side-by-side comparison with per-field **Keep / Use new** toggles.
- **CRUD, Search, Groups & Calendar**:
  - Full edit form with autosaved local drafts, Undo stack, duplicate record support, and 10-second Undo toast for destructive actions.
  - Month, Week, and Agenda calendar views with multi-day events, time-conflict detection, Unscheduled tray, "Show archived" toggle, and `.ics` export.
  - Groups management with record counts, fuzzy duplicate detection, and group merging.
  - Debounced global search (with Active / Archive / All scope toggle), match highlighting, multi-facet filters, and saved filter presets.
- **Archive & History System**:
  - **Schedule History**: Completed schedules automatically move to History after a configurable grace period (0, 1, or 7 days) evaluated client-side on app open and timer (zero server cron). Browsable as `Year > Month > Day` + `Undated` folders or flat list.
  - **Solicit Archive**: Mark done or archive with notes (`paid`, `declined`, `expired`). Group folders by `Date archived`, `Event/deadline date`, or `Group name`. Overdue active solicits show a non-destructive action prompt.
  - Restore single records, multi-selections, or entire day/month/year folders without duplicates (plus past-date prompts and 10-second Undo), export folders, or export a one-page **Year Summary PDF**.
  - Separate **Trash** state for records pending permanent deletion.
- **Guaranteed No-Overlap Export Engine (PDF & PNG)**:
  - Fixed-width layout with CSS grid, `overflow-wrap: anywhere`, `min-width: 0`, and pre-measured card/section pagination.
  - Cards are never split across pages unless taller than a single page, in which case they split strictly at section boundaries with `(continued)`.
  - Page-by-page canvas rendering (never screenshotting one giant DOM node), iOS scale fallback (`2 -> 1.5 -> 1`, max 4096×4096), `document.fonts.ready`, data-URL embedded thumbnails, live preview, ZIP bundle for multi-page PNGs, and iOS Web Share API support.

---

## Local Development

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Optional environment file**:
   ```bash
   cp .env.example .env.local
   ```
   You may set `GEMINI_API_KEY` in `.env.local` as a server fallback, or leave it blank and enter your key directly in the app's **Settings** page (stored only in `localStorage`).
3. **Run the dev server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).
4. **Run tests & typecheck**:
   ```bash
   npm test
   npm run typecheck
   npm run build
   ```

---

## Deploy to Vercel (Zero Config)

1. Push this repository to GitHub/GitLab/Bitbucket and import it in [Vercel](https://vercel.com).
2. Framework preset is automatically detected as **Next.js**.
3. `vercel.json` configures `maxDuration: 60` for `src/app/api/**/*.ts`. No database or external storage bindings are required.
4. *(Optional)* Add `GEMINI_API_KEY` in **Project Settings → Environment Variables** if you want a default server key; otherwise each user can supply their own Gemini API key in Settings.
5. Click **Deploy**.

---

## Setting Your Gemini API Key

1. Obtain a key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Open SolicitSched → **Settings**.
3. Paste your key into **Gemini API Key** (stored locally in your browser's `localStorage` and sent per-request via `x-gemini-api-key` header; never logged or persisted on the server).
4. Tap **Test Connection** to verify the key and load available Gemini models dynamically.
5. Default model (`DEFAULT_GEMINI_MODEL`) is configured in [`src/config/gemini.ts`](src/config/gemini.ts), and you can pick any listed model or enter a custom model ID.

---

## Adding to iPhone Home Screen (PWA)

1. Open your deployed SolicitSched URL in **Safari** on iPhone.
2. Tap the **Share** button (square with upward arrow).
3. Scroll down and tap **Add to Home Screen**.
4. Tap **Add**. SolicitSched launches full-screen with safe-area padding, `100dvh` layout, camera capture, HEIC conversion, and pinch-zoom image viewing.
5. *(Tip)* Periodically use **Settings → Export JSON Backup** to safeguard your on-device IndexedDB data and images.

---

## Manual Test Checklists (iPhone / Safari)

### Export Stress Check (1, 10, and 50 Records)
1. **1 Record Export**:
   - Select 1 record containing long agenda/notes, multiple contacts, payment info, and a scan thumbnail.
   - Export as **PDF** and **PNG** (Card layout, Letter and A4).
   - Verify no text clipping, no overlap, thumbnail renders crisply, and **Share (iOS)** / **Save** works.
2. **10 Records Export**:
   - Select 10 records (including a multi-section tall record).
   - Verify live preview paginates cleanly with consistent gutters, `Page X of Y` headers/footers, and `(continued)` if a tall card spans pages.
   - Export multi-page PNG ZIP and multi-page PDF on iPhone; confirm no Safari crash or blank canvas.
3. **50 Records Export**:
   - Duplicate/create 50 records and export all 50 (Card and Compact List layouts).
   - Verify batched rendering completes with progress updates, canvas sizes stay ≤ 4096px, and zero details are missing or overlapping.

### Archive & History Folder Check (iPhone / Safari)
1. **Single Record Archive & Restore**:
   - Mark a schedule done (or move to History) and archive a solicit with a note (`paid`).
   - Open **Archive → History** and **Archive → Solicits**; confirm count badges update.
   - Restore a past schedule and verify the prompt ("Restore as active", "Restore & set a new date", "Keep in History") and 10-second Undo toast work without creating duplicates.
2. **Month & Year Folder Restore / Export**:
   - Navigate to a **Month** folder (e.g. `2026 / March`) and click **Restore all**, verify the count toast + Undo, then repeat at the **Year** folder (`2026`).
   - Export a folder (`History: 2026 / March`) to PDF and verify the folder path appears in the export header with zero overlap.
   - Archive an undated record and verify it appears in the **Undated** folder (and no empty folders are displayed).
