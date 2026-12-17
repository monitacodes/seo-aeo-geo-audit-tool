const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DATA_FILE = ':memory:';
const { createApp } = require('../src/app');
const { JsonStore } = require('../src/store');

async function startServer() {
  const app = createApp(new JsonStore(':memory:'));
  const server = app.listen(0);
  await new Promise((resolve) => server.on('listening', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('health, paste audit, auth, saved history, search, trends, delete', async () => {
  const { server, base } = await startServer();
  try {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);

    const { SAMPLE_HTML, SAMPLE_URL } = await import('../../shared/sample.mjs');
    const anon = await (await fetch(`${base}/api/audit`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ html: SAMPLE_HTML, url: SAMPLE_URL })
    })).json();
    assert.equal(anon.checks.length, 29);
    assert.ok(!anon.saved);

    const register = await fetch(`${base}/api/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Test User', email: 'test@example.com', password: 'password123' })
    });
    assert.equal(register.status, 201);
    const { token } = await register.json();
    const auth = { 'content-type': 'application/json', authorization: `Bearer ${token}` };

    const saved = await (await fetch(`${base}/api/audit`, {
      method: 'POST', headers: auth, body: JSON.stringify({ html: SAMPLE_HTML, url: SAMPLE_URL })
    })).json();
    assert.equal(saved.saved, true);
    assert.ok(saved.id);

    const list = await (await fetch(`${base}/api/audits`, { headers: auth })).json();
    assert.equal(list.audits.length, 1);
    assert.equal(list.audits[0].domain, 'example.com');

    const search = await (await fetch(`${base}/api/audits?q=coffee`, { headers: auth })).json();
    assert.equal(search.audits.length, 1);
    const noMatch = await (await fetch(`${base}/api/audits?q=zzz-no-match`, { headers: auth })).json();
    assert.equal(noMatch.audits.length, 0);

    const trends = await (await fetch(`${base}/api/audits/trends`, { headers: auth })).json();
    assert.equal(trends.trends.length, 1);
    assert.equal(trends.trends[0].overall, saved.scores.overall);

    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'test@example.com', password: 'password123' })
    });
    assert.equal(login.status, 200);
    const badLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'test@example.com', password: 'wrong-password' })
    });
    assert.equal(badLogin.status, 401);

    const removed = await fetch(`${base}/api/audits/${saved.id}`, { method: 'DELETE', headers: auth });
    assert.equal(removed.status, 200);
    const after = await (await fetch(`${base}/api/audits`, { headers: auth })).json();
    assert.equal(after.audits.length, 0);

    const unauth = await fetch(`${base}/api/audits`);
    assert.equal(unauth.status, 401);
  } finally { server.close(); }
});

test('audit rejects empty input and internal URLs', async () => {
  const { server, base } = await startServer();
  try {
    const empty = await fetch(`${base}/api/audit`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
    });
    assert.equal(empty.status, 400);
    const internal = await fetch(`${base}/api/audit`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:4000/api/health' })
    });
    assert.equal(internal.status, 400);
    const body = await internal.json();
    assert.match(body.error, /Internal/);
  } finally { server.close(); }
});
