(() => {
  'use strict';

  const DB = globalThis.LaunchpadDB;
  const C = globalThis.LaunchpadConfig;
  const D = globalThis.LaunchpadUtils;

  const PROBE_FAILURE_TTL = 7 * 24 * 60 * 60 * 1000;
  const MAX_PROBE_CONCURRENCY = 6;

  const FALLBACK_GRADIENTS = [
    'linear-gradient(135deg, #6e63ff, #38bdf8)',
    'linear-gradient(135deg, #ec4899, #f97316)',
    'linear-gradient(135deg, #10b981, #06b6d4)',
    'linear-gradient(135deg, #6366f1, #a855f7)',
    'linear-gradient(135deg, #f59e0b, #ef4444)',
    'linear-gradient(135deg, #14b8a6, #3b82f6)'
  ];

  const state = {
    groups: [],
    flat: [],
    flatById: new Map(),
    query: '',
    selected: -1,
    filter: 'all',
    usage: {},
    iconOverrides: {},
    iconUrls: {},
    probeFailures: {},
    presetCatalog: {},
    deletedPresetHosts: [],
    catalog: { ...C.DEFAULT_ICON_CATALOG },
    preferences: { ...C.DEFAULT_PREFERENCES },
    probing: new Set(),
    probeQueue: [],
    probeActive: 0,
    objectUrls: new Map(),
    iconBlobCache: new Map(),
    toastTimer: null,
    contextItem: null,
    renderedSignature: ''
  };

  const $ = (id) => document.getElementById(id);
  const search = $('search');
  const searchWrap = $('search-wrap');
  const content = $('content');
  const empty = $('empty');
  const summary = $('summary');
  const filters = $('filters');
  const menu = $('context-menu');
  const dialog = $('icon-dialog');
  const iconUrlInput = $('icon-url');
  const iconPreviewBox = $('icon-preview-box');
  const iconDialogSubtitle = $('icon-dialog-subtitle');
  const toastEl = $('toast');

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }

  function hashGradient(text) {
    let h = 0;
    for (let i = 0; i < text.length; i += 1) {
      h = ((h << 5) - h + text.charCodeAt(i)) | 0;
    }
    return FALLBACK_GRADIENTS[Math.abs(h) % FALLBACK_GRADIENTS.length];
  }

  function cleanTitle(item) {
    return String(item.title || D.getHostname(item.url) || '?')
      .replace(/[\u0000-\u001f]/g, '')
      .trim();
  }

  function highlight(text, query) {
    if (!query) return D.escapeHtml(text);
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = String(text).split(new RegExp(`(${escaped})`, 'ig'));
    return parts
      .map((part, idx) => (idx % 2 ? `<mark>${D.escapeHtml(part)}</mark>` : D.escapeHtml(part)))
      .join('');
  }

  function revokeObjectUrls() {
    for (const url of state.objectUrls.values()) {
      URL.revokeObjectURL(url);
    }
    state.objectUrls.clear();
  }

  function getCachedBlobUrl(id) {
    if (state.objectUrls.has(id)) return state.objectUrls.get(id);
    const blob = state.iconBlobCache.get(id);
    if (!blob) return '';
    const objectUrl = URL.createObjectURL(blob);
    state.objectUrls.set(id, objectUrl);
    return objectUrl;
  }

  function collectGroups(treeRoot) {
    const groups = [];
    const visit = (node, parents = []) => {
      if (!node || !node.children) return;
      const folder = (node.title || '').trim() || (parents.length ? '未命名文件夹' : '');
      const items = [];
      for (const child of node.children) {
        if (child.url) {
          if (/^(https?|file):/i.test(child.url)) {
            items.push({
              id: child.id,
              title: child.title || D.getHostname(child.url),
              url: child.url,
              folder: folder || '书签',
              dateAdded: child.dateAdded || 0,
              parents
            });
          }
        } else {
          visit(child, folder ? [...parents, folder] : parents);
        }
      }
      if (items.length) {
        groups.push({ id: node.id, title: folder || '书签', items });
      }
    };
    visit(treeRoot);
    return groups;
  }

  function setGroups(groups) {
    state.groups = groups;
    state.flat = groups.flatMap((g) => g.items);
    state.flatById = new Map(state.flat.map((item) => [item.id, item]));
  }

  function computeSignature(groups) {
    return groups
      .map((g) => `${g.id}:${g.title}:${g.items.map((i) => `${i.id}|${i.title}|${i.url}`).join(',')}`)
      .join('||');
  }

  async function loadKVState() {
    const kv = await DB.getAllKV();
    state.usage = kv.usage || {};
    state.iconOverrides = kv.iconOverrides || {};
    state.iconUrls = kv.iconUrls || {};
    state.probeFailures = kv.probeFailures || {};
    state.presetCatalog = kv.presetCatalog || {};
    state.deletedPresetHosts = kv.deletedPresetHosts || [];
    state.preferences = { ...C.DEFAULT_PREFERENCES, ...(kv.preferences || {}) };
    state.catalog = D.mergeCatalog(state.presetCatalog, state.deletedPresetHosts);
    document.body.classList.toggle('compact', Boolean(state.preferences.compactMode));
  }

  async function recordUse(id) {
    state.usage[id] = (state.usage[id] || 0) + 1;
    await DB.setKV('usage', state.usage);
  }

  // Worker for CORS-safe high-res icon fetching & IndexedDB blob caching
  const probeWorker = new Worker('../workers/icon-probe-worker.js');

  probeWorker.onmessage = async ({ data }) => {
    const { id, ok, url, blob } = data || {};
    state.probing.delete(id);
    state.probeActive = Math.max(0, state.probeActive - 1);

    if (ok && url && blob) {
      state.iconUrls[id] = url;
      state.iconBlobCache.set(id, blob);
      delete state.probeFailures[id];

      DB.putIcon(id, blob, url).catch(() => {});
      DB.setKV('iconUrls', state.iconUrls).catch(() => {});
      DB.setKV('probeFailures', state.probeFailures).catch(() => {});

      const objectUrl = getCachedBlobUrl(id);
      document.querySelectorAll(`.card[data-id="${CSS.escape(id)}"] .icon-well`).forEach((well) => {
        setWellImage(well, objectUrl, well.dataset.initial || '?', well.dataset.gradient || '');
      });
    } else if (id) {
      state.probeFailures[id] = Date.now();
      DB.setKV('probeFailures', state.probeFailures).catch(() => {});
    }

    drainProbeQueue();
  };

  function getProbeCandidates(item) {
    const override = state.iconOverrides[item.id];
    if (override) return [override];

    const list = [];
    const catalogUrls = D.findCatalogUrls(state.catalog, item.url);
    for (const u of catalogUrls) list.push(u);

    try {
      const origin = new URL(item.url).origin;
      list.push(`${origin}/apple-touch-icon.png`);
      list.push(`${origin}/favicon.ico`);
      list.push(`https://api.xinac.net/icon/?url=${encodeURIComponent(origin)}`);
    } catch {
      // ignore invalid url
    }

    return [...new Set(list.filter((u) => /^https?:\/\//i.test(u)))];
  }

  function shouldProbe(item) {
    if (state.probing.has(item.id)) return false;
    if (state.iconBlobCache.has(item.id)) return false;

    // 已经命中扩展内置高清图标时无需再走网络探测
    if (!state.iconOverrides[item.id]) {
      const catalogUrls = D.findCatalogUrls(state.catalog, item.url);
      if (catalogUrls.some((u) => /^chrome-extension:\/\//i.test(u))) return false;
    }

    const failedAt = state.probeFailures[item.id];
    if (failedAt && Date.now() - failedAt < PROBE_FAILURE_TTL && !state.iconOverrides[item.id]) {
      return false;
    }

    return getProbeCandidates(item).length > 0;
  }

  function enqueueProbe(item) {
    if (!shouldProbe(item)) return;
    if (state.probeQueue.some((q) => q.id === item.id)) return;
    state.probeQueue.push(item);
    drainProbeQueue();
  }

  function drainProbeQueue() {
    while (state.probeActive < MAX_PROBE_CONCURRENCY && state.probeQueue.length) {
      const item = state.probeQueue.shift();
      if (!shouldProbe(item)) continue;
      state.probing.add(item.id);
      state.probeActive += 1;
      probeWorker.postMessage({ id: item.id, candidates: getProbeCandidates(item) });
    }
  }

  const iconObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = entry.target.dataset.id;
        iconObserver.unobserve(entry.target);
        const item = state.flatById.get(id);
        if (!item) continue;

        hydrateCardIconFromDB(id).then((found) => {
          if (!found) enqueueProbe(item);
        });
      }
    },
    { rootMargin: '400px 0px' }
  );

  async function hydrateCardIconFromDB(id) {
    if (state.iconBlobCache.has(id)) {
      const objUrl = getCachedBlobUrl(id);
      document.querySelectorAll(`.card[data-id="${CSS.escape(id)}"] .icon-well`).forEach((well) => {
        setWellImage(well, objUrl, well.dataset.initial || '?', well.dataset.gradient || '');
      });
      return true;
    }

    try {
      const entry = await DB.getIcon(id);
      if (entry?.blob) {
        state.iconBlobCache.set(id, entry.blob);
        const objUrl = getCachedBlobUrl(id);
        document.querySelectorAll(`.card[data-id="${CSS.escape(id)}"] .icon-well`).forEach((well) => {
          setWellImage(well, objUrl, well.dataset.initial || '?', well.dataset.gradient || '');
        });
        return true;
      }
    } catch {
      // ignore IndexedDB read error
    }
    return false;
  }

  function setWellFallback(well, initial, gradient) {
    well.classList.add('is-fallback');
    if (gradient) well.style.setProperty('--fallback-bg', gradient);
    well.innerHTML = `<span class="fallback">${D.escapeHtml(initial || '?')}</span>`;
  }

  function setWellImage(well, src, initial, gradient) {
    if (!src) {
      setWellFallback(well, initial, gradient);
      return;
    }
    const existingImg = well.querySelector('img.favicon');
    if (existingImg && existingImg.getAttribute('src') === src) return;

    const img = document.createElement('img');
    img.className = 'favicon';
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'lazy';
    img.src = src;

    img.addEventListener(
      'load',
      () => {
        well.classList.remove('is-fallback');
        if (img.naturalWidth >= 48 && img.naturalHeight >= 48) {
          img.classList.add('is-full');
        }
      },
      { once: true }
    );

    img.addEventListener(
      'error',
      () => {
        const fallbackSrc = well.dataset.chromeIcon;
        if (fallbackSrc && img.getAttribute('src') !== fallbackSrc) {
          img.setAttribute('src', fallbackSrc);
        } else {
          setWellFallback(well, initial, gradient);
        }
      },
      { once: true }
    );

    well.classList.remove('is-fallback');
    well.replaceChildren(img);
  }

  function resolveInitialIconSrc(item) {
    if (state.iconOverrides[item.id]) return state.iconOverrides[item.id];
    const cachedBlobUrl = getCachedBlobUrl(item.id);
    if (cachedBlobUrl) return cachedBlobUrl;
    if (state.iconUrls[item.id]) return state.iconUrls[item.id];
    const catalogUrls = D.findCatalogUrls(state.catalog, item.url);
    if (catalogUrls.length) return catalogUrls[0];
    return D.getChromeFaviconUrl(item.url, 64);
  }

  function cardHtml(item) {
    const title = cleanTitle(item);
    const initial = title.charAt(0).toUpperCase() || '?';
    const gradient = hashGradient(title);
    const host = D.getHostname(item.url);
    const initialSrc = resolveInitialIconSrc(item);
    const chromeIcon = D.getChromeFaviconUrl(item.url, 64);
    const targetAttr = state.preferences.openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : '';
    const hostHtml = state.preferences.showHost
      ? `<span class="card-host">${highlight(host, state.query)}</span>`
      : '';
    const iconInner = initialSrc
      ? `<img class="favicon" src="${D.escapeHtml(initialSrc)}" alt="" decoding="async" loading="lazy">`
      : `<span class="fallback">${D.escapeHtml(initial)}</span>`;

    return `
      <a class="card" href="${D.escapeHtml(item.url)}" data-id="${D.escapeHtml(item.id)}" title="${D.escapeHtml(`${title}\n${item.url}`)}"${targetAttr}>
        <div class="icon-well${initialSrc ? '' : ' is-fallback'}" data-initial="${D.escapeHtml(initial)}" data-gradient="${D.escapeHtml(gradient)}" data-chrome-icon="${D.escapeHtml(chromeIcon)}" style="--fallback-bg:${D.escapeHtml(gradient)}">
          ${iconInner}
        </div>
        <span class="title">${highlight(title, state.query)}</span>
        ${hostHtml}
      </a>`;
  }

  function matches(item) {
    if (state.filter !== 'all' && item.folder !== state.filter) return false;
    if (!state.query) return true;
    const q = state.query.toLowerCase();
    return `${item.title} ${item.url} ${item.folder}`.toLowerCase().includes(q);
  }

  function sortItems(items) {
    const mode = state.preferences.sortBy || 'title-asc';
    if (mode === 'native') return items;

    const list = [...items];
    const cmpText = (a, b) => a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' });

    if (mode === 'usage-desc') {
      list.sort((a, b) => {
        const diff = (state.usage[b.id] || 0) - (state.usage[a.id] || 0);
        return diff || cmpText(cleanTitle(a), cleanTitle(b));
      });
    } else if (mode === 'host-asc') {
      list.sort((a, b) => {
        const diff = cmpText(D.getHostname(a.url), D.getHostname(b.url));
        return diff || cmpText(cleanTitle(a), cleanTitle(b));
      });
    } else if (mode === 'recent-desc') {
      list.sort((a, b) => (b.dateAdded || 0) - (a.dateAdded || 0));
    } else {
      // title-asc (默认 A-Z)
      list.sort((a, b) => cmpText(cleanTitle(a), cleanTitle(b)));
    }
    return list;
  }

  function render() {
    revokeObjectUrls();

    const folderCounts = new Map();
    for (const item of state.flat) {
      folderCounts.set(item.folder, (folderCounts.get(item.folder) || 0) + 1);
    }

    const filterButtons = [
      `<button type="button" class="filter ${state.filter === 'all' ? 'active' : ''}" data-filter="all">全部<span class="filter-count">${state.flat.length}</span></button>`
    ];
    for (const [name, count] of folderCounts.entries()) {
      filterButtons.push(
        `<button type="button" class="filter ${state.filter === name ? 'active' : ''}" data-filter="${D.escapeHtml(name)}">${highlight(name, state.query)}<span class="filter-count">${count}</span></button>`
      );
    }
    filters.innerHTML = filterButtons.join('');

    const visibleItems = sortItems(state.flat.filter(matches));

    const popularItems =
      state.preferences.showPopular && !state.query && state.filter === 'all'
        ? state.flat
            .filter((item) => (state.usage[item.id] || 0) > 0)
            .sort((a, b) => (state.usage[b.id] || 0) - (state.usage[a.id] || 0))
            .slice(0, 10)
        : [];

    const popularHtml = popularItems.length
      ? `<section class="section-block">
           <div class="section-label">常用</div>
           <div class="grid">${popularItems.map(cardHtml).join('')}</div>
         </section>
         <div class="section-divider"></div>`
      : '';

    let mainGridHtml = '';
    if (visibleItems.length) {
      if (state.preferences.groupByFolder && state.filter === 'all' && !state.query) {
        const byFolder = new Map();
        for (const item of visibleItems) {
          if (!byFolder.has(item.folder)) byFolder.set(item.folder, []);
          byFolder.get(item.folder).push(item);
        }
        mainGridHtml = [...byFolder.entries()]
          .map(
            ([folder, items]) =>
              `<section class="section-block">
                 <div class="section-label">${D.escapeHtml(folder)}</div>
                 <div class="grid">${items.map(cardHtml).join('')}</div>
               </section>`
          )
          .join('');
      } else {
        mainGridHtml = `<section class="section-block">
           ${popularItems.length ? '<div class="section-label">全部书签</div>' : ''}
           <div class="grid">${visibleItems.map(cardHtml).join('')}</div>
         </section>`;
      }
    }

    content.innerHTML = popularHtml + mainGridHtml;
    empty.hidden = visibleItems.length > 0;

    summary.textContent = state.query
      ? `${visibleItems.length} / ${state.flat.length} 个书签`
      : `${state.flat.length} 个书签`;

    searchWrap.classList.toggle('has-value', Boolean(state.query));

    // Attach clean single error handler & lazy icon hydration
    document.querySelectorAll('.card .icon-well').forEach((well) => {
      const img = well.querySelector('img.favicon');
      if (!img) return;
      img.addEventListener(
        'error',
        () => {
          const fallbackSrc = well.dataset.chromeIcon;
          if (fallbackSrc && img.getAttribute('src') !== fallbackSrc) {
            img.setAttribute('src', fallbackSrc);
            img.addEventListener(
              'error',
              () => setWellFallback(well, well.dataset.initial, well.dataset.gradient),
              { once: true }
            );
          } else {
            setWellFallback(well, well.dataset.initial, well.dataset.gradient);
          }
        },
        { once: true }
      );
      img.addEventListener(
        'load',
        () => {
          if (img.naturalWidth >= 48 && img.naturalHeight >= 48) {
            img.classList.add('is-full');
          }
        },
        { once: true }
      );
    });

    document.querySelectorAll('.card').forEach((el) => iconObserver.observe(el));
    updateSelection();
  }

  function updateSelection() {
    document.querySelectorAll('.card').forEach((el, idx) => {
      el.classList.toggle('selected', idx === state.selected);
    });
  }

  function getGridColumnCount(cardEl) {
    const grid = cardEl.closest('.grid');
    if (!grid) return 1;
    const style = getComputedStyle(grid);
    return style.gridTemplateColumns.split(' ').filter(Boolean).length || 1;
  }

  function moveSelection(delta) {
    const cards = [...document.querySelectorAll('.card')];
    if (!cards.length) return;
    if (state.selected < 0) {
      state.selected = delta > 0 ? 0 : cards.length - 1;
    } else {
      state.selected = (state.selected + delta + cards.length) % cards.length;
    }
    updateSelection();
    cards[state.selected].scrollIntoView({ block: 'nearest' });
  }

  async function refreshFromChromeBookmarks(force = false) {
    const tree = await chrome.bookmarks.getTree();
    const groups = collectGroups(tree[0]);
    const sig = computeSignature(groups);
    if (!force && sig === state.renderedSignature) return;

    state.renderedSignature = sig;
    setGroups(groups);
    await DB.setSnapshot('bookmarks', groups).catch(() => {});

    // Keep current filter valid if folder disappeared
    if (state.filter !== 'all' && !state.flat.some((i) => i.folder === state.filter)) {
      state.filter = 'all';
    }
    render();
  }

  function updateIconPreview(url) {
    const trimmed = String(url || '').trim();
    if (!trimmed) {
      const initial = state.contextItem ? cleanTitle(state.contextItem).charAt(0).toUpperCase() : '?';
      iconPreviewBox.innerHTML = `<span class="preview-placeholder">${D.escapeHtml(initial)}</span>`;
      return;
    }
    const img = document.createElement('img');
    img.src = trimmed;
    img.alt = '';
    img.onerror = () => {
      iconPreviewBox.innerHTML = '<span class="preview-placeholder">!</span>';
    };
    iconPreviewBox.replaceChildren(img);
  }

  // Events
  let searchTimer;
  search.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    const value = e.target.value.trim();
    searchTimer = setTimeout(() => {
      state.query = value;
      state.selected = -1;
      render();
    }, 100);
  });

  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      search.value = '';
      state.query = '';
      state.selected = -1;
      render();
      return;
    }
    const cards = [...document.querySelectorAll('.card')];
    if (!cards.length) return;

    if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      moveSelection(1);
    } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      moveSelection(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const cols = getGridColumnCount(cards[Math.max(0, state.selected)]);
      moveSelection(cols);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const cols = getGridColumnCount(cards[Math.max(0, state.selected)]);
      moveSelection(-cols);
    } else if (e.key === 'Enter' && state.selected >= 0) {
      e.preventDefault();
      const cardEl = cards[state.selected];
      const id = cardEl.dataset.id;
      if (id) recordUse(id).catch(() => {});
      if (e.metaKey || e.ctrlKey || state.preferences.openInNewTab) {
        window.open(cardEl.href, '_blank', 'noopener,noreferrer');
      } else {
        location.href = cardEl.href;
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || e.key === '/') {
      if (document.activeElement !== search && !dialog.open) {
        e.preventDefault();
        search.focus();
        search.select();
      }
    }
  });

  $('clear').addEventListener('click', () => {
    search.value = '';
    state.query = '';
    state.selected = -1;
    search.focus();
    render();
  });

  filters.addEventListener('click', (e) => {
    const button = e.target.closest('.filter');
    if (!button) return;
    state.filter = button.dataset.filter;
    state.selected = -1;
    render();
  });

  content.addEventListener('click', (e) => {
    const link = e.target.closest('.card');
    if (!link) return;
    const id = link.dataset.id;
    if (id) recordUse(id).catch(() => {});
  });

  content.addEventListener('contextmenu', (e) => {
    const link = e.target.closest('.card');
    if (!link) return;
    e.preventDefault();
    state.contextItem = state.flatById.get(link.dataset.id) || null;
    if (!state.contextItem) return;

    const clearBtn = menu.querySelector('[data-action="clear-icon"]');
    clearBtn.disabled = !state.iconOverrides[state.contextItem.id];

    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(e.clientX, window.innerWidth - rect.width - 10)}px`;
    menu.style.top = `${Math.min(e.clientY, window.innerHeight - rect.height - 10)}px`;
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#context-menu')) menu.hidden = true;
  });

  document.addEventListener('scroll', () => {
    menu.hidden = true;
  }, { passive: true });

  menu.addEventListener('click', async (e) => {
    const action = e.target.dataset.action;
    const item = state.contextItem;
    if (!action || !item) return;
    menu.hidden = true;

    if (action === 'open-new') {
      await recordUse(item.id).catch(() => {});
      window.open(item.url, '_blank', 'noopener,noreferrer');
    } else if (action === 'copy-url') {
      await navigator.clipboard.writeText(item.url);
      showToast('已复制链接');
    } else if (action === 'copy-title') {
      await navigator.clipboard.writeText(cleanTitle(item));
      showToast('已复制标题');
    } else if (action === 'icon') {
      const current = state.iconOverrides[item.id] || '';
      iconUrlInput.value = current;
      iconDialogSubtitle.textContent = `为「${cleanTitle(item)}」设置自定义图标（保存在本机 IndexedDB）`;
      updateIconPreview(current);
      dialog.showModal();
      iconUrlInput.focus();
    } else if (action === 'clear-icon') {
      delete state.iconOverrides[item.id];
      delete state.iconUrls[item.id];
      state.iconBlobCache.delete(item.id);
      await Promise.all([
        DB.setKV('iconOverrides', state.iconOverrides),
        DB.setKV('iconUrls', state.iconUrls),
        DB.deleteIcon(item.id)
      ]);
      render();
      showToast('已清除自定义图标');
    }
  });

  iconUrlInput.addEventListener('input', () => updateIconPreview(iconUrlInput.value));

  $('save-icon').addEventListener('click', async () => {
    const item = state.contextItem;
    const url = iconUrlInput.value.trim();
    if (!item) return;
    if (!/^https?:\/\//i.test(url)) {
      showToast('请输入以 http:// 或 https:// 开头的图片地址');
      return;
    }
    state.iconOverrides[item.id] = url;
    delete state.probeFailures[item.id];
    state.iconBlobCache.delete(item.id);
    await Promise.all([
      DB.setKV('iconOverrides', state.iconOverrides),
      DB.setKV('probeFailures', state.probeFailures),
      DB.deleteIcon(item.id)
    ]);
    dialog.close();
    render();
    showToast('已保存自定义图标');
  });

  $('clear-icon-dialog').addEventListener('click', async () => {
    const item = state.contextItem;
    if (!item) return;
    delete state.iconOverrides[item.id];
    state.iconBlobCache.delete(item.id);
    await Promise.all([
      DB.setKV('iconOverrides', state.iconOverrides),
      DB.deleteIcon(item.id)
    ]);
    dialog.close();
    render();
    showToast('已清除自定义图标');
  });

  // Live bookmark sync
  let refreshTimer;
  const scheduleRefresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshFromChromeBookmarks(false).catch(console.error);
    }, 120);
  };
  ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered'].forEach((eventName) => {
    if (chrome.bookmarks[eventName]) {
      chrome.bookmarks[eventName].addListener(scheduleRefresh);
    }
  });

  // Instant-start bootstrap: render IndexedDB snapshot immediately, then sync bookmarks
  async function init() {
    try {
      const [, snapshot] = await Promise.all([
        loadKVState(),
        DB.getSnapshot('bookmarks')
      ]);

      if (snapshot?.data?.length) {
        state.renderedSignature = computeSignature(snapshot.data);
        setGroups(snapshot.data);
        render();
      }

      await refreshFromChromeBookmarks(!snapshot?.data?.length);
    } catch (err) {
      summary.textContent = '读取失败';
      console.error('Launchpad init failed:', err);
      showToast('读取书签或本地数据库失败');
    }
  }

  init();
  search.focus();
})();
