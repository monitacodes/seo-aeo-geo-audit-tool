const test = require('node:test');
const assert = require('node:assert/strict');

test('sample audit scores and checks', async () => {
  const { auditHtml } = await import('../../shared/audit.mjs');
  const { SAMPLE_HTML, SAMPLE_URL, SAMPLE_EXTRAS } = await import('../../shared/sample.mjs');
  const result = auditHtml(SAMPLE_HTML, { url: SAMPLE_URL, ...SAMPLE_EXTRAS });
  assert.equal(result.checks.length, 29);
  assert.ok(result.scores.seo >= 70 && result.scores.seo <= 95);
  assert.ok(result.scores.aeo >= 55 && result.scores.aeo <= 90);
  assert.ok(result.scores.geo >= 70);
  assert.equal(result.checks.find((c) => c.id === 'faq-schema').status, 'fail');
  assert.equal(result.checks.find((c) => c.id === 'org-schema').status, 'pass');
  assert.equal(result.checks.find((c) => c.id === 'llms-txt').status, 'fail');
  for (const check of result.checks) {
    assert.ok(check.fix.length > 10, `${check.id} needs a fix`);
    assert.ok(['pass', 'warn', 'fail'].includes(check.status));
  }
});

test('empty page fails gracefully with low scores', async () => {
  const { auditHtml } = await import('../../shared/audit.mjs');
  const result = auditHtml('<html><body><p>hi</p></body></html>', {});
  assert.ok(result.scores.overall < 40);
  assert.equal(result.grade, 'F');
  assert.equal(result.checks.find((c) => c.id === 'title').status, 'fail');
});

test('strong page scores high', async () => {
  const { auditHtml } = await import('../../shared/audit.mjs');
  const { SAMPLE_HTML, SAMPLE_URL } = await import('../../shared/sample.mjs');
  const faq = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: [{ '@type': 'Question', name: 'How fresh?', acceptedAnswer: { '@type': 'Answer', text: '7 to 21 days.' } }]
  })}</script>`;
  const html = SAMPLE_HTML.replace('</head>', `${faq}<meta name="twitter:card" content="summary_large_image"></head>`)
    .replace('<img src="/kettle.jpg">', '<img src="/kettle.jpg" alt="Gooseneck kettle pouring water">');
  const result = auditHtml(html, { url: SAMPLE_URL, robotsTxt: 'Allow: /', sitemapXml: '<urlset/>', llmsTxt: '# Site' });
  assert.ok(result.scores.aeo > 85, `aeo ${result.scores.aeo}`);
  assert.equal(result.checks.find((c) => c.id === 'faq-schema').status, 'pass');
});

test('private IPs are blocked by the fetch guard', async () => {
  const { assertPublicUrl, isPrivateIp } = require('../src/fetchPage');
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('192.168.1.5'), true);
  assert.equal(isPrivateIp('10.0.0.9'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
  await assert.rejects(() => assertPublicUrl('http://127.0.0.1/admin'), /Internal/);
  await assert.rejects(() => assertPublicUrl('file:///etc/passwd'), /Only http/);
  await assert.rejects(() => assertPublicUrl('http://localhost:4000'), /Internal/);
});
