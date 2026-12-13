// src/db.js
// Capa de persistencia offline en IndexedDB para reportes, muestras QR y cola de sincronización.

const DB_NAME = 'yakumantaro_alerta_db';
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB no disponible'));
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('syncQueue')) {
        db.createObjectStore('syncQueue', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('state')) {
        db.createObjectStore('state', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineItem(item) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('syncQueue', 'readwrite');
      tx.objectStore('syncQueue').put({
        ...item,
        id: item.id || `q-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
        queuedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful fallback to localStorage if IndexedDB is blocked in private mode
    const existing = JSON.parse(localStorage.getItem('ym_sync_queue') || '[]');
    existing.push({ ...item, id: item.id || `q-${Date.now()}`, queuedAt: new Date().toISOString() });
    localStorage.setItem('ym_sync_queue', JSON.stringify(existing));
    return true;
  }
}

export async function getSyncQueue() {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('syncQueue', 'readonly');
      const req = tx.objectStore('syncQueue').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return JSON.parse(localStorage.getItem('ym_sync_queue') || '[]');
  }
}

export async function removeQueueItem(id) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('syncQueue', 'readwrite');
      tx.objectStore('syncQueue').delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existing = JSON.parse(localStorage.getItem('ym_sync_queue') || '[]');
    localStorage.setItem('ym_sync_queue', JSON.stringify(existing.filter((x) => x.id !== id)));
    return true;
  }
}

export async function saveLocalSnapshot(key, value) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('state', 'readwrite');
      tx.objectStore('state').put({ key, value, updatedAt: Date.now() });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(`ym_state_${key}`, JSON.stringify(value));
    } catch {
      // ignore quota error
    }
    return false;
  }
}

export async function loadLocalSnapshot(key) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('state', 'readonly');
      const req = tx.objectStore('state').get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem(`ym_state_${key}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
}
