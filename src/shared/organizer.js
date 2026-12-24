(() => {
  'use strict';

  function flattenNodes(nodes, out = []) {
    for (const node of nodes || []) {
      out.push(node);
      if (node.children) flattenNodes(node.children, out);
    }
    return out;
  }

  function findBookmarksBar(allNodes) {
    const synced = allNodes.filter((n) => n.folderType === 'bookmarks-bar' && n.syncing);
    if (synced.length === 1) return synced[0];

    const byType = allNodes.filter((n) => n.folderType === 'bookmarks-bar');
    if (byType.length === 1) return byType[0];

    const fallback = allNodes.find((n) => n.id === '1' && !n.url);
    return fallback || null;
  }

  function resolvePlanItems(plan, urlNodes) {
    if (!Array.isArray(plan) || !plan.length) {
      throw new Error('整理方案必须是非空 JSON 数组');
    }

    const resolved = [];
    const seenIds = new Set();

    for (const entry of plan) {
      if (!entry || typeof entry !== 'object') {
        throw new Error('方案条目格式无效');
      }

      let matches = [];
      if (entry.id) {
        matches = urlNodes.filter((n) => n.id === String(entry.id));
      } else if (entry.url && entry.oldTitle !== undefined) {
        matches = urlNodes.filter((n) => n.url === entry.url && n.title === entry.oldTitle);
      } else if (entry.url) {
        matches = urlNodes.filter((n) => n.url === entry.url);
      }

      if (matches.length !== 1) {
        const label = entry.oldTitle || entry.title || entry.url || entry.id || '(unknown)';
        throw new Error(`书签无法唯一匹配（命中 ${matches.length} 条）：${label}`);
      }

      const target = matches[0];
      if (seenIds.has(target.id)) {
        throw new Error(`书签匹配重复：${target.title} (${target.id})`);
      }
      seenIds.add(target.id);

      resolved.push({
        id: target.id,
        url: target.url,
        oldTitle: target.title,
        title: entry.title !== undefined ? String(entry.title) : target.title,
        group: entry.group ? String(entry.group).trim() : '',
        sub: entry.sub ? String(entry.sub).trim() : '',
        fromParentId: target.parentId
      });
    }

    return resolved;
  }

  async function previewPlan(rawPlan) {
    const plan = Array.isArray(rawPlan) ? rawPlan : rawPlan?.items;
    const oldNames = (rawPlan && !Array.isArray(rawPlan) && rawPlan.oldNames) || {};
    const tree = await chrome.bookmarks.getTree();
    const all = flattenNodes(tree);
    const urlNodes = all.filter((n) => Boolean(n.url));
    const bar = findBookmarksBar(all);
    if (!bar) {
      throw new Error('无法唯一确定书签栏根节点');
    }

    const resolved = resolvePlanItems(plan, urlNodes);
    const renameCount = resolved.filter((r) => r.title !== r.oldTitle).length;
    const groups = [...new Set(resolved.map((r) => r.group).filter(Boolean))];
    const subGroups = [
      ...new Set(resolved.map((r) => (r.group && r.sub ? `${r.group} / ${r.sub}` : '')).filter(Boolean))
    ];

    return {
      ok: true,
      dryRun: true,
      rootId: bar.id,
      rootTitle: bar.title || '书签栏',
      totalMatched: resolved.length,
      renameCount,
      groups,
      subGroups,
      oldNamesApplied: Object.keys(oldNames).length,
      sample: resolved.slice(0, 15).map((r) => ({
        id: r.id,
        from: r.oldTitle,
        to: r.title,
        target: [r.group, r.sub].filter(Boolean).join(' / ') || '(keep)'
      }))
    };
  }

  async function ensureFolder(parentId, title, oldNames = {}) {
    const tree = await chrome.bookmarks.getTree();
    const all = flattenNodes(tree);
    const alias = oldNames[title];
    const candidates = all.filter(
      (n) => !n.url && n.parentId === parentId && (n.title === title || (alias && n.title === alias))
    );
    if (candidates.length > 1) {
      throw new Error(`发现重名文件夹：${title}（父节点 ${parentId}）`);
    }
    if (candidates.length === 1) {
      const existing = candidates[0];
      if (existing.title !== title) {
        return chrome.bookmarks.update(existing.id, { title });
      }
      return existing;
    }
    return chrome.bookmarks.create({ parentId, title });
  }

  async function applyPlan(rawPlan) {
    const plan = Array.isArray(rawPlan) ? rawPlan : rawPlan?.items;
    const oldNames = (rawPlan && !Array.isArray(rawPlan) && rawPlan.oldNames) || {};
    const tree = await chrome.bookmarks.getTree();
    const all = flattenNodes(tree);
    const urlNodes = all.filter((n) => Boolean(n.url));
    const bar = findBookmarksBar(all);
    if (!bar) {
      throw new Error('无法唯一确定书签栏根节点，未执行修改');
    }

    const resolved = resolvePlanItems(plan, urlNodes);
    const beforeFingerprint = urlNodes.map((n) => `${n.id}\n${n.url}`).sort().join('\n');

    // 执行前写入 IndexedDB 备份快照
    if (globalThis.LaunchpadDB?.setSnapshot) {
      await globalThis.LaunchpadDB.setSnapshot('bookmarks-pre-organize', tree).catch(() => {});
    }

    const groupCache = new Map();
    const subCache = new Map();
    let movedCount = 0;
    let renamedCount = 0;

    for (const item of resolved) {
      let targetParentId = bar.id;

      if (item.group) {
        if (!groupCache.has(item.group)) {
          const folder = await ensureFolder(bar.id, item.group, oldNames);
          groupCache.set(item.group, folder.id);
        }
        targetParentId = groupCache.get(item.group);

        if (item.sub) {
          const key = `${item.group}\n${item.sub}`;
          if (!subCache.has(key)) {
            const subFolder = await ensureFolder(targetParentId, item.sub, oldNames);
            subCache.set(key, subFolder.id);
          }
          targetParentId = subCache.get(key);
        }
      }

      if (item.group || item.sub) {
        await chrome.bookmarks.move(item.id, { parentId: targetParentId });
        movedCount += 1;
      }

      if (item.title !== item.oldTitle) {
        await chrome.bookmarks.update(item.id, { title: item.title });
        renamedCount += 1;
      }
    }

    // 事后完整性核对：确保所有书签 ID 与 URL 集合分毫不差
    const afterAll = flattenNodes(await chrome.bookmarks.getTree());
    const afterFingerprint = afterAll
      .filter((n) => Boolean(n.url))
      .map((n) => `${n.id}\n${n.url}`)
      .sort()
      .join('\n');

    if (beforeFingerprint !== afterFingerprint) {
      throw new Error('事后核对失败：书签 ID 或 URL 集合发生变化，请检查 IndexedDB 备份快照 bookmarks-pre-organize');
    }

    return {
      ok: true,
      dryRun: false,
      totalOrganized: resolved.length,
      movedCount,
      renamedCount,
      integrityVerified: true
    };
  }

  async function getTree() {
    return chrome.bookmarks.getTree();
  }

  async function createBookmark(payload = {}) {
    const createArg = {};
    if (payload.parentId) createArg.parentId = String(payload.parentId);
    if (payload.index !== undefined) createArg.index = Number(payload.index);
    if (payload.title !== undefined) createArg.title = String(payload.title);
    if (payload.url) createArg.url = String(payload.url);
    return chrome.bookmarks.create(createArg);
  }

  async function updateBookmark(id, payload = {}) {
    const changes = {};
    if (payload.title !== undefined) changes.title = String(payload.title);
    if (payload.url !== undefined) changes.url = String(payload.url);
    return chrome.bookmarks.update(String(id), changes);
  }

  async function moveBookmark(id, payload = {}) {
    const dest = {};
    if (payload.parentId !== undefined) dest.parentId = String(payload.parentId);
    if (payload.index !== undefined) dest.index = Number(payload.index);
    return chrome.bookmarks.move(String(id), dest);
  }

  async function removeBookmark(id) {
    await chrome.bookmarks.remove(String(id));
    return { ok: true, id: String(id) };
  }

  globalThis.LaunchpadOrganizer = {
    previewPlan,
    applyPlan,
    getTree,
    createBookmark,
    updateBookmark,
    moveBookmark,
    removeBookmark
  };
})();
