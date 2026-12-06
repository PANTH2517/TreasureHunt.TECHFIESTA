const path = require('path');
const jwt = require('jsonwebtoken');
const { Team, Answer, Settings } = require('./models');

const UPLOADS = path.join(__dirname, '..', 'uploads');
const SECRET = process.env.JWT_SECRET || 'dev-secret';

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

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

function sameText(a, b) {
  const clean = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return clean(a) !== '' && clean(a) === clean(b);
}

async function leaderboard() {
  const teams = await Team.find().lean();
  const answers = await Answer.find({ correct: true }).populate('question', 'points').lean();
  const rows = teams.map((t) => {
    const mine = answers.filter((a) => String(a.team) === String(t._id));
    return {
      name: t.name,
      score: mine.reduce((sum, a) => sum + (a.question ? a.question.points : 0), 0),
      correct: mine.length,
      last: mine.length ? Math.max(...mine.map((a) => new Date(a.createdAt).getTime())) : Infinity,
    };
  });
  rows.sort((a, b) => b.score - a.score || a.last - b.last);
  return rows.map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, correct: r.correct }));
}

module.exports = { UPLOADS, fail, getSettings, setCookie, readCookie, sameText, leaderboard };
