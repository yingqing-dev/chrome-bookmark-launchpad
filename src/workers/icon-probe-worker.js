self.onmessage = async ({ data }) => {
  const { id, candidates = [] } = data || {};
  if (!id || !Array.isArray(candidates) || !candidates.length) {
    postMessage({ id, ok: false });
    return;
  }

  for (const candidate of candidates) {
    if (!/^https?:\/\//i.test(candidate)) continue;
    try {
      const response = await fetch(candidate, {
        method: 'GET',
        mode: 'cors',
        cache: 'force-cache',
        credentials: 'omit',
        signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) continue;

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const blob = await response.blob();
      if (!blob || blob.size < 64) continue;
      if (contentType && !contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
        continue;
      }

      postMessage({ id, ok: true, url: candidate, blob });
      return;
    } catch {
      // CORS 拒绝或超时，继续尝试下一个候选源
    }
  }

  postMessage({ id, ok: false });
};
