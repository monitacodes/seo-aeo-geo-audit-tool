# Learning MongoDB with this project

This repo is a learning project. The database code is small and commented
in plain English. Open these files in VS Code and read them in order:

1. `server/src/models.js` - schemas, nested subdocuments, indexes
2. `server/src/store.js` - queries, text search, aggregation pipeline
3. `server/src/app.js` - where the API calls the store

## Concepts, and where each one lives

| Concept | Where | What to notice |
| --- | --- | --- |
| Schema | `models.js` `auditSchema` | The shape of a document is declared before saving. `enum` limits status to pass/warn/fail. |
| Nested subdocuments | `checks: [checkSchema]` | Checks live inside the audit document because a check never exists alone. No join needed. |
| Reference | `userId: { ref: 'User' }` | Audits point at their owner by id. This is the "belongs to" pattern. |
| Index | `domain: { index: true }` | Makes "audits for this domain" fast without scanning everything. |
| Text index | `auditSchema.index({ title: 'text', ... })` | Enables keyword search with `$text: { $search: 'coffee' }`. |
| Query building | `listAudits` in `store.js` | Start with `{ userId }`, add filters only when present. |
| Aggregation pipeline | `trends` in `store.js` | `$match` this user, `$group` by day with `$avg`, `$sort`, `$project` to shape the output. |
| Fallback store | `JsonStore` in `store.js` | Same interface, no database. Shows why separating storage from API code matters. |

## Run it with a real database

1. Create a free cluster at MongoDB Atlas and copy the connection string.
2. Copy `.env.example` to `.env` and set `MONGO_URI` to that string.
3. Run `npm run dev`, register an account, run a live URL audit.
4. In Atlas, open Collections and find your audit document. Expand the
   `checks` array: that is the nested subdocument idea, live.

## Try-it exercises

1. **Find by domain.** In `listAudits`, the domain filter is exact match.
   Change it to a case-insensitive regex and test with `EXAMPLE.COM`.
2. **Only failing checks.** Write an aggregation that unwinds `checks`
   (`$unwind`), matches `checks.status: 'fail'`, and groups by
   `checks.id` to count your most common failure.
3. **Best score per domain.** Group audits by `domain` and use `$max`
   on `scores.overall`. Sort descending.
4. **Add a field.** Add `notes: String` to the audit schema, accept it in
   `POST /api/audit`, and confirm old documents still load (MongoDB is
   flexible about missing fields; Mongoose fills defaults).
5. **Break the text index on purpose.** Remove the text index line,
   restart with a fresh database, and watch `$text` search error. That
   error message is worth seeing once.

## Honest note

The MongoDB code follows the Mongoose docs and mirrors the tested JSON
store interface, but it has not been run against a live Atlas cluster
yet. That is exercise zero.
