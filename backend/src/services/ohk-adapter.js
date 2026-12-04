const crypto = require('crypto');

const DEFAULT_ALLOWED_HOSTS = ['ohk-shop.com', 'new.ohk-shop.com'];

function getAllowedOhkHosts() {
  const raw = process.env.OHK_PUBLIC_HOSTS || DEFAULT_ALLOWED_HOSTS.join(',');
  return raw
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}

function isAllowedOhkUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'URL ไม่ถูกต้อง' };
  }

  const allowedHosts = getAllowedOhkHosts();
  const hostname = parsed.hostname.toLowerCase();
  const hostMatched = allowedHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`));

  if (parsed.protocol !== 'https:' || !hostMatched) {
    return { valid: false, reason: 'URL ต้องเป็น HTTPS และอยู่บนโดเมนร้านค้าที่อนุมัติ (ohk-shop.com)' };
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

function verifyWebhookSignature(rawBody, signatureHeader, secret, timestampHeader, maxSkewSeconds = 300) {
  if (!secret || typeof signatureHeader !== 'string' || !signatureHeader.trim()) {
    return { valid: false, reason: 'MISSING_SIGNATURE_OR_SECRET' };
  }

  if (timestampHeader) {
    const ts = Number(timestampHeader);
    if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > maxSkewSeconds) {
      return { valid: false, reason: 'STALE_TIMESTAMP' };
    }
  }

  const provided = signatureHeader.replace(/^sha256=/i, '').trim();
  const payloadToSign = timestampHeader ? `${timestampHeader}.${rawBody}` : rawBody;
  const expected = crypto.createHmac('sha256', secret).update(payloadToSign).digest('hex');

  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  return { valid: true };
}

function createOhkAdapter(options = {}) {
  const baseUrl = options.baseUrl ?? process.env.OHK_API_BASE_URL ?? '';
  const clientId = options.clientId ?? process.env.OHK_CLIENT_ID ?? '';
  const clientSecret = options.clientSecret ?? process.env.OHK_CLIENT_SECRET ?? '';
  const contractApproved = (options.contractApproved ?? process.env.OHK_CONTRACT_APPROVED) === 'true';
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  const credentialsPresent = Boolean(baseUrl && clientId && clientSecret);
  const ready = credentialsPresent && contractApproved;

  let consecutiveFailures = 0;
  let circuitOpenUntil = 0;
  const failureThreshold = options.failureThreshold || 5;
  const cooldownMs = options.cooldownMs || 30_000;

  async function requestWithRetry(path, fetchOptions = {}, { maxRetries = 3, timeoutMs = 5000, backoffMs = 150 } = {}) {
    if (!ready) {
      throw new Error('OHK_CONTRACT_NOT_READY');
    }
    if (Date.now() < circuitOpenUntil) {
      throw new Error('OHK_CIRCUIT_OPEN');
    }

    const targetUrl = new URL(path, baseUrl).toString();
    let lastError;
    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        const res = await fetchImpl(targetUrl, {
          ...fetchOptions,
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            'Content-Type': 'application/json',
            ...(fetchOptions.headers || {}),
          },
        });
        if (!res.ok && res.status >= 500) {
          throw new Error(`OHK_UPSTREAM_${res.status}`);
        }
        consecutiveFailures = 0;
        return res;
      } catch (error) {
        lastError = error;
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, backoffMs * Math.pow(2, attempt - 1)));
        }
      }
    }

    consecutiveFailures += 1;
    if (consecutiveFailures >= failureThreshold) {
      circuitOpenUntil = Date.now() + cooldownMs;
    }
    throw lastError;
  }

  async function searchCatalog(query, { limit = 5 } = {}) {
    const trimmed = typeof query === 'string' ? query.trim() : '';
    if (!trimmed) return [];

    // 1. Official API contract path when approved and configured
    const catalogPath = options.catalogSearchPath ?? process.env.OHK_CATALOG_SEARCH_PATH ?? '';
    if (ready && catalogPath) {
      const separator = catalogPath.includes('?') ? '&' : '?';
      const res = await requestWithRetry(`${catalogPath}${separator}q=${encodeURIComponent(trimmed)}&limit=${limit}`);
      const json = await res.json();
      const items = Array.isArray(json?.data) ? json.data : Array.isArray(json?.items) ? json.items : [];
      return items.slice(0, limit).map((item) => ({
        id: String(item.id || item.externalProductId || item.url || item.name),
        title: String(item.name || item.productName || item.title || 'สินค้า OHK Shop'),
        url: item.url && isAllowedOhkUrl(item.url).valid ? item.url : 'https://ohk-shop.com/',
        price: item.price ?? null,
        summary: item.description ? String(item.description).slice(0, 200) : '',
      }));
    }

    // 2. Optional public storefront search on https://ohk-shop.com/ when explicitly enabled
    const publicSearchEnabled = (options.publicSearchEnabled ?? process.env.OHK_PUBLIC_SEARCH_ENABLED) === 'true';
    if (!publicSearchEnabled) {
      return [];
    }

    try {
      const searchUrl = `https://ohk-shop.com/?s=${encodeURIComponent(trimmed)}`;
      const res = await fetchImpl(searchUrl, {
        signal: AbortSignal.timeout(5000),
        headers: { Accept: 'text/html' },
      });
      if (!res.ok) return [];
      const html = await res.text();
      return extractPublicOhkMatches(html, trimmed, limit);
    } catch {
      return [];
    }
  }

  async function syncProductLink({ externalProductId, url } = {}) {
    if (!ready) {
      throw new Error('OHK_CONTRACT_NOT_READY');
    }
    const syncPath = options.productSyncPath ?? process.env.OHK_PRODUCT_SYNC_PATH ?? '/api/v1/products/sync';
    const headers = {
      'X-OHK-Client-Id': clientId,
      Authorization: `Bearer ${clientSecret}`,
    };
    const res = externalProductId
      ? await requestWithRetry(`${syncPath.replace(/\/$/, '')}/${encodeURIComponent(externalProductId)}`, { method: 'GET', headers })
      : await requestWithRetry(syncPath, { method: 'POST', headers, body: JSON.stringify({ url }) });
    if (!res.ok) {
      const error = new Error(`OHK_SYNC_FAILED_${res.status}`);
      error.status = res.status;
      throw error;
    }
    const json = await res.json();
    const item = json?.data || json || {};
    const resolvedUrl = item.url && isAllowedOhkUrl(item.url).valid ? item.url : url;
    return {
      externalProductId: item.id || item.externalProductId || externalProductId || null,
      productName: item.name || item.productName || item.title || null,
      url: resolvedUrl,
      description: item.description ? String(item.description).slice(0, 500) : null,
      imageUrl: item.imageUrl && isAllowedOhkUrl(item.imageUrl).valid ? item.imageUrl : null,
      syncStatus: 'SYNCED',
    };
  }

  return {
    status: () => ({
      configured: credentialsPresent,
      ready,
      mode: ready ? 'ACTIVE' : credentialsPresent ? 'CONTRACT_REQUIRED' : 'LINK_ONLY',
      allowedHosts: getAllowedOhkHosts(),
      circuitOpen: Date.now() < circuitOpenUntil,
      reason: ready
        ? 'เชื่อมต่อ OHK Shop API พร้อมใช้งาน'
        : credentialsPresent
          ? 'ต้องยืนยัน OpenAPI, auth, scope และตั้ง OHK_CONTRACT_APPROVED=true ก่อนเปิดใช้'
          : 'ยังไม่ได้รับข้อมูล API credentials และขอบเขตสิทธิ์จาก OHK Shop (ใช้โหมด LINK_ONLY)',
    }),
    requestWithRetry,
    searchCatalog,
    syncProductLink,
  };
}

function extractPublicOhkMatches(html, query, limit = 5) {
  if (!html || typeof html !== 'string') return [];
  const results = [];
  const seen = new Set();
  const anchorRegex = /<a\s+[^>]*href=["'](https:\/\/(?:[a-z0-9-]+\.)?ohk-shop\.com\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);

  let match;
  while ((match = anchorRegex.exec(html)) !== null && results.length < limit) {
    const url = match[1];
    const title = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3 || seen.has(url)) continue;
    const haystack = `${title} ${url}`.toLowerCase();
    if (terms.length > 0 && !terms.some((term) => haystack.includes(term))) continue;
    seen.add(url);
    results.push({ id: url, title: title.slice(0, 160), url, price: null, summary: '' });
  }
  return results;
}

module.exports = {
  createOhkAdapter,
  getAllowedOhkHosts,
  isAllowedOhkUrl,
  verifyWebhookSignature,
  extractPublicOhkMatches,
};
