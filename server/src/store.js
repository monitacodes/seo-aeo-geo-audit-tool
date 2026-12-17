// Storage layer with two backends behind one small interface:
// - MongoDB via Mongoose when MONGO_URI is set (the learning path).
// - A local JSON file when it is not, so the app runs anywhere with
//   zero setup. The API code never knows which one is active.
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { User, Audit } = require('./models');

function domainOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

class JsonStore {
  constructor(file) {
    this.file = file;
    this.memory = file === ':memory:';
    this.data = { users: [], audits: [] };
    if (!this.memory && fs.existsSync(file)) {
      try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.data = { users: [], audits: [] }; }
    }
  }
  save() {
    if (this.memory) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
  }
  async createUser(user) {
    const record = { id: `u${Date.now()}${Math.random().toString(36).slice(2, 8)}`, ...user };
    this.data.users.push(record); this.save(); return record;
  }
  async findUserByEmail(email) { return this.data.users.find((u) => u.email === email) || null; }
  async createAudit(userId, audit) {
    const record = { id: `a${Date.now()}${Math.random().toString(36).slice(2, 8)}`, userId, domain: domainOf(audit.url), ...audit };
    this.data.audits.unshift(record); this.save(); return record;
  }
  async listAudits(userId, { q = '', domain = '' } = {}) {
    return this.data.audits.filter((a) => a.userId === userId)
      .filter((a) => !domain || a.domain === domain)
      .filter((a) => !q || `${a.title} ${a.url} ${a.domain}`.toLowerCase().includes(q.toLowerCase()));
  }
  async getAudit(userId, id) { return this.data.audits.find((a) => a.userId === userId && a.id === id) || null; }
  async deleteAudit(userId, id) {
    const before = this.data.audits.length;
    this.data.audits = this.data.audits.filter((a) => !(a.userId === userId && a.id === id));
    this.save(); return this.data.audits.length < before;
  }
  async trends(userId) {
    // Same idea as the Mongo aggregation below, done in plain JS.
    const byDay = new Map();
    for (const a of this.data.audits.filter((x) => x.userId === userId)) {
      const day = String(a.createdAt).slice(0, 10);
      const list = byDay.get(day) || []; list.push(a); byDay.set(day, list);
    }
    return [...byDay.entries()].sort().map(([day, list]) => ({
      day,
      seo: Math.round(list.reduce((s, a) => s + a.scores.seo, 0) / list.length),
      aeo: Math.round(list.reduce((s, a) => s + a.scores.aeo, 0) / list.length),
      geo: Math.round(list.reduce((s, a) => s + a.scores.geo, 0) / list.length),
      overall: Math.round(list.reduce((s, a) => s + a.scores.overall, 0) / list.length),
      count: list.length
    }));
  }
}

class MongoStore {
  async createUser(user) { const doc = await User.create(user); return { id: String(doc._id), ...user }; }
  async findUserByEmail(email) {
    const doc = await User.findOne({ email }).lean();
    return doc ? { id: String(doc._id), ...doc } : null;
  }
  async createAudit(userId, audit) {
    const doc = await Audit.create({ ...audit, userId, domain: domainOf(audit.url) });
    return { id: String(doc._id), ...doc.toObject() };
  }
  async listAudits(userId, { q = '', domain = '' } = {}) {
    // Query building: start with the owner, add filters only when present.
    const filter = { userId };
    if (domain) filter.domain = domain;
    if (q) filter.$text = { $search: q }; // uses the text index from models.js
    const docs = await Audit.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    return docs.map((d) => ({ id: String(d._id), ...d }));
  }
  async getAudit(userId, id) {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Audit.findOne({ _id: id, userId }).lean();
    return doc ? { id: String(doc._id), ...doc } : null;
  }
  async deleteAudit(userId, id) {
    if (!mongoose.isValidObjectId(id)) return false;
    const result = await Audit.deleteOne({ _id: id, userId });
    return result.deletedCount > 0;
  }
  async trends(userId) {
    // Aggregation pipeline: match this user's audits, group by calendar
    // day, average each score, then sort oldest to newest.
    return Audit.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId) } },
      { $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        seo: { $avg: '$scores.seo' }, aeo: { $avg: '$scores.aeo' },
        geo: { $avg: '$scores.geo' }, overall: { $avg: '$scores.overall' },
        count: { $sum: 1 }
      } },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, day: '$_id', count: 1,
        seo: { $round: ['$seo', 0] }, aeo: { $round: ['$aeo', 0] },
        geo: { $round: ['$geo', 0] }, overall: { $round: ['$overall', 0] } } }
    ]);
  }
}

async function createStore() {
  if (process.env.MONGO_URI) {
    await mongoose.connect(process.env.MONGO_URI);
    return new MongoStore();
  }
  const file = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'store.json');
  return new JsonStore(file);
}

module.exports = { createStore, JsonStore, MongoStore, domainOf };
