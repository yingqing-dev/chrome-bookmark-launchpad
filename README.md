# yingqing-dev 启动台 (Chrome Bookmark Launchpad)

纯 **IndexedDB** 本地优先的 Chrome 原生书签新标签页启动台，零构建依赖、开箱即用。

## 特性

- **极致本地秒开**：书签树快照与图标 Blob 全部缓存在本机 IndexedDB（`launchpad-db`），打开新标签页瞬间渲染，随后异步同步原生书签变更。
- **零 `chrome.storage` 依赖**：仅申请 `bookmarks` 和 `favicon` 最小权限。
- **可靠的图标加载链路**：本地 Blob 缓存 → 自定义覆盖 → Host 预置目录 → CORS 安全探测 Worker → Chrome 原生 `/_favicon/` → 渐变首字母占位。
- **高效键盘导航**：支持 `⌘K` / `/` 聚焦搜索、实时高亮、真实网格列数方向键、`Tab`、`Enter`、`⌘/Ctrl+Enter` 新标签页打开、`Esc` 重置。
- **完整设置中心**：
  - 基本设置：新标签打开、显示「常用」栏、显示域名副标题、紧凑网格模式。
  - 图标管理：Host 候选图标源增删改、优先级排序、支持删除内置默认项与恢复默认、单书签自定义图标覆盖管理。
  - 访问统计：本机点击排行与汇总统计。
  - 存储与隐私：图标缓存数量与空间统计、单项清理、导出 JSON 备份、一键重置。
- **浅色 / 深色自适应**：磨砂玻璃质感，自动跟随系统配色方案。

## 安装使用

1. 打开 Chrome 访问 `chrome://extensions`。
2. 开启右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本项目根目录 `chrome-bookmark-launchpad/`。
4. 新开标签页即可使用。

## 目录结构

```text
chrome-bookmark-launchpad/
├── manifest.json                 # Chrome Extension Manifest V3 清单
├── README.md
├── LICENSE
├── .gitignore
├── assets/
│   └── icons/                    # 扩展图标资源 (16 / 32 / 128 / svg)
└── src/
    ├── newtab/                   # 新标签页启动台
    │   ├── newtab.html
    │   ├── newtab.css
    │   └── newtab.js
    ├── settings/                 # 设置中心页面
    │   ├── settings.html
    │   ├── settings.css
    │   └── settings.js
    ├── shared/                   # 共享模块
    │   ├── db.js                 # IndexedDB 封装 (launchpad-db)
    │   ├── config.js             # 纯默认配置（偏好与默认图标源）
    │   └── utils.js              # 纯工具函数（URL 解析、合并、转义）
    └── workers/
        └── icon-probe-worker.js  # CORS 安全图标探测 Worker
```

## License

[MIT](./LICENSE)
