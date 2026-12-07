const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const mongoose = require('mongoose');
const { Team, Question, Answer, Settings } = require('./models');

const UPLOADS = path.join(__dirname, '..', 'uploads');
const SECRET = process.env.JWT_SECRET || 'dev-secret';
const BOARD_SECONDS = 5;

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const extensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic' };
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(file.mimetype.startsWith('image/') ? null : fail(400, 'Please choose a photo.'), true),
});

function cloudinary() {
  if (!process.env.CLOUDINARY_URL) return null;
  const url = new URL(process.env.CLOUDINARY_URL);
  return { key: decodeURIComponent(url.username), secret: decodeURIComponent(url.password), cloud: url.hostname };
}

async function saveImage(file) {
  const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const cloud = cloudinary();
  if (!cloud) {
    const fileName = name + (extensions[file.mimetype] || '.jpg');
    await fs.promises.writeFile(path.join(UPLOADS, fileName), file.buffer);
    return `/uploads/${fileName}`;
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const params = `folder=treasure-hunt&public_id=${name}&timestamp=${timestamp}`;
  const form = new FormData();
  form.append('file', new Blob([file.buffer], { type: file.mimetype }));
  form.append('api_key', cloud.key);
  form.append('folder', 'treasure-hunt');
  form.append('public_id', name);
  form.append('timestamp', String(timestamp));
  form.append('signature', crypto.createHash('sha1').update(params + cloud.secret).digest('hex'));
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud.cloud}/image/upload`, { method: 'POST', body: form }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (res && res.ok) return body.secure_url;
    console.error('Cloudinary upload failed:', res ? res.status : 'network', body.error && body.error.message);
    if (res && res.status < 500) break;
  }
  throw fail(502, 'The photo could not be saved. Please try again.');
}

const memory = { settings: null, questions: null, teams: new Map(), board: null };

async function getSettings() {
  if (!memory.settings) {
    const doc = await Settings.findOneAndUpdate({}, { $setOnInsert: { state: 'live' } }, { upsert: true, new: true });
    memory.settings = doc.toObject();
  }
  return memory.settings;
}

async function updateSettings(change) {
  await Settings.updateOne({}, change);
  memory.settings = null;
  return getSettings();
}

async function getQuestions() {
  if (!memory.questions) {
    const list = await Question.find().sort({ order: 1 }).lean();
    memory.questions = { list, byId: new Map(list.map((q) => [String(q._id), q])) };
  }
  return memory.questions;
}

function questionsChanged() {
  memory.questions = null;
  memory.board = null;
}

async function loadTeam(id) {
  const team = await Team.findById(id).lean();
  if (!team) return null;
  const answers = await Answer.find({ team: team._id }, 'question').lean();
  team.order = (team.order || []).map(String);
  team.current = team.current ? String(team.current) : null;
  team.answered = new Set(answers.map((a) => String(a.question)));
  return team;
}

async function getTeam(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  const key = String(id);
  if (!memory.teams.has(key)) memory.teams.set(key, loadTeam(key));
  const team = await memory.teams.get(key);
  if (!team) memory.teams.delete(key);
  return team;
}

function teamsChanged(id) {
  if (id) memory.teams.delete(String(id));
  else memory.teams.clear();
  memory.board = null;
}

function answersChanged() {
  memory.board = null;
}

function setCookie(res, name, payload) {
  res.cookie(name, jwt.sign(payload, SECRET, { expiresIn: '2d' }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 2 * 24 * 3600 * 1000,
  });
}

function readCookie(req, name) {
  try {
    return jwt.verify(req.cookies[name], SECRET);
  } catch {
    return null;
  }
}

async function leaderboard() {
  if (memory.board && Date.now() - memory.board.at < BOARD_SECONDS * 1000) return memory.board.rows;
  const [teams, stats] = await Promise.all([
    Team.find({}, 'name leader mobile').lean(),
    Answer.aggregate([
      { $lookup: { from: 'questions', localField: 'question', foreignField: '_id', as: 'q' } },
      {
        $group: {
          _id: '$team',
          answered: { $sum: 1 },
          pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          solved: { $sum: { $cond: [{ $eq: ['$status', 'accepted'] }, 1, 0] } },
          score: {
            $sum: {
              $cond: [
                { $eq: ['$status', 'accepted'] },
                { $add: [{ $ifNull: [{ $arrayElemAt: ['$q.points', 0] }, 0] }, { $ifNull: ['$bonusEarned', 0] }] },
                0,
              ],
            },
          },
          last: { $max: '$createdAt' },
        },
      },
    ]),
  ]);
  const byTeam = new Map(stats.map((s) => [String(s._id), s]));
  const rows = teams.map((t) => {
    const s = byTeam.get(String(t._id)) || { answered: 0, pending: 0, solved: 0, score: 0, last: null };
    return {
      id: t._id,
      name: t.name,
      leader: t.leader || '',
      mobile: t.mobile || '',
      score: s.score,
      solved: s.solved,
      answered: s.answered,
      pending: s.pending,
      last: s.last,
    };
  });
  rows.sort((a, b) => b.score - a.score || b.solved - a.solved || (a.last || Infinity) - (b.last || Infinity));
  const ranked = rows.map((r, i) => ({ rank: i + 1, ...r }));
  memory.board = { at: Date.now(), rows: ranked };
  return ranked;
}

module.exports = {
  UPLOADS,
  fail,
  upload,
  saveImage,
  cloudinary,
  getSettings,
  updateSettings,
  getQuestions,
  questionsChanged,
  getTeam,
  teamsChanged,
  answersChanged,
  setCookie,
  readCookie,
  leaderboard,
};
