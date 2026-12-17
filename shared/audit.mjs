// Transparent SEO / AEO / GEO scoring engine.
// Used by the browser (sample + paste-HTML mode) and by the Express API
// (live URL audits), so both always agree. Every rule is visible here:
// a check is pass, warn or fail, with an impact weight (high 3, medium 2,
// low 1). Category score = weighted points earned / weighted points possible.

const IMPACT_WEIGHT = { high: 3, medium: 2, low: 1 };

function decodeEntities(text = '') {
  return text
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function stripTags(html = '') {
  return decodeEntities(html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}
function attr(tag, name) {
  const m = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return m ? decodeEntities(m[1]) : '';
}
function allTags(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
}
function innerTexts(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'gi'))]
    .map((m) => stripTags(m[1])).filter(Boolean);
}

export function parsePage(html, url = '') {
  const title = stripTags((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const metas = {};
  for (const tag of allTags(html, 'meta')) {
    const key = (attr(tag, 'name') || attr(tag, 'property')).toLowerCase();
    if (key) metas[key] = attr(tag, 'content');
  }
  const canonicalTag = allTags(html, 'link').find((t) => /rel\s*=\s*["']canonical["']/i.test(t));
  const headings = [1, 2, 3].flatMap((level) =>
    innerTexts(html, `h${level}`).map((text) => ({ level, text })));
  // Keep document order for the heading-order check.
  const orderedHeadings = [...html.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map((m) => ({ level: Number(m[1]), text: stripTags(m[2]) }));
  const anchors = allTags(html, 'a').map((t) => attr(t, 'href')).filter(Boolean);
  let origin = '';
  try { origin = url ? new URL(url).origin : ''; } catch { origin = ''; }
  const internal = anchors.filter((h) => h.startsWith('/') || h.startsWith('#') || (origin && h.startsWith(origin)));
  const external = anchors.filter((h) => /^https?:\/\//i.test(h) && !(origin && h.startsWith(origin)));
  const images = allTags(html, 'img');
  const imagesWithAlt = images.filter((t) => attr(t, 'alt').trim().length > 0);
  const jsonLd = [];
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { jsonLd.push(JSON.parse(m[1])); } catch { /* invalid JSON-LD is itself a finding */ jsonLd.push({ '@type': 'InvalidJSON' }); }
  }
  const schemaTypes = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node['@type']) schemaTypes.push(...[].concat(node['@type']));
    Object.values(node).forEach(walk);
  };
  jsonLd.forEach(walk);
  const paragraphs = innerTexts(html, 'p');
  const bodyText = stripTags((html.match(/<body[^>]*>([\s\S]*?)<\/body>/i) || [])[1] || html);
  const words = bodyText ? bodyText.split(/\s+/).length : 0;
  const sentences = bodyText.split(/(?<=[.!?])\s+/).filter(Boolean);
  const statSentences = sentences.filter((s) => /(\d+(\.\d+)?\s?%|\$\s?\d|\d+\s?(million|billion|thousand|users|customers|people))/i.test(s));
  const dates = [
    metas['article:published_time'], metas['article:modified_time'], metas['date'],
    ...allTags(html, 'time').map((t) => attr(t, 'datetime'))
  ].filter(Boolean);
  const schemaDates = [];
  const schemaAuthors = [];
  const walkMeta = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.datePublished) schemaDates.push(node.datePublished);
    if (node.dateModified) schemaDates.push(node.dateModified);
    if (node.author) schemaAuthors.push(typeof node.author === 'string' ? node.author : node.author.name || 'author');
    Object.values(node).forEach(walkMeta);
  };
  jsonLd.forEach(walkMeta);
  return {
    url, title, metas, canonical: canonicalTag ? attr(canonicalTag, 'href') : '',
    headings, orderedHeadings, anchors, internal, external, images, imagesWithAlt,
    jsonLd, schemaTypes, paragraphs, bodyText, words, statSentences,
    dates: [...dates, ...schemaDates],
    author: metas['author'] || schemaAuthors[0] || '',
    lists: (html.match(/<(ul|ol)\b/gi) || []).length,
    tables: (html.match(/<table\b/gi) || []).length,
    lang: attr((html.match(/<html\b[^>]*>/i) || [''])[0], 'lang')
  };
}

export function auditHtml(html, options = {}) {
  const { url = '', robotsTxt = null, sitemapXml = null, llmsTxt = null } = options;
  const p = parsePage(html, url);
  const checks = [];
  const add = (category, id, label, status, impact, detail, fix) =>
    checks.push({ category, id, label, status, impact, detail, fix });
  const lenStatus = (n, lo, hi) => (n >= lo && n <= hi ? 'pass' : n === 0 ? 'fail' : 'warn');

  // ---------- SEO ----------
  add('seo', 'title', 'Title tag length', lenStatus(p.title.length, 30, 60), 'high',
    p.title ? `"${p.title}" (${p.title.length} characters)` : 'No title tag found.',
    'Write a 30-60 character title with the main keyword near the front.');
  const desc = p.metas['description'] || '';
  add('seo', 'meta-description', 'Meta description', lenStatus(desc.length, 70, 160), 'high',
    desc ? `${desc.length} characters.` : 'No meta description found.',
    'Add a 70-160 character description that earns the click.');
  const h1s = p.headings.filter((h) => h.level === 1);
  add('seo', 'single-h1', 'Exactly one H1', h1s.length === 1 ? 'pass' : h1s.length === 0 ? 'fail' : 'warn', 'high',
    `${h1s.length} H1 heading${h1s.length === 1 ? '' : 's'} found.`,
    'Use one H1 that states the page topic, then H2/H3 below it.');
  let orderOk = true; let prev = 0;
  for (const h of p.orderedHeadings) { if (h.level > prev + 1) orderOk = false; prev = h.level; }
  add('seo', 'heading-order', 'Heading order', p.orderedHeadings.length === 0 ? 'fail' : orderOk ? 'pass' : 'warn', 'medium',
    `${p.orderedHeadings.length} headings in document order.`,
    'Do not skip levels: H1, then H2, then H3.');
  add('seo', 'canonical', 'Canonical URL', p.canonical ? 'pass' : 'warn', 'medium',
    p.canonical || 'No canonical link found.',
    'Add a canonical link pointing to the preferred URL.');
  const og = ['og:title', 'og:description', 'og:image'].filter((k) => p.metas[k]);
  add('seo', 'open-graph', 'Open Graph tags', og.length === 3 ? 'pass' : og.length ? 'warn' : 'fail', 'medium',
    `${og.length} of 3 core Open Graph tags present.`,
    'Add og:title, og:description and og:image for rich shares.');
  add('seo', 'twitter-card', 'Twitter card', p.metas['twitter:card'] ? 'pass' : 'warn', 'low',
    p.metas['twitter:card'] ? `twitter:card = ${p.metas['twitter:card']}` : 'No twitter:card meta found.',
    'Add a twitter:card meta tag, usually summary_large_image.');
  const altRatio = p.images.length ? p.imagesWithAlt.length / p.images.length : 1;
  add('seo', 'image-alt', 'Image alt text', p.images.length === 0 ? 'warn' : altRatio === 1 ? 'pass' : altRatio >= 0.7 ? 'warn' : 'fail', 'medium',
    p.images.length ? `${p.imagesWithAlt.length} of ${p.images.length} images have alt text.` : 'No images found.',
    'Give every meaningful image short, descriptive alt text.');
  add('seo', 'internal-links', 'Internal links', p.internal.length >= 3 ? 'pass' : p.internal.length ? 'warn' : 'fail', 'medium',
    `${p.internal.length} internal links found.`,
    'Link to at least three related pages on your own site.');
  add('seo', 'external-links', 'External links', p.external.length >= 1 ? 'pass' : 'warn', 'low',
    `${p.external.length} external links found.`,
    'Cite at least one trusted external source.');
  add('seo', 'word-count', 'Content depth', p.words >= 600 ? 'pass' : p.words >= 300 ? 'warn' : 'fail', 'medium',
    `About ${p.words} words of body text.`,
    'Aim for 600+ useful words on pages you want to rank.');
  add('seo', 'robots', 'robots.txt', robotsTxt === null ? 'warn' : robotsTxt ? 'pass' : 'fail', 'medium',
    robotsTxt === null ? 'Not checked in this mode.' : robotsTxt ? 'robots.txt found.' : 'No robots.txt found at the site root.',
    'Publish a robots.txt that allows crawling and points to the sitemap.');
  add('seo', 'sitemap', 'sitemap.xml', sitemapXml === null ? 'warn' : sitemapXml ? 'pass' : 'fail', 'medium',
    sitemapXml === null ? 'Not checked in this mode.' : sitemapXml ? 'sitemap.xml found.' : 'No sitemap.xml found at the site root.',
    'Publish a sitemap.xml listing your important URLs.');
  add('seo', 'https', 'HTTPS', !url ? 'warn' : url.startsWith('https://') ? 'pass' : 'fail', 'high',
    url ? (url.startsWith('https://') ? 'Page served over HTTPS.' : 'Page is not HTTPS.') : 'Not checked in this mode.',
    'Serve the page over HTTPS with a valid certificate.');
  add('seo', 'viewport', 'Mobile viewport', p.metas['viewport'] ? 'pass' : 'fail', 'high',
    p.metas['viewport'] || 'No viewport meta tag found.',
    'Add a responsive viewport meta tag for mobile rendering.');
  add('seo', 'lang', 'Language attribute', p.lang ? 'pass' : 'warn', 'low',
    p.lang ? `lang="${p.lang}"` : 'No lang attribute on the html tag.',
    'Set the page language, for example lang="en".');

  // ---------- AEO (answer engines) ----------
  const hasType = (...types) => types.some((t) => p.schemaTypes.includes(t));
  add('aeo', 'faq-schema', 'FAQ schema', hasType('FAQPage') ? 'pass' : 'fail', 'high',
    hasType('FAQPage') ? 'FAQPage structured data found.' : 'No FAQPage structured data.',
    'Add FAQPage JSON-LD with real questions and short answers.');
  add('aeo', 'howto-schema', 'HowTo / Article schema', hasType('HowTo', 'Article', 'BlogPosting', 'NewsArticle') ? 'pass' : 'warn', 'medium',
    p.schemaTypes.length ? `Schema types found: ${[...new Set(p.schemaTypes)].join(', ')}.` : 'No structured data found.',
    'Add Article or HowTo JSON-LD describing the page.');
  const questionHeadings = p.headings.filter((h) => /\?$/.test(h.text) || /^(how|what|why|when|where|who|which|can|does|is)\b/i.test(h.text));
  add('aeo', 'question-headings', 'Question headings', questionHeadings.length >= 2 ? 'pass' : questionHeadings.length === 1 ? 'warn' : 'fail', 'high',
    `${questionHeadings.length} question-style headings found.`,
    'Turn key H2s into the questions people actually ask.');
  const firstParaWords = p.paragraphs[0] ? p.paragraphs[0].split(/\s+/).length : 0;
  add('aeo', 'answer-first', 'Answer-first paragraph', firstParaWords >= 25 && firstParaWords <= 90 ? 'pass' : firstParaWords ? 'warn' : 'fail', 'high',
    p.paragraphs[0] ? `First paragraph is ${firstParaWords} words.` : 'No paragraph text found.',
    'Open with a direct 25-90 word answer before the detail.');
  add('aeo', 'lists-tables', 'Lists and tables', p.lists + p.tables >= 2 ? 'pass' : p.lists + p.tables === 1 ? 'warn' : 'fail', 'medium',
    `${p.lists} lists and ${p.tables} tables found.`,
    'Use lists and tables; answer engines lift them directly.');
  add('aeo', 'llms-txt', 'llms.txt', llmsTxt === null ? 'warn' : llmsTxt ? 'pass' : 'fail', 'medium',
    llmsTxt === null ? 'Not checked in this mode.' : llmsTxt ? 'llms.txt found.' : 'No llms.txt found at the site root.',
    'Publish an llms.txt summarising your site for AI crawlers.');
  add('aeo', 'structured-data', 'Any structured data', p.jsonLd.length ? 'pass' : 'fail', 'medium',
    `${p.jsonLd.length} JSON-LD block${p.jsonLd.length === 1 ? '' : 's'} found.`,
    'Add JSON-LD so machines can read the page unambiguously.');

  // ---------- GEO (generative engine optimisation) ----------
  add('geo', 'org-schema', 'Organization / Person schema', hasType('Organization', 'Person', 'LocalBusiness') ? 'pass' : 'fail', 'high',
    hasType('Organization', 'Person', 'LocalBusiness') ? 'Entity schema found.' : 'No Organization or Person schema.',
    'Add Organization or Person JSON-LD with name, url and sameAs links.');
  add('geo', 'author', 'Author signals', p.author ? 'pass' : 'warn', 'medium',
    p.author ? `Author: ${p.author}` : 'No author meta or schema author found.',
    'Name a real author in meta tags and schema.');
  add('geo', 'dates', 'Publish / update dates', p.dates.length ? 'pass' : 'warn', 'medium',
    p.dates.length ? `Dates found: ${p.dates.slice(0, 2).join(', ')}` : 'No publish or update date found.',
    'Show datePublished and dateModified; freshness drives citations.');
  add('geo', 'citations', 'Citations to sources', p.external.length >= 3 ? 'pass' : p.external.length >= 1 ? 'warn' : 'fail', 'high',
    `${p.external.length} outbound citations found.`,
    'Cite at least three credible sources with links.');
  const titleWords = new Set(p.title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));
  const h1Words = (h1s[0]?.text || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  const overlap = h1Words.filter((w) => titleWords.has(w)).length;
  add('geo', 'entity-clarity', 'Entity clarity (title vs H1)', overlap >= 2 ? 'pass' : overlap === 1 ? 'warn' : 'fail', 'medium',
    h1s[0] ? `${overlap} key words shared between title and H1.` : 'No H1 to compare with the title.',
    'Name the same entity/topic in both the title and the H1.');
  add('geo', 'quotable-stats', 'Quotable statistics', p.statSentences.length >= 2 ? 'pass' : p.statSentences.length === 1 ? 'warn' : 'fail', 'medium',
    `${p.statSentences.length} sentences contain a statistic.`,
    'Include specific numbers AI answers can quote, with sources.');

  const scoreFor = (category) => {
    const list = checks.filter((c) => c.category === category);
    const possible = list.reduce((s, c) => s + IMPACT_WEIGHT[c.impact], 0);
    const earned = list.reduce((s, c) => s + IMPACT_WEIGHT[c.impact] * (c.status === 'pass' ? 1 : c.status === 'warn' ? 0.5 : 0), 0);
    return Math.round((earned / possible) * 100);
  };
  const scores = { seo: scoreFor('seo'), aeo: scoreFor('aeo'), geo: scoreFor('geo') };
  scores.overall = Math.round((scores.seo + scores.aeo + scores.geo) / 3);
  const grade = scores.overall >= 90 ? 'A' : scores.overall >= 80 ? 'B' : scores.overall >= 70 ? 'C' : scores.overall >= 55 ? 'D' : 'F';
  const verdict = (score, good, mid, low) => (score >= 80 ? good : score >= 55 ? mid : low);
  return {
    url, title: p.title, scores, grade, checks,
    schema: p.jsonLd, schemaTypes: [...new Set(p.schemaTypes)],
    stats: { words: p.words, headings: p.headings.length, internalLinks: p.internal.length, externalLinks: p.external.length, images: p.images.length },
    verdicts: {
      seo: verdict(scores.seo, 'Search engines can read this page clearly.', 'Readable, with gaps that cost rankings.', 'Search engines will struggle with this page.'),
      aeo: verdict(scores.aeo, 'Answer engines can lift direct answers here.', 'Some answers are extractable, many are buried.', 'Answer engines have little to lift from this page.'),
      geo: verdict(scores.geo, 'AI systems can identify and cite this source.', 'Citable, but entity and freshness signals are thin.', 'AI systems are unlikely to cite this page yet.')
    },
    createdAt: new Date().toISOString()
  };
}

export const CHECK_COUNT_NOTE = '29 checks across SEO, AEO and GEO.';
