const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Team, Clue, Submission, Settings, AuditLog } = require('./models');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

const cloudinary = {
  cloudName: process.env.CLOUDINARY_CLOUD_NAME,
  apiKey: process.env.CLOUDINARY_API_KEY,
  apiSecret: process.env.CLOUDINARY_API_SECRET,
};
const useCloudinary = Boolean(cloudinary.cloudName && cloudinary.apiKey && cloudinary.apiSecret);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function normalize(text) {
  return String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function checkAnswer(answer, acceptedAnswers) {
  return acceptedAnswers.map(normalize).includes(normalize(answer)) ? 'match' : 'no_match';
}

function getSettings() {
  return Settings.findOneAndUpdate({ key: 'event' }, { $setOnInsert: { key: 'event' } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
}

async function getProgress(teamId) {
  const clues = await Clue.find({ active: true }).sort({ sequence: 1 }).lean();
  const submissions = await Submission.find({ team: teamId }).lean();
  let completed = 0;
  let current = null;
  let position = 0;
  clues.forEach((clue, i) => {
    const sub = submissions.find((s) => String(s.clue) === String(clue._id));
    if (sub && sub.locked) completed++;
    else if (!current) {
      current = clue;
      position = i + 1;
    }
  });
  const currentSubmission = current ? submissions.find((s) => String(s.clue) === String(current._id)) : null;
  return { total: clues.length, completed, current, position, currentSubmission, finished: clues.length > 0 && !current };
}

function activityStatus(lastActiveAt) {
  if (!lastActiveAt) return 'disconnected';
  const seconds = (Date.now() - new Date(lastActiveAt)) / 1000;
  if (seconds <= 60) return 'active';
  if (seconds <= 300) return 'idle';
  return 'disconnected';
}

function audit(staff, action, details = {}) {
  return AuditLog.create({ actorName: staff ? staff.username : 'system', action, details });
}

async function computeStandings() {
  const teams = await Team.find().lean();
  const submissions = await Submission.find().lean();
  const rows = teams.map((team) => {
    const subs = submissions.filter((s) => String(s.team) === String(team._id));
    const points = subs.reduce((sum, s) => sum + s.awardedPoints, 0);
    const hintPenalty = team.hintsUsed.reduce((sum, h) => sum + h.penalty, 0);
    const valid = subs.filter((s) => s.reviewStatus === 'approved' || s.reviewStatus === 'partial');
    const lastValidAt = valid.length ? new Date(Math.max(...valid.map((s) => new Date(s.submittedAt)))) : null;
    return {
      teamName: team.name,
      points,
      hintPenalty,
      total: points - hintPenalty,
      approved: subs.filter((s) => s.reviewStatus === 'approved').length,
      partial: subs.filter((s) => s.reviewStatus === 'partial').length,
      pending: subs.filter((s) => s.reviewStatus === 'pending').length,
      lastValidAt,
    };
  });
  const time = (d) => (d ? d.getTime() : Infinity);
  rows.sort((a, b) => b.total - a.total || time(a.lastValidAt) - time(b.lastValidAt));
  rows.forEach((row, i) => (row.rank = i + 1));
  return rows;
}

function toCsv(rows) {
  if (!rows.length) return '';
  const cell = (v) => {
    const text = v instanceof Date ? v.toISOString() : String(v ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const columns = Object.keys(rows[0]);
  return [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\n');
}

function cloudinarySignature(params) {
  const text = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
  return crypto.createHash('sha1').update(text + cloudinary.apiSecret).digest('hex');
}

function isValidPhotoUrl(url, teamId) {
  if (!url) return false;
  if (useCloudinary) return url.startsWith(`https://res.cloudinary.com/${cloudinary.cloudName}/image/upload/`);
  const file = url.replace('/uploads/', '');
  return file.startsWith(`${teamId}-`) && !file.includes('/') && fs.existsSync(path.join(UPLOAD_DIR, file));
}

module.exports = {
  UPLOAD_DIR,
  cloudinary,
  useCloudinary,
  HttpError,
  checkAnswer,
  getSettings,
  getProgress,
  activityStatus,
  audit,
  computeStandings,
  toCsv,
  cloudinarySignature,
  isValidPhotoUrl,
};
