const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { Team, Answer, Settings } = require('./models');

const UPLOADS = path.join(__dirname, '..', 'uploads');
const SECRET = process.env.JWT_SECRET || 'dev-secret';

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const extensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic' };
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${extensions[file.mimetype] || '.jpg'}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(file.mimetype.startsWith('image/') ? null : fail(400, 'Please choose a photo.'), true),
});

function getSettings() {
  return Settings.findOneAndUpdate({}, { $setOnInsert: { state: 'live' } }, { upsert: true, new: true });
}

function setCookie(res, name, payload) {
  res.cookie(name, jwt.sign(payload, SECRET, { expiresIn: '2d' }), { httpOnly: true, sameSite: 'lax', maxAge: 2 * 24 * 3600 * 1000 });
}

function readCookie(req, name) {
  try {
    return jwt.verify(req.cookies[name], SECRET);
  } catch {
    return null;
  }
}

async function leaderboard() {
  const teams = await Team.find().lean();
  const answers = await Answer.find().populate('question', 'points').lean();
  const rows = teams.map((t) => {
    const mine = answers.filter((a) => String(a.team) === String(t._id));
    const accepted = mine.filter((a) => a.status === 'accepted');
    const lastTime = mine.length ? Math.max(...mine.map((a) => new Date(a.createdAt).getTime())) : null;
    return {
      id: t._id,
      name: t.name,
      score: accepted.reduce((sum, a) => sum + (a.question ? a.question.points : 0) + (a.bonusEarned || 0), 0),
      solved: accepted.length,
      answered: mine.length,
      pending: mine.filter((a) => a.status === 'pending').length,
      last: lastTime ? new Date(lastTime) : null,
    };
  });
  rows.sort((a, b) => b.score - a.score || b.solved - a.solved || (a.last || Infinity) - (b.last || Infinity));
  return rows.map((r, i) => ({ rank: i + 1, ...r }));
}

module.exports = { UPLOADS, fail, upload, getSettings, setCookie, readCookie, leaderboard };
