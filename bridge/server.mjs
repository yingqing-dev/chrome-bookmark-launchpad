#!/usr/bin/env node
/**
 * yingqing-dev 启动台 · 本地 Agent HTTP Bridge（零依赖）
 *
 * 仅监听 127.0.0.1，通过随机/环境变量 Token 鉴权，
 * 让本地 Agent（curl / Python / Node / AI CLI）可以完全读写书签、执行批量整理和修改 IndexedDB 配置。
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOST = '127.0.0.1';
const PORT = Number(process.env.LAUNCHPAD_PORT || 43120);
const TOKEN_FILE = process.env.LAUNCHPAD_TOKEN_FILE || path.join(os.homedir(), '.launchpad-bridge-token');

function loadOrCreateToken() {
  if (process.env.LAUNCHPAD_TOKEN) return process.env.LAUNCHPAD_TOKEN.trim();
  if (fs.existsSync(TOKEN_FILE)) {
    const existing = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (existing) return existing;
  }
  const token = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(TOKEN_FILE, `${token}\n`, { mode: 0o600 });
  return token;
}

const TOKEN = loadOrCreateToken();

const queue = [];
const pending = new Map();
let waitingExt = null;
let lastSeenAt = null;

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) {
        reject(new Error('请求体过大（超过 5MB）'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('无效的 JSON 请求体'));
      }
    });
    req.on('error', reject);
  });
}

function isAuthorized(req) {
  const headerToken = req.headers['x-launchpad-token'];
  if (typeof headerToken === 'string' && headerToken === TOKEN) return true;
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ') && auth.slice(7).trim() === TOKEN) return true;
  return false;
}

function dispatchToExtension(action, payload = {}, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const cmd = { id, action, payload };

    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('扩展未在规定时间内响应，请确认 Chrome 已打开且在设置页启用了本地 Bridge 并填好 Token'));
    }, timeoutMs);

    pending.set(id, { resolve, reject, timer });

    if (waitingExt) {
      const waiter = waitingExt;
      waitingExt = null;
      clearTimeout(waiter.timer);
      sendJson(waiter.res, 200, cmd);
    } else {
      queue.push(cmd);
    }
  });
}

function matchRoute(method, pathname) {
  if (method === 'GET' && pathname === '/api/bookmarks/tree') return { action: 'bookmarks.tree' };
  if (method === 'POST' && pathname === '/api/bookmarks/plan/preview') return { action: 'bookmarks.plan.preview', body: true };
  if (method === 'POST' && pathname === '/api/bookmarks/plan/apply') return { action: 'bookmarks.plan.apply', body: true };
  if (method === 'POST' && pathname === '/api/bookmarks/create') return { action: 'bookmarks.create', body: true };

  let m = pathname.match(/^\/api\/bookmarks\/([^/]+)\/move$/);
  if (method === 'POST' && m) return { action: 'bookmarks.move', params: { id: decodeURIComponent(m[1]) }, body: true };

  m = pathname.match(/^\/api\/bookmarks\/([^/]+)$/);
  if (method === 'PATCH' && m) return { action: 'bookmarks.update', params: { id: decodeURIComponent(m[1]) }, body: true };
  if (method === 'DELETE' && m) return { action: 'bookmarks.remove', params: { id: decodeURIComponent(m[1]) } };

  if (method === 'GET' && pathname === '/api/state') return { action: 'state.get' };
  if (method === 'GET' && pathname === '/api/preferences') return { action: 'preferences.get' };
  if (method === 'PUT' && pathname === '/api/preferences') return { action: 'preferences.set', body: true };

  if (method === 'GET' && pathname === '/api/icons/catalog') return { action: 'icons.catalog.get' };
  if (method === 'PUT' && pathname === '/api/icons/catalog') return { action: 'icons.catalog.set', body: true };
  m = pathname.match(/^\/api\/icons\/catalog\/([^/]+)$/);
  if (method === 'DELETE' && m) return { action: 'icons.catalog.delete', params: { host: decodeURIComponent(m[1]) } };

  if (method === 'GET' && pathname === '/api/icons/overrides') return { action: 'icons.overrides.get' };
  m = pathname.match(/^\/api\/icons\/overrides\/([^/]+)$/);
  if (method === 'PUT' && m) return { action: 'icons.overrides.set', params: { id: decodeURIComponent(m[1]) }, body: true };
  if (method === 'DELETE' && m) return { action: 'icons.overrides.delete', params: { id: decodeURIComponent(m[1]) } };

  if (method === 'POST' && pathname === '/api/cache/icons/clear') return { action: 'cache.icons.clear' };
  if (method === 'GET' && pathname === '/api/stats') return { action: 'stats.get' };
  if (method === 'POST' && pathname === '/api/stats/clear') return { action: 'stats.clear' };
  if (method === 'GET' && pathname === '/api/export') return { action: 'export' };
  if (method === 'POST' && pathname === '/api/import') return { action: 'import', body: true };

  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const method = req.method || 'GET';
  const pathname = url.pathname;

  if (method === 'GET' && pathname === '/health') {
    const connected = Boolean(lastSeenAt && Date.now() - lastSeenAt < 35000);
    return sendJson(res, 200, { ok: true, connected, lastSeenAt, pending: pending.size, queued: queue.length });
  }

  if (!isAuthorized(req)) {
    return sendJson(res, 401, { ok: false, error: 'Unauthorized: invalid or missing token' });
  }

  // Extension long-poll endpoints
  if (method === 'GET' && pathname === '/internal/next') {
    lastSeenAt = Date.now();
    if (queue.length) {
      return sendJson(res, 200, queue.shift());
    }
    if (waitingExt) {
      clearTimeout(waitingExt.timer);
      waitingExt.res.writeHead(204);
      waitingExt.res.end();
      waitingExt = null;
    }
    const timer = setTimeout(() => {
      if (waitingExt?.res === res) waitingExt = null;
      res.writeHead(204);
      res.end();
    }, 20000);
    waitingExt = { res, timer };
    req.on('close', () => {
      if (waitingExt?.res === res) {
        clearTimeout(timer);
        waitingExt = null;
      }
    });
    return;
  }

  if (method === 'POST' && pathname === '/internal/result') {
    lastSeenAt = Date.now();
    try {
      const reply = await readJson(req);
      const entry = pending.get(reply.id);
      if (entry) {
        pending.delete(reply.id);
        clearTimeout(entry.timer);
        if (reply.ok) entry.resolve(reply.data);
        else entry.reject(new Error(reply.error || '扩展执行失败'));
      }
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  // Local Agent REST API
  const route = matchRoute(method, pathname);
  if (!route) {
    return sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${pathname}` });
  }

  try {
    const body = route.body ? await readJson(req) : {};
    const payload = { ...(route.params || {}), ...body };
    const data = await dispatchToExtension(route.action, payload);
    return sendJson(res, 200, { ok: true, data });
  } catch (err) {
    return sendJson(res, 502, { ok: false, error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Launchpad Bridge listening on http://${HOST}:${PORT}`);
  console.log(`Token file: ${TOKEN_FILE}`);
  console.log(`Token: ${TOKEN}`);
});
