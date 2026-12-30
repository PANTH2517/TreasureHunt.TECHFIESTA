const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const mongoose = require('mongoose');
const { Team, Question, Answer, Settings, Drop } = require('./models');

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

const videoExtensions = { 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'video/3gpp': '.3gp' };
const uploadMedia = multer({
  storage: multer.diskStorage({ destination: os.tmpdir(), filename: (req, file, cb) => cb(null, `hunt-${crypto.randomBytes(8).toString('hex')}`) }),
  limits: { fileSize: 40 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(file.mimetype.startsWith('image/') || videoExtensions[file.mimetype] ? null : fail(400, 'Please choose a photo or a video.'), true),
});

function isVideo(file) {
  return Boolean(videoExtensions[file.mimetype]);
}

async function saveMedia(file) {
  try {
    return await saveImage(file);
  } finally {
    await fs.promises.unlink(file.path).catch(() => {});
  }
}

function cloudinary() {
  if (!process.env.CLOUDINARY_URL) return null;
  const url = new URL(process.env.CLOUDINARY_URL);
  return { key: decodeURIComponent(url.username), secret: decodeURIComponent(url.password), cloud: url.hostname };
}

async function saveImage(file) {
  const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const cloud = cloudinary();
  if (!cloud) {
    const fileName = name + (extensions[file.mimetype] || videoExtensions[file.mimetype] || '.jpg');
    if (file.path) await fs.promises.copyFile(file.path, path.join(UPLOADS, fileName));
    else await fs.promises.writeFile(path.join(UPLOADS, fileName), file.buffer);
    return `/uploads/${fileName}`;
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const params = `folder=treasure-hunt&public_id=${name}&timestamp=${timestamp}`;
  const form = new FormData();
  form.append('file', file.path ? await fs.openAsBlob(file.path, { type: file.mimetype }) : new Blob([file.buffer], { type: file.mimetype }));
  form.append('api_key', cloud.key);
  form.append('folder', 'treasure-hunt');
  form.append('public_id', name);
  form.append('timestamp', String(timestamp));
  form.append('signature', crypto.createHash('sha1').update(params + cloud.secret).digest('hex'));
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud.cloud}/${isVideo(file) ? 'video' : 'image'}/upload`, { method: 'POST', body: form }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (res && res.ok) return body.secure_url;
    console.error('Cloudinary upload failed:', res ? res.status : 'network', body.error && body.error.message);
    if (res && res.status < 500) break;
  }
  throw fail(502, 'The photo could not be saved. Please try again.');
}

const memory = { settings: null, questions: null, drops: null, teams: new Map(), board: null };
const PHASES = ['waiting', 'r1', 'check1', 'ready2', 'r2', 'check2', 'ready3', 'r3', 'treasure'];

async function getSettings() {
  if (!memory.settings) {
    const doc = await Settings.findOneAndUpdate({}, { $setOnInsert: { state: 'live' } }, { upsert: true, new: true });
    memory.settings = doc.toObject();
  }
  const settings = memory.settings;
  if (settings.state === 'live' && phaseOf(settings) === 'r1' && clockOf(settings).left <= 0) {
    await finishHunt('main');
    return getSettings();
  }
  return settings;
}

function phaseOf(settings) {
  if (settings.state === 'ended') return 'over';
  return settings.phase || 'waiting';
}

function reached(settings, phase) {
  return PHASES.indexOf(settings.phase || 'waiting') >= PHASES.indexOf(phase);
}

function stationClockOf(settings) {
  if (phaseOf(settings) !== 'r2' || !settings.rotationAt) return null;
  const now = settings.state === 'paused' && settings.pausedAt ? new Date(settings.pausedAt).getTime() : Date.now();
  return Math.max(0, Math.round((new Date(settings.rotationAt).getTime() + settings.stationMinutes * 60000 - now) / 1000));
}

function stationFor(group, rotation, count) {
  return (group - 1 + rotation) % count;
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

async function shiftTimes(settings, pausedFor) {
  const change = {};
  const moved = (at) => new Date(new Date(at).getTime() + pausedFor);
  if (settings.clockStart && !settings.mainClosedAt) change.clockStart = moved(settings.clockStart);
  if (settings.finalStartedAt) change.finalStartedAt = moved(settings.finalStartedAt);
  if (settings.rotationAt) change.rotationAt = moved(settings.rotationAt);
  await Team.updateMany({ shownAt: { $ne: null } }, [{ $set: { shownAt: { $add: ['$shownAt', pausedFor] } } }]);
  await Drop.updateMany({ releaseAt: { $gt: settings.pausedAt } }, [{ $set: { releaseAt: { $add: ['$releaseAt', pausedFor] } } }]);
  memory.drops = null;
  return change;
}

let ending = null;

function finishHunt(kind = 'all') {
  if (!ending) {
    ending = (async () => {
      const current = await Settings.findOne().lean();
      if (!current || current.state === 'ended' || (kind === 'main' && current.phase !== 'r1')) {
        memory.settings = null;
        return;
      }
      const now = new Date();
      const change = kind === 'main' ? { mainClosedAt: now, phase: 'check1' } : { state: 'ended', endedAt: now, pausedAt: null };
      if (kind === 'all' && !current.mainClosedAt) change.mainClosedAt = now;
      if (current.state === 'paused' && current.pausedAt) {
        const pausedFor = now.getTime() - new Date(current.pausedAt).getTime();
        Object.assign(change, { state: kind === 'main' ? 'live' : 'ended', pausedAt: null });
        Object.assign(change, await shiftTimes(current, pausedFor));
      }
      await Settings.updateOne({}, change);
      memory.settings = null;
      const settings = await getSettings();
      const teams = await Team.find({ draftQuestion: { $ne: null } }).lean();
      const saved = await saveAutoAnswers(teams, settings);
      memory.teams.clear();
      memory.board = null;
      console.log(`${kind === 'main' ? 'Round 1 closed' : 'Hunt ended'}. ${saved} unsent answers were saved.`);
    })().finally(() => {
      ending = null;
    });
  }
  return ending;
}

async function updateSettings(change) {
  await Settings.updateOne({}, change);
  memory.settings = null;
  memory.board = null;
  return getSettings();
}

async function getQuestions() {
  if (!memory.questions) {
    const list = await Question.find().sort({ order: 1 }).lean();
    const byStep = (a, b) => a.step - b.step || a.order - b.order;
    const main = list.filter((q) => q.role === 'main' && q.location > 0 && q.path > 0).sort(byStep);
    const paths = new Map();
    for (const q of main) {
      const key = `${q.location}:${q.path}`;
      if (!paths.has(key)) paths.set(key, { location: q.location, path: q.path, clues: [] });
      paths.get(key).clues.push(q);
    }
    memory.questions = {
      list,
      main,
      paths,
      tasks: new Map(list.filter((q) => q.role === 'task' && q.location > 0).map((q) => [q.location, q])),
      finals: list.filter((q) => q.role === 'final').sort(byStep),
      byId: new Map(list.map((q) => [String(q._id), q])),
    };
  }
  return memory.questions;
}

async function getDrops() {
  if (!memory.drops) memory.drops = await Drop.find().sort({ createdAt: 1 }).lean();
  return memory.drops;
}

function dropsChanged() {
  memory.drops = null;
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

let assigning = null;

function assignPaths() {
  if (!assigning) {
    assigning = (async () => {
      const { paths, tasks } = await getQuestions();
      const open = [...paths.values()].filter((p) => tasks.has(p.location));
      if (!open.length) return;
      const teams = await Team.find({}, 'location path').lean();
      const perPath = new Map(open.map((p) => [`${p.location}:${p.path}`, 0]));
      const perLocation = new Map(open.map((p) => [p.location, 0]));
      const missing = [];
      for (const t of teams) {
        const key = `${t.location}:${t.path}`;
        if (!perPath.has(key)) missing.push(t);
        else {
          perPath.set(key, perPath.get(key) + 1);
          perLocation.set(t.location, perLocation.get(t.location) + 1);
        }
      }
      const ops = shuffle(missing).map((t) => {
        const pick = open.reduce((best, p) => {
          const load = (x) => perLocation.get(x.location) * 10000 + perPath.get(`${x.location}:${x.path}`);
          return load(p) < load(best) ? p : best;
        });
        const key = `${pick.location}:${pick.path}`;
        perPath.set(key, perPath.get(key) + 1);
        perLocation.set(pick.location, perLocation.get(pick.location) + 1);
        return { updateOne: { filter: { _id: t._id }, update: { location: pick.location, path: pick.path } } };
      });
      if (ops.length) await Team.bulkWrite(ops);
      teamsChanged();
    })().finally(() => {
      assigning = null;
    });
  }
  return assigning;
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

function hasAnswer(expected) {
  return Boolean(normalise(String(expected || '').replace(/[|\n;]/g, ' ')));
}

function questionsChanged() {
  memory.questions = null;
  memory.board = null;
}

async function loadTeam(id) {
  const team = await Team.findById(id).lean();
  if (!team) return null;
  const answers = await Answer.find({ team: team._id }, 'question auto status note').lean();
  team.order = (team.order || []).map(String);
  team.current = team.current ? String(team.current) : null;
  team.draftQuestion = team.draftQuestion ? String(team.draftQuestion) : null;
  team.answered = new Set(answers.map((a) => String(a.question)));
  team.results = new Map(answers.map((a) => [String(a.question), a.status]));
  team.notes = new Map(answers.map((a) => [String(a.question), a.note || '']));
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

async function leaderboard() {
  if (memory.board && Date.now() - memory.board.at < BOARD_SECONDS * 1000) return memory.board.rows;
  const [settings, { paths }, teams, stats, sent] = await Promise.all([
    getSettings(),
    getQuestions(),
    Team.find({}, 'name leader mobile email location path group scores bonus place finalSeconds disqualified dqReason dqAt').lean(),
    Answer.aggregate([
      { $match: { task: { $ne: true } } },
      {
        $group: {
          _id: '$team',
          answered: { $sum: { $cond: [{ $and: [{ $in: ['$status', ['accepted', 'timedout']] }, { $ne: ['$final', true] }] }, 1, 0] } },
          solved: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'accepted'] }, { $ne: ['$final', true] }] }, 1, 0] } },
          missed: { $sum: { $cond: [{ $eq: ['$status', 'timedout'] }, 1, 0] } },
          finals: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'accepted'] }, { $eq: ['$final', true] }] }, 1, 0] } },
        },
      },
    ]),
    Answer.find({ task: true }, 'team status sentAt').lean(),
  ]);
  const byTeam = new Map(stats.map((s) => [String(s._id), s]));
  const taskOf = new Map(sent.map((a) => [String(a.team), a]));
  const start = settings.clockStart ? new Date(settings.clockStart).getTime() : 0;
  const rows = teams.map((t) => {
    const s = byTeam.get(String(t._id)) || { answered: 0, solved: 0, missed: 0, finals: 0 };
    const task = taskOf.get(String(t._id));
    const path = paths.get(`${t.location}:${t.path}`);
    const scores = settings.stations.map((_, i) => (t.scores && Number.isFinite(t.scores[i]) ? t.scores[i] : null));
    const bonus = (t.bonus || []).reduce((sum, b) => sum + (b.points || 0), 0);
    return {
      id: t._id,
      name: t.name,
      leader: t.leader || '',
      mobile: t.mobile || '',
      email: t.email || '',
      location: t.location || 0,
      locationName: settings.locations[t.location - 1] || '',
      path: t.path || 0,
      clues: path ? path.clues.length : 0,
      answered: s.answered,
      solved: s.solved,
      missed: s.missed,
      task: task ? task.status : '',
      sentAt: task ? new Date(task.sentAt).getTime() : null,
      time: task && start ? Math.max(0, Math.round((new Date(task.sentAt).getTime() - start) / 1000)) : null,
      spot: null,
      qualified: false,
      group: t.group || null,
      scores,
      scored: scores.filter((x) => x !== null).length,
      bonus,
      total: scores.reduce((sum, x) => sum + (x || 0), 0) + bonus,
      rank2: null,
      finalist: false,
      finals: s.finals,
      finalTime: Number.isFinite(t.finalSeconds) ? t.finalSeconds : null,
      place: t.place || null,
      disqualified: Boolean(t.disqualified),
      dqReason: t.dqReason || '',
      dqAt: t.dqAt || null,
    };
  });
  const name = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const at = (r) => (r.task === 'accepted' ? r.sentAt : Infinity);
  const later = (a, b) => (at(a) === at(b) ? 0 : at(a) - at(b));
  const spots = new Map();
  for (const r of rows.filter((x) => !x.disqualified && x.task === 'accepted').sort((a, b) => later(a, b) || name(a, b))) {
    r.spot = (spots.get(r.location) || 0) + 1;
    spots.set(r.location, r.spot);
    r.qualified = r.spot <= settings.perLocation;
  }
  const frozen = reached(settings, 'ready2');
  if (frozen) {
    for (const r of rows) r.qualified = Boolean(r.group) && !r.disqualified;
    rows
      .filter((r) => r.qualified)
      .sort((a, b) => b.total - a.total || later(a, b) || name(a, b))
      .forEach((r, i) => {
        r.rank2 = i + 1;
        r.finalist = r.rank2 <= settings.finalists;
      });
  }
  const small = (x) => (x === null ? Infinity : x);
  const order = (x, y) => (x === y ? 0 : x - y);
  rows.sort(
    (a, b) =>
      a.disqualified - b.disqualified ||
      order(small(a.place), small(b.place)) ||
      order(small(a.rank2), small(b.rank2)) ||
      b.qualified - a.qualified ||
      later(a, b) ||
      b.answered - a.answered ||
      name(a, b)
  );
  const ranked = rows.map((r, i) => ({ rank: i + 1, ...r }));
  memory.board = { at: Date.now(), rows: ranked };
  return ranked;
}

async function openReviews(settings) {
  const rows = await leaderboard();
  return rows.filter((r) => {
    if (r.disqualified || r.task !== 'pending') return false;
    const taken = rows.filter((x) => x.location === r.location && x.qualified && x.sentAt < r.sentAt).length;
    return taken < settings.perLocation;
  });
}

module.exports = {
  UPLOADS,
  OTP_MINUTES,
  newCode,
  cleanEmail,
  fail,
  upload,
  saveImage,
  uploadMedia,
  saveMedia,
  isVideo,
  cloudinary,
  getSettings,
  updateSettings,
  clockOf,
  finalClockOf,
  phaseOf,
  reached,
  stationClockOf,
  stationFor,
  shiftTimes,
  finishHunt,
  saveAutoAnswers,
  getQuestions,
  questionsChanged,
  getDrops,
  dropsChanged,
  assignPaths,
  hasAnswer,
  isCorrect,
  getTeam,
  teamsChanged,
  answersChanged,
  setCookie,
  readCookie,
  leaderboard,
  openReviews,
};
