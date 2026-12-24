(() => {
  'use strict';

  const DEFAULT_PREFERENCES = {
    openInNewTab: false,
    showPopular: true,
    showHost: false,
    compactMode: false
  };

  const DEFAULT_ICON_CATALOG = {
    'chatgpt.com': ['https://chatgpt.com/favicon.ico'],
    'openai.com': ['https://openai.com/favicon.ico'],
    'github.com': [
      'https://github.githubassets.com/favicons/favicon.svg',
      'https://github.com/favicon.ico'
    ],
    'gitlab.com': ['https://gitlab.com/favicon.ico'],
    'google.com': ['https://www.google.com/favicon.ico'],
    'gemini.google.com': ['https://cdn.simpleicons.org/googlegemini/8E75B2'],
    'youtube.com': ['https://www.youtube.com/favicon.ico'],
    'bilibili.com': ['https://www.bilibili.com/favicon.ico'],
    'notion.so': ['https://www.notion.so/images/favicon.ico'],
    'figma.com': ['https://cdn.simpleicons.org/figma/F24E1E'],
    'slack.com': ['https://slack.com/favicon.ico'],
    'feishu.cn': ['https://www.feishu.cn/favicon.ico'],
    'doubao.com': ['https://www.doubao.com/favicon.ico'],
    'weixin.qq.com': ['https://cdn.simpleicons.org/wechat/07C160'],
    'work.weixin.qq.com': ['https://cdn.simpleicons.org/wecom/07C160'],
    'taobao.com': ['https://cdn.simpleicons.org/taobao/FF4400'],
    'jd.com': ['https://cdn.simpleicons.org/jd/FF0000'],
    'zhihu.com': ['https://www.zhihu.com/favicon.ico'],
    'x.com': ['https://abs.twimg.com/favicons/twitter.3.ico'],
    'twitter.com': ['https://cdn.simpleicons.org/x/000000']
  };

  function normalizeCatalogMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [host, value] of Object.entries(raw)) {
      const cleanHost = String(host || '').trim().toLowerCase().replace(/^www\./, '');
      if (!cleanHost) continue;
      const list = Array.isArray(value) ? value : [value];
      const cleaned = list
        .map((url) => String(url || '').trim())
        .filter((url) => /^https?:\/\//i.test(url));
      if (cleaned.length) out[cleanHost] = cleaned;
    }
    return out;
  }

  function mergeCatalog(overrides = {}, deletedHosts = []) {
    const deleted = new Set((deletedHosts || []).map((h) => String(h).toLowerCase()));
    const merged = {};
    for (const [host, urls] of Object.entries(DEFAULT_ICON_CATALOG)) {
      if (!deleted.has(host)) {
        merged[host] = [...urls];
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

  globalThis.LaunchpadDefaults = {
    DEFAULT_PREFERENCES,
    DEFAULT_ICON_CATALOG,
    normalizeCatalogMap,
    mergeCatalog,
    findCatalogUrls,
    getChromeFaviconUrl,
    escapeHtml,
    formatBytes,
    getHostname
  };
})();
