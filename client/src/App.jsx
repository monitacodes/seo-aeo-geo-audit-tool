import { useEffect, useMemo, useRef, useState } from 'react';
import { auditHtml } from '../../shared/audit.mjs';
import { SAMPLE_HTML, SAMPLE_URL, SAMPLE_EXTRAS } from '../../shared/sample.mjs';

const API_BASE = import.meta.env.VITE_API_URL || '';
const CATEGORIES = [
  { key: 'seo', label: 'SEO', blurb: 'Search engines' },
  { key: 'aeo', label: 'AEO', blurb: 'Answer engines' },
  { key: 'geo', label: 'GEO', blurb: 'AI citations' }
];
const IMPACT_ORDER = { high: 0, medium: 1, low: 2 };
const STATUS_ORDER = { fail: 0, warn: 1, pass: 2 };

function encodeReport(audit) {
  const slim = { ...audit, schema: undefined };
  return btoa(unescape(encodeURIComponent(JSON.stringify(slim))));
}
function decodeReport(text) {
  try { return JSON.parse(decodeURIComponent(escape(atob(text)))); } catch { return null; }
}

function ScoreRing({ label, blurb, score, verdict }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    const start = performance.now();
    let raf;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / 900);
      setShown(Math.round(score * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [score]);
  const tone = score >= 80 ? 'good' : score >= 55 ? 'mid' : 'low';
  return (
    <div className={`ring-card ${tone}`}>
      <div className="ring-wrap">
        <svg viewBox="0 0 130 130" role="img" aria-label={`${label} score ${score} of 100`}>
          <circle cx="65" cy="65" r={radius} className="ring-track" />
          <circle cx="65" cy="65" r={radius} className="ring-value"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - shown / 100)} />
        </svg>
        <div className="ring-center"><strong>{shown}</strong><span>/ 100</span></div>
      </div>
      <h3>{label}</h3>
      <p className="ring-blurb">{blurb}</p>
      <p className="ring-verdict">{verdict}</p>
    </div>
  );
}

function TrendChart({ audits }) {
  const points = useMemo(() => {
    const sorted = [...audits].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).slice(-14);
    return sorted;
  }, [audits]);
  if (points.length < 2) return <p className="muted">Run at least two audits and your score trend appears here.</p>;
  const width = 640; const height = 180; const pad = 28;
  const x = (i) => pad + (i * (width - pad * 2)) / (points.length - 1);
  const y = (v) => height - pad - (v / 100) * (height - pad * 2);
  const line = (key) => points.map((p, i) => `${x(i)},${y(p.scores[key])}`).join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="trend" role="img" aria-label="Score trend chart">
        {[0, 50, 100].map((v) => (
          <g key={v}><line x1={pad} x2={width - pad} y1={y(v)} y2={y(v)} className="trend-grid" />
          <text x={4} y={y(v) + 4} className="trend-label">{v}</text></g>
        ))}
        <polyline points={line('seo')} className="trend-line seo" />
        <polyline points={line('aeo')} className="trend-line aeo" />
        <polyline points={line('geo')} className="trend-line geo" />
        {points.map((p, i) => <circle key={p.id || i} cx={x(i)} cy={y(p.scores.overall)} r="4" className="trend-dot" />)}
      </svg>
      <p className="legend"><span className="dot seo" /> SEO <span className="dot aeo" /> AEO <span className="dot geo" /> GEO <span className="dot overall" /> Overall</p>
    </div>
  );
}

export default function App() {
  const [mode, setMode] = useState('sample');
  const [url, setUrl] = useState('');
  const [html, setHtml] = useState('');
  const [audit, setAudit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('all');
  const [history, setHistory] = useState(() => {
    try { return JSON.parse(localStorage.getItem('audit-history') || '[]'); } catch { return []; }
  });
  const [search, setSearch] = useState('');
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('audit-user') || 'null'); } catch { return null; }
  });
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });
  const [authMode, setAuthMode] = useState('login');
  const [apiOnline, setApiOnline] = useState(false);
  const resultsRef = useRef(null);

  useEffect(() => {
    fetch(`${API_BASE}/api/health`).then((r) => setApiOnline(r.ok)).catch(() => setApiOnline(false));
    if (location.hash.startsWith('#report=')) {
      const shared = decodeReport(location.hash.slice(8));
      if (shared && shared.scores) { setAudit(shared); setNotice('You are viewing a shared report.'); }
    }
  }, []);

  useEffect(() => { localStorage.setItem('audit-history', JSON.stringify(history.slice(0, 50))); }, [history]);

  const remember = (result) => {
    const entry = { ...result, id: result.id || `local-${Date.now()}`, schema: undefined };
    setHistory((prev) => [entry, ...prev.filter((h) => h.id !== entry.id)].slice(0, 50));
    return entry;
  };

  async function runAudit(event) {
    event?.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      let result;
      if (mode === 'sample') {
        result = auditHtml(SAMPLE_HTML, { url: SAMPLE_URL, ...SAMPLE_EXTRAS });
      } else if (mode === 'paste') {
        if (!html.trim()) throw new Error('Paste some HTML first, or try the sample audit.');
        result = auditHtml(html, { url: url.trim() });
      } else {
        if (!url.trim()) throw new Error('Enter a URL to audit.');
        if (!apiOnline) throw new Error('Live URL audits need the backend running. Try the sample or paste HTML here, or start the API locally (npm run dev).');
        const response = await fetch(`${API_BASE}/api/audit`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(user?.token ? { authorization: `Bearer ${user.token}` } : {}) },
          body: JSON.stringify({ url: url.trim() })
        });
        result = await response.json();
        if (!response.ok) throw new Error(result.error || 'That audit could not be completed.');
      }
      setAudit(result);
      remember(result);
      setNotice(result.saved ? 'Audit saved to your account history.' : 'Audit complete. Saved in this browser history.');
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  }

  async function handleAuth(event) {
    event.preventDefault(); setError('');
    try {
      const response = await fetch(`${API_BASE}/api/auth/${authMode}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(authMode === 'register' ? authForm : { email: authForm.email, password: authForm.password })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not sign in.');
      const session = { ...data.user, token: data.token };
      setUser(session); localStorage.setItem('audit-user', JSON.stringify(session));
      setNotice(`Welcome, ${data.user.name}. New live audits save to your account.`);
      const list = await fetch(`${API_BASE}/api/audits`, { headers: { authorization: `Bearer ${data.token}` } });
      if (list.ok) { const { audits } = await list.json(); if (audits.length) setHistory(audits); }
    } catch (err) { setError(err.message); }
  }

  function signOut() { setUser(null); localStorage.removeItem('audit-user'); }

  async function shareReport() {
    if (!audit) return;
    const link = `${location.origin}${location.pathname}#report=${encodeReport(audit)}`;
    try { await navigator.clipboard.writeText(link); setNotice('Share link copied. Anyone opening it sees this report.'); }
    catch { setNotice(link); }
  }

  const fixes = useMemo(() => (audit?.checks || [])
    .filter((c) => c.status !== 'pass')
    .sort((a, b) => IMPACT_ORDER[a.impact] - IMPACT_ORDER[b.impact] || STATUS_ORDER[a.status] - STATUS_ORDER[b.status]),
  [audit]);
  const visibleChecks = useMemo(() => (audit?.checks || [])
    .filter((c) => filter === 'all' || c.category === filter), [audit, filter]);
  const visibleHistory = history.filter((h) =>
    !search || `${h.title} ${h.url}`.toLowerCase().includes(search.toLowerCase()));
  const auditById = (id) => history.find((h) => h.id === id);
  const cmpA = auditById(compareA); const cmpB = auditById(compareB);

  return (
    <div className="page">
      <header className="hero no-print">
        <div className="radar" aria-hidden="true"><span /><span /><span /><i /></div>
        <p className="eyebrow">Signal check for the AI search era</p>
        <h1>SEO / AEO / GEO<br />Audit Tool</h1>
        <p className="subtitle">Score any page for search engines, answer engines and AI citations.
          Get a fix-it list sorted by impact, in plain English.</p>
        <p className="mode-note">{apiOnline
          ? 'Backend connected: live URL audits and account history are on.'
          : 'Standalone demo: sample and paste-HTML audits run in your browser. Live URL audits need the backend.'}</p>
      </header>

      <main className="layout">
        <section className="panel no-print" aria-label="Run an audit">
          <h2>1. Choose how to audit</h2>
          <div className="mode-tabs" role="tablist">
            {[['sample', 'Sample audit'], ['url', 'Live URL'], ['paste', 'Paste HTML']].map(([key, label]) => (
              <button key={key} role="tab" aria-selected={mode === key}
                className={mode === key ? 'tab active' : 'tab'} onClick={() => setMode(key)}>{label}</button>
            ))}
          </div>
          <form onSubmit={runAudit}>
            {mode === 'sample' && <p className="muted">A fictional coffee roaster page with a few deliberate flaws,
              so you can see the scores, fixes and schema viewer instantly.</p>}
            {mode !== 'sample' && (
              <label className="field">Page URL {mode === 'paste' && <span className="muted">(optional, helps link checks)</span>}
                <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/page" inputMode="url" />
              </label>
            )}
            {mode === 'paste' && (
              <label className="field">Page HTML
                <textarea value={html} onChange={(e) => setHtml(e.target.value)} rows="8"
                  placeholder="Paste the page source here (view-source in your browser)" />
              </label>
            )}
            <button className="primary big" disabled={busy}>{busy ? 'Auditing…' : 'Run audit'}</button>
          </form>
          {error && <p className="alert error" role="alert">{error}</p>}
          {notice && <p className="alert ok" role="status">{notice}</p>}

          <hr />
          <h2>Account</h2>
          {user ? (
            <div>
              <p>Signed in as <strong>{user.name}</strong> ({user.email}). Live audits save to MongoDB history.</p>
              <button onClick={signOut}>Sign out</button>
            </div>
          ) : (
            <form onSubmit={handleAuth}>
              <p className="muted">{apiOnline ? 'Optional. Save audits to your account and track trends.' : 'Accounts need the backend running locally.'}</p>
              {authMode === 'register' && (
                <label className="field">Name<input value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} /></label>
              )}
              <label className="field">Email<input type="email" value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} /></label>
              <label className="field">Password<input type="password" value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} /></label>
              <div className="button-row">
                <button className="primary" disabled={!apiOnline}>{authMode === 'register' ? 'Create account' : 'Log in'}</button>
                <button type="button" className="ghost" onClick={() => setAuthMode(authMode === 'register' ? 'login' : 'register')}>
                  {authMode === 'register' ? 'I have an account' : 'Create an account'}
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="results" ref={resultsRef} aria-label="Audit results">
          {!audit && (
            <div className="panel empty no-print">
              <h2>Your signal report appears here</h2>
              <p>Three score rings, 29 checks, and the fixes that matter most, in order.</p>
              <ul className="teaser">
                <li><strong>SEO</strong> title, meta, headings, links, sitemap, robots</li>
                <li><strong>AEO</strong> FAQ schema, question headings, answer-first copy, llms.txt</li>
                <li><strong>GEO</strong> entity schema, author, dates, citations, quotable stats</li>
              </ul>
            </div>
          )}
          {audit && (
            <>
              <div className="panel report">
                <div className="report-head">
                  <div>
                    <p className="eyebrow">Audit report</p>
                    <h2>{audit.title || 'Untitled page'}</h2>
                    <p className="muted break">{audit.url || 'Pasted HTML'} · {new Date(audit.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="grade" aria-label={`Overall grade ${audit.grade}`}>
                    <strong>{audit.grade}</strong><span>{audit.scores.overall} overall</span>
                  </div>
                </div>
                <div className="rings">
                  {CATEGORIES.map((c) => (
                    <ScoreRing key={c.key} label={c.label} blurb={c.blurb}
                      score={audit.scores[c.key]} verdict={audit.verdicts[c.key]} />
                  ))}
                </div>
                <p className="stats">
                  {audit.stats.words} words · {audit.stats.headings} headings · {audit.stats.internalLinks} internal links ·{' '}
                  {audit.stats.externalLinks} external links · {audit.stats.images} images
                  {audit.schemaTypes?.length ? ` · Schema: ${audit.schemaTypes.join(', ')}` : ''}
                </p>
                <div className="button-row no-print">
                  <button onClick={shareReport}>Copy share link</button>
                  <button onClick={() => window.print()}>Print / save PDF</button>
                </div>
              </div>

              <div className="panel">
                <h2>Fix these first</h2>
                {fixes.length === 0 && <p>Nothing to fix. This page is sending a clean signal.</p>}
                <ol className="fix-list">
                  {fixes.map((check) => (
                    <li key={check.id} className={`fix ${check.status}`}>
                      <div className="fix-top">
                        <strong>{check.label}</strong>
                        <span className="pill category">{check.category.toUpperCase()}</span>
                        <span className={`pill impact-${check.impact}`}>{check.impact} impact</span>
                        <span className={`pill status-${check.status}`}>{check.status}</span>
                      </div>
                      <p className="muted">{check.detail}</p>
                      <p className="fix-how">{check.fix}</p>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="panel no-print">
                <h2>All 29 checks</h2>
                <div className="mode-tabs">
                  {[['all', 'All'], ...CATEGORIES.map((c) => [c.key, c.label])].map(([key, label]) => (
                    <button key={key} className={filter === key ? 'tab active' : 'tab'} onClick={() => setFilter(key)}>{label}</button>
                  ))}
                </div>
                <ul className="check-list">
                  {visibleChecks.map((check) => (
                    <li key={check.id}>
                      <span className={`status-dot ${check.status}`} aria-label={check.status} />
                      <div><strong>{check.label}</strong> <span className="muted">({check.category.toUpperCase()}, {check.impact})</span>
                        <p className="muted">{check.detail}</p></div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="panel no-print">
                <h2>Schema viewer</h2>
                {audit.schema?.length ? (
                  <>
                    <pre className="schema">{JSON.stringify(audit.schema, null, 2)}</pre>
                    <button onClick={async () => { await navigator.clipboard.writeText(JSON.stringify(audit.schema, null, 2)); setNotice('Schema copied.'); }}>
                      Copy JSON-LD
                    </button>
                  </>
                ) : <p className="muted">No JSON-LD found on this page. Adding structured data is usually the fastest AEO/GEO win.</p>}
              </div>
            </>
          )}

          <div className="panel no-print">
            <h2>History and trends</h2>
            <TrendChart audits={history} />
            <label className="field">Search past audits
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Domain, title or keyword" />
            </label>
            {visibleHistory.length === 0 && <p className="muted">No audits yet. Run the sample to start your history.</p>}
            <ul className="history-list">
              {visibleHistory.map((h) => (
                <li key={h.id}>
                  <button className="history-main" onClick={() => { setAudit(h); setNotice('Loaded from history.'); }}>
                    <strong>{h.scores.overall}</strong>
                    <span>{h.title || h.url || 'Pasted HTML'}<small>{h.url} · {new Date(h.createdAt).toLocaleDateString()}</small></span>
                  </button>
                  <button className="ghost danger" aria-label="Delete audit"
                    onClick={() => setHistory((prev) => prev.filter((x) => x.id !== h.id))}>Delete</button>
                </li>
              ))}
            </ul>

            <h3>Compare two audits</h3>
            <div className="compare-pickers">
              <label className="field">First
                <select value={compareA} onChange={(e) => setCompareA(e.target.value)}>
                  <option value="">Choose an audit</option>
                  {history.map((h) => <option key={h.id} value={h.id}>{h.scores.overall} · {h.title || h.url}</option>)}
                </select>
              </label>
              <label className="field">Second
                <select value={compareB} onChange={(e) => setCompareB(e.target.value)}>
                  <option value="">Choose an audit</option>
                  {history.map((h) => <option key={h.id} value={h.id}>{h.scores.overall} · {h.title || h.url}</option>)}
                </select>
              </label>
            </div>
            {cmpA && cmpB && (
              <table className="compare">
                <thead><tr><th>Score</th><th>First</th><th>Second</th><th>Change</th></tr></thead>
                <tbody>
                  {['seo', 'aeo', 'geo', 'overall'].map((key) => {
                    const delta = cmpB.scores[key] - cmpA.scores[key];
                    return (
                      <tr key={key}><th>{key.toUpperCase()}</th><td>{cmpA.scores[key]}</td><td>{cmpB.scores[key]}</td>
                        <td className={delta > 0 ? 'up' : delta < 0 ? 'down' : ''}>{delta > 0 ? `+${delta}` : delta}</td></tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </main>

      <footer className="site-footer no-print">
        <p>Transparent scoring: every rule lives in <code>shared/audit.mjs</code>. Built by Monita Sharma.</p>
      </footer>
    </div>
  );
}
