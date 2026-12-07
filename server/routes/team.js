const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { Team, Answer } = require('../models');
const { fail, upload, saveImage, getSettings, getQuestions, getTeam, teamsChanged, setCookie, readCookie } = require('../common');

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
  const { list, byId } = await getQuestions();
  const change = {};
  const kept = team.order.filter((id) => byId.has(id));
  const known = new Set(kept);
  const fresh = shuffle(list.map((q) => String(q._id)).filter((id) => !known.has(id)));
  if (fresh.length || kept.length !== team.order.length) {
    team.order = [...kept, ...fresh];
    change.order = team.order;
  }
  if (!team.seed) {
    team.seed = 1 + Math.floor(Math.random() * 2147483646);
    change.seed = team.seed;
  }
  const done = team.answered.size;
  const nextId = team.order.find((id) => !team.answered.has(id));
  const next = nextId ? byId.get(nextId) : null;
  if (settings.state === 'live' && next && team.current !== nextId) {
    team.current = nextId;
    team.shownAt = new Date();
    team.currentBonus = isBonusSpot(team.seed, done, team.order.length, settings.bonusEvery);
    Object.assign(change, { current: nextId, shownAt: team.shownAt, currentBonus: team.currentBonus });
  }
  if (Object.keys(change).length) await Team.updateOne({ _id: team._id }, change);
  const bonus = Boolean(next && team.currentBonus && team.current === nextId);
  const secondsLeft = bonus ? Math.max(0, Math.round((new Date(team.shownAt).getTime() + settings.bonusMinutes * 60000 - Date.now()) / 1000)) : null;
  return { total: team.order.length, done, next, bonus, secondsLeft };
}

router.post('/login', async (req, res) => {
  const team = await Team.findOne({ nameKey: String(req.body.name || '').trim().toLowerCase() }, 'name passwordHash').lean();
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
  req.team = token && (await getTeam(token.id));
  if (!req.team) throw fail(401, 'Please log in.');
  next();
});

router.get('/state', async (req, res) => {
  const settings = await getSettings();
  const t = await trail(req.team, settings);
  const q = settings.state === 'live' ? t.next : null;
  res.json({
    name: req.team.name,
    leader: req.team.leader,
    mobile: req.team.mobile,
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
      bonusSeconds: settings.bonusMinutes * 60,
      image: q.image,
    },
  });
});

router.post('/answer', upload.single('photo'), async (req, res) => {
  const settings = await getSettings();
  if (settings.state === 'paused') throw fail(409, 'The hunt is paused. Your answer is still here, send it again when the hunt resumes.');
  if (settings.state !== 'live') throw fail(409, 'The hunt has ended.');
  const team = req.team;
  const t = await trail(team, settings);
  const q = t.next;
  if (!q || String(q._id) !== req.body.questionId) throw fail(409, 'This clue has changed. Refresh the page.');
  const text = q.answerType === 'photo' ? '' : String(req.body.answer || '').trim();
  const hasPhoto = q.answerType !== 'text' && !!req.file;
  if (q.answerType === 'text' && !text) throw fail(400, 'Please type your answer.');
  if (q.answerType === 'photo' && !hasPhoto) throw fail(400, 'Please add a photo.');
  if (q.answerType === 'both' && (!text || !hasPhoto)) throw fail(400, 'This clue needs both a typed answer and a photo.');
  if (q.answerType === 'any' && !text && !hasPhoto) throw fail(400, 'Please type an answer or add a photo.');
  const photo = hasPhoto ? await saveImage(req.file) : '';
  if (team.answered.has(String(q._id))) throw fail(409, 'This answer was already sent.');
  const onTime = t.bonus && t.secondsLeft > 0;
  team.answered.add(String(q._id));
  try {
    await Answer.create({
      team: team._id,
      teamName: team.name,
      question: q._id,
      text,
      photo,
      bonusEarned: onTime ? settings.bonusPoints : 0,
      bonusMissed: t.bonus && !onTime,
    });
  } catch (err) {
    teamsChanged(team._id);
    throw err;
  }
  if (t.done + 1 >= t.total) await Team.updateOne({ _id: team._id }, { finishedAt: new Date() });
  res.json({ ok: true, bonusEarned: onTime ? settings.bonusPoints : 0 });
});

module.exports = router;
