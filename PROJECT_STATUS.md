# Mahajan Facilities — Project Status & Next Plan

**Last Updated:** 28-12-2026  
**Live App:** https://mahajan-facilities-report.vercel.app/  
**GitHub Repo:** https://github.com/RajChauhan0723/mahajan-facilities-report.git  
**Latest App Commit:** `466c558` (pushed & synced on `origin/main`)

---

## Completed & Live Features

1. **Multi-Site Setup (`src/sites.js`)**
   - **Shantigram Gurukul** (`shantigram-gurukul`): 12 floors (`Ground Floor` – `11th Floor`), split mode (**General Cleaning** max 20 + **Washroom Cleaning** max 20, total cap `480`). Backward-compatible with legacy IndexedDB drafts & history.
   - **Ratnanjali Solitaire** (`ratnanjali-solitaire`): 13 floors (`Ground Floor` – `12th Floor`), single photo section per floor (max **40 photos/floor**, total cap `520`).
   - **Aristo Akalpya** (`aristo-akalpya`): 11 grouped areas, single photo section per area (max **100 photos/area**, total cap `1,100`):
     - **Block A (4):** `Ground Floor Block A`, `Lobby Block A`, `Lift Block A`, `Basement Foyer Block A`
     - **Block B (4):** `Ground Floor Block B`, `Lobby Block B`, `Lift Block B`, `Basement Foyer Block B`
     - **Extra Area (3):** `Outside Area`, `Gym`, `Amenities`

2. **Mobile-First Native Header & Slide-Out Sidebar (`index.html`, `src/main.js`, `src/style.css`)**
   - Crisp mobile top bar: `[☰]` + Logo + `MAHAJAN FACILITIES` (fits uncut on `360px`+) + active site pill + compact History button; full-width `Report Date` row below.
   - Smooth slide-out sidebar drawer (swipe-left, backdrop tap, `×`, Escape key, scroll lock).
   - Collapsible **`All Sites (3) ▼`** dropdown inside sidebar (starts collapsed with active site subtitle; click expands all 3 sites; selecting a site opens it and closes drawer).
   - Sidebar **APP TOOLS** section: `Past Reports`, `Install on Phone`, `Access Anywhere`.
   - Bottom snackbar toast (never covers header/date picker) and safe-area sticky bottom bar.
   - Verified with Playwright Chromium (`360×800`, `390×844`, `1280×800`): `0px` horizontal overflow, `0` console/page errors.

3. **PDF Generator & Audit Fixes (`src/pdfGenerator.js`, `src/main.js`, `src/db.js`)**
   - Site- & date-isolated IndexedDB (`MahajanHousekeepingDB` v2) for drafts and report history.
   - Dynamic PDF cover, floor/area banners (with group tag for Aristo Akalpya), 2-photo row grid, pagination, footer, and site-prefixed filenames.
   - Smoke-tested all 3 sites including **100 photos in `Ground Floor Block A`** (28-page PDF).
   - Audit fixes: `cloneFloorsSnapshot()` (replaces `JSON.parse(JSON.stringify(...))` for 100-photo RAM safety), `escapeHtml()` on photo names, local-timezone date increment in `Start New Day`, single-registration global document click listeners.

---

## Pending Plan (Paused — Ready to Resume Anytime)

**Goal:** Free **cross-device cloud sync** so photos uploaded from ANY staff phone appear live in the owner's app inside **Sidebar → `Past Reports`**.

### Agreed Free Architecture (No Credit Card)
- **Backend:** **Supabase Free Tier** (Region: Mumbai `ap-south-1`)
  - Postgres DB: `500 MB` free
  - Storage bucket: `1 GB` free (~10,000–12,000 compressed photos at `900px`, JPEG `0.70` ≈ 60–90 KB/photo)
  - Live sync via Supabase Realtime
- **Storage Optimization:**
  - Do **not** store heavy PDFs in cloud storage — generate PDFs on demand from cloud photos.
  - Add 1-click admin cleanup button (`Delete photos older than 30 days`).
- **Sidebar → `Past Reports` Cloud View:**
  - Shows cloud-synced date cards across staff phones with **Site filter** + **Date filter**.
  - Each card: Date, Site, Total Photos, Floors/Areas done, Last Upload time (and optional staff name).
  - Actions: **`Open Date Data`** (loads all staff photos into main dashboard) & **`Download PDF`**.
- **Optional Safety:** Simple **Admin PIN** (restricts delete photo / clear day / old cleanup to owner only).

### Items Needed from User to Start
1. Create free project at https://supabase.com (`mahajan-facilities`, region `ap-south-1`).
2. Share **Project URL** and **Anon / Publishable Key** *(never send `service_role` key)*.
3. Confirm:
   - Include **Staff Name** field on upload? (yes/no)
   - Enable **Admin PIN** for delete/clear actions? (yes/no + preferred PIN)

---

## Quick Verification Commands
- Dev server: `npm run dev`
- Build: `npm run build`
- Push (with logged-in `gh` CLI `RajChauhan0723`):
  ```powershell
  git -c credential.helper= -c "credential.helper=!gh auth git-credential" push origin main
  ```
