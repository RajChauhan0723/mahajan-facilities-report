// IndexedDB persistence for Mahajan Facilities Daily Cleaning Report
// Site- and date-isolated drafts & history (backward-compatible with legacy Shantigram Gurukul data)
import { DEFAULT_SITE_ID } from './sites.js';

const DB_NAME = 'MahajanHousekeepingDB';
const DB_VERSION = 2;
const DRAFT_STORE = 'report_draft';
const HISTORY_STORE = 'report_history';

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB is not supported in this browser'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(DRAFT_STORE)) {
        db.createObjectStore(DRAFT_STORE);
      }
      if (!db.objectStoreNames.contains(HISTORY_STORE)) {
        const historyStore = db.createObjectStore(HISTORY_STORE, { keyPath: 'id' });
        historyStore.createIndex('reportDate', 'reportDate', { unique: false });
        historyStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onsuccess = (event) => {
      resolve(event.target.result);
    };

    request.onerror = (event) => {
      reject(event.target.error || new Error('Failed to open database'));
    };
  });
}

function getDraftKey(siteId, reportDate) {
  return `draft_${siteId || DEFAULT_SITE_ID}_${reportDate || 'default'}`;
}

function getLegacyDraftKey(reportDate) {
  return 'draft_' + (reportDate || 'default');
}

function getSiteLastDateKey(siteId) {
  return `last_active_date_${siteId || DEFAULT_SITE_ID}`;
}

// ==========================================
// SITE + DATE SPECIFIC DRAFT PERSISTENCE
// ==========================================

export async function saveActiveSite(siteId) {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE, 'readwrite');
      tx.objectStore(DRAFT_STORE).put(siteId || DEFAULT_SITE_ID, 'last_active_site');
      tx.oncomplete = () => resolve(true);
      tx.onerror = (e) => reject(e.target.error);
    });
  } catch (err) {
    console.warn('Could not save active site to IndexedDB:', err);
    return false;
  }
}

export async function getLastActiveSite() {
  try {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const tx = db.transaction(DRAFT_STORE, 'readonly');
      const req = tx.objectStore(DRAFT_STORE).get('last_active_site');
      req.onsuccess = () => resolve(req.result || DEFAULT_SITE_ID);
      req.onerror = () => resolve(DEFAULT_SITE_ID);
    });
  } catch (err) {
    return DEFAULT_SITE_ID;
  }
}

export async function saveDraft(siteId, reportDate, floorsData) {
  try {
    const resolvedSiteId = siteId || DEFAULT_SITE_ID;
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE, 'readwrite');
      const store = tx.objectStore(DRAFT_STORE);

      const payload = {
        siteId: resolvedSiteId,
        reportDate: reportDate,
        floors: floorsData,
        savedAt: Date.now()
      };

      store.put(payload, getDraftKey(resolvedSiteId, reportDate));
      store.put(reportDate, getSiteLastDateKey(resolvedSiteId));
      store.put(resolvedSiteId, 'last_active_site');

      tx.oncomplete = () => resolve(true);
      tx.onerror = (e) => reject(e.target.error);
    });
  } catch (err) {
    console.warn('Could not auto-save draft to IndexedDB:', err);
    return false;
  }
}

export async function loadDraft(siteId, reportDate) {
  try {
    const resolvedSiteId = siteId || DEFAULT_SITE_ID;
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE, 'readonly');
      const store = tx.objectStore(DRAFT_STORE);
      const req = store.get(getDraftKey(resolvedSiteId, reportDate));

      req.onsuccess = () => {
        if (req.result) {
          resolve(req.result);
          return;
        }
        // Fallback to legacy date-only key for default site (Shantigram Gurukul)
        if (resolvedSiteId === DEFAULT_SITE_ID) {
          const legacyReq = store.get(getLegacyDraftKey(reportDate));
          legacyReq.onsuccess = () => resolve(legacyReq.result || null);
          legacyReq.onerror = () => resolve(null);
        } else {
          resolve(null);
        }
      };
      req.onerror = (e) => reject(e.target.error);
    });
  } catch (err) {
    console.warn('Could not load draft from IndexedDB:', err);
    return null;
  }
}

export async function clearDraft(siteId, reportDate) {
  try {
    const resolvedSiteId = siteId || DEFAULT_SITE_ID;
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DRAFT_STORE, 'readwrite');
      const store = tx.objectStore(DRAFT_STORE);
      store.delete(getDraftKey(resolvedSiteId, reportDate));
      if (resolvedSiteId === DEFAULT_SITE_ID) {
        store.delete(getLegacyDraftKey(reportDate));
      }

      tx.oncomplete = () => resolve(true);
      tx.onerror = (e) => reject(e.target.error);
    });
  } catch (err) {
    console.warn('Could not clear draft from IndexedDB:', err);
    return false;
  }
}

export async function getLastActiveDate(siteId) {
  try {
    const resolvedSiteId = siteId || DEFAULT_SITE_ID;
    const db = await openDatabase();
    return new Promise((resolve) => {
      const tx = db.transaction(DRAFT_STORE, 'readonly');
      const store = tx.objectStore(DRAFT_STORE);
      const req = store.get(getSiteLastDateKey(resolvedSiteId));

      req.onsuccess = () => {
        if (req.result) {
          resolve(req.result);
          return;
        }
        // Fallback to legacy key only for Shantigram Gurukul
        if (resolvedSiteId === DEFAULT_SITE_ID) {
          const legacyReq = store.get('last_active_date');
          legacyReq.onsuccess = () => resolve(legacyReq.result || null);
          legacyReq.onerror = () => resolve(null);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch (err) {
    return null;
  }
}

// ==========================================
// REPORT HISTORY PERSISTENCE (Site-isolated past reports)
// ==========================================

export async function saveReportToHistory(report) {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(HISTORY_STORE, 'readwrite');
      const store = tx.objectStore(HISTORY_STORE);
      const req = store.put(report);

      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e.target.error);
    });
  } catch (err) {
    console.warn('Could not save report to history:', err);
    return false;
  }
}

export async function getReportHistory(siteId) {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(HISTORY_STORE, 'readonly');
      const store = tx.objectStore(HISTORY_STORE);
      const req = store.getAll();

      req.onsuccess = () => {
        let list = req.result || [];
        if (siteId) {
          list = list.filter((item) => {
            const itemSiteId = item.siteId || DEFAULT_SITE_ID;
            return itemSiteId === siteId;
          });
        }
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(list);
      };
      req.onerror = (e) => reject(e.target.error);
    });
  } catch (err) {
    console.warn('Could not get report history:', err);
    return [];
  }
}

export async function deleteReportFromHistory(id) {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(HISTORY_STORE, 'readwrite');
      const store = tx.objectStore(HISTORY_STORE);
      const req = store.delete(id);

      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e.target.error);
    });
  } catch (err) {
    console.warn('Could not delete report from history:', err);
    return false;
  }
}

export async function clearAllReportHistory() {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(HISTORY_STORE, 'readwrite');
      const store = tx.objectStore(HISTORY_STORE);
      const req = store.clear();

      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e.target.error);
    });
  } catch (err) {
    console.warn('Could not clear report history:', err);
    return false;
  }
}
