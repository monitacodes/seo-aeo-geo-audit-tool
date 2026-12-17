// Safe page fetching for live URL audits.
// Blocks non-http(s) URLs and private/internal IP addresses (SSRF guard),
// follows redirects manually so every hop is checked, and caps both
// time (8s) and response size (2 MB).
const dns = require('dns').promises;
const net = require('net');

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127);
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('::ffff:127.') || lower.startsWith('::ffff:10.') || lower.startsWith('::ffff:192.168.');
}

async function assertPublicUrl(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error('That does not look like a valid URL.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https URLs can be audited.');
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Internal addresses cannot be audited.');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Internal addresses cannot be audited.');
    return url;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('That host resolves to an internal address and cannot be audited.');
  }
  return url;
}

async function fetchText(rawUrl, { maxBytes = 2 * 1024 * 1024, timeoutMs = 8000, redirects = 4 } = {}) {
  let current = rawUrl;
  for (let hop = 0; hop <= redirects; hop++) {
    const url = await assertPublicUrl(current);
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'SeoAeoGeoAuditTool/1.0 (+https://github.com/monitacodes/seo-aeo-geo-audit-tool)' }
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new Error('The page redirected without a destination.');
      current = new URL(location, url).href;
      continue;
    }
    if (!response.ok) throw new Error(`The page returned HTTP ${response.status}.`);
    const reader = response.body.getReader();
    const chunks = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) { await reader.cancel(); throw new Error('That page is too large to audit (over 2 MB).'); }
      chunks.push(value);
    }
    return { text: Buffer.concat(chunks).toString('utf8'), finalUrl: url.href };
  }
  throw new Error('Too many redirects.');
}

async function fetchSiteFiles(pageUrl) {
  const origin = new URL(pageUrl).origin;
  const grab = async (name) => {
    try { const { text } = await fetchText(`${origin}/${name}`, { maxBytes: 256 * 1024, timeoutMs: 4000 }); return text; }
    catch { return ''; }
  };
  const [robotsTxt, sitemapXml, llmsTxt] = await Promise.all([grab('robots.txt'), grab('sitemap.xml'), grab('llms.txt')]);
  return { robotsTxt, sitemapXml, llmsTxt };
}

module.exports = { fetchText, fetchSiteFiles, assertPublicUrl, isPrivateIp };
