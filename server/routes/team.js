const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { Team, Question, Answer } = require('../models');
const { fail, upload, getSettings, setCookie, readCookie } = require('../common');

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function isBonusSpot(seed, index, total, every) {
  const group = Math.floor(index / every);
  if (group >= Math.floor(total / every)) return false;
  let x = (seed ^ Math.imul(group + 1, 2654435761)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 2246822507) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 3266489909) >>> 0;
  return index % every === ((x ^ (x >>> 16)) >>> 0) % every;
}

async function trail(team, settings) {
  const live = settings.state === 'live';
  const questions = await Question.find().lean();
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  const kept = team.order.filter((id) => byId.has(String(id)));
  const known = new Set(kept.map(String));
  const fresh = shuffle(questions.filter((q) => !known.has(String(q._id))).map((q) => q._id));
  let changed = fresh.length > 0 || kept.length !== team.order.length;
  if (!team.seed) {
    team.seed = 1 + Math.floor(Math.random() * 2147483646);
    changed = true;
  }
  team.order = [...kept, ...fresh];
  const answers = await Answer.find({ team: team._id }, 'question').lean();
  const answered = new Set(answers.map((a) => String(a.question)));
  const next = team.order.map((id) => byId.get(String(id))).find((q) => !answered.has(String(q._id)));
  if (live && next && String(team.current) !== String(next._id)) {
    team.current = next._id;
    team.shownAt = new Date();
    team.currentBonus = isBonusSpot(team.seed, answered.size, team.order.length, settings.bonusEvery);
    changed = true;
  }
  if (changed) await team.save();
  const bonus = Boolean(next && team.currentBonus && String(team.current) === String(next._id));
  const secondsLeft = bonus ? Math.max(0, Math.round((team.shownAt.getTime() + settings.bonusMinutes * 60000 - Date.now()) / 1000)) : null;
  return { total: team.order.length, done: answered.size, next, bonus, secondsLeft };
}

router.post('/login', async (req, res) => {
  const team = await Team.findOne({ nameKey: String(req.body.name || '').trim().toLowerCase() });
  if (!team || !(await bcrypt.compare(String(req.body.password || ''), team.passwordHash))) {
    throw fail(401, 'Wrong team name or password.');
  }
  setCookie(res, 'team', { id: team._id });
  res.json({ name: team.name });
});

router.post('/logout', (req, res) => {
  res.clearCookie('team');
  res.json({ ok: true });
});

router.use(async (req, res, next) => {
  const token = readCookie(req, 'team');
  req.team = token && (await Team.findById(token.id));
  if (!req.team) throw fail(401, 'Please log in.');
  next();
});

router.get('/state', async (req, res) => {
  const settings = await getSettings();
  const t = await trail(req.team, settings);
  const q = settings.state === 'live' ? t.next : null;
  res.json({
    name: req.team.name,
    state: settings.state,
    published: settings.published,
    refreshAt: settings.refreshAt,
    total: t.total,
    done: t.done,
    question: q && {
      id: q._id,
      number: t.done + 1,
      text: q.text,
      points: q.points,
      answerType: q.answerType,
      bonus: t.bonus,
      bonusPoints: settings.bonusPoints,
      secondsLeft: t.secondsLeft,
      image: q.image,
    },
  });
});

router.post('/answer', upload.single('photo'), async (req, res) => {
  const settings = await getSettings();
  if (settings.state === 'paused') throw fail(409, 'The hunt is paused. Your answer is still here, send it again when the hunt resumes.');
  if (settings.state !== 'live') throw fail(409, 'The hunt has ended.');
  const t = await trail(req.team, settings);
  const q = t.next;
  if (!q || String(q._id) !== req.body.questionId) throw fail(409, 'This clue has changed. Refresh the page.');
  const text = q.answerType === 'photo' ? '' : String(req.body.answer || '').trim();
  const photo = q.answerType === 'text' || !req.file ? '' : `/uploads/${req.file.filename}`;
  if (q.answerType === 'text' && !text) throw fail(400, 'Please type your answer.');
  if (q.answerType === 'photo' && !photo) throw fail(400, 'Please add a photo.');
  if (q.answerType === 'both' && (!text || !photo)) throw fail(400, 'This clue needs both a typed answer and a photo.');
  if (q.answerType === 'any' && !text && !photo) throw fail(400, 'Please type an answer or add a photo.');
  const onTime = t.bonus && t.secondsLeft > 0;
  await Answer.create({
    team: req.team._id,
    teamName: req.team.name,
    question: q._id,
    text,
    photo,
    bonusEarned: onTime ? settings.bonusPoints : 0,
    bonusMissed: t.bonus && !onTime,
  });
  if (t.done + 1 >= t.total) {
    req.team.finishedAt = new Date();
    await req.team.save();
  }
  res.json({ ok: true, bonusEarned: onTime ? settings.bonusPoints : 0 });
});

module.exports = router;
