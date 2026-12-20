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
  finalClockOf,
  phaseOf,
  saveAutoAnswers,
  getQuestions,
  isCorrect,
  answersChanged,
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

function waiting(settings) {
  return settings.state === 'live' && !settings.clockStart;
}

async function closeClue(team, qid, status) {
  await Answer.updateOne(
    { team: team._id, question: qid },
    { $setOnInsert: { teamName: team.name, text: '', status, tries: team.wrongTries || 0 } },
    { upsert: true }
  ).catch((err) => {
    if (err.code !== 11000) throw err;
  });
  team.answered.add(qid);
  team.results.set(qid, status);
  team.wrongTries = 0;
  await Team.updateOne({ _id: team._id }, { wrongTries: 0, $unset: { draftQuestion: '', draftAt: '' }, $set: { draftText: '', draftPhoto: '' } });
  Object.assign(team, { draftQuestion: null, draftText: '', draftPhoto: '' });
  answersChanged();
}

async function trail(team, settings) {
  const { main, final, byId } = await getQuestions();
  const change = {};
  const mainIds = main.map((q) => String(q._id));
  const mainSet = new Set(mainIds);
  const kept = team.order.filter((id) => mainSet.has(id));
  const known = new Set(kept);
  const fresh = shuffle(mainIds.filter((id) => !known.has(id)));
  if (fresh.length || kept.length !== team.order.length) {
    team.order = [...kept, ...fresh];
    change.order = team.order;
  }
  const phase = phaseOf(settings);
  const running = settings.state === 'live' && (phase === 'main' || phase === 'final');
  const limit = (settings.questionMinutes || 15) * 60000;
  let nextId = phase === 'main' || phase === 'waiting' ? team.order.find((id) => !team.answered.has(id)) : null;
  if (running && phase === 'main' && nextId && team.current === nextId && team.shownAt && Date.now() > new Date(team.shownAt).getTime() + limit) {
    await closeClue(team, nextId, 'timedout');
    nextId = team.order.find((id) => !team.answered.has(id));
  }
  if (phase !== 'main' && phase !== 'waiting') nextId = null;
  const solved = team.order.filter((id) => team.results.get(id) === 'accepted').length;
  const missed = team.order.filter((id) => ['timedout', 'skipped'].includes(team.results.get(id))).length;
  const done = team.order.filter((id) => team.answered.has(id)).length;
  const mainDone = team.order.length > 0 && !nextId;
  const finalId = final ? String(final._id) : null;
  const finalDone = Boolean(finalId && team.results.get(finalId) === 'accepted') || Number.isFinite(team.finalSeconds);
  let mine = null;
  if (mainDone && phase !== 'waiting') mine = (await leaderboard()).find((r) => String(r.id) === String(team._id)) || null;
  const qualified = Boolean(mine && mine.status === 'qualified');
  let next = nextId ? byId.get(nextId) : null;
  const isFinal = phase === 'final' && qualified && Boolean(final) && !finalDone;
  if (isFinal) next = final;
  const currentId = next ? String(next._id) : null;
  if (running && next && team.current !== currentId) {
    team.current = currentId;
    team.shownAt = new Date(Date.now() + DECRYPT_GRACE_MS);
    team.wrongTries = 0;
    Object.assign(change, { current: currentId, shownAt: team.shownAt, currentBonus: false, wrongTries: 0 });
  }
  if (Object.keys(change).length) await Team.updateOne({ _id: team._id }, change);
  const now = settings.state === 'paused' && settings.pausedAt ? new Date(settings.pausedAt).getTime() : Date.now();
  const timed = next && !isFinal && team.current === currentId && team.shownAt;
  const secondsLeft = timed ? Math.max(0, Math.round((new Date(team.shownAt).getTime() + limit - now) / 1000)) : null;
  return { total: team.order.length, done, solved, missed, next, isFinal, secondsLeft, durationSeconds: limit / 1000, mainDone, finalDone, hasFinal: Boolean(final), phase, mine };
}

function hms(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function finalRoundOf(t, team, settings) {
  if (!t.mainDone || t.isFinal || t.phase === 'waiting') return null;
  const closed = t.phase === 'over';
  const m = t.mine;
  const solvedText = `Your team solved ${t.solved} of ${t.total} clues${m ? ` and is #${m.rank} in the main round` : ''}.`;
  if (m && m.status === 'disqualified') return { status: 'not-qualified', title: 'DISQUALIFIED', closed, message: 'Your team has been disqualified by the organisers.' };
  if (t.finalDone) {
    return { status: 'complete', title: 'FINAL ROUND COMPLETE', completed: true, closed, message: `You solved the final question in ${hms(team.finalSeconds || 0)}. The final places are announced when the organisers publish the results.` };
  }
  if (t.phase === 'main') {
    const now = m && m.status === 'qualified' ? ' Right now your team is in the top 4.' : m && m.status === 'standby' ? ' Right now your team is on standby (places 5–6).' : '';
    return { status: 'main-done', title: 'MAIN ROUND COMPLETE', closed, message: `${solvedText}${now} The top 4 teams when the main round closes play the final round. Keep this page open.` };
  }
  if (m && m.status === 'qualified') {
    if (t.phase === 'break') return { status: 'qualified', title: 'QUALIFIED FOR THE FINAL', closed, message: `${solvedText} Your team is in the top 4 and plays the final round! Keep this page open: the final clue appears here when the organisers start the final round.` };
    return { status: 'qualified', title: 'FINAL ROUND', closed, message: closed ? 'The final round is over.' : 'The final clue is not set yet. Please wait.' };
  }
  if (m && m.status === 'standby') {
    return { status: 'standby', title: 'STANDBY', closed, message: `${solvedText} Your team is on standby. If a top-4 team is disqualified, your team moves up and gets the final clue here. Keep this page open.` };
  }
  return { status: 'not-qualified', title: 'MAIN ROUND OVER', closed, message: `${solvedText} Only the top 4 teams play the final round.${t.phase === 'final' ? ' The final round is being played now.' : ''} Thank you for playing!` };
}

const RESEND_SECONDS = 60;
const EMAILS_PER_DAY = 3;
const MAX_TRIES = 5;
const LOCK_MINUTES = 15;
const DAY_MS = 24 * 3600000;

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
  if (!team.email) return res.json({ noEmail: true });
  const now = Date.now();
  const valid = team.otpCode && team.otpExpires && new Date(team.otpExpires).getTime() > now;
  if (valid && !req.body.resend) return res.json({ alreadySent: true, sentTo: hideEmail(team.email), wait: 0 });
  const waited = team.otpSentAt ? Math.floor((now - new Date(team.otpSentAt).getTime()) / 1000) : Infinity;
  if (waited < RESEND_SECONDS) {
    return res.status(429).json({ error: `A code was just sent. You can ask again in ${RESEND_SECONDS - waited} seconds.`, wait: RESEND_SECONDS - waited, sentTo: hideEmail(team.email) });
  }
  const freshWindow = !team.otpWindowAt || now - new Date(team.otpWindowAt).getTime() > DAY_MS;
  const sends = freshWindow ? 0 : team.otpSends || 0;
  if (sends >= EMAILS_PER_DAY) throw fail(429, 'Your code was already emailed several times today. Check your spam folder, or ask the organisers for your code.');
  const code = valid ? team.otpCode : newCode();
  if (!valid) await Team.updateOne({ _id: team._id }, { otpCode: code, otpExpires: new Date(now + OTP_MINUTES * 60000), otpTries: 0 });
  try {
    await sendMail(codeMail(team.email, team.name, code));
  } catch (err) {
    console.error(err.message);
    return res.status(502).json({ error: 'We could not send the email right now. Try "Resend code" in a minute, or ask the organisers for your code.', sendFailed: true });
  }
  await Team.updateOne({ _id: team._id }, { otpSentAt: new Date(now), otpSends: sends + 1, otpWindowAt: freshWindow ? new Date(now) : team.otpWindowAt });
  res.json({ sentTo: hideEmail(team.email), wait: RESEND_SECONDS });
});

router.post('/verify', async (req, res) => {
  const team = await findTeam(req.body.name);
  const code = String(req.body.code || '').replace(/\D/g, '');
  if (!team.otpCode || !team.otpExpires) throw fail(400, 'Please ask for a login code first.');
  if (new Date(team.otpExpires).getTime() < Date.now()) throw fail(400, 'This code has expired. Press "Change team" and ask for a new one.');
  const lockedFor = team.otpTriedAt ? Math.ceil((new Date(team.otpTriedAt).getTime() + LOCK_MINUTES * 60000 - Date.now()) / 60000) : 0;
  if ((team.otpTries || 0) >= MAX_TRIES && lockedFor > 0) throw fail(429, `Too many wrong tries. Try again in ${lockedFor} ${lockedFor === 1 ? 'minute' : 'minutes'}, or ask the organisers for your code.`);
  const tries = (team.otpTries || 0) >= MAX_TRIES ? 0 : team.otpTries || 0;
  const right = code.length === 6 && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(team.otpCode));
  if (!right) {
    await Team.updateOne({ _id: team._id }, { otpTries: tries + 1, otpTriedAt: new Date() });
    const left = MAX_TRIES - tries - 1;
    throw fail(400, left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : `Wrong code. Try again in ${LOCK_MINUTES} minutes, or ask the organisers for your code.`);
  }
  if (tries) await Team.updateOne({ _id: team._id }, { otpTries: 0 });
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
    if (mine) result = { rank: mine.rank, score: mine.score, solved: mine.solved, time: mine.time, finalTime: mine.finalTime, place: settings.finalStartedAt ? mine.place : null, status: mine.status, teams: rows.length };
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
    finalRound: finalRoundOf(t, req.team, settings),
    draft: q && req.team.draftQuestion === String(q._id) ? { text: req.team.draftText || '', photo: req.team.draftPhoto || '' } : null,
    question: q && {
      id: q._id,
      number: t.isFinal ? null : t.done + 1,
      final: t.isFinal,
      text: q.text,
      answerType: q.answerType === 'photo' || q.answerType === 'both' ? 'both' : 'text',
      bonus: false,
      secondsLeft: t.secondsLeft,
      durationSeconds: t.durationSeconds,
      tries: req.team.wrongTries || 0,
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

const CLOSED = 'The game is over. Submissions are now closed.';

router.post('/answer', upload.single('photo'), async (req, res) => {
  const settings = await getSettings();
  if (settings.state === 'paused') throw fail(409, 'The hunt is paused. Your answer is still here, send it again when the hunt resumes.');
  if (settings.state !== 'live') throw fail(409, CLOSED);
  if (waiting(settings)) throw fail(409, 'The hunt has not started yet. Wait for the organisers to start it.');
  const team = req.team;
  const t = await trail(team, settings);
  const q = t.next;
  if (!q && (t.phase === 'break' || t.phase === 'final') && !t.isFinal) throw fail(409, t.phase === 'break' ? 'The main round is closed.' : 'Only the top 4 teams can answer the final question.');
  if (!q || String(q._id) !== req.body.questionId) throw fail(409, 'This clue has changed. Here comes the current one.');
  if (!t.isFinal && t.secondsLeft === 0) throw fail(409, "Time's up for this clue. Here comes the next one.");
  const qid = String(q._id);
  const needsPhoto = q.answerType === 'photo' || q.answerType === 'both';
  const text = String(req.body.answer || '').trim().slice(0, 500);
  const savedPhoto = !req.file && team.draftQuestion === qid ? team.draftPhoto : '';
  if (!text) throw fail(400, needsPhoto ? 'Please type the name of the place too.' : 'Please type your answer.');
  if (needsPhoto && !req.file && !savedPhoto) throw fail(400, 'Please add a photo.');
  const photo = req.file ? await saveImage(req.file) : savedPhoto || '';
  if (team.answered.has(qid)) throw fail(409, 'This answer was already sent.');
  if (!isCorrect(text, q.answer)) {
    team.wrongTries = (team.wrongTries || 0) + 1;
    const change = { wrongTries: team.wrongTries, draftQuestion: qid, draftText: text, draftAt: new Date() };
    if (photo) change.draftPhoto = photo;
    Object.assign(team, change);
    await Team.updateOne({ _id: team._id }, change);
    throw fail(422, t.isFinal ? 'Not the right answer. Try again.' : 'Not the right answer. Try again – the timer keeps running.');
  }
  team.answered.add(qid);
  team.results.set(qid, 'accepted');
  try {
    await Answer.create({ team: team._id, teamName: team.name, question: q._id, text, photo, status: 'accepted', tries: (team.wrongTries || 0) + 1, final: t.isFinal });
  } catch (err) {
    teamsChanged(team._id);
    throw err;
  }
  const clear = { wrongTries: 0, $unset: { draftQuestion: '', draftAt: '' }, $set: { draftText: '', draftPhoto: '' } };
  if (!t.isFinal && t.done + 1 >= t.total) clear.$set.finishedAt = new Date();
  if (!t.isFinal) clear.$set.mainSeconds = clockOf(settings).elapsed;
  if (t.isFinal) {
    clear.$set.finalAt = new Date();
    clear.$set.finalSeconds = finalClockOf(settings) || 0;
    team.finalSeconds = clear.$set.finalSeconds;
  }
  Object.assign(team, { draftQuestion: null, draftText: '', draftPhoto: '', wrongTries: 0 });
  await Team.updateOne({ _id: team._id }, clear);
  answersChanged();
  res.json({ ok: true, correct: true, final: t.isFinal });
});

router.post('/skip', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'live' || phaseOf(settings) !== 'main') throw fail(409, 'You can only skip while the main round is running.');
  const team = req.team;
  const t = await trail(team, settings);
  if (!t.next || t.isFinal || String(t.next._id) !== req.body.questionId) throw fail(409, 'This clue has changed. Here comes the current one.');
  await closeClue(team, String(t.next._id), 'skipped');
  res.json({ ok: true });
});

module.exports = router;
