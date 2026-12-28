import './style.css';
import {
  SITES_CONFIG,
  DEFAULT_SITE_ID,
  getSiteById,
  createEmptyFloors,
  reconcileFloorsForSite
} from './sites.js';
import {
  saveActiveSite,
  getLastActiveSite,
  saveDraft,
  loadDraft,
  clearDraft,
  getLastActiveDate,
  saveReportToHistory,
  getReportHistory,
  deleteReportFromHistory
} from './db.js';
import { processImageFile, formatBytes } from './imageProcessor.js';
import { generateDailyReportPDF, formatDisplayDate } from './pdfGenerator.js';

// Application State
const state = {
  siteId: DEFAULT_SITE_ID,
  reportDate: getTodayYMD(),
  floors: createEmptyFloors(getSiteById(DEFAULT_SITE_ID)),
  expandedFloors: new Set(['ground']),
  lastGeneratedPdf: null,
  isGenerating: false,
  isSidebarOpen: false,
  isSitesDropdownOpen: false,
  reportHistory: [], // Stored past days' reports for the active site
  historyFilterDate: ''
};

let globalListenersAttached = false;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cloneFloorsSnapshot(floors) {
  return floors.map((f) => {
    const copy = { ...f };
    if (Array.isArray(f.photos)) copy.photos = f.photos.map((p) => ({ ...p }));
    if (Array.isArray(f.generalPhotos)) copy.generalPhotos = f.generalPhotos.map((p) => ({ ...p }));
    if (Array.isArray(f.washroomPhotos)) copy.washroomPhotos = f.washroomPhotos.map((p) => ({ ...p }));
    return copy;
  });
}

// PWA Install State
let deferredInstallPrompt = null;
const isStandaloneApp =
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btnInstall = document.getElementById('btn-install-app');
  if (btnInstall) {
    btnInstall.style.display = 'inline-flex';
  }
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  showToast('App installed to your phone home screen!', 'success');
  const btnInstall = document.getElementById('btn-install-app');
  if (btnInstall) btnInstall.style.display = 'none';
});

function getActiveSite() {
  return getSiteById(state.siteId);
}

function getFloorSectionPhotos(floor, sectionKey) {
  if (sectionKey === 'single') {
    if (!Array.isArray(floor.photos)) floor.photos = [];
    return floor.photos;
  }
  if (sectionKey === 'general') {
    if (!Array.isArray(floor.generalPhotos)) floor.generalPhotos = [];
    return floor.generalPhotos;
  }
  if (!Array.isArray(floor.washroomPhotos)) floor.washroomPhotos = [];
  return floor.washroomPhotos;
}

function getFloorTotalCount(site, floor) {
  if (site.mode === 'single') {
    return (floor.photos || []).length;
  }
  return (floor.generalPhotos || []).length + (floor.washroomPhotos || []).length;
}

function getTodayYMD() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  let icon = 'ℹ️';
  if (type === 'success') icon = '✅';
  if (type === 'error') icon = '❌';
  if (type === 'warning') icon = '⚠️';

  toast.innerHTML = `<span>${icon}</span><span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(100%)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

function getStats() {
  const site = getActiveSite();
  let totalGeneral = 0;
  let totalWashroom = 0;
  let grandTotal = 0;
  let floorsWithPhotos = 0;

  state.floors.forEach((f) => {
    if (site.mode === 'single') {
      const count = (f.photos || []).length;
      grandTotal += count;
      if (count > 0) floorsWithPhotos++;
    } else {
      const gen = (f.generalPhotos || []).length;
      const wash = (f.washroomPhotos || []).length;
      totalGeneral += gen;
      totalWashroom += wash;
      grandTotal += gen + wash;
      if (gen > 0 || wash > 0) floorsWithPhotos++;
    }
  });

  return {
    totalFloors: state.floors.length,
    floorsWithPhotos,
    totalGeneral,
    totalWashroom,
    grandTotal
  };
}

async function autoSaveState() {
  try {
    await saveDraft(state.siteId, state.reportDate, state.floors);
    updateAutosaveIndicator();
  } catch (err) {
    console.error('Error auto-saving:', err);
  }
}

function updateAutosaveIndicator() {
  const el = document.getElementById('autosave-text');
  if (el) {
    const site = getActiveSite();
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    el.textContent = `${site.name} — Draft for ${formatDisplayDate(state.reportDate)} saved locally (${time})`;
  }
}

function updateHistoryBadge() {
  const count = state.reportHistory.length;
  const badge = document.getElementById('history-badge-count');
  if (badge) badge.textContent = count;
  const sidebarBadge = document.getElementById('sidebar-history-count');
  if (sidebarBadge) sidebarBadge.textContent = count;
}

function setSidebarOpen(isOpen) {
  state.isSidebarOpen = isOpen;
  const sidebar = document.getElementById('sites-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  if (sidebar) sidebar.classList.toggle('open', isOpen);
  if (backdrop) backdrop.classList.toggle('open', isOpen);
  document.body.classList.toggle('drawer-open', isOpen && window.innerWidth < 1024);
}

async function switchSite(nextSiteId) {
  if (!nextSiteId || nextSiteId === state.siteId) {
    setSidebarOpen(false);
    return;
  }

  const nextSite = getSiteById(nextSiteId);

  // 1. Save current site's active date sheet
  await saveDraft(state.siteId, state.reportDate, state.floors);

  // 2. Switch active site and persist choice
  state.siteId = nextSite.id;
  await saveActiveSite(nextSite.id);

  // 3. Load target site's last active date (or today) and its isolated draft
  const savedDate = await getLastActiveDate(nextSite.id);
  state.reportDate = savedDate || getTodayYMD();

  const draft = await loadDraft(nextSite.id, state.reportDate);
  const reconciled = draft ? reconcileFloorsForSite(nextSite, draft.floors) : null;
  state.floors = reconciled || createEmptyFloors(nextSite);

  // 4. Load site-scoped report history
  state.reportHistory = await getReportHistory(nextSite.id);
  state.historyFilterDate = '';
  state.expandedFloors = new Set([nextSite.floors[0].id]);
  state.lastGeneratedPdf = null;
  state.isSidebarOpen = false;
  state.isSitesDropdownOpen = false;
  document.body.classList.remove('drawer-open');

  refreshEntireUI();
  const stats = getStats();
  if (stats.grandTotal > 0) {
    showToast(`Switched to ${nextSite.name} (${stats.grandTotal} photos loaded).`, 'info');
  } else {
    showToast(`Switched to ${nextSite.name}.`, 'info');
  }
}

function getSiteIcon(site) {
  if (site.id === 'aristo-akalpya') return '🏬';
  if (site.mode === 'single') return '🏢';
  return '🏫';
}

function renderSidebarSites() {
  return SITES_CONFIG.map((site) => {
    const isActive = site.id === state.siteId;
    return `
      <button
        type="button"
        class="sidebar-site-item ${isActive ? 'active' : ''}"
        data-action="select-site"
        data-site-id="${site.id}"
        aria-current="${isActive ? 'page' : 'false'}"
      >
        <span class="sidebar-site-icon">${getSiteIcon(site)}</span>
        <span class="sidebar-site-info">
          <span class="sidebar-site-name">${escapeHtml(site.name)}</span>
          <span class="sidebar-site-meta">${escapeHtml(site.subtitle)}</span>
        </span>
        ${isActive ? '<span class="sidebar-active-dot" aria-hidden="true"></span>' : ''}
      </button>
    `;
  }).join('');
}

function renderKpiCards(site, stats, displayDate) {
  const unitLabel = site.unitLabel || 'Floor';
  const unitLabelPlural = site.unitLabelPlural || 'Floors';
  const firstFloor = site.floors[0]?.name || 'Ground Floor';
  const lastFloor = site.floors[site.floors.length - 1]?.name || '';
  const floorRange =
    unitLabel === 'Area'
      ? 'Block A, B & Extra'
      : `${firstFloor.replace(' Floor', '')} to ${lastFloor}`;
  const totalCap = site.floors.length * site.maxPhotosPerFloor;

  if (site.mode === 'single') {
    return `
      <div class="kpi-card">
        <span class="kpi-label">Report Date</span>
        <span class="kpi-value" id="kpi-date-val">${displayDate}</span>
        <span class="kpi-sub">Inspection Day</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Total ${unitLabelPlural}</span>
        <span class="kpi-value">${site.floors.length}</span>
        <span class="kpi-sub">${floorRange}</span>
      </div>

      <div class="kpi-card kpi-accent-blue">
        <span class="kpi-label">${unitLabelPlural} Done</span>
        <span class="kpi-value" id="kpi-floors-done-val">${stats.floorsWithPhotos}/${site.floors.length}</span>
        <span class="kpi-sub">With Photos</span>
      </div>

      <div class="kpi-card kpi-accent-teal">
        <span class="kpi-label">Per ${unitLabel} Limit</span>
        <span class="kpi-value">${site.maxPhotosPerFloor}</span>
        <span class="kpi-sub">Single Section</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Total Uploaded</span>
        <span class="kpi-value" id="kpi-total-val">${stats.grandTotal}</span>
        <span class="kpi-sub">Cap: ${totalCap} photos</span>
      </div>
    `;
  }

  const perSectionCap = site.floors.length * site.maxPhotosPerSection;
  return `
    <div class="kpi-card">
      <span class="kpi-label">Report Date</span>
      <span class="kpi-value" id="kpi-date-val">${displayDate}</span>
      <span class="kpi-sub">Inspection Day</span>
    </div>

    <div class="kpi-card">
      <span class="kpi-label">Total Floors</span>
      <span class="kpi-value">${site.floors.length}</span>
      <span class="kpi-sub">${floorRange}</span>
    </div>

    <div class="kpi-card kpi-accent-blue">
      <span class="kpi-label">General Photos</span>
      <span class="kpi-value" id="kpi-general-val">${stats.totalGeneral}</span>
      <span class="kpi-sub">Max ${perSectionCap} total</span>
    </div>

    <div class="kpi-card kpi-accent-teal">
      <span class="kpi-label">Washroom Photos</span>
      <span class="kpi-value" id="kpi-washroom-val">${stats.totalWashroom}</span>
      <span class="kpi-sub">Max ${perSectionCap} total</span>
    </div>

    <div class="kpi-card">
      <span class="kpi-label">Total Uploaded</span>
      <span class="kpi-value" id="kpi-total-val">${stats.grandTotal}</span>
      <span class="kpi-sub">Cap: ${totalCap} photos</span>
    </div>
  `;
}

/**
 * Main Render Application Shell
 */
function renderApp() {
  const app = document.getElementById('app');
  const site = getActiveSite();
  const stats = getStats();
  const displayDate = formatDisplayDate(state.reportDate);
  const totalFloors = site.floors.length;

  const unitLabelPlural = site.unitLabelPlural || 'Floors';
  const unitLabelLower = (site.unitLabel || 'Floor').toLowerCase();

  app.innerHTML = `
    <div class="app-shell">
      <!-- Mobile Backdrop for Sidebar Drawer -->
      <div id="sidebar-backdrop" class="sidebar-backdrop ${state.isSidebarOpen ? 'open' : ''}"></div>

      <!-- Sites Slide-Out Sidebar Navigation -->
      <aside id="sites-sidebar" class="sites-sidebar ${state.isSidebarOpen ? 'open' : ''}" aria-label="Sites Navigation">
        <div class="sidebar-brand">
          <img src="/logo.png?v=6" alt="Mahajan Facilities" class="sidebar-logo-img" width="40" height="40" />
          <div class="sidebar-brand-text">
            <strong>Mahajan Facilities</strong>
            <span>Menu & Sites</span>
          </div>
          <button type="button" id="btn-close-sidebar" class="sidebar-close-btn" aria-label="Close Sites Menu">&times;</button>
        </div>

        <!-- Collapsible Sites Dropdown -->
        <div class="sidebar-dropdown ${state.isSitesDropdownOpen ? 'open' : ''}" id="sites-dropdown-group">
          <button
            type="button"
            id="btn-toggle-sites-dropdown"
            class="sidebar-dropdown-trigger"
            aria-expanded="${state.isSitesDropdownOpen ? 'true' : 'false'}"
            aria-controls="sidebar-sites-panel"
          >
            <span class="sidebar-dropdown-icon">📍</span>
            <span class="sidebar-dropdown-text">
              <span class="sidebar-dropdown-title">All Sites</span>
              <span class="sidebar-dropdown-sub">${escapeHtml(site.name)}</span>
            </span>
            <span class="sidebar-dropdown-count">${SITES_CONFIG.length}</span>
            <span class="sidebar-dropdown-arrow" aria-hidden="true">▼</span>
          </button>

          <nav id="sidebar-sites-panel" class="sidebar-sites-panel">
            <div class="sidebar-sites-list">
              ${renderSidebarSites()}
            </div>
          </nav>
        </div>

        <div class="sidebar-divider"></div>

        <div class="sidebar-section-label">APP TOOLS</div>
        <div class="sidebar-tools-list">
          <button type="button" id="btn-sidebar-history" class="sidebar-tool-item">
            <span class="sidebar-tool-icon">📜</span>
            <span class="sidebar-tool-label">Past Reports</span>
            <span class="sidebar-tool-badge" id="sidebar-history-count">${state.reportHistory.length}</span>
          </button>

          ${
            isStandaloneApp
              ? `<div class="sidebar-tool-status"><span>📱</span><span>App Installed on Phone</span></div>`
              : `<button type="button" id="btn-install-app" class="sidebar-tool-item sidebar-tool-gold">
                  <span class="sidebar-tool-icon">📲</span>
                  <span class="sidebar-tool-label">Install on Phone</span>
                 </button>`
          }

          <button type="button" id="btn-cloud-guide" class="sidebar-tool-item">
            <span class="sidebar-tool-icon">🌐</span>
            <span class="sidebar-tool-label">Access Anywhere</span>
          </button>
        </div>

        <div class="sidebar-footer-note">
          Har site ka date-wise data aur PDF report history alag store hota hai.
        </div>
      </aside>

      <!-- Main Workspace -->
      <div class="app-main-area">
        <!-- Crisp Native-Style Top Header -->
        <header class="app-header">
          <div class="container">
            <div class="header-inner">
              <!-- Row 1: Hamburger + Brand/Active Site + Quick History -->
              <div class="header-top-row">
                <div class="brand-section">
                  <button type="button" id="btn-open-sidebar" class="btn-menu-toggle" aria-label="Open Sites Menu">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
                      <line x1="3" y1="6" x2="21" y2="6"></line>
                      <line x1="3" y1="12" x2="21" y2="12"></line>
                      <line x1="3" y1="18" x2="21" y2="18"></line>
                    </svg>
                  </button>
                  <img src="/logo.png?v=6" alt="Mahajan Facilities" class="brand-logo-img" width="42" height="42" fetchpriority="high" decoding="sync" />
                  <div class="brand-titles">
                    <h1>Mahajan Facilities</h1>
                    <p class="brand-subtitle-desktop">Daily Housekeeping Cleaning Report</p>
                    <div class="active-site-pill" title="${site.name}">
                      <span class="site-pill-dot" aria-hidden="true"></span>
                      <span class="site-pill-name">${site.name}</span>
                    </div>
                  </div>
                </div>

                <!-- Right side quick controls (History + Date on desktop) -->
                <div class="header-actions-inline">
                  <button type="button" id="btn-open-history" class="btn-header-gold" aria-label="Past Reports">
                    <span class="history-btn-icon">📜</span>
                    <span class="history-btn-text">Past Reports</span>
                    <span class="history-count-pill" id="history-badge-count">${state.reportHistory.length}</span>
                  </button>

                  <div class="date-picker-card date-picker-desktop">
                    <label for="report-date-input-desktop">Report Date</label>
                    <input
                      type="date"
                      id="report-date-input-desktop"
                      class="date-input"
                      data-role="report-date"
                      value="${state.reportDate}"
                      max="2099-12-31"
                      required
                    />
                  </div>
                </div>
              </div>

              <!-- Row 2 (Mobile only): Full-width cleanly aligned Report Date bar -->
              <div class="date-picker-card date-picker-mobile">
                <label for="report-date-input">📅 Report Date</label>
                <input
                  type="date"
                  id="report-date-input"
                  class="date-input"
                  data-role="report-date"
                  value="${state.reportDate}"
                  max="2099-12-31"
                  required
                />
              </div>
            </div>
          </div>
        </header>

        <main class="container">
          <!-- KPI Stats Bar -->
          <section class="dashboard-kpis">
            <div class="kpi-grid">
              ${renderKpiCards(site, stats, displayDate)}
            </div>
          </section>

          <!-- Progress Tracking Banner -->
          <section class="progress-container">
            <div class="progress-header">
              <span>Inspection Progress: <strong id="progress-floor-count">${stats.floorsWithPhotos} of ${totalFloors} ${unitLabelPlural} Documented</strong></span>
              <span id="progress-percent">${Math.round((stats.floorsWithPhotos / totalFloors) * 100)}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" id="progress-fill-bar" style="width: ${(stats.floorsWithPhotos / totalFloors) * 100}%;"></div>
            </div>
          </section>

          <!-- Autosave Notice & Date Reset Tools -->
          <div class="autosave-bar">
            <div class="autosave-status">
              <div class="status-dot"></div>
              <span id="autosave-text">${site.name} — Draft for ${displayDate} saved locally</span>
            </div>
            <div class="autosave-actions">
              <button id="btn-start-fresh" class="btn-ghost-sm btn-autosave-new">➕ Start New Sheet</button>
              <button id="btn-clear-all" class="btn-ghost-sm btn-autosave-clear">Clear This Day</button>
            </div>
          </div>

          <!-- Quick Jump Navigation -->
          <section class="quick-nav-container">
            <div class="quick-nav-header">
              <h2 class="section-heading">${site.unitLabel || 'Floor'} Navigation (${totalFloors} ${unitLabelPlural})</h2>
              <div class="nav-actions">
                <button id="btn-expand-all" class="btn-ghost-sm">Expand All</button>
                <button id="btn-collapse-all" class="btn-ghost-sm">Collapse All</button>
              </div>
            </div>
            <div class="floor-pills-scroll" id="floor-pills-container">
              ${renderQuickNavPills()}
            </div>
          </section>

          <!-- Floor Cards List -->
          <section id="floor-cards-container">
            ${renderFloorCards()}
          </section>
        </main>
      </div>
    </div>

    <!-- Sticky Bottom Action Bar -->
    <div class="sticky-action-bar">
      <div class="action-bar-inner">
        <div class="action-bar-stats">
          <span class="stat-chip stat-chip-site" id="bar-site-chip">📍 ${site.name}</span>
          <span class="stat-chip" id="bar-total-chip">📸 ${stats.grandTotal} Photos</span>
          <span class="stat-chip" id="bar-floors-chip">🏢 ${stats.floorsWithPhotos}/${totalFloors}</span>
        </div>
        <div class="action-bar-buttons ${state.lastGeneratedPdf ? 'has-download' : ''}">
          <button id="btn-generate-pdf" class="btn-primary-generate" ${stats.grandTotal === 0 ? 'title="Upload at least 1 photo to generate PDF"' : ''}>
            <span>📄</span> Generate Daily PDF
          </button>
          <button id="btn-download-pdf" class="btn-download-pdf" style="display: ${state.lastGeneratedPdf ? 'inline-flex' : 'none'};">
            <span>📥</span> Download PDF
          </button>
        </div>
      </div>
    </div>

    <!-- Past Reports History Modal with Date Filter & Loader -->
    <div id="modal-history" class="modal-overlay">
      <div class="modal-dialog history-modal-dialog">
        <div class="modal-header">
          <h3 class="modal-title">📜 ${site.name} — Past Reports History</h3>
          <button class="modal-close-btn" id="btn-close-history-modal">&times;</button>
        </div>
        <div class="modal-body">
          <div class="history-filter-bar" style="background: var(--slate-50); border: 1px solid var(--slate-200); border-radius: var(--radius-sm); padding: 10px 14px; margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <label for="history-filter-date" style="font-size: 13px; font-weight: 700; color: var(--navy-800);">📅 Select Date to View:</label>
              <input type="date" id="history-filter-date" class="date-input" value="${state.historyFilterDate || ''}" style="padding: 5px 10px; font-size: 13px;" />
            </div>
            <button id="btn-history-show-all" class="btn-ghost-sm" style="font-size: 12px; padding: 5px 12px;">Show All Dates</button>
          </div>

          <div id="history-list-container" class="history-list">
            ${renderHistoryList(state.historyFilterDate)}
          </div>
        </div>
        <div class="modal-footer" style="justify-content: space-between;">
          <span style="font-size: 11px; color: var(--slate-500);">Tap "Open Date Data" to view uploaded photos or "Download" for PDF</span>
          <button id="btn-close-history" class="btn-ghost-sm" style="padding: 8px 16px;">Close</button>
        </div>
      </div>
    </div>

    <!-- Generation Progress Modal -->
    <div id="modal-generation" class="modal-overlay">
      <div class="modal-dialog">
        <div class="modal-body gen-progress-box">
          <div class="spinner"></div>
          <h3 id="gen-modal-status" class="gen-status-text">Preparing Daily Cleaning Report...</h3>
          <p id="gen-modal-sub" class="gen-sub-text">Compressing high-resolution images & assembling A4 grid pages</p>
        </div>
      </div>
    </div>

    <!-- Clear Day Confirmation Modal -->
    <div id="modal-clear-confirm" class="modal-overlay">
      <div class="modal-dialog">
        <div class="modal-header">
          <h3 class="modal-title">Clear Photos For ${displayDate}?</h3>
          <button class="modal-close-btn" id="btn-close-clear-modal">&times;</button>
        </div>
        <div class="modal-body">
          <p>This will permanently remove photos for <strong>${site.name}</strong> on <strong>${displayDate}</strong> across all ${totalFloors} ${unitLabelLower}s and reset today's sheet.</p>
          <p style="margin-top: 10px; font-weight: 700; color: #b91c1c;">Are you sure you want to proceed?</p>
        </div>
        <div class="modal-footer">
          <button id="btn-cancel-clear" class="btn-ghost-sm" style="padding: 8px 16px;">Cancel</button>
          <button id="btn-confirm-clear" class="btn-danger-outline" style="background: #ef4444; color: white;">Yes, Clear This Day</button>
        </div>
      </div>
    </div>

    <!-- PWA Install Guide Modal -->
    <div id="modal-install-guide" class="modal-overlay">
      <div class="modal-dialog" style="max-width: 520px;">
        <div class="modal-header">
          <h3 class="modal-title">📲 Install App on Phone Home Screen</h3>
          <button class="modal-close-btn" id="btn-close-install-modal">&times;</button>
        </div>
        <div class="modal-body">
          <p style="margin-bottom: 12px; font-weight: 600; color: var(--navy-800);">Phone par bina store ke App icon lagane ka tarika:</p>

          <div style="background: #f8fafc; border: 1px solid var(--slate-200); border-radius: var(--radius-sm); padding: 14px; margin-bottom: 12px;">
            <h4 style="font-size: 14px; color: var(--navy-800); margin-bottom: 8px; font-weight: 800;">🤖 Android (Chrome):</h4>
            <ol style="margin-left: 18px; font-size: 13px; color: var(--slate-700); line-height: 1.7;">
              <li>Chrome me upar right corner me <strong>3 dots (⋮)</strong> par tap karein.</li>
              <li>Menu me <strong>"Install app"</strong> ya <strong>"Add to Home screen"</strong> par tap karein.</li>
              <li>Confirm karein! <strong>Mahajan Facilities</strong> ka app icon seedha aapke phone ki home screen par aa jayega.</li>
            </ol>
          </div>

          <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: var(--radius-sm); padding: 10px; font-size: 12px; color: #1e40af;">
            💡 <strong>Note:</strong> Agar aap abhi Wi-Fi IP (http://...) se test kar rahe hain, to Chrome automatic popup block karta hai. Par jab aap <strong>Vercel (https://...)</strong> par live karenge to automatic popup bhi aa jayega!
          </div>
        </div>
        <div class="modal-footer">
          <button id="btn-trigger-native-install" class="btn-install-app" style="display: none;">
            <span>⚡</span> Install Directly
          </button>
          <button id="btn-close-install-guide" class="btn-ghost-sm" style="padding: 8px 16px;">Got It</button>
        </div>
      </div>
    </div>

    <!-- Cloud / Access Anywhere Modal -->
    <div id="modal-cloud-guide" class="modal-overlay">
      <div class="modal-dialog" style="max-width: 560px;">
        <div class="modal-header">
          <h3 class="modal-title">🌐 Run Anywhere (Permanent Public URL)</h3>
          <button class="modal-close-btn" id="btn-close-cloud-modal">&times;</button>
        </div>
        <div class="modal-body" style="font-size: 13px; line-height: 1.6;">
          <p style="margin-bottom: 12px; font-weight: 600; color: var(--navy-800);">
            Aapka code aapke GitHub repository (<strong>RajChauhan0723/mahajan-facilities-report</strong>) par live hai!
          </p>

          <div style="background: #f8fafc; border: 1px solid var(--slate-200); border-radius: 8px; padding: 12px; margin-bottom: 10px;">
            <strong style="color: var(--navy-800); display: block; margin-bottom: 4px;">🚀 1 Click Me Vercel Par Deploy Karein:</strong>
            <p style="font-size: 12px; color: var(--slate-600);">
              1. <strong>vercel.com</strong> par RajChauhan0723 GitHub se login karein.<br>
              2. <strong>mahajan-facilities-report</strong> ko Import karke Deploy dabayein.<br>
              3. Permanent free link mil jayega jo phone par 24/7 chalega!
            </p>
          </div>
        </div>
        <div class="modal-footer">
          <button id="btn-close-cloud-guide" class="btn-ghost-sm" style="padding: 8px 16px;">Close</button>
        </div>
      </div>
    </div>

    <!-- Image Lightbox Modal -->
    <div id="modal-lightbox" class="modal-overlay">
      <div class="lightbox-dialog">
        <div class="modal-header">
          <h3 class="modal-title" id="lightbox-title">Photo Preview</h3>
          <button class="modal-close-btn" id="btn-close-lightbox">&times;</button>
        </div>
        <div class="lightbox-img-container">
          <img id="lightbox-img" src="" alt="Photo Preview" />
        </div>
      </div>
    </div>

    <!-- PDF Success / Preview Modal -->
    <div id="modal-pdf-success" class="modal-overlay">
      <div class="modal-dialog" style="max-width: 600px;">
        <div class="modal-header">
          <h3 class="modal-title">🎉 Report PDF Generated Successfully!</h3>
          <button class="modal-close-btn" id="btn-close-pdf-success">&times;</button>
        </div>
        <div class="modal-body" style="text-align: center; padding: 24px 20px;">
          <div style="font-size: 48px; margin-bottom: 12px;">📄</div>
          <h4 id="pdf-success-filename" style="font-size: 16px; color: var(--navy-800); margin-bottom: 6px; word-break: break-all;"></h4>
          <p id="pdf-success-details" style="font-size: 13px; color: var(--slate-500); margin-bottom: 20px;"></p>

          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
            <button id="btn-modal-download" class="btn-download-pdf" style="font-size: 14px; padding: 10px 20px;">
              <span>📥</span> Download PDF Now
            </button>
            <button id="btn-modal-open" class="btn-upload" style="background: var(--navy-800); font-size: 14px; padding: 10px 20px;">
              <span>👁️</span> Open in New Tab
            </button>
            <button id="btn-modal-new-day" class="btn-ghost-sm" style="font-size: 14px; padding: 10px 20px; border-color: var(--slate-300); color: var(--navy-800);">
              <span>➕</span> Start New Day
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  attachEventListeners();
  attachGlobalDocumentListeners();
}

/**
 * Renders Past Reports History Cards (with optional date filtering)
 */
function renderHistoryList(filterDate = '') {
  const site = getActiveSite();
  let list = state.reportHistory || [];

  if (filterDate) {
    list = list.filter((item) => item.reportDate === filterDate);
  }

  if (list.length === 0) {
    if (filterDate) {
      return `
        <div class="empty-history-box">
          <div style="font-size: 36px; margin-bottom: 8px;">🔍</div>
          <p style="font-weight: 700; color: var(--navy-800); margin-bottom: 4px;">No report found for ${formatDisplayDate(filterDate)}</p>
          <p style="font-size: 12px; color: var(--slate-500);">Try selecting another date or click "Show All Dates".</p>
        </div>
      `;
    }
    return `
      <div class="empty-history-box">
        <div style="font-size: 40px; margin-bottom: 10px;">📋</div>
        <p style="font-weight: 700; color: var(--navy-800); margin-bottom: 4px;">No past reports saved yet for ${site.name}</p>
        <p style="font-size: 12px; color: var(--slate-500);">Whenever you generate a Daily PDF Report, it will automatically be stored here with its date and full download file!</p>
      </div>
    `;
  }

  return list
    .map((item) => {
      const timeStr = new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const dateDisplay = item.formattedDate || item.reportDate;
      const sizeStr = item.pdfBlob ? formatBytes(item.pdfBlob.size) : '';

      return `
        <div class="history-card" data-history-id="${item.id}">
          <div class="history-info">
            <div class="history-date-row">
              <span class="history-date-badge" style="font-size: 15px; color: var(--navy-800);">📅 Date: ${dateDisplay}</span>
              <span class="history-time-tag">${timeStr}</span>
            </div>
            <div class="history-stats-row">
              <span class="history-stat-tag">📸 ${item.totalPhotos} Photos</span>
              <span class="history-stat-tag">🏢 ${item.floorsDocumented} Floors</span>
              <span class="history-stat-tag">📄 ${item.totalPages} Pages</span>
              ${sizeStr ? `<span class="history-stat-tag">${sizeStr}</span>` : ''}
            </div>
          </div>
          <div class="history-actions">
            <button class="btn-history-load" data-action="history-load" data-history-id="${item.id}" title="Open this date's data & photos in the dashboard">
              <span>📂</span> Open Date Data
            </button>
            <button class="btn-history-dl" data-action="history-download" data-history-id="${item.id}" title="Download Saved PDF">
              <span>📥</span> Download PDF
            </button>
            <button class="btn-ghost-sm" data-action="history-view" data-history-id="${item.id}" title="View in New Tab" style="padding: 6px 10px;">
              <span>👁️</span>
            </button>
            <button class="btn-history-del" data-action="history-delete" data-history-id="${item.id}" title="Delete this saved report">
              &times;
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderQuickNavPills() {
  const site = getActiveSite();
  return state.floors
    .map((floor) => {
      const total = getFloorTotalCount(site, floor);
      const hasPhotos = total > 0;
      return `
        <div class="floor-pill ${hasPhotos ? 'has-photos' : ''}" data-target-floor="${floor.id}">
          <span>${floor.name}</span>
          <span class="pill-count">${total}</span>
        </div>
      `;
    })
    .join('');
}

function renderFloorHeaderBadges(site, floor) {
  if (site.mode === 'single') {
    const total = (floor.photos || []).length;
    return `
      <span class="badge-pill ${total > 0 ? 'badge-gen' : 'badge-empty'}">
        Photos: ${total}/${site.maxPhotosPerFloor}
      </span>
    `;
  }
  const genCount = (floor.generalPhotos || []).length;
  const washCount = (floor.washroomPhotos || []).length;
  const total = genCount + washCount;
  return `
    <span class="badge-pill ${genCount > 0 ? 'badge-gen' : 'badge-empty'}">
      General: ${genCount}/${site.maxPhotosPerSection}
    </span>
    <span class="badge-pill ${washCount > 0 ? 'badge-wash' : 'badge-empty'}">
      Washroom: ${washCount}/${site.maxPhotosPerSection}
    </span>
    <span class="badge-pill ${total > 0 ? 'badge-gen' : 'badge-empty'}">
      Total: ${total}/${site.maxPhotosPerFloor}
    </span>
  `;
}

function renderFloorCards() {
  const site = getActiveSite();
  const unitLabel = site.unitLabel || 'Floor';
  let lastGroup = null;

  return state.floors
    .map((floor, index) => {
      const isExpanded = state.expandedFloors.has(floor.id);
      let groupHeaderHtml = '';

      if (floor.group && floor.group !== lastGroup) {
        lastGroup = floor.group;
        const groupCount = state.floors.filter((f) => f.group === floor.group).length;
        groupHeaderHtml = `
          <div class="group-section-heading">
            <span class="group-section-title">${escapeHtml(floor.group.toUpperCase())}</span>
            <span class="group-section-count">${groupCount} ${groupCount === 1 ? 'Area' : 'Areas'}</span>
          </div>
        `;
      }

      const numBadgeLabel = floor.group ? floor.group.toUpperCase() : `LEVEL ${index + 1}`;
      const numBadgeClass =
        floor.group === 'Block A'
          ? 'floor-num-badge group-a'
          : floor.group === 'Block B'
            ? 'floor-num-badge group-b'
            : floor.group === 'Extra Area'
              ? 'floor-num-badge group-extra'
              : 'floor-num-badge';

      const panelsHtml =
        site.mode === 'single'
          ? `<div class="sections-row single-section">
               ${renderSectionPanel(floor, 'single', 'Cleaning Photos', 'panel-single', '📷', site.maxPhotosPerFloor, unitLabel)}
             </div>`
          : `<div class="sections-row">
               ${renderSectionPanel(floor, 'general', 'Section A — General Cleaning Photos', 'panel-general', '🧹', site.maxPhotosPerSection, unitLabel)}
               ${renderSectionPanel(floor, 'washroom', 'Section B — Washroom Cleaning Photos', 'panel-washroom', '🧻', site.maxPhotosPerSection, unitLabel)}
             </div>`;

      return `
        ${groupHeaderHtml}
        <div class="floor-card ${isExpanded ? 'expanded' : ''}" id="floor-card-${floor.id}" data-floor-id="${floor.id}">
          <div class="floor-card-header" data-toggle-floor="${floor.id}">
            <div class="floor-header-left">
              <span class="${numBadgeClass}">${numBadgeLabel}</span>
              <h3 class="floor-title">${escapeHtml(floor.name)}</h3>
              <div class="floor-header-badges">
                ${renderFloorHeaderBadges(site, floor)}
              </div>
            </div>
            <div class="floor-chevron">▼</div>
          </div>

          <div class="floor-card-body">
            ${panelsHtml}
          </div>
        </div>
      `;
    })
    .join('');
}

function renderSectionPanel(floor, sectionKey, title, panelClass, icon, maxPhotos, unitLabel = 'Floor') {
  const photos = getFloorSectionPhotos(floor, sectionKey);
  const count = photos.length;
  const isFull = count >= maxPhotos;
  const badgeClass = isFull ? 'limit-reached' : count > 0 ? 'has-photos' : '';
  const limitLabel = sectionKey === 'single' ? unitLabel : 'Section';

  return `
    <div class="section-panel ${panelClass}">
      <div class="section-panel-header">
        <div class="section-panel-title">
          <div class="section-icon-box">${icon}</div>
          <span>${title}</span>
        </div>
        <span class="photo-counter-badge ${badgeClass}" id="badge-${floor.id}-${sectionKey}">
          ${count} / ${maxPhotos} Photos
        </span>
      </div>

      <div class="upload-dropzone" data-floor="${floor.id}" data-section="${sectionKey}" id="dropzone-${floor.id}-${sectionKey}">
        <div class="dropzone-icon">📷</div>
        <p class="dropzone-prompt">${isFull ? `${limitLabel} limit reached (${maxPhotos}/${maxPhotos})` : 'Upload or Drag Cleaning Photos Here'}</p>
        <p class="dropzone-hint">Accepts JPG, JPEG, PNG, WEBP (Max ${maxPhotos} photos)</p>

        <div class="upload-buttons">
          <button type="button" class="btn-upload" data-action="upload-files" data-floor="${floor.id}" data-section="${sectionKey}" ${isFull ? 'disabled' : ''}>
            <span>📁</span> Select Photos
          </button>
          <button type="button" class="btn-camera" data-action="upload-camera" data-floor="${floor.id}" data-section="${sectionKey}" ${isFull ? 'disabled' : ''}>
            <span>📸</span> Camera
          </button>
        </div>

        <input
          type="file"
          id="file-input-${floor.id}-${sectionKey}"
          class="hidden-file-input"
          accept="image/jpeg,image/jpg,image/png,image/webp"
          multiple
          data-floor="${floor.id}"
          data-section="${sectionKey}"
        />
        <input
          type="file"
          id="camera-input-${floor.id}-${sectionKey}"
          class="hidden-file-input"
          accept="image/jpeg,image/jpg,image/png,image/webp"
          capture="environment"
          data-floor="${floor.id}"
          data-section="${sectionKey}"
        />
      </div>

      <div class="thumbnails-grid" id="grid-${floor.id}-${sectionKey}">
        ${renderThumbnailCards(floor.id, sectionKey, photos, unitLabel)}
      </div>
    </div>
  `;
}

function renderThumbnailCards(floorId, sectionKey, photos, unitLabel = 'Floor') {
  if (!photos || photos.length === 0) {
    const label = sectionKey === 'single' ? `this ${unitLabel.toLowerCase()}` : 'this section';
    return `<div class="empty-thumbs-notice" style="grid-column: 1 / -1;">No photos uploaded yet for ${label}.</div>`;
  }

  return photos
    .map((photo, index) => {
      const seqNumber = String(index + 1).padStart(2, '0');
      const sizeStr = formatBytes(photo.originalSize);
      const safeName = escapeHtml(photo.name || 'photo');
      return `
        <div class="photo-thumb-card" data-photo-id="${escapeHtml(photo.id)}">
          <div class="thumb-img-wrapper" data-action="lightbox" data-url="${photo.dataUrl}" data-title="${safeName}" data-seq="#${seqNumber}">
            <img src="${photo.dataUrl}" alt="${safeName}" class="thumb-img" loading="lazy" />
            <div class="thumb-seq-badge">#${seqNumber}</div>
            <button type="button" class="thumb-btn-remove" data-action="remove-photo" data-floor="${floorId}" data-section="${sectionKey}" data-photo-id="${escapeHtml(photo.id)}" title="Remove Photo">&times;</button>
          </div>
          <div class="thumb-caption" title="${safeName} (${sizeStr})">${safeName}</div>
        </div>
      `;
    })
    .join('');
}

/**
 * Registers delegated document click listeners ONCE to avoid duplicate handlers across re-renders
 */
function attachGlobalDocumentListeners() {
  if (globalListenersAttached) return;
  globalListenersAttached = true;

  // Close drawer or open modal on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.isSidebarOpen) setSidebarOpen(false);
      document.querySelectorAll('.modal-overlay.active').forEach((m) => m.classList.remove('active'));
    }
  });

  document.addEventListener('click', async (e) => {
    // 1. Sidebar Site Switch
    const siteBtn = e.target.closest('[data-action="select-site"]');
    if (siteBtn) {
      await switchSite(siteBtn.dataset.siteId);
      return;
    }

    // 2. Remove Photo
    const removeBtn = e.target.closest('[data-action="remove-photo"]');
    if (removeBtn) {
      e.stopPropagation();
      removeSinglePhoto(removeBtn.dataset.floor, removeBtn.dataset.section, removeBtn.dataset.photoId);
      return;
    }

    // 3. Lightbox Preview
    const lightboxTrigger = e.target.closest('[data-action="lightbox"]');
    if (lightboxTrigger) {
      openLightbox(lightboxTrigger.dataset.url, `${lightboxTrigger.dataset.seq} - ${lightboxTrigger.dataset.title}`);
      return;
    }

    // 4. History: Load Date Data
    const loadBtn = e.target.closest('[data-action="history-load"]');
    if (loadBtn) {
      const id = loadBtn.dataset.historyId;
      const item = state.reportHistory.find((r) => r.id === id);
      if (item) {
        const site = getActiveSite();
        await saveDraft(state.siteId, state.reportDate, state.floors);

        state.reportDate = item.reportDate;
        const reconciled = reconcileFloorsForSite(site, item.floors);
        if (reconciled) {
          state.floors = reconciled;
        } else {
          const draft = await loadDraft(state.siteId, item.reportDate);
          state.floors = (draft && reconcileFloorsForSite(site, draft.floors)) || createEmptyFloors(site);
        }

        state.lastGeneratedPdf = item.pdfBlob
          ? {
              blob: item.pdfBlob,
              url: URL.createObjectURL(item.pdfBlob),
              fileName: item.fileName,
              totalPages: item.totalPages
            }
          : null;

        const modalHistory = document.getElementById('modal-history');
        if (modalHistory) modalHistory.classList.remove('active');
        refreshEntireUI();
        showToast(`Loaded full inspection data for ${site.name} (${item.formattedDate})!`, 'success');
      }
      return;
    }

    // 5. History: Download PDF
    const dlBtn = e.target.closest('[data-action="history-download"]');
    if (dlBtn) {
      const id = dlBtn.dataset.historyId;
      const item = state.reportHistory.find((r) => r.id === id);
      if (item && item.pdfBlob) {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(item.pdfBlob);
        link.download = item.fileName || `Mahajan_Facilities_${getActiveSite().slug}_${item.formattedDate}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast(`Downloading saved report for ${item.formattedDate}...`, 'success');
      }
      return;
    }

    // 6. History: View PDF in Tab
    const viewBtn = e.target.closest('[data-action="history-view"]');
    if (viewBtn) {
      const id = viewBtn.dataset.historyId;
      const item = state.reportHistory.find((r) => r.id === id);
      if (item && item.pdfBlob) {
        const url = URL.createObjectURL(item.pdfBlob);
        window.open(url, '_blank');
      }
      return;
    }

    // 7. History: Delete Record
    const delBtn = e.target.closest('[data-action="history-delete"]');
    if (delBtn) {
      const id = delBtn.dataset.historyId;
      await deleteReportFromHistory(id);
      state.reportHistory = await getReportHistory(state.siteId);
      const listContainer = document.getElementById('history-list-container');
      if (listContainer) listContainer.innerHTML = renderHistoryList(state.historyFilterDate);
      updateHistoryBadge();
      showToast('Report removed from history.', 'info');
    }
  });
}

/**
 * Attach DOM Event Handlers (re-bound after renderApp)
 */
function attachEventListeners() {
  // Collapsible Sites Dropdown inside sidebar
  const btnToggleSites = document.getElementById('btn-toggle-sites-dropdown');
  const sitesDropdownGroup = document.getElementById('sites-dropdown-group');
  if (btnToggleSites && sitesDropdownGroup) {
    btnToggleSites.addEventListener('click', () => {
      state.isSitesDropdownOpen = !state.isSitesDropdownOpen;
      sitesDropdownGroup.classList.toggle('open', state.isSitesDropdownOpen);
      btnToggleSites.setAttribute('aria-expanded', String(state.isSitesDropdownOpen));
    });
  }

  // Mobile Sidebar Toggle + swipe-left to close
  const btnOpenSidebar = document.getElementById('btn-open-sidebar');
  const btnCloseSidebar = document.getElementById('btn-close-sidebar');
  const sidebarBackdrop = document.getElementById('sidebar-backdrop');
  const sidebarEl = document.getElementById('sites-sidebar');

  if (btnOpenSidebar) btnOpenSidebar.addEventListener('click', () => setSidebarOpen(true));
  if (btnCloseSidebar) btnCloseSidebar.addEventListener('click', () => setSidebarOpen(false));
  if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', () => setSidebarOpen(false));

  if (sidebarEl) {
    let touchStartX = null;
    sidebarEl.addEventListener(
      'touchstart',
      (e) => {
        touchStartX = e.touches[0]?.clientX ?? null;
      },
      { passive: true }
    );
    sidebarEl.addEventListener(
      'touchend',
      (e) => {
        if (touchStartX === null) return;
        const touchEndX = e.changedTouches[0]?.clientX ?? touchStartX;
        if (touchStartX - touchEndX > 60 && window.innerWidth < 1024) {
          setSidebarOpen(false);
        }
        touchStartX = null;
      },
      { passive: true }
    );
  }

  // Date Picker change (both mobile & desktop inputs) -> Site + Date Isolated Session Switcher
  document.querySelectorAll('[data-role="report-date"]').forEach((dateInput) => {
    dateInput.addEventListener('change', async (e) => {
      const site = getActiveSite();
      const oldDate = state.reportDate;
      const newDate = e.target.value || getTodayYMD();
      if (oldDate === newDate) return;

      await saveDraft(state.siteId, oldDate, state.floors);
      state.reportDate = newDate;

      const existingDraft = await loadDraft(state.siteId, newDate);
      const reconciled = existingDraft ? reconcileFloorsForSite(site, existingDraft.floors) : null;
      if (reconciled) {
        state.floors = reconciled;
        const stats = getStats();
        showToast(`Loaded ${site.name} sheet for ${formatDisplayDate(newDate)} (${stats.grandTotal} photos).`, 'info');
      } else {
        state.floors = createEmptyFloors(site);
        showToast(`Fresh ${site.name} sheet opened for ${formatDisplayDate(newDate)}.`, 'info');
      }

      state.lastGeneratedPdf = null;
      refreshEntireUI();
    });
  });

  // Start Fresh Sheet for the current site & date
  const btnStartFresh = document.getElementById('btn-start-fresh');
  if (btnStartFresh) {
    btnStartFresh.addEventListener('click', async () => {
      const site = getActiveSite();
      state.floors = createEmptyFloors(site);
      state.lastGeneratedPdf = null;
      await clearDraft(state.siteId, state.reportDate);
      refreshEntireUI();
      showToast(`Started fresh sheet for ${site.name} (${formatDisplayDate(state.reportDate)}).`, 'info');
    });
  }

  // History Modal Toggle (both top bar button & sidebar tool item)
  const btnOpenHistory = document.getElementById('btn-open-history');
  const btnSidebarHistory = document.getElementById('btn-sidebar-history');
  const modalHistory = document.getElementById('modal-history');
  const btnCloseHistoryModal = document.getElementById('btn-close-history-modal');
  const btnCloseHistory = document.getElementById('btn-close-history');

  const openHistoryModal = async () => {
    setSidebarOpen(false);
    state.reportHistory = await getReportHistory(state.siteId);
    state.historyFilterDate = '';
    const listContainer = document.getElementById('history-list-container');
    if (listContainer) listContainer.innerHTML = renderHistoryList('');
    const filterInput = document.getElementById('history-filter-date');
    if (filterInput) filterInput.value = '';
    updateHistoryBadge();
    if (modalHistory) modalHistory.classList.add('active');
  };

  if (btnOpenHistory) btnOpenHistory.addEventListener('click', openHistoryModal);
  if (btnSidebarHistory) btnSidebarHistory.addEventListener('click', openHistoryModal);

  if (modalHistory) {
    [btnCloseHistoryModal, btnCloseHistory].forEach((btn) => {
      if (btn) btn.addEventListener('click', () => modalHistory.classList.remove('active'));
    });

    modalHistory.addEventListener('click', (e) => {
      if (e.target === modalHistory) modalHistory.classList.remove('active');
    });
  }

  // History Date Filter Handler
  const filterDateInput = document.getElementById('history-filter-date');
  if (filterDateInput) {
    filterDateInput.addEventListener('change', (e) => {
      const selected = e.target.value;
      state.historyFilterDate = selected;
      const listContainer = document.getElementById('history-list-container');
      if (listContainer) listContainer.innerHTML = renderHistoryList(selected);
    });
  }

  const btnShowAllDates = document.getElementById('btn-history-show-all');
  if (btnShowAllDates) {
    btnShowAllDates.addEventListener('click', () => {
      state.historyFilterDate = '';
      const filterInput = document.getElementById('history-filter-date');
      if (filterInput) filterInput.value = '';
      const listContainer = document.getElementById('history-list-container');
      if (listContainer) listContainer.innerHTML = renderHistoryList('');
    });
  }

  // PWA Install Button Click
  const btnInstallApp = document.getElementById('btn-install-app');
  const modalInstall = document.getElementById('modal-install-guide');
  const btnCloseInstallModal = document.getElementById('btn-close-install-modal');
  const btnCloseInstallGuide = document.getElementById('btn-close-install-guide');
  const btnTriggerNativeInstall = document.getElementById('btn-trigger-native-install');

  if (btnInstallApp) {
    btnInstallApp.addEventListener('click', async () => {
      setSidebarOpen(false);
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const { outcome } = await deferredInstallPrompt.userChoice;
        if (outcome === 'accepted') {
          showToast('Mahajan Facilities App installed successfully!', 'success');
          btnInstallApp.style.display = 'none';
        }
        deferredInstallPrompt = null;
      } else if (modalInstall) {
        modalInstall.classList.add('active');
      }
    });
  }

  if (modalInstall) {
    [btnCloseInstallModal, btnCloseInstallGuide].forEach((btn) => {
      if (btn) btn.addEventListener('click', () => modalInstall.classList.remove('active'));
    });
    modalInstall.addEventListener('click', (e) => {
      if (e.target === modalInstall) modalInstall.classList.remove('active');
    });
  }

  if (btnTriggerNativeInstall && deferredInstallPrompt) {
    btnTriggerNativeInstall.style.display = 'inline-flex';
    btnTriggerNativeInstall.addEventListener('click', () => {
      deferredInstallPrompt.prompt();
      modalInstall.classList.remove('active');
    });
  }

  // Cloud Guide Modal
  const btnCloudGuide = document.getElementById('btn-cloud-guide');
  const modalCloud = document.getElementById('modal-cloud-guide');
  const btnCloseCloudModal = document.getElementById('btn-close-cloud-modal');
  const btnCloseCloudGuide = document.getElementById('btn-close-cloud-guide');

  if (btnCloudGuide && modalCloud) {
    btnCloudGuide.addEventListener('click', () => {
      setSidebarOpen(false);
      modalCloud.classList.add('active');
    });
    [btnCloseCloudModal, btnCloseCloudGuide].forEach((btn) => {
      if (btn) btn.addEventListener('click', () => modalCloud.classList.remove('active'));
    });
    modalCloud.addEventListener('click', (e) => {
      if (e.target === modalCloud) modalCloud.classList.remove('active');
    });
  }

  // Quick Nav Pills Click
  document.querySelectorAll('[data-target-floor]').forEach((pill) => {
    pill.addEventListener('click', () => {
      const floorId = pill.dataset.targetFloor;
      state.expandedFloors.add(floorId);
      updateFloorAccordionVisual(floorId, true);
      const targetCard = document.getElementById(`floor-card-${floorId}`);
      if (targetCard) targetCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // Accordion Header Toggle
  document.querySelectorAll('[data-toggle-floor]').forEach((header) => {
    header.addEventListener('click', () => {
      const floorId = header.dataset.toggleFloor;
      const isExpanded = state.expandedFloors.has(floorId);
      if (isExpanded) {
        state.expandedFloors.delete(floorId);
        updateFloorAccordionVisual(floorId, false);
      } else {
        state.expandedFloors.add(floorId);
        updateFloorAccordionVisual(floorId, true);
      }
    });
  });

  // Expand All / Collapse All
  const btnExpandAll = document.getElementById('btn-expand-all');
  if (btnExpandAll) {
    btnExpandAll.addEventListener('click', () => {
      state.floors.forEach((f) => state.expandedFloors.add(f.id));
      state.floors.forEach((f) => updateFloorAccordionVisual(f.id, true));
    });
  }

  const btnCollapseAll = document.getElementById('btn-collapse-all');
  if (btnCollapseAll) {
    btnCollapseAll.addEventListener('click', () => {
      state.expandedFloors.clear();
      state.floors.forEach((f) => updateFloorAccordionVisual(f.id, false));
    });
  }

  // File & Camera Upload Button Clicks
  document.querySelectorAll('[data-action="upload-files"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const fileInput = document.getElementById(`file-input-${btn.dataset.floor}-${btn.dataset.section}`);
      if (fileInput) fileInput.click();
    });
  });

  document.querySelectorAll('[data-action="upload-camera"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const camInput = document.getElementById(`camera-input-${btn.dataset.floor}-${btn.dataset.section}`);
      if (camInput) camInput.click();
    });
  });

  // File Input Change Handlers
  document.querySelectorAll('.hidden-file-input').forEach((input) => {
    input.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length > 0) {
        await handleFilesUpload(input.dataset.floor, input.dataset.section, files);
      }
      input.value = '';
    });
  });

  // Drag and Drop support on dropzones
  document.querySelectorAll('.upload-dropzone').forEach((dropzone) => {
    ['dragenter', 'dragover'].forEach((eventName) => {
      dropzone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('dragover');
      });
    });

    ['dragleave', 'drop'].forEach((eventName) => {
      dropzone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('dragover');
      });
    });

    dropzone.addEventListener('drop', async (e) => {
      const files = Array.from(e.dataTransfer.files || []);
      if (files.length > 0) {
        await handleFilesUpload(dropzone.dataset.floor, dropzone.dataset.section, files);
      }
    });
  });

  // Lightbox Close
  const btnCloseLightbox = document.getElementById('btn-close-lightbox');
  const modalLightbox = document.getElementById('modal-lightbox');
  if (btnCloseLightbox && modalLightbox) {
    btnCloseLightbox.addEventListener('click', () => modalLightbox.classList.remove('active'));
    modalLightbox.addEventListener('click', (e) => {
      if (e.target === modalLightbox) modalLightbox.classList.remove('active');
    });
  }

  // Clear Day Modal
  const btnClearAll = document.getElementById('btn-clear-all');
  const modalClear = document.getElementById('modal-clear-confirm');
  const btnCancelClear = document.getElementById('btn-cancel-clear');
  const btnCloseClear = document.getElementById('btn-close-clear-modal');
  const btnConfirmClear = document.getElementById('btn-confirm-clear');

  if (btnClearAll && modalClear) {
    btnClearAll.addEventListener('click', () => modalClear.classList.add('active'));
    [btnCancelClear, btnCloseClear].forEach((btn) => {
      if (btn) btn.addEventListener('click', () => modalClear.classList.remove('active'));
    });
    modalClear.addEventListener('click', (e) => {
      if (e.target === modalClear) modalClear.classList.remove('active');
    });

    if (btnConfirmClear) {
      btnConfirmClear.addEventListener('click', async () => {
        const site = getActiveSite();
        state.floors = createEmptyFloors(site);
        state.lastGeneratedPdf = null;
        await clearDraft(state.siteId, state.reportDate);
        modalClear.classList.remove('active');
        refreshEntireUI();
        showToast(`Cleared photos for ${site.name} (${formatDisplayDate(state.reportDate)}).`, 'info');
      });
    }
  }

  // Generate & Download PDF
  const btnGenerate = document.getElementById('btn-generate-pdf');
  if (btnGenerate) btnGenerate.addEventListener('click', handleGeneratePdfClick);

  const btnDownload = document.getElementById('btn-download-pdf');
  if (btnDownload) btnDownload.addEventListener('click', handleDownloadPdfClick);

  // PDF Success Modal actions
  const btnCloseSuccess = document.getElementById('btn-close-pdf-success');
  const modalSuccess = document.getElementById('modal-pdf-success');
  const btnModalDownload = document.getElementById('btn-modal-download');
  const btnModalOpen = document.getElementById('btn-modal-open');
  const btnModalNewDay = document.getElementById('btn-modal-new-day');

  if (btnCloseSuccess && modalSuccess) {
    btnCloseSuccess.addEventListener('click', () => modalSuccess.classList.remove('active'));
    modalSuccess.addEventListener('click', (e) => {
      if (e.target === modalSuccess) modalSuccess.classList.remove('active');
    });
  }

  if (btnModalDownload) {
    btnModalDownload.addEventListener('click', () => {
      handleDownloadPdfClick();
      modalSuccess.classList.remove('active');
    });
  }

  if (btnModalOpen) {
    btnModalOpen.addEventListener('click', () => {
      if (state.lastGeneratedPdf && state.lastGeneratedPdf.url) {
        window.open(state.lastGeneratedPdf.url, '_blank');
      }
    });
  }

  if (btnModalNewDay) {
    btnModalNewDay.addEventListener('click', async () => {
      const site = getActiveSite();
      modalSuccess.classList.remove('active');
      const [y, m, day] = state.reportDate.split('-').map(Number);
      const d = new Date(y, m - 1, day);
      d.setDate(d.getDate() + 1);
      const nextYMD = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

      state.reportDate = nextYMD;
      const existingDraft = await loadDraft(state.siteId, nextYMD);
      const reconciled = existingDraft ? reconcileFloorsForSite(site, existingDraft.floors) : null;
      state.floors = reconciled || createEmptyFloors(site);
      state.lastGeneratedPdf = null;
      refreshEntireUI();
      showToast(`Started new day sheet for ${site.name} (${formatDisplayDate(nextYMD)})!`, 'success');
    });
  }
}

function updateFloorAccordionVisual(floorId, isExpanded) {
  const card = document.getElementById(`floor-card-${floorId}`);
  if (card) card.classList.toggle('expanded', isExpanded);
}

async function handleFilesUpload(floorId, sectionKey, files) {
  const site = getActiveSite();
  const floor = state.floors.find((f) => f.id === floorId);
  if (!floor) return;

  const maxPhotos = sectionKey === 'single' ? site.maxPhotosPerFloor : site.maxPhotosPerSection;
  const targetPhotos = getFloorSectionPhotos(floor, sectionKey);
  const remainingSlots = maxPhotos - targetPhotos.length;
  const unitLower = (site.unitLabel || 'Floor').toLowerCase();

  if (remainingSlots <= 0) {
    showToast(`Maximum limit of ${maxPhotos} photos reached for this ${sectionKey === 'single' ? unitLower : 'section'}.`, 'warning');
    return;
  }

  const validFiles = [];
  const invalidFiles = [];

  for (const file of files) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'webp'].includes(ext) || file.type.startsWith('image/')) {
      validFiles.push(file);
    } else {
      invalidFiles.push(file.name);
    }
  }

  if (invalidFiles.length > 0) {
    showToast(`Skipped ${invalidFiles.length} unsupported file(s). Only JPG, JPEG, PNG, WEBP allowed.`, 'error');
  }

  if (validFiles.length === 0) return;

  const filesToProcess = validFiles.slice(0, remainingSlots);
  const skippedCount = validFiles.length - filesToProcess.length;

  if (skippedCount > 0) {
    showToast(`Adding ${filesToProcess.length} photo(s). ${skippedCount} skipped (${maxPhotos} photos maximum).`, 'warning');
  } else {
    showToast(`Processing ${filesToProcess.length} image(s)...`, 'info');
  }

  let addedCount = 0;
  for (const file of filesToProcess) {
    try {
      const processed = await processImageFile(file);
      targetPhotos.push(processed);
      addedCount++;
    } catch (err) {
      showToast(`Error processing ${file.name}: ${err.message}`, 'error');
    }
  }

  if (addedCount > 0) {
    await autoSaveState();
    refreshSectionUI(floorId, sectionKey);
    updateGlobalStatsUI();
    showToast(`Successfully added ${addedCount} photo(s) to ${floor.name}.`, 'success');
  }
}

async function removeSinglePhoto(floorId, sectionKey, photoId) {
  const floor = state.floors.find((f) => f.id === floorId);
  if (!floor) return;

  if (sectionKey === 'single') {
    floor.photos = (floor.photos || []).filter((p) => p.id !== photoId);
  } else if (sectionKey === 'general') {
    floor.generalPhotos = (floor.generalPhotos || []).filter((p) => p.id !== photoId);
  } else {
    floor.washroomPhotos = (floor.washroomPhotos || []).filter((p) => p.id !== photoId);
  }

  await autoSaveState();
  refreshSectionUI(floorId, sectionKey);
  updateGlobalStatsUI();
  showToast('Photo removed.', 'info');
}

function refreshSectionUI(floorId, sectionKey) {
  const site = getActiveSite();
  const floor = state.floors.find((f) => f.id === floorId);
  if (!floor) return;

  const maxPhotos = sectionKey === 'single' ? site.maxPhotosPerFloor : site.maxPhotosPerSection;
  const photos = getFloorSectionPhotos(floor, sectionKey);
  const count = photos.length;
  const isFull = count >= maxPhotos;

  const unitLabel = site.unitLabel || 'Floor';
  const grid = document.getElementById(`grid-${floorId}-${sectionKey}`);
  if (grid) {
    grid.innerHTML = renderThumbnailCards(floorId, sectionKey, photos, unitLabel);
  }

  const badge = document.getElementById(`badge-${floorId}-${sectionKey}`);
  if (badge) {
    badge.className = `photo-counter-badge ${isFull ? 'limit-reached' : count > 0 ? 'has-photos' : ''}`;
    badge.textContent = `${count} / ${maxPhotos} Photos`;
  }

  const dropzone = document.getElementById(`dropzone-${floorId}-${sectionKey}`);
  if (dropzone) {
    const promptEl = dropzone.querySelector('.dropzone-prompt');
    if (promptEl) {
      const label = sectionKey === 'single' ? unitLabel : 'Section';
      promptEl.textContent = isFull
        ? `${label} limit reached (${maxPhotos}/${maxPhotos})`
        : 'Upload or Drag Cleaning Photos Here';
    }
    dropzone.querySelectorAll('button').forEach((b) => {
      b.disabled = isFull;
    });
  }

  const card = document.getElementById(`floor-card-${floorId}`);
  if (card) {
    const badgesContainer = card.querySelector('.floor-header-badges');
    if (badgesContainer) {
      badgesContainer.innerHTML = renderFloorHeaderBadges(site, floor);
    }
  }

  const pill = document.querySelector(`[data-target-floor="${floorId}"]`);
  if (pill) {
    const total = getFloorTotalCount(site, floor);
    pill.className = `floor-pill ${total > 0 ? 'has-photos' : ''}`;
    const pillCount = pill.querySelector('.pill-count');
    if (pillCount) pillCount.textContent = total;
  }
}

function updateGlobalStatsUI() {
  const site = getActiveSite();
  const stats = getStats();
  const totalFloors = site.floors.length;

  const kpiGen = document.getElementById('kpi-general-val');
  if (kpiGen) kpiGen.textContent = stats.totalGeneral;

  const kpiWash = document.getElementById('kpi-washroom-val');
  if (kpiWash) kpiWash.textContent = stats.totalWashroom;

  const kpiFloorsDone = document.getElementById('kpi-floors-done-val');
  if (kpiFloorsDone) kpiFloorsDone.textContent = `${stats.floorsWithPhotos}/${totalFloors}`;

  const kpiTot = document.getElementById('kpi-total-val');
  if (kpiTot) kpiTot.textContent = stats.grandTotal;

  const progressCount = document.getElementById('progress-floor-count');
  const unitLabelPlural = site.unitLabelPlural || 'Floors';
  if (progressCount) progressCount.textContent = `${stats.floorsWithPhotos} of ${totalFloors} ${unitLabelPlural} Documented`;

  const percent = Math.round((stats.floorsWithPhotos / totalFloors) * 100);
  const progressPercent = document.getElementById('progress-percent');
  if (progressPercent) progressPercent.textContent = `${percent}%`;

  const progressFill = document.getElementById('progress-fill-bar');
  if (progressFill) progressFill.style.width = `${percent}%`;

  const chipTot = document.getElementById('bar-total-chip');
  if (chipTot) chipTot.textContent = `📸 ${stats.grandTotal} Photos`;

  const chipFloors = document.getElementById('bar-floors-chip');
  if (chipFloors) chipFloors.textContent = `🏢 ${stats.floorsWithPhotos}/${totalFloors}`;

  const btnGen = document.getElementById('btn-generate-pdf');
  if (btnGen) {
    btnGen.title = stats.grandTotal === 0 ? 'Upload at least 1 photo to generate PDF' : '';
  }
}

function refreshEntireUI() {
  renderApp();
}

function openLightbox(url, title) {
  const modal = document.getElementById('modal-lightbox');
  const img = document.getElementById('lightbox-img');
  const titleEl = document.getElementById('lightbox-title');
  if (modal && img && titleEl) {
    img.src = url;
    titleEl.textContent = title;
    modal.classList.add('active');
  }
}

async function handleGeneratePdfClick() {
  if (!state.reportDate) {
    showToast('Please select a Report Date before generating the PDF.', 'error');
    return;
  }

  const site = getActiveSite();
  const stats = getStats();
  if (stats.grandTotal === 0) {
    showToast('Please upload at least one photo before generating the cleaning report PDF.', 'warning');
    return;
  }

  state.isGenerating = true;
  const modalGen = document.getElementById('modal-generation');
  const statusEl = document.getElementById('gen-modal-status');
  const subEl = document.getElementById('gen-modal-sub');

  if (modalGen) modalGen.classList.add('active');

  try {
    const result = await generateDailyReportPDF({
      site,
      reportDate: state.reportDate,
      floors: state.floors,
      onProgress: (p) => {
        if (statusEl) statusEl.textContent = p.message || 'Generating PDF...';
        if (subEl && p.step === 'floor') {
          subEl.textContent = `${site.name} — Floor ${p.current} of ${p.total}`;
        }
      }
    });

    state.lastGeneratedPdf = result;

    try {
      const historyRecord = {
        id: `rep_${site.id}_${state.reportDate}_${Date.now()}`,
        siteId: site.id,
        siteName: site.name,
        reportDate: state.reportDate,
        formattedDate: formatDisplayDate(state.reportDate),
        createdAt: Date.now(),
        totalPhotos: stats.grandTotal,
        generalPhotos: stats.totalGeneral,
        washroomPhotos: stats.totalWashroom,
        floorsDocumented: stats.floorsWithPhotos,
        totalPages: result.totalPages,
        fileName: result.fileName,
        pdfBlob: result.blob,
        floors: cloneFloorsSnapshot(state.floors)
      };
      await saveReportToHistory(historyRecord);
      state.reportHistory = await getReportHistory(site.id);
      updateHistoryBadge();
    } catch (saveErr) {
      console.warn('Could not auto-archive report to history:', saveErr);
    }

    if (modalGen) modalGen.classList.remove('active');

    const modalSuccess = document.getElementById('modal-pdf-success');
    const filenameEl = document.getElementById('pdf-success-filename');
    const detailsEl = document.getElementById('pdf-success-details');
    const btnDownload = document.getElementById('btn-download-pdf');

    if (filenameEl) filenameEl.textContent = result.fileName;
    if (detailsEl) {
      const sizeStr = formatBytes(result.blob.size);
      detailsEl.textContent = `Site: ${site.name} | Total Pages: ${result.totalPages} | Size: ${sizeStr} | Date: ${formatDisplayDate(state.reportDate)}`;
    }

    if (btnDownload) btnDownload.style.display = 'inline-flex';
    const actionBtns = document.querySelector('.action-bar-buttons');
    if (actionBtns) actionBtns.classList.add('has-download');
    if (modalSuccess) modalSuccess.classList.add('active');

    showToast(`${site.name} PDF generated & saved to History!`, 'success');
  } catch (err) {
    console.error('PDF Generation Error:', err);
    if (modalGen) modalGen.classList.remove('active');
    showToast(`Failed to generate PDF: ${err.message}`, 'error');
  } finally {
    state.isGenerating = false;
  }
}

function handleDownloadPdfClick() {
  if (!state.lastGeneratedPdf) {
    showToast('Please generate the PDF report first.', 'warning');
    return;
  }

  const { blob, fileName } = state.lastGeneratedPdf;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  showToast(`Downloading ${fileName}...`, 'success');
}

async function initApp() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Service Worker registration skipped:', err);
      });
    });
  }

  try {
    const savedSiteId = await getLastActiveSite();
    const activeSite = getSiteById(savedSiteId);
    state.siteId = activeSite.id;
    state.expandedFloors = new Set([activeSite.floors[0].id]);

    state.reportHistory = await getReportHistory(activeSite.id);
    const lastDate = await getLastActiveDate(activeSite.id);
    const activeDate = lastDate || getTodayYMD();
    state.reportDate = activeDate;

    const draft = await loadDraft(activeSite.id, activeDate);
    const reconciled = draft ? reconcileFloorsForSite(activeSite, draft.floors) : null;
    state.floors = reconciled || createEmptyFloors(activeSite);

    renderApp();
    const stats = getStats();
    if (stats.grandTotal > 0) {
      showToast(`Restored ${activeSite.name} draft for ${formatDisplayDate(activeDate)} (${stats.grandTotal} photos).`, 'info');
    }
  } catch (err) {
    console.warn('Draft initialization failed:', err);
    renderApp();
  }
}

initApp();
