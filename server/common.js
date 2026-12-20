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

const OTP_MINUTES = 24 * 60;

function newCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function cleanEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120)) throw fail(400, 'Please enter a valid email address, for example leader@gmail.com.');
  return email;
}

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
  const settings = memory.settings;
  if (settings.state === 'live' && settings.clockStart && !settings.mainClosedAt && clockOf(settings).left <= 0) {
    await finishHunt('main');
    return getSettings();
  }
  return settings;
}

function phaseOf(settings) {
  if (settings.state === 'ended') return 'over';
  if (!settings.clockStart) return 'waiting';
  if (!settings.mainClosedAt) return 'main';
  if (!settings.finalStartedAt) return 'break';
  return 'final';
}

function clockOf(settings) {
  const total = Math.round((settings.huntMinutes || 0) * 60);
  if (!settings.clockStart) return { started: false, running: false, total, elapsed: 0, left: total };
  let end = Date.now();
  if (settings.mainClosedAt) end = new Date(settings.mainClosedAt).getTime();
  else if (settings.state === 'ended' && settings.endedAt) end = new Date(settings.endedAt).getTime();
  if (settings.state === 'paused' && settings.pausedAt) end = new Date(settings.pausedAt).getTime();
  const elapsed = Math.min(total, Math.max(0, Math.floor((end - new Date(settings.clockStart).getTime()) / 1000)));
  return { started: true, running: settings.state === 'live' && !settings.mainClosedAt, total, elapsed, left: Math.max(0, total - elapsed) };
}

function finalClockOf(settings) {
  if (!settings.finalStartedAt) return null;
  let end = Date.now();
  if (settings.state === 'ended' && settings.endedAt) end = new Date(settings.endedAt).getTime();
  if (settings.state === 'paused' && settings.pausedAt) end = new Date(settings.pausedAt).getTime();
  return Math.max(0, Math.floor((end - new Date(settings.finalStartedAt).getTime()) / 1000));
}

function autoAnswer(team, settings) {
  const qid = team.draftQuestion && String(team.draftQuestion);
  if (!qid || qid !== String(team.current) || !(team.draftText || team.draftPhoto)) return null;
  const at = settings.endedAt ? new Date(settings.endedAt).getTime() : Date.now();
  const onTime = Boolean(team.currentBonus && team.shownAt && at < new Date(team.shownAt).getTime() + settings.bonusMinutes * 60000);
  return {
    filter: { team: team._id, question: qid },
    update: {
      $set: {
        teamName: team.name,
        text: team.draftText || '',
        photo: team.draftPhoto || '',
        auto: true,
        bonusEarned: onTime ? settings.bonusPoints : 0,
        bonusMissed: Boolean(team.currentBonus) && !onTime,
      },
      $setOnInsert: { status: 'pending' },
    },
  };
}

async function saveAutoAnswers(teams, settings) {
  const jobs = teams.map((t) => autoAnswer(t, settings)).filter(Boolean);
  if (!jobs.length) return 0;
  const sent = await Answer.find({ $or: jobs.map((j) => j.filter), auto: { $ne: true } }, 'team question').lean();
  const skip = new Set(sent.map((a) => `${a.team}:${a.question}`));
  const ops = jobs
    .filter((j) => !skip.has(`${j.filter.team}:${j.filter.question}`))
    .map((j) => ({ updateOne: { filter: { ...j.filter, auto: { $ne: false } }, update: j.update, upsert: true } }));
  if (!ops.length) return 0;
  await Answer.bulkWrite(ops, { ordered: false }).catch((err) => {
    if (!err.writeErrors || err.writeErrors.some((e) => e.code !== 11000)) throw err;
  });
  return ops.length;
}

let ending = null;

function finishHunt(kind = 'all') {
  if (!ending) {
    ending = (async () => {
      const current = await Settings.findOne().lean();
      if (!current || current.state === 'ended' || (kind === 'main' && current.mainClosedAt)) {
        memory.settings = null;
        return;
      }
      const now = new Date();
      const change = kind === 'main' ? { mainClosedAt: now } : { state: 'ended', endedAt: now, pausedAt: null };
      if (kind === 'all' && !current.mainClosedAt) change.mainClosedAt = now;
      if (current.state === 'paused' && current.pausedAt) {
        const pausedFor = now.getTime() - new Date(current.pausedAt).getTime();
        Object.assign(change, { state: kind === 'main' ? 'live' : 'ended', pausedAt: null });
        if (current.clockStart && !current.mainClosedAt) change.clockStart = new Date(new Date(current.clockStart).getTime() + pausedFor);
        if (current.finalStartedAt) change.finalStartedAt = new Date(new Date(current.finalStartedAt).getTime() + pausedFor);
        await Team.updateMany({ shownAt: { $ne: null } }, [{ $set: { shownAt: { $add: ['$shownAt', pausedFor] } } }]);
      }
      await Settings.updateOne({}, change);
      memory.settings = null;
      const settings = await getSettings();
      const teams = await Team.find({ draftQuestion: { $ne: null } }).lean();
      const saved = await saveAutoAnswers(teams, settings);
      memory.teams.clear();
      memory.board = null;
      console.log(`${kind === 'main' ? 'Main round closed' : 'Hunt ended'}. ${saved} unsent answers were saved.`);
    })().finally(() => {
      ending = null;
    });
  }
  return ending;
}

async function updateSettings(change) {
  await Settings.updateOne({}, change);
  memory.settings = null;
  return getSettings();
}

async function getQuestions() {
  if (!memory.questions) {
    const list = await Question.find().sort({ order: 1 }).lean();
    memory.questions = {
      list,
      main: list.filter((q) => q.role === 'main'),
      final: list.find((q) => q.role === 'final') || null,
      byId: new Map(list.map((q) => [String(q._id), q])),
    };
  }
  return memory.questions;
}

function normalise(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');
}

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

function isCorrect(typed, expected) {
  const options = String(expected || '').split(/[|\n;]/).map(normalise).filter(Boolean);
  if (!options.length) return true;
  const guess = normalise(typed);
  if (!guess) return false;
  const squash = (s) => s.replace(/ /g, '');
  return options.some((option) => {
    if (guess === option || squash(guess) === squash(option)) return true;
    const allowed = option.length >= 10 ? 2 : option.length >= 5 ? 1 : 0;
    return allowed > 0 && distance(squash(guess), squash(option)) <= allowed;
  });
}

function questionsChanged() {
  memory.questions = null;
  memory.board = null;
}

async function loadTeam(id) {
  const team = await Team.findById(id).lean();
  if (!team) return null;
  const answers = await Answer.find({ team: team._id }, 'question auto status').lean();
  team.order = (team.order || []).map(String);
  team.current = team.current ? String(team.current) : null;
  team.draftQuestion = team.draftQuestion ? String(team.draftQuestion) : null;
  team.answered = new Set(answers.map((a) => String(a.question)));
  team.results = new Map(answers.map((a) => [String(a.question), a.status]));
  team.wrongTries = team.wrongTries || 0;
  team.autoSent = answers.some((a) => a.auto);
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

const QUALIFIED = 4;
const STANDBY = 2;

async function leaderboard() {
  if (memory.board && Date.now() - memory.board.at < BOARD_SECONDS * 1000) return memory.board.rows;
  const [teams, stats] = await Promise.all([
    Team.find({}, 'name leader mobile email mainSeconds finalSeconds disqualified dqReason dqAt').lean(),
    Answer.aggregate([
      {
        $group: {
          _id: '$team',
          answered: { $sum: { $cond: [{ $ne: ['$final', true] }, 1, 0] } },
          pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          solved: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'accepted'] }, { $ne: ['$final', true] }] }, 1, 0] } },
          missed: { $sum: { $cond: [{ $in: ['$status', ['timedout', 'skipped']] }, 1, 0] } },
          last: { $max: { $cond: [{ $eq: ['$status', 'accepted'] }, '$createdAt', null] } },
        },
      },
    ]),
  ]);
  const byTeam = new Map(stats.map((s) => [String(s._id), s]));
  const rows = teams.map((t) => {
    const s = byTeam.get(String(t._id)) || { answered: 0, pending: 0, solved: 0, missed: 0, last: null };
    const finalDone = Number.isFinite(t.finalSeconds);
    const mainTime = Number.isFinite(t.mainSeconds) ? t.mainSeconds : null;
    return {
      id: t._id,
      name: t.name,
      leader: t.leader || '',
      mobile: t.mobile || '',
      email: t.email || '',
      score: s.solved,
      solved: s.solved,
      missed: s.missed,
      answered: s.answered,
      pending: s.pending,
      last: s.last,
      finalDone,
      time: mainTime,
      finalTime: finalDone ? t.finalSeconds : null,
      disqualified: Boolean(t.disqualified),
      dqReason: t.dqReason || '',
      dqAt: t.dqAt || null,
    };
  });
  const timeOf = (r) => (r.time === null ? Infinity : r.time);
  rows.sort(
    (a, b) =>
      a.disqualified - b.disqualified ||
      b.solved - a.solved ||
      timeOf(a) - timeOf(b) ||
      a.name.localeCompare(b.name, undefined, { numeric: true })
  );
  let picked = 0;
  const ranked = rows.map((r, i) => {
    let status = r.disqualified ? 'disqualified' : '';
    if (!r.disqualified && r.solved > 0) {
      picked++;
      if (picked <= QUALIFIED) status = 'qualified';
      else if (picked <= QUALIFIED + STANDBY) status = 'standby';
    }
    return { rank: i + 1, ...r, status, place: null };
  });
  ranked
    .filter((r) => r.status === 'qualified')
    .sort((a, b) => b.finalDone - a.finalDone || (a.finalDone ? a.finalTime - b.finalTime : 0) || a.rank - b.rank)
    .forEach((r, i) => {
      r.place = i + 1;
    });
  memory.board = { at: Date.now(), rows: ranked };
  return ranked;
}

module.exports = {
  UPLOADS,
  OTP_MINUTES,
  newCode,
  cleanEmail,
  fail,
  upload,
  saveImage,
  cloudinary,
  getSettings,
  updateSettings,
  clockOf,
  finalClockOf,
  phaseOf,
  finishHunt,
  saveAutoAnswers,
  getQuestions,
  questionsChanged,
  isCorrect,
  getTeam,
  teamsChanged,
  answersChanged,
  setCookie,
  readCookie,
  leaderboard,
};
