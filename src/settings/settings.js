(() => {
  'use strict';

  const DB = globalThis.LaunchpadDB;
  const C = globalThis.LaunchpadConfig;
  const D = globalThis.LaunchpadUtils;

  const TAB_META = {
    general: { title: '基本设置', desc: '调整启动台的打开方式、展示密度和常用栏。' },
    icons: { title: '图标管理', desc: '维护 Host 图标源优先级，以及单个书签的自定义图标覆盖。' },
    stats: { title: '访问统计', desc: '查看本机记录的书签点击排行，支持按需清零。' },
    storage: { title: '存储与隐私', desc: '管理 IndexedDB 本地缓存、导出配置或重置数据。' }
  };

  const state = {
    kv: {},
    presetCatalog: {},
    deletedPresetHosts: [],
    catalog: {},
    usage: {},
    iconOverrides: {},
    preferences: { ...C.DEFAULT_PREFERENCES },
    bookmarksById: new Map(),
    iconStats: { count: 0, bytes: 0 },
    snapshotUpdatedAt: null,
    toastTimer: null
  };

  const $ = (id) => document.getElementById(id);
  const toastEl = $('toast');

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }

  async function loadBookmarksMap() {
    const map = new Map();
    try {
      const tree = await chrome.bookmarks.getTree();
      const visit = (node) => {
        if (!node) return;
        if (node.url) map.set(node.id, { id: node.id, title: node.title || D.getHostname(node.url), url: node.url });
        if (node.children) node.children.forEach(visit);
      };
      visit(tree[0]);
    } catch {
      // ignore if unavailable
    }
    return map;
  }

  async function loadAll() {
    const [kv, iconStats, snapshot, bookmarksById] = await Promise.all([
      DB.getAllKV(),
      DB.getIconStats(),
      DB.getSnapshot('bookmarks'),
      loadBookmarksMap()
    ]);

    state.kv = kv;
    state.presetCatalog = kv.presetCatalog || {};
    state.deletedPresetHosts = kv.deletedPresetHosts || [];
    state.usage = kv.usage || {};
    state.iconOverrides = kv.iconOverrides || {};
    state.preferences = { ...C.DEFAULT_PREFERENCES, ...(kv.preferences || {}) };
    state.catalog = D.mergeCatalog(state.presetCatalog, state.deletedPresetHosts);
    state.iconStats = iconStats;
    state.snapshotUpdatedAt = snapshot?.updatedAt || null;
    state.bookmarksById = bookmarksById;

    renderPreferences();
    renderBridgeConfig();
    renderCatalog();
    renderOverrides();
    renderStats();
    renderStorage();
  }

  function renderBridgeConfig() {
    const cfg = state.kv.bridge || {};
    $('bridge-enabled').checked = Boolean(cfg.enabled);
    $('bridge-url').value = cfg.url || 'http://127.0.0.1:43120';
    $('bridge-token').value = cfg.token || '';
    const badge = $('bridge-status-badge');
    if (!cfg.enabled) {
      badge.textContent = '未启用';
      return;
    }
    badge.textContent = '检测中…';
    chrome.runtime.sendMessage({ type: 'launchpad-bridge-status' }, (res) => {
      if (chrome.runtime.lastError || !res?.reachable) {
        badge.textContent = '未连接 Bridge';
        return;
      }
      badge.textContent = res.health?.connected ? '已连接' : 'Bridge 在线';
    });
  }

  function switchTab(tab) {
    const meta = TAB_META[tab] || TAB_META.general;
    $('page-title').textContent = meta.title;
    $('page-desc').textContent = meta.desc;

    document.querySelectorAll('#side-nav button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== tab;
    });
    history.replaceState(null, '', `#${tab}`);
  }

  function renderPreferences() {
    document.querySelectorAll('[data-pref]').forEach((input) => {
      const key = input.dataset.pref;
      input.checked = Boolean(state.preferences[key]);
    });
    document.querySelectorAll('[data-pref-select]').forEach((select) => {
      const key = select.dataset.prefSelect;
      select.value = state.preferences[key] || C.DEFAULT_PREFERENCES[key] || '';
    });
  }

  function renderCatalog() {
    const container = $('catalog-list');
    const entries = Object.entries(state.catalog).sort(([a], [b]) => a.localeCompare(b));
    if (!entries.length) {
      container.innerHTML = '<p class="empty-hint">暂无 Host 图标源，请在上方添加或恢复默认。</p>';
      return;
    }

    container.innerHTML = entries
      .map(
        ([host, urls]) => `
        <div class="preset-block" data-host="${D.escapeHtml(host)}">
          <div class="preset-host">
            <b>${D.escapeHtml(host)}</b>
            <button type="button" class="danger" data-delete-host="${D.escapeHtml(host)}">删除 host</button>
          </div>
          ${urls
            .map(
              (url, idx) => `
              <div class="catalog-row">
                <div class="catalog-url">
                  <img src="${D.escapeHtml(url)}" alt="" loading="lazy">
                  <span>${idx + 1}. ${D.escapeHtml(url)}</span>
                </div>
                <span class="row-actions">
                  <button type="button" data-move="up" data-host="${D.escapeHtml(host)}" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
                  <button type="button" data-move="down" data-host="${D.escapeHtml(host)}" data-idx="${idx}" ${idx === urls.length - 1 ? 'disabled' : ''}>↓</button>
                  <button type="button" data-edit="${D.escapeHtml(host)}" data-idx="${idx}">编辑</button>
                  <button type="button" class="danger" data-delete-url="${D.escapeHtml(host)}" data-idx="${idx}">删除</button>
                </span>
              </div>`
            )
            .join('')}
          <div class="add-source">
            <input type="text" data-add-input="${D.escapeHtml(host)}" placeholder="新增候选图标 URL 或 data:image/...">
            <button type="button" data-add-url="${D.escapeHtml(host)}">添加</button>
          </div>
        </div>`
      )
      .join('');
  }

  function renderOverrides() {
    const container = $('overrides-list');
    const entries = Object.entries(state.iconOverrides);
    if (!entries.length) {
      container.innerHTML = '<p class="empty-hint">暂无单书签自定义图标覆盖。</p>';
      return;
    }

    container.innerHTML = entries
      .map(([id, url]) => {
        const bm = state.bookmarksById.get(id);
        const title = bm ? bm.title : `已移除书签 (${id})`;
        return `
          <div class="simple-row">
            <div class="simple-row-info">
              <img src="${D.escapeHtml(url)}" alt="" loading="lazy">
              <div class="simple-row-text">
                <strong>${D.escapeHtml(title)}</strong>
                <span>${D.escapeHtml(url)}</span>
              </div>
            </div>
            <button type="button" class="btn-ghost-danger" data-remove-override="${D.escapeHtml(id)}">移除</button>
          </div>`;
      })
      .join('');
  }

  function renderStats() {
    const entries = Object.entries(state.usage)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);

    const totalClicks = entries.reduce((sum, [, count]) => sum + count, 0);
    const maxClicks = entries[0]?.[1] || 1;

    $('stats-summary').innerHTML = `
      <div class="stat-card">
        <div class="stat-label">累计打开次数</div>
        <div class="stat-value">${totalClicks}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">已统计书签数</div>
        <div class="stat-value">${entries.length}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">当前书签总数</div>
        <div class="stat-value">${state.bookmarksById.size}</div>
      </div>`;

    const list = $('stats-list');
    if (!entries.length) {
      list.innerHTML = '<p class="empty-hint">还没有访问记录，在启动台点击书签后会自动统计。</p>';
      return;
    }

    list.innerHTML = entries
      .slice(0, 40)
      .map(([id, count]) => {
        const bm = state.bookmarksById.get(id);
        const title = bm ? bm.title : `书签 #${id}`;
        const host = bm ? D.getHostname(bm.url) : '可能已删除';
        const pct = Math.max(4, Math.round((count / maxClicks) * 100));
        return `
          <div class="stat-row">
            <div class="simple-row-text">
              <strong>${D.escapeHtml(title)}</strong>
              <span>${D.escapeHtml(host)}</span>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
            <strong>${count} 次</strong>
          </div>`;
      })
      .join('');
  }

  function renderStorage() {
    const snapshotTime = state.snapshotUpdatedAt
      ? new Date(state.snapshotUpdatedAt).toLocaleString('zh-CN', { hour12: false })
      : '暂无';

    $('storage-summary').innerHTML = `
      <div class="stat-card">
        <div class="stat-label">本地图标缓存</div>
        <div class="stat-value">${state.iconStats.count} 个</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">图标占用空间</div>
        <div class="stat-value">${D.formatBytes(state.iconStats.bytes)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">书签快照更新</div>
        <div class="stat-value" style="font-size:14px;padding-top:6px;">${D.escapeHtml(snapshotTime)}</div>
      </div>`;

    $('storage-view').textContent = JSON.stringify(state.kv, null, 2);
  }

  async function saveCatalog() {
    await Promise.all([
      DB.setKV('presetCatalog', state.presetCatalog),
      DB.setKV('deletedPresetHosts', state.deletedPresetHosts)
    ]);
    await loadAll();
  }

  async function clearIconCache() {
    await Promise.all([
      DB.clearIcons(),
      DB.removeKV('iconUrls'),
      DB.removeKV('probeFailures')
    ]);
    await loadAll();
    showToast('已清空图标缓存');
  }

  async function clearUsage() {
    await DB.removeKV('usage');
    await loadAll();
    showToast('已清空访问统计');
  }

  async function clearOverrides() {
    await DB.removeKV('iconOverrides');
    await loadAll();
    showToast('已清空自定义图标');
  }

  // Events: Navigation
  $('side-nav').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (btn) switchTab(btn.dataset.tab);
  });

  // Events: Preferences toggles
  document.querySelectorAll('[data-pref]').forEach((input) => {
    input.addEventListener('change', async () => {
      state.preferences[input.dataset.pref] = input.checked;
      await DB.setKV('preferences', state.preferences);
      state.kv.preferences = state.preferences;
      renderStorage();
      showToast('偏好已保存');
    });
  });

  document.querySelectorAll('[data-pref-select]').forEach((select) => {
    select.addEventListener('change', async () => {
      state.preferences[select.dataset.prefSelect] = select.value;
      await DB.setKV('preferences', state.preferences);
      state.kv.preferences = state.preferences;
      renderStorage();
      showToast('排序方式已保存');
    });
  });

  // Events: Add preset host/url
  $('add-preset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const host = D.normalizeHostRule($('host-input').value);
    const url = $('url-input').value.trim();
    if (!host || !D.isValidIconUrl(url)) {
      showToast('请填写有效域名（支持 *.domain）和 http/https/data:image 图标地址');
      return;
    }

    state.deletedPresetHosts = state.deletedPresetHosts.filter((h) => h !== host);
    const current = state.catalog[host] ? [...state.catalog[host]] : [];
    if (!current.includes(url)) current.push(url);
    state.presetCatalog[host] = current;

    $('host-input').value = '';
    $('url-input').value = '';
    await saveCatalog();
    showToast(`已添加 ${host}`);
  });

  $('reset-catalog').addEventListener('click', async () => {
    if (!confirm('确定恢复默认 Host 图标源目录吗？自定义修改将被清除。')) return;
    state.presetCatalog = {};
    state.deletedPresetHosts = [];
    await saveCatalog();
    showToast('已恢复默认图标目录');
  });

  // Events: Catalog CRUD delegation
  $('catalog-list').addEventListener('click', async (e) => {
    const target = e.target.closest('button');
    if (!target) return;

    if (target.dataset.deleteHost) {
      const host = target.dataset.deleteHost;
      delete state.presetCatalog[host];
      if (C.DEFAULT_ICON_CATALOG[host] && !state.deletedPresetHosts.includes(host)) {
        state.deletedPresetHosts.push(host);
      }
      await saveCatalog();
      showToast(`已删除 ${host}`);
      return;
    }

    if (target.dataset.addUrl) {
      const host = target.dataset.addUrl;
      const input = document.querySelector(`[data-add-input="${CSS.escape(host)}"]`);
      const url = input?.value.trim() || '';
      if (!D.isValidIconUrl(url)) {
        showToast('请输入 http/https 或 data:image/ 图标地址');
        return;
      }
      const list = [...(state.catalog[host] || [])];
      list.push(url);
      state.presetCatalog[host] = list;
      await saveCatalog();
      showToast('已添加候选图标');
      return;
    }

    const host = target.dataset.host || target.dataset.edit || target.dataset.deleteUrl;
    const idx = Number(target.dataset.idx);
    if (!host || Number.isNaN(idx)) return;
    const list = [...(state.catalog[host] || [])];

    if (target.dataset.move === 'up' && idx > 0) {
      [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
      state.presetCatalog[host] = list;
      await saveCatalog();
    } else if (target.dataset.move === 'down' && idx < list.length - 1) {
      [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]];
      state.presetCatalog[host] = list;
      await saveCatalog();
    } else if (target.dataset.edit) {
      const next = prompt('修改候选图标 URL', list[idx]);
      if (next === null) return;
      const trimmed = next.trim();
      if (!D.isValidIconUrl(trimmed)) {
        showToast('请输入 http/https 或 data:image/ 图标地址');
        return;
      }
      list[idx] = trimmed;
      state.presetCatalog[host] = list;
      await saveCatalog();
      showToast('已更新图标 URL');
    } else if (target.dataset.deleteUrl) {
      list.splice(idx, 1);
      if (list.length) {
        state.presetCatalog[host] = list;
      } else {
        delete state.presetCatalog[host];
        if (C.DEFAULT_ICON_CATALOG[host] && !state.deletedPresetHosts.includes(host)) {
          state.deletedPresetHosts.push(host);
        }
      }
      await saveCatalog();
      showToast('已删除候选图标');
    }
  });

  // Events: Remove single override
  $('overrides-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-remove-override]');
    if (!btn) return;
    const id = btn.dataset.removeOverride;
    delete state.iconOverrides[id];
    await Promise.all([
      DB.setKV('iconOverrides', state.iconOverrides),
      DB.deleteIcon(id)
    ]);
    await loadAll();
    showToast('已移除自定义图标');
  });

  $('clear-overrides-inline').addEventListener('click', clearOverrides);
  $('clear-usage-inline').addEventListener('click', clearUsage);

  $('bridge-save').addEventListener('click', async () => {
    const url = $('bridge-url').value.trim().replace(/\/+$/, '') || 'http://127.0.0.1:43120';
    if (!url.startsWith('http://127.0.0.1')) {
      showToast('出于安全限制，Bridge 地址仅支持 http://127.0.0.1');
      return;
    }
    const bridge = {
      enabled: $('bridge-enabled').checked,
      url,
      token: $('bridge-token').value.trim()
    };
    await DB.setKV('bridge', bridge);
    state.kv.bridge = bridge;
    renderBridgeConfig();
    renderStorage();
    chrome.runtime.sendMessage({ type: 'launchpad-bridge-wake' }, () => {});
    showToast(bridge.enabled ? 'Bridge 配置已保存并尝试连接' : '已关闭本地 Bridge');
  });

  // Events: Storage panel actions
  document.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.dataset.action;
      if (action === 'clear-icons') {
        await clearIconCache();
      } else if (action === 'clear-usage') {
        await clearUsage();
      } else if (action === 'clear-overrides') {
        await clearOverrides();
      } else if (action === 'export') {
        const exported = await DB.exportAll();
        const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `launchpad-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('已导出配置 JSON');
      } else if (action === 'reset-all') {
        if (!confirm('确定清空 IndexedDB 中的全部本地数据吗？此操作不可撤销。')) return;
        await DB.clearAll();
        await loadAll();
        showToast('已重置全部本地数据');
      }
    });
  });

  // Init
  const initialTab = location.hash.replace('#', '');
  switchTab(TAB_META[initialTab] ? initialTab : 'general');
  loadAll().catch((err) => {
    console.error('Failed to load settings:', err);
    $('storage-view').textContent = `读取失败: ${err.message}`;
  });
})();
