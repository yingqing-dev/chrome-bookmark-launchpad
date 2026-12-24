'use strict';

importScripts(
  '../shared/db.js',
  '../shared/config.js',
  '../shared/utils.js',
  '../shared/organizer.js'
);

const DB = globalThis.LaunchpadDB;
const C = globalThis.LaunchpadConfig;
const U = globalThis.LaunchpadUtils;
const ORG = globalThis.LaunchpadOrganizer;

const ALARM_NAME = 'launchpad-bridge-keepalive';
const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:43120';

let polling = false;

async function getBridgeConfig() {
  const saved = (await DB.getKV('bridge', null)) || {};
  return {
    enabled: Boolean(saved.enabled),
    url: String(saved.url || DEFAULT_BRIDGE_URL).replace(/\/+$/, ''),
    token: String(saved.token || '').trim()
  };
}

async function handleCommand(cmd) {
  const { action, payload = {} } = cmd || {};

  switch (action) {
    // 书签与批量整理
    case 'bookmarks.tree':
      return ORG.getTree();
    case 'bookmarks.plan.preview':
      return ORG.previewPlan(payload.plan ?? payload);
    case 'bookmarks.plan.apply':
      return ORG.applyPlan(payload.plan ?? payload);
    case 'bookmarks.create':
      return ORG.createBookmark(payload);
    case 'bookmarks.update':
      return ORG.updateBookmark(payload.id, payload);
    case 'bookmarks.move':
      return ORG.moveBookmark(payload.id, payload);
    case 'bookmarks.remove':
      return ORG.removeBookmark(payload.id);

    // 启动台状态与配置（IndexedDB）
    case 'state.get': {
      const [kv, iconStats, snapshot] = await Promise.all([
        DB.getAllKV(),
        DB.getIconStats(),
        DB.getSnapshot('bookmarks')
      ]);
      return {
        kv,
        iconStats,
        snapshotUpdatedAt: snapshot?.updatedAt || null,
        effectiveCatalog: U.mergeCatalog(kv.presetCatalog || {}, kv.deletedPresetHosts || []),
        effectivePreferences: { ...C.DEFAULT_PREFERENCES, ...(kv.preferences || {}) }
      };
    }
    case 'preferences.get': {
      const saved = await DB.getKV('preferences', {});
      return { ...C.DEFAULT_PREFERENCES, ...saved };
    }
    case 'preferences.set': {
      const current = (await DB.getKV('preferences', {})) || {};
      const next = { ...C.DEFAULT_PREFERENCES, ...current, ...payload };
      await DB.setKV('preferences', next);
      return next;
    }
    case 'icons.catalog.get': {
      const [presetCatalog, deletedPresetHosts] = await Promise.all([
        DB.getKV('presetCatalog', {}),
        DB.getKV('deletedPresetHosts', [])
      ]);
      return {
        presetCatalog,
        deletedPresetHosts,
        effectiveCatalog: U.mergeCatalog(presetCatalog, deletedPresetHosts)
      };
    }
    case 'icons.catalog.set': {
      const { host, urls } = payload;
      if (host && Array.isArray(urls)) {
        const cleanHost = String(host).trim().toLowerCase().replace(/^www\./, '');
        const presetCatalog = (await DB.getKV('presetCatalog', {})) || {};
        const deleted = ((await DB.getKV('deletedPresetHosts', [])) || []).filter((h) => h !== cleanHost);
        presetCatalog[cleanHost] = urls.map((u) => String(u).trim()).filter((u) => U.isValidIconUrl(u));
        await Promise.all([
          DB.setKV('presetCatalog', presetCatalog),
          DB.setKV('deletedPresetHosts', deleted)
        ]);
        return { ok: true, host: cleanHost, urls: presetCatalog[cleanHost] };
      }
      if (payload.presetCatalog && typeof payload.presetCatalog === 'object') {
        await DB.setKV('presetCatalog', payload.presetCatalog);
        if (Array.isArray(payload.deletedPresetHosts)) {
          await DB.setKV('deletedPresetHosts', payload.deletedPresetHosts);
        }
        return { ok: true };
      }
      throw new Error('需要提供 { host, urls } 或 { presetCatalog }');
    }
    case 'icons.catalog.delete': {
      const cleanHost = String(payload.host || '').trim().toLowerCase().replace(/^www\./, '');
      const presetCatalog = (await DB.getKV('presetCatalog', {})) || {};
      const deleted = (await DB.getKV('deletedPresetHosts', [])) || [];
      delete presetCatalog[cleanHost];
      if (C.DEFAULT_ICON_CATALOG[cleanHost] && !deleted.includes(cleanHost)) {
        deleted.push(cleanHost);
      }
      await Promise.all([
        DB.setKV('presetCatalog', presetCatalog),
        DB.setKV('deletedPresetHosts', deleted)
      ]);
      return { ok: true, host: cleanHost };
    }
    case 'icons.overrides.get':
      return DB.getKV('iconOverrides', {});
    case 'icons.overrides.set': {
      const id = String(payload.id || '');
      const url = String(payload.url || '').trim();
      if (!id || !U.isValidIconUrl(url)) {
        throw new Error('需要有效的书签 id 与图标 url');
      }
      const overrides = (await DB.getKV('iconOverrides', {})) || {};
      overrides[id] = url;
      await Promise.all([DB.setKV('iconOverrides', overrides), DB.deleteIcon(id)]);
      return { ok: true, id, url };
    }
    case 'icons.overrides.delete': {
      const id = String(payload.id || '');
      const overrides = (await DB.getKV('iconOverrides', {})) || {};
      delete overrides[id];
      await Promise.all([DB.setKV('iconOverrides', overrides), DB.deleteIcon(id)]);
      return { ok: true, id };
    }
    case 'cache.icons.clear':
      await Promise.all([DB.clearIcons(), DB.removeKV('iconUrls'), DB.removeKV('probeFailures')]);
      return { ok: true };
    case 'stats.get': {
      const usage = (await DB.getKV('usage', {})) || {};
      const totalClicks = Object.values(usage).reduce((sum, n) => sum + Number(n || 0), 0);
      return { totalClicks, count: Object.keys(usage).length, usage };
    }
    case 'stats.clear':
      await DB.removeKV('usage');
      return { ok: true };
    case 'export':
      return DB.exportAll();
    case 'import': {
      const kv = payload.kv || payload;
      if (!kv || typeof kv !== 'object') throw new Error('无效的导入数据');
      for (const [k, v] of Object.entries(kv)) {
        await DB.setKV(k, v);
      }
      return { ok: true, keys: Object.keys(kv) };
    }
    default:
      throw new Error(`未知指令: ${action}`);
  }
}

async function pollLoop() {
  if (polling) return;
  polling = true;

  try {
    while (true) {
      const cfg = await getBridgeConfig();
      if (!cfg.enabled || !cfg.url.startsWith('http://127.0.0.1')) {
        break;
      }

      const headers = cfg.token ? { 'X-Launchpad-Token': cfg.token } : {};
      let res;
      try {
        res = await fetch(`${cfg.url}/internal/next`, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(25000)
        });
      } catch {
        // Bridge 未启动，静默退出等待下一次 alarm 唤醒
        break;
      }

      if (res.status === 204) continue;
      if (!res.ok) break;

      const cmd = await res.json();
      if (!cmd || !cmd.id) continue;

      let reply;
      try {
        const result = await handleCommand(cmd);
        reply = { id: cmd.id, ok: true, data: result };
      } catch (err) {
        reply = { id: cmd.id, ok: false, error: err?.message || String(err) };
      }

      await fetch(`${cfg.url}/internal/result`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(reply)
      }).catch(() => {});
    }
  } finally {
    polling = false;
  }
}

function ensureKeepAlive() {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
}

chrome.runtime.onInstalled.addListener(() => {
  ensureKeepAlive();
  pollLoop();
});

chrome.runtime.onStartup.addListener(() => {
  ensureKeepAlive();
  pollLoop();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) pollLoop();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'launchpad-bridge-wake') {
    ensureKeepAlive();
    pollLoop();
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'launchpad-bridge-status') {
    getBridgeConfig().then(async (cfg) => {
      if (!cfg.enabled) {
        sendResponse({ enabled: false, reachable: false });
        return;
      }
      try {
        const r = await fetch(`${cfg.url}/health`, { signal: AbortSignal.timeout(1500) });
        const data = r.ok ? await r.json() : null;
        sendResponse({ enabled: true, reachable: r.ok, url: cfg.url, health: data });
      } catch {
        sendResponse({ enabled: true, reachable: false, url: cfg.url });
      }
    });
    return true;
  }
  return false;
});

ensureKeepAlive();
pollLoop();
