# SEO / AEO / GEO Audit Tool

Score any page for search engines (SEO), answer engines (AEO) and AI
citations (GEO), then get a fix-it list sorted by impact in plain
English. Deep indigo and electric lime signal/radar dashboard, built
mobile-first.

**Live demo:** https://monitacodes.github.io/seo-aeo-geo-audit-tool/

![Demo: running the sample audit and reading the score rings](screenshots/demo.gif)

| Desktop | Mobile |
| --- | --- |
| ![Desktop view](screenshots/desktop.png) | ![Mobile view](screenshots/mobile.png) |

## Features

- Three ways in: built-in sample audit, live URL audit (backend fetches
  and parses the real page), or paste-HTML mode for pages behind login.
- Three animated score rings (SEO, AEO, GEO) plus an overall grade and
  a plain-English verdict under each score.
- 29 transparent checks, each pass / warn / fail with a one-line fix and
  an impact level. Every rule lives in `shared/audit.mjs`.
  - SEO: title, meta description, one H1, heading order, canonical,
    Open Graph, Twitter card, image alt text, internal/external links,
    content depth, robots.txt, sitemap.xml, HTTPS, viewport, language.
  - AEO: FAQ schema, HowTo/Article schema, question headings,
    answer-first paragraph, lists and tables, llms.txt, structured data.
  - GEO: Organization/Person schema, author signals, publish/update
    dates, citations, entity clarity, quotable statistics.
- Fix-it list sorted by impact, highest first.
- JSON-LD schema viewer with copy button.
- History with search by domain or keyword, score trend chart, and
  compare mode with side-by-side deltas.
- Shareable report link and print / PDF export stylesheet.
- Accounts with hashed passwords and JWT login; signed-in live audits
  save to history automatically.

## Two modes

1. **Full-stack mode** - Express API reachable: live URL fetching
   (SSRF-guarded, timeout and size capped), accounts, saved audits in
   MongoDB, aggregation-powered trends, text-index search.
2. **Standalone mode** - static hosting such as GitHub Pages: sample and
   paste-HTML audits run in the browser with the same scoring engine,
   history lives in localStorage. No backend needed to try it.

## Tech stack

- React + Vite frontend, dark indigo/lime design system, SVG score
  rings and trend chart, no chart library.
- Node + Express API, bcrypt password hashing, JWT auth.
- MongoDB via Mongoose (User and Audit models, nested check
  subdocuments, text index, aggregation pipeline), with a local JSON
  fallback store when `MONGO_URI` is unset.
- Shared scoring engine in `shared/` used by browser and API alike.
- Node test runner: scoring engine, API, auth and SSRF guard tests.

## Architecture

```
client/   React app (dashboard, rings, fix list, history, compare)
server/   Express API (auth, audit, history, trends) + Mongoose models
shared/   audit.mjs scoring engine + sample page, used by both sides
docs/     GitHub Pages build output (main branch, /docs folder)
```

## Run locally

```bash
npm install
npm run dev        # API on :4000, web on :5173
npm test           # scoring engine + API tests
```

Optional MongoDB: copy `.env.example` to `.env`, set `MONGO_URI` to an
Atlas connection string, restart. Without it the JSON store is used.
See [LEARN.md](LEARN.md) for the MongoDB concepts and exercises.

## Honest limits

- Scores are this tool's own transparent rules, not Google's or any AI
  engine's. They are a prioritised checklist, not a ranking promise.
- The static demo cannot fetch live URLs (browser CORS); that needs the
  backend. Sample and paste modes cover the full scoring experience.
- MongoDB code mirrors the tested JSON store but has not yet been run
  against a live Atlas cluster.

Built by Monita Sharma. MIT licensed.
