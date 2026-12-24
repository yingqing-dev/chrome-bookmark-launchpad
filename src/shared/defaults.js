(() => {
  'use strict';

  const DEFAULT_PREFERENCES = {
    openInNewTab: false,
    showPopular: true,
    showHost: false,
    compactMode: false
  };

  function bundledIcon(filename) {
    try {
      return chrome.runtime.getURL(`assets/favicons/${filename}`);
    } catch {
      return '';
    }
  }

  function isValidIconUrl(url) {
    return /^(https?|chrome-extension):\/\//i.test(String(url || '').trim());
  }

  const LOBEHUB_NPMMIRROR = 'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/light';

  const DEFAULT_ICON_CATALOG = {
    'chatgpt.com': [
      `${LOBEHUB_NPMMIRROR}/openai.png`,
      'https://chatgpt.com/favicon.ico'
    ],
    'openai.com': [
      `${LOBEHUB_NPMMIRROR}/openai.png`,
      'https://openai.com/favicon.ico'
    ],
    'claude.ai': [
      `${LOBEHUB_NPMMIRROR}/claude.png`
    ],
    'github.com': [
      `${LOBEHUB_NPMMIRROR}/github.png`,
      'https://github.githubassets.com/favicons/favicon.svg'
    ],
    'gitlab.com': ['https://gitlab.com/favicon.ico'],
    'google.com': ['https://www.google.com/favicon.ico'],
    'gemini.google.com': [
      `${LOBEHUB_NPMMIRROR}/gemini.png`,
      'https://cdn.simpleicons.org/googlegemini/8E75B2'
    ],
    'youtube.com': ['https://www.youtube.com/favicon.ico'],
    'notion.so': [
      `${LOBEHUB_NPMMIRROR}/notion.png`,
      'https://www.notion.so/images/favicon.ico'
    ],
    'figma.com': [
      `${LOBEHUB_NPMMIRROR}/figma.png`,
      'https://cdn.simpleicons.org/figma/F24E1E'
    ],
    'slack.com': ['https://slack.com/favicon.ico'],
    'x.com': ['https://abs.twimg.com/favicons/twitter.3.ico'],
    'twitter.com': ['https://cdn.simpleicons.org/x/000000'],
    // 国内高频站点：优先使用随扩展打包的本地高清图标（0ms 加载、零 CORS、零网络请求），在线 CDN 作为兜底
    'doubao.com': [
      bundledIcon('doubao.png'),
      'https://lf-flow-web-cdn.doubao.com/obj/flow-doubao/doubao/doubao_avatar_red_favicon_v2.png'
    ].filter(Boolean),
    'dingtalk.com': [
      bundledIcon('dingtalk.png'),
      'https://img.alicdn.com/imgextra/i4/O1CN01rKoB3z1aeBMoQEokF_!!6000000003354-2-tps-112-112.png'
    ].filter(Boolean),
    'volcengine.com': [
      bundledIcon('volcengine.png'),
      'https://portal.volccdn.com/obj/volcfe/misc/favicon.png'
    ].filter(Boolean),
    'taobao.com': [
      bundledIcon('taobao.png'),
      'https://img.alicdn.com/tps/i3/T1OjaVFl4dXXa.JOZB-114-114.png'
    ].filter(Boolean),
    'bilibili.com': [
      bundledIcon('bilibili.png'),
      'https://i0.hdslb.com/bfs/static/jinkela/long/images/512.png'
    ].filter(Boolean),
    'jd.com': [
      bundledIcon('jd.ico'),
      'https://storage.360buyimg.com/retail-mall/mall-common-component/favicon.ico'
    ].filter(Boolean),
    'zhihu.com': [
      bundledIcon('zhihu.png'),
      'https://static.zhihu.com/heifetz/assets/apple-touch-icon-152.81060cab.png'
    ].filter(Boolean),
    'modelscope.cn': [
      bundledIcon('modelscope.ico'),
      'https://cdn.modelscope.cn/static/favicon.ico'
    ].filter(Boolean),
    'deepseek.com': [
      bundledIcon('deepseek.png'),
      'https://cdn.deepseek.com/chat/icon.png'
    ].filter(Boolean),
    'kimi.com': [
      bundledIcon('kimi.png'),
      'https://www.kimi.com/pwa-192.png'
    ].filter(Boolean),
    'feishu.cn': [
      bundledIcon('feishu.ico'),
      'https://www.feishu.cn/favicon.ico'
    ].filter(Boolean),
    'ekuaibao.com': [bundledIcon('ekuaibao.svg')].filter(Boolean),
    'ekuaibao.net': [bundledIcon('ekuaibao.svg')].filter(Boolean),
    'hosecloud.com': [bundledIcon('ekuaibao.svg')].filter(Boolean),
    'metaso.cn': [
      'https://metaso.cn/apple-touch-icon.png'
    ],
    'siliconflow.cn': [
      'https://cloud.siliconflow.cn/favicon.ico'
    ],
    'weixin.qq.com': ['https://cdn.simpleicons.org/wechat/07C160'],
    'work.weixin.qq.com': ['https://cdn.simpleicons.org/wecom/07C160']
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
        .filter((url) => isValidIconUrl(url));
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
