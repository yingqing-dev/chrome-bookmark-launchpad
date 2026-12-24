(() => {
  'use strict';

  const C = globalThis.LaunchpadConfig;

  function resolveIconUrl(rawUrl) {
    const value = String(rawUrl || '').trim();
    if (!value) return '';
    if (/^(https?|chrome-extension):\/\//i.test(value)) return value;
    if (/^assets\//i.test(value)) {
      try {
        return chrome.runtime.getURL(value);
      } catch {
        return '';
      }
    }
    return '';
  }

  function isValidIconUrl(url) {
    return Boolean(resolveIconUrl(url));
  }

  function normalizeCatalogMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [host, value] of Object.entries(raw)) {
      const cleanHost = String(host || '').trim().toLowerCase().replace(/^www\./, '');
      if (!cleanHost) continue;
      const list = Array.isArray(value) ? value : [value];
      const cleaned = list
        .map((url) => resolveIconUrl(url))
        .filter(Boolean);
      if (cleaned.length) out[cleanHost] = cleaned;
    }
    return out;
  }

  function mergeCatalog(overrides = {}, deletedHosts = []) {
    const deleted = new Set((deletedHosts || []).map((h) => String(h).toLowerCase()));
    const merged = {};
    for (const [host, urls] of Object.entries(C.DEFAULT_ICON_CATALOG)) {
      if (!deleted.has(host)) {
        const resolved = urls.map((u) => resolveIconUrl(u)).filter(Boolean);
        if (resolved.length) merged[host] = resolved;
      }
    }
    const normalized = normalizeCatalogMap(overrides);
    for (const [host, urls] of Object.entries(normalized)) {
      if (!deleted.has(host)) {
        merged[host] = urls;
      }
    }
    return merged;
  }

  function findCatalogUrls(catalog, rawUrl) {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
      if (catalog[host]?.length) return catalog[host];
      const matchedKey = Object.keys(catalog)
        .filter((domain) => host.endsWith('.' + domain))
        .sort((a, b) => b.length - a.length)[0];
      return matchedKey ? catalog[matchedKey] : [];
    } catch {
      return [];
    }
  }

  function getChromeFaviconUrl(pageUrl, size = 64) {
    try {
      const base = chrome.runtime.getURL('/_favicon/');
      const url = new URL(base);
      url.searchParams.set('pageUrl', pageUrl);
      url.searchParams.set('size', String(size));
      return url.toString();
    } catch {
      return '';
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getHostname(rawUrl) {
    try {
      return new URL(rawUrl).hostname.replace(/^www\./, '');
    } catch {
      return rawUrl || '';
    }
  }

  globalThis.LaunchpadUtils = {
    resolveIconUrl,
    isValidIconUrl,
    normalizeCatalogMap,
    mergeCatalog,
    findCatalogUrls,
    getChromeFaviconUrl,
    escapeHtml,
    formatBytes,
    getHostname
  };
})();
