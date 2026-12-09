const router = require('express').Router();
const crypto = require('crypto');
const { sendMail, codeMail } = require('../mail');
const { Team, Answer } = require('../models');
const {
  OTP_MINUTES,
  newCode,
  fail,
  upload,
  saveImage,
  getSettings,
  clockOf,
  saveAutoAnswers,
  getQuestions,
  getTeam,
  teamsChanged,
  setCookie,
  readCookie,
  leaderboard,
} = require('../common');

const DECRYPT_GRACE_MS = 4000;
const LATE_DRAFT_MS = 120000;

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

function waiting(settings) {
  return settings.state === 'live' && !settings.clockStart;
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
  if (settings.state === 'live' && !waiting(settings) && next && team.current !== nextId) {
    team.current = nextId;
    team.shownAt = new Date(Date.now() + DECRYPT_GRACE_MS);
    team.currentBonus = isBonusSpot(team.seed, done, team.order.length, settings.bonusEvery);
    Object.assign(change, { current: nextId, shownAt: team.shownAt, currentBonus: team.currentBonus });
  }
  if (Object.keys(change).length) await Team.updateOne({ _id: team._id }, change);
  const bonus = Boolean(next && team.currentBonus && team.current === nextId);
  const secondsLeft = bonus ? Math.max(0, Math.round((new Date(team.shownAt).getTime() + settings.bonusMinutes * 60000 - Date.now()) / 1000)) : null;
  return { total: team.order.length, done, next, bonus, secondsLeft };
}

const RESEND_SECONDS = 60;
const SENDS_PER_HOUR = 6;
const MAX_TRIES = 5;

function hideEmail(email) {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(2, user.length - 2))}@${domain}`;
}

async function findTeam(name) {
  const team = await Team.findOne({ nameKey: String(name || '').trim().toLowerCase() }).lean();
  if (!team) throw fail(404, 'No team with that name. Check the spelling, or ask the organisers.');
  return team;
}

router.post('/code', async (req, res) => {
  const team = await findTeam(req.body.name);
  if (!team.email) return res.json({ noEmail: true, minutes: OTP_MINUTES });
  const now = Date.now();
  const waited = team.otpSentAt ? Math.floor((now - new Date(team.otpSentAt).getTime()) / 1000) : Infinity;
  if (waited < RESEND_SECONDS) {
    return res.status(429).json({ error: `A code was just sent. You can ask again in ${RESEND_SECONDS - waited} seconds.`, wait: RESEND_SECONDS - waited, sentTo: hideEmail(team.email) });
  }
  const freshWindow = !team.otpWindowAt || now - new Date(team.otpWindowAt).getTime() > 3600000;
  const sends = freshWindow ? 0 : team.otpSends || 0;
  if (sends >= SENDS_PER_HOUR) throw fail(429, 'Too many codes asked for this hour. Check your spam folder, or ask the organisers for your code.');
  const reuse = team.otpCode && team.otpExpires && new Date(team.otpExpires).getTime() - now > 2 * 60000;
  const code = reuse ? team.otpCode : newCode();
  const change = { otpCode: code, otpExpires: new Date(now + OTP_MINUTES * 60000) };
  if (!reuse) change.otpTries = 0;
  await Team.updateOne({ _id: team._id }, change);
  try {
    await sendMail(codeMail(team.email, team.name, code));
  } catch (err) {
    console.error(err.message);
    return res.status(502).json({ error: 'We could not send the email right now. Try "Resend code" in a minute, or ask the organisers for your code.', sendFailed: true });
  }
  await Team.updateOne({ _id: team._id }, { otpSentAt: new Date(now), otpSends: sends + 1, otpWindowAt: freshWindow ? new Date(now) : team.otpWindowAt });
  res.json({ sentTo: hideEmail(team.email), wait: RESEND_SECONDS, minutes: OTP_MINUTES });
});

router.post('/verify', async (req, res) => {
  const team = await findTeam(req.body.name);
  const code = String(req.body.code || '').replace(/\D/g, '');
  if (!team.otpCode || !team.otpExpires) throw fail(400, 'Please ask for a login code first.');
  if (new Date(team.otpExpires).getTime() < Date.now()) throw fail(400, 'This code has expired. Ask for a new one.');
  if ((team.otpTries || 0) >= MAX_TRIES) throw fail(429, 'Too many wrong tries. Ask for a new code.');
  const right = code.length === 6 && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(team.otpCode));
  if (!right) {
    await Team.updateOne({ _id: team._id }, { $inc: { otpTries: 1 } });
    const left = MAX_TRIES - (team.otpTries || 0) - 1;
    throw fail(400, left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Wrong code. Ask for a new code.');
  }
  await Team.updateOne({ _id: team._id }, { $unset: { otpCode: '', otpExpires: '' }, otpTries: 0 });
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
  const q = settings.state === 'live' && !waiting(settings) ? t.next : null;
  let result = null;
  if (settings.published) {
    const rows = await leaderboard();
    const mine = rows.find((r) => String(r.id) === String(req.team._id));
    if (mine) result = { rank: mine.rank, score: mine.score, solved: mine.solved, teams: rows.length };
  }
  res.json({
    name: req.team.name,
    leader: req.team.leader,
    mobile: req.team.mobile,
    email: req.team.email || '',
    state: waiting(settings) ? 'waiting' : settings.state,
    published: settings.published,
    result,
    refreshAt: settings.refreshAt,
    total: t.total,
    done: t.done,
    clock: clockOf(settings),
    autoSent: Boolean(req.team.autoSent),
    draft: q && req.team.draftQuestion === String(q._id) ? { text: req.team.draftText || '', photo: req.team.draftPhoto || '' } : null,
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

router.post('/draft', upload.single('photo'), async (req, res) => {
  const settings = await getSettings();
  const team = req.team;
  const qid = String(req.body.questionId || '');
  if (!qid || team.current !== qid) throw fail(409, 'This clue has changed.');
  const late = settings.state === 'ended';
  if (late && (!settings.endedAt || Date.now() - new Date(settings.endedAt).getTime() > LATE_DRAFT_MS)) throw fail(409, 'The hunt has ended.');
  if (!late && team.answered.has(qid)) return res.json({ ok: true });
  const change = { draftQuestion: qid, draftAt: new Date() };
  if (team.draftQuestion !== qid) Object.assign(change, { draftText: '', draftPhoto: '' });
  if (req.body.text !== undefined) change.draftText = String(req.body.text).slice(0, 5000);
  if (req.file) change.draftPhoto = await saveImage(req.file);
  Object.assign(team, change);
  await Team.updateOne({ _id: team._id }, change);
  if (late) {
    await saveAutoAnswers([{ ...team, _id: team._id }], settings);
    teamsChanged(team._id);
  }
  res.json({ ok: true, photo: team.draftPhoto });
});

router.post('/answer', upload.single('photo'), async (req, res) => {
  const settings = await getSettings();
  if (settings.state === 'paused') throw fail(409, 'The hunt is paused. Your answer is still here, send it again when the hunt resumes.');
  if (settings.state !== 'live') throw fail(409, 'The hunt has ended.');
  if (waiting(settings)) throw fail(409, 'The hunt has not started yet. Wait for the organisers to start it.');
  const team = req.team;
  const t = await trail(team, settings);
  const q = t.next;
  if (!q || String(q._id) !== req.body.questionId) throw fail(409, 'This clue has changed. Refresh the page.');
  const text = q.answerType === 'photo' ? '' : String(req.body.answer || '').trim();
  const savedPhoto = !req.file && team.draftQuestion === String(q._id) ? team.draftPhoto : '';
  const hasPhoto = q.answerType !== 'text' && (!!req.file || !!savedPhoto);
  if (q.answerType === 'text' && !text) throw fail(400, 'Please type your answer.');
  if (q.answerType === 'photo' && !hasPhoto) throw fail(400, 'Please add a photo.');
  if (q.answerType === 'both' && (!text || !hasPhoto)) throw fail(400, 'This clue needs both a typed answer and a photo.');
  if (q.answerType === 'any' && !text && !hasPhoto) throw fail(400, 'Please type an answer or add a photo.');
  const photo = !hasPhoto ? '' : req.file ? await saveImage(req.file) : savedPhoto;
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
  const clear = { $unset: { draftQuestion: '', draftAt: '' }, $set: { draftText: '', draftPhoto: '' } };
  if (t.done + 1 >= t.total) clear.$set.finishedAt = new Date();
  Object.assign(team, { draftQuestion: null, draftText: '', draftPhoto: '' });
  await Team.updateOne({ _id: team._id }, clear);
  res.json({ ok: true, bonusEarned: onTime ? settings.bonusPoints : 0 });
});

module.exports = router;
