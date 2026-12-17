const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const { fetchText, fetchSiteFiles } = require('./fetchPage');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-secret-change-me';

// The scoring engine is shared ESM in ../../shared, loaded once.
let enginePromise = null;
function loadEngine() {
  if (!enginePromise) enginePromise = import('../../shared/audit.mjs');
  return enginePromise;
}

function createApp(store) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '3mb' }));

  const auth = (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'Please log in first.' });
    try { req.user = jwt.verify(token, JWT_SECRET); next(); }
    catch { return res.status(401).json({ error: 'Your session expired. Please log in again.' }); }
  };
  const optionalAuth = (req, res, next) => {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
      try { req.user = jwt.verify(header.slice(7), JWT_SECRET); } catch { req.user = null; }
    }
    next();
  };

  app.get('/api/health', (req, res) => res.json({ ok: true, service: 'seo-aeo-geo-audit-tool' }));

  app.post('/api/auth/register', async (req, res) => {
    const { name, email, password } = req.body || {};
    if (!name || !email || !password || password.length < 8) {
      return res.status(400).json({ error: 'Name, email and a password of 8+ characters are required.' });
    }
    const cleanEmail = String(email).toLowerCase().trim();
    if (await store.findUserByEmail(cleanEmail)) return res.status(409).json({ error: 'That email is already registered. Try logging in.' });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await store.createUser({ name: String(name).trim(), email: cleanEmail, passwordHash });
    const token = jwt.sign({ id: user.id, email: cleanEmail, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
    res.status(201).json({ token, user: { id: user.id, name: user.name, email: cleanEmail } });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body || {};
    const user = email ? await store.findUserByEmail(String(email).toLowerCase().trim()) : null;
    if (!user || !(await bcrypt.compare(password || '', user.passwordHash))) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
  });

  // Run an audit. Body: { url } for a live page, or { html, url? } pasted.
  // Signed-in users get the audit saved to their history automatically.
  app.post('/api/audit', optionalAuth, async (req, res) => {
    try {
      const { url, html } = req.body || {};
      const { auditHtml } = await loadEngine();
      let result;
      if (html) {
        if (typeof html !== 'string' || html.length > 2 * 1024 * 1024) {
          return res.status(400).json({ error: 'Pasted HTML must be under 2 MB.' });
        }
        result = auditHtml(html, { url: url || '' });
      } else if (url) {
        const page = await fetchText(String(url).trim());
        const extras = await fetchSiteFiles(page.finalUrl);
        result = auditHtml(page.text, { url: page.finalUrl, ...extras });
      } else {
        return res.status(400).json({ error: 'Send a url to audit, or html to audit pasted markup.' });
      }
      if (req.user) {
        const { schema, ...savable } = result;
        const saved = await store.createAudit(req.user.id, savable);
        result = { ...result, id: saved.id, saved: true };
      }
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error.message || 'That audit could not be completed.' });
    }
  });

  app.get('/api/audits', auth, async (req, res) => {
    const audits = await store.listAudits(req.user.id, { q: req.query.q || '', domain: req.query.domain || '' });
    res.json({ audits });
  });

  app.get('/api/audits/trends', auth, async (req, res) => {
    res.json({ trends: await store.trends(req.user.id) });
  });

  app.get('/api/audits/:id', auth, async (req, res) => {
    const audit = await store.getAudit(req.user.id, req.params.id);
    if (!audit) return res.status(404).json({ error: 'Audit not found.' });
    res.json(audit);
  });

  app.delete('/api/audits/:id', auth, async (req, res) => {
    const removed = await store.deleteAudit(req.user.id, req.params.id);
    if (!removed) return res.status(404).json({ error: 'Audit not found.' });
    res.json({ ok: true });
  });

  // Serve the built React app when present (production single-server mode).
  const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  return app;
}

module.exports = { createApp };
