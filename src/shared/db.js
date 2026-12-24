(() => {
  'use strict';

  const DB_NAME = 'launchpad-db';
  const DB_VERSION = 1;
  const STORES = {
    kv: 'kv',
    icons: 'icons',
    snapshots: 'snapshots'
  };

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORES.kv)) {
          db.createObjectStore(STORES.kv);
        }
        if (!db.objectStoreNames.contains(STORES.icons)) {
          db.createObjectStore(STORES.icons);
        }
        if (!db.objectStoreNames.contains(STORES.snapshots)) {
          db.createObjectStore(STORES.snapshots);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
    return dbPromise;
  }

  function runTx(storeName, mode, operation) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const store = tx.objectStore(storeName);
          let request;
          try {
            request = operation(store, tx);
          } catch (err) {
            reject(err);
            return;
          }
          if (request && typeof request.addEventListener === 'function') {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          } else {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
          }
        })
    );
  }

  async function getKV(key, fallback = null) {
    const value = await runTx(STORES.kv, 'readonly', (store) => store.get(key));
    return value === undefined ? fallback : value;
  }

  async function setKV(key, value) {
    await runTx(STORES.kv, 'readwrite', (store) => store.put(value, key));
    return value;
  }

  async function removeKV(key) {
    await runTx(STORES.kv, 'readwrite', (store) => store.delete(key));
  }

  async function getAllKV() {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORES.kv, 'readonly');
          const store = tx.objectStore(STORES.kv);
          const result = {};
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (cursor) {
              result[cursor.key] = cursor.value;
              cursor.continue();
            } else {
              resolve(result);
            }
          };
          cursorReq.onerror = () => reject(cursorReq.error);
        })
    );
  }

  async function getIcon(key) {
    const entry = await runTx(STORES.icons, 'readonly', (store) => store.get(key));
    return entry || null;
  }

  async function putIcon(key, blob, url) {
    await runTx(STORES.icons, 'readwrite', (store) =>
      store.put({ blob, url, size: blob ? blob.size : 0, updatedAt: Date.now() }, key)
    );
  }

  async function deleteIcon(key) {
    await runTx(STORES.icons, 'readwrite', (store) => store.delete(key));
  }

  async function clearIcons() {
    await runTx(STORES.icons, 'readwrite', (store) => store.clear());
  }

  async function getIconStats() {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORES.icons, 'readonly');
          const store = tx.objectStore(STORES.icons);
          let count = 0;
          let bytes = 0;
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (cursor) {
              count += 1;
              bytes += cursor.value?.size || cursor.value?.blob?.size || 0;
              cursor.continue();
            } else {
              resolve({ count, bytes });
            }
          };
          cursorReq.onerror = () => reject(cursorReq.error);
        })
    );
  }

  async function getSnapshot(key = 'bookmarks') {
    const entry = await runTx(STORES.snapshots, 'readonly', (store) => store.get(key));
    return entry || null;
  }

  async function setSnapshot(key, value) {
    await runTx(STORES.snapshots, 'readwrite', (store) =>
      store.put({ data: value, updatedAt: Date.now() }, key)
    );
  }

  async function clearAll() {
    await Promise.all([
      runTx(STORES.kv, 'readwrite', (store) => store.clear()),
      runTx(STORES.icons, 'readwrite', (store) => store.clear()),
      runTx(STORES.snapshots, 'readwrite', (store) => store.clear())
    ]);
  }

  async function exportAll() {
    const [kv, iconStats, snapshot] = await Promise.all([
      getAllKV(),
      getIconStats(),
      getSnapshot('bookmarks')
    ]);
    return {
      db: DB_NAME,
      version: DB_VERSION,
      exportedAt: new Date().toISOString(),
      iconCache: iconStats,
      snapshotUpdatedAt: snapshot?.updatedAt || null,
      kv
    };
  }

  globalThis.LaunchpadDB = {
    DB_NAME,
    DB_VERSION,
    STORES,
    getKV,
    setKV,
    removeKV,
    getAllKV,
    getIcon,
    putIcon,
    deleteIcon,
    clearIcons,
    getIconStats,
    getSnapshot,
    setSnapshot,
    clearAll,
    exportAll
  };
})();
