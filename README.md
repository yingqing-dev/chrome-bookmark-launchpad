# Launchpad · yingqing-dev 启动台

[![Version](https://img.shields.io/badge/version-0.2.0-635bff.svg)](https://github.com/yingqing-dev/chrome-bookmark-launchpad/releases)
[![Manifest V3](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-34a853.svg)](./manifest.json)
[![IndexedDB](https://img.shields.io/badge/storage-IndexedDB-f59e0b.svg)](#核心设计)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

一个**本地优先、纯 IndexedDB 驱动、零构建依赖**的 Chrome 原生书签新标签页启动台（Manifest V3）。  
支持**首屏快照秒开**、**国内直连高清图标缓存**、**安全书签批量整理**，并通过可选的 `127.0.0.1` HTTP Bridge 向本地 Agent 暴露完整控制 API。

---

## 核心特性

- **极致本地秒开（Local-First）**  
  完全不依赖 `chrome.storage`，所有配置、访问统计、书签快照和图标二进制 Blob 统一保存在本机 IndexedDB（`launchpad-db`）。新标签页打开瞬间由快照渲染，随后异步差异同步原生书签变更。
- **最小权限 & 隐私安全**  
  仅申请 `bookmarks`、`favicon`、`alarms` 权限；主机权限仅限本地回环 `http://127.0.0.1/*`（零公网通配权限）。所有数据均留在你的设备本地。
- **高清图标与国内加速链路**  
  按以下顺序解析与缓存，彻底告别模糊小图和海外 CDN 超时：
  1. 用户右键自定义图标（`iconOverrides`）
  2. IndexedDB 本地二进制 Blob 缓存（0ms）
  3. 随扩展打包的内置高清图标（`assets/favicons/`）
  4. 国内可稳定直连的预置镜像（`registry.npmmirror.com/@lobehub/icons-static-png`）
  5. CORS 安全探测 Worker（站点 `/apple-touch-icon.png` → `/favicon.ico` → `api.xinac.net`）
  6. Chrome 原生 `/_favicon/` → 多色渐变首字母占位
- **高效键盘导航与排序**  
  - 默认按**标题 A-Z** 自然排序（支持中文拼音与数字），可在设置页切换为：按访问频率 / 按域名 A-Z / 按最近添加 / Chrome 原生顺序。
  - 可选开启「按文件夹分组显示」、紧凑网格模式、显示域名副标题、新标签页打开。
- **安全书签批量整理引擎**  
  内置 Dry-run 校验、唯一匹配防冲突、执行前自动写入 IndexedDB 快照备份（`bookmarks-pre-organize`）、执行后 `(id, url)` 集合完整性核对，确保不丢失、不误删任何书签。
- **面向本地 Agent 的 HTTP Bridge API**  
  提供零依赖 `bridge/server.mjs`（仅监听 `127.0.0.1` + 随机 Token 鉴权），支持 `curl` / Python / Node / AI Agent 完整读写书签、执行整理方案及修改全部设置。
- **浅色 / 深色自适应 UI**  
  磨砂玻璃质感、统一圆角图标底托、自动跟随系统配色方案。

---

## 快捷键

| 快捷键 | 功能 |
|---|---|
| `⌘ K` / `/` | 聚焦并全选搜索框 |
| `↑` `↓` `←` `→` / `Tab` | 按网格真实列数移动选中卡片 |
| `Enter` | 打开选中书签 |
| `⌘ Enter` / `Ctrl Enter` | 在新标签页打开选中书签 |
| `Esc` | 清空搜索并重置筛选 |
| 右键卡片 | 新标签打开 / 复制链接 / 复制标题 / 设置高清图标 / 清除自定义 |

---

## 快速安装

无需 Node 构建步骤，直接加载未打包扩展即可使用：

1. 克隆仓库或下载 Release：
   ```bash
   git clone https://github.com/yingqing-dev/chrome-bookmark-launchpad.git
   ```
2. 打开 Chrome 访问 `chrome://extensions`。
3. 开启右上角「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择项目根目录 `chrome-bookmark-launchpad/`。
5. 打开新标签页即可使用。

---

## 本地 Agent HTTP Bridge（可选）

如果你希望让本地脚本或 AI Agent 控制书签与启动台配置：

1. 启动零依赖本地 Bridge（仅监听 `127.0.0.1:43120`）：
   ```bash
   node bridge/server.mjs
   ```
   启动后会生成并打印鉴权 Token（保存在 `~/.launchpad-bridge-token`，权限 `600`）。  
   可通过环境变量 `LAUNCHPAD_PORT` 和 `LAUNCHPAD_TOKEN` 自定义。
2. 在启动台「设置 → 存储与隐私 → 本地 Agent Bridge」中开启开关、填入 Token 并点击「保存并连接」。

### 常用 API 速查

所有 `/api/*` 请求需携带请求头 `X-Launchpad-Token: <token>` 或 `Authorization: Bearer <token>`：

| 方法与路径 | 说明 |
|---|---|
| `GET /health` | 检查 Bridge 与扩展连接状态（免鉴权） |
| `GET /api/bookmarks/tree` | 读取完整 Chrome 书签树 |
| `POST /api/bookmarks/plan/preview` | Dry-run 校验并预览批量整理方案 |
| `POST /api/bookmarks/plan/apply` | 执行整理方案（含执行前备份与事后完整性核对） |
| `POST /api/bookmarks/create` | 新建书签或文件夹 |
| `PATCH /api/bookmarks/:id` | 修改书签标题或 URL |
| `POST /api/bookmarks/:id/move` | 移动书签到指定文件夹/位置 |
| `DELETE /api/bookmarks/:id` | 删除指定书签 |
| `GET /api/state` | 读取完整 IndexedDB 状态与当前生效配置 |
| `GET / PUT /api/preferences` | 读取 / 更新偏好设置（排序、分组、紧凑模式等） |
| `GET / PUT /api/icons/catalog` | 读取 / 更新 Host 预置图标源 |
| `DELETE /api/icons/catalog/:host` | 删除指定 Host 预置图标源 |
| `GET /api/icons/overrides` | 读取单书签自定义图标覆盖 |
| `PUT / DELETE /api/icons/overrides/:id` | 设置 / 移除单书签自定义图标 |
| `POST /api/cache/icons/clear` | 清空 IndexedDB 图标缓存与失败记录 |
| `GET /api/stats` / `POST /api/stats/clear` | 读取 / 清空访问统计 |
| `GET /api/export` / `POST /api/import` | 导出 / 导入配置 JSON |

示例：

```bash
TOKEN=$(cat ~/.launchpad-bridge-token)
curl -H "X-Launchpad-Token: $TOKEN" http://127.0.0.1:43120/api/state
```

---

## 目录结构

```text
chrome-bookmark-launchpad/
├── manifest.json                    # Chrome Extension Manifest V3 清单
├── README.md
├── LICENSE
├── .gitignore
├── bridge/
│   └── server.mjs                   # 零依赖本地 Agent HTTP Bridge (127.0.0.1)
├── assets/
│   ├── icons/                       # 扩展图标资源 (16 / 32 / 128 / svg)
│   └── favicons/                    # 本地内置高清常用站点图标 (0ms 加载)
└── src/
    ├── background/
    │   └── service-worker.js        # 后台长轮询与指令调度 Service Worker
    ├── newtab/
    │   ├── newtab.html              # 新标签页启动台
    │   ├── newtab.css
    │   └── newtab.js
    ├── settings/
    │   ├── settings.html            # 设置中心（基本/图标/统计/存储与 Bridge）
    │   ├── settings.css
    │   └── settings.js
    ├── shared/
    │   ├── db.js                    # IndexedDB 封装 (launchpad-db)
    │   ├── config.js                # 纯默认配置（偏好与图标源映射）
    │   ├── utils.js                 # 纯工具函数（URL 解析、合并、转义）
    │   └── organizer.js             # 安全书签批量整理与 CRUD 引擎
    └── workers/
        └── icon-probe-worker.js     # CORS 安全图标探测 Worker
```

---

## 致谢与许可

- 图标镜像灵感与资源来源：[@lobehub/icons-static-png](https://github.com/lobehub/lobe-icons)（通过 npmmirror 国内直连镜像加速）。
- 以 [MIT License](./LICENSE) 开源发布。
