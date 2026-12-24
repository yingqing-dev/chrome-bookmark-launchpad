(() => {
  'use strict';

  /**
   * 纯默认配置（无业务逻辑），便于人工或本地 Agent 直接修改。
   * 本地内置图标使用相对于扩展根目录的路径，运行时由 utils.js 转为 chrome-extension:// URL。
   */
  const DEFAULT_PREFERENCES = {
    openInNewTab: false,
    showPopular: true,
    showHost: false,
    compactMode: false,
    sortBy: 'title-asc',
    groupByFolder: false
  };

  const LOBEHUB_NPMMIRROR =
    'https://registry.npmmirror.com/@lobehub/icons-static-png/latest/files/light';

  const DEFAULT_ICON_CATALOG = {
    // AI 与开发平台：优先使用中国大陆可稳定直连的 npmmirror @lobehub/icons-static-png
    'chatgpt.com': [
      `${LOBEHUB_NPMMIRROR}/openai.png`,
      'https://chatgpt.com/favicon.ico'
    ],
    'openai.com': [
      `${LOBEHUB_NPMMIRROR}/openai.png`,
      'https://openai.com/favicon.ico'
    ],
    'claude.ai': [
      `${LOBEHUB_NPMMIRROR}/claude-color.png`,
      `${LOBEHUB_NPMMIRROR}/claude.png`
    ],
    'github.com': [
      `${LOBEHUB_NPMMIRROR}/github.png`,
      'https://github.githubassets.com/favicons/favicon.svg'
    ],
    'gitlab.com': ['https://gitlab.com/favicon.ico'],
    'google.com': ['https://www.google.com/favicon.ico'],
    'gemini.google.com': [
      `${LOBEHUB_NPMMIRROR}/gemini-color.png`,
      `${LOBEHUB_NPMMIRROR}/gemini.png`
    ],
    'youtube.com': ['https://www.youtube.com/favicon.ico'],
    'notion.so': [
      `${LOBEHUB_NPMMIRROR}/notion.png`,
      'https://www.notion.so/images/favicon.ico'
    ],
    'figma.com': [
      `${LOBEHUB_NPMMIRROR}/figma-color.png`,
      `${LOBEHUB_NPMMIRROR}/figma.png`
    ],
    'slack.com': ['https://slack.com/favicon.ico'],
    'x.com': ['https://abs.twimg.com/favicons/twitter.3.ico'],
    'twitter.com': ['https://cdn.simpleicons.org/x/000000'],

    // 国内高频站点：优先使用随扩展打包的本地高清图标（0ms、零 CORS、零网络请求）
    'doubao.com': [
      'assets/favicons/doubao.png',
      'https://lf-flow-web-cdn.doubao.com/obj/flow-doubao/doubao/doubao_avatar_red_favicon_v2.png'
    ],
    'dingtalk.com': [
      'assets/favicons/dingtalk.png',
      'https://img.alicdn.com/imgextra/i4/O1CN01rKoB3z1aeBMoQEokF_!!6000000003354-2-tps-112-112.png'
    ],
    'volcengine.com': [
      'assets/favicons/volcengine.png',
      'https://portal.volccdn.com/obj/volcfe/misc/favicon.png'
    ],
    'taobao.com': [
      'assets/favicons/taobao.png',
      'https://img.alicdn.com/tps/i3/T1OjaVFl4dXXa.JOZB-114-114.png'
    ],
    'bilibili.com': [
      'assets/favicons/bilibili.png',
      'https://i0.hdslb.com/bfs/static/jinkela/long/images/512.png'
    ],
    'jd.com': [
      'assets/favicons/jd.ico',
      'https://storage.360buyimg.com/retail-mall/mall-common-component/favicon.ico'
    ],
    'zhihu.com': [
      'assets/favicons/zhihu.png',
      'https://static.zhihu.com/heifetz/assets/apple-touch-icon-152.81060cab.png'
    ],
    'modelscope.cn': [
      'assets/favicons/modelscope.ico',
      'https://cdn.modelscope.cn/static/favicon.ico'
    ],
    'hf-mirror.com': [
      `${LOBEHUB_NPMMIRROR}/huggingface-color.png`,
      `${LOBEHUB_NPMMIRROR}/huggingface.png`
    ],
    'huggingface.co': [
      `${LOBEHUB_NPMMIRROR}/huggingface-color.png`,
      `${LOBEHUB_NPMMIRROR}/huggingface.png`
    ],
    'deepseek.com': [
      'assets/favicons/deepseek.png',
      'https://cdn.deepseek.com/chat/icon.png'
    ],
    'kimi.com': [
      'assets/favicons/kimi.png',
      'https://www.kimi.com/pwa-192.png'
    ],
    'feishu.cn': [
      'assets/favicons/feishu.ico',
      'https://www.feishu.cn/favicon.ico'
    ],
    'ekuaibao.com': ['assets/favicons/ekuaibao.svg'],
    'ekuaibao.net': ['assets/favicons/ekuaibao.svg'],
    'hosecloud.com': ['assets/favicons/ekuaibao.svg'],
    'metaso.cn': ['https://metaso.cn/apple-touch-icon.png'],
    'siliconflow.cn': ['https://cloud.siliconflow.cn/favicon.ico'],
    'weixin.qq.com': ['https://cdn.simpleicons.org/wechat/07C160'],
    'work.weixin.qq.com': ['https://cdn.simpleicons.org/wecom/07C160']
  };

  globalThis.LaunchpadConfig = {
    DEFAULT_PREFERENCES,
    LOBEHUB_NPMMIRROR,
    DEFAULT_ICON_CATALOG
  };
})();
