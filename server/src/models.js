// MongoDB models, written to be read while learning.
// Concept 1: a schema describes the shape of a document before it is saved.
// Concept 2: checks are nested subdocuments inside each audit, because a
// check never exists on its own; it always belongs to one audit.
// Concept 3: a text index lets MongoDB search titles and URLs by keyword.
// Concept 4: an aggregation pipeline (see trends in store.js) groups audits
// by day and averages their scores, all inside the database.
const mongoose = require('mongoose');

const checkSchema = new mongoose.Schema({
  category: { type: String, enum: ['seo', 'aeo', 'geo'], required: true },
  id: String,
  label: String,
  status: { type: String, enum: ['pass', 'warn', 'fail'] },
  impact: { type: String, enum: ['high', 'medium', 'low'] },
  detail: String,
  fix: String
}, { _id: false });

const auditSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  url: { type: String, default: '' },
  domain: { type: String, default: '', index: true },
  title: { type: String, default: '' },
  grade: String,
  scores: {
    seo: Number, aeo: Number, geo: Number, overall: Number
  },
  checks: [checkSchema],
  schemaTypes: [String],
  stats: { words: Number, headings: Number, internalLinks: Number, externalLinks: Number, images: Number },
  verdicts: { seo: String, aeo: String, geo: String },
  createdAt: { type: Date, default: Date.now, index: true }
});

// Text index: enables { $text: { $search: 'coffee' } } queries.
auditSchema.index({ title: 'text', url: 'text', domain: 'text' });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});

module.exports = {
  User: mongoose.models.User || mongoose.model('User', userSchema),
  Audit: mongoose.models.Audit || mongoose.model('Audit', auditSchema)
};
