const router = require('express').Router();
const fs = require('fs');
const crypto = require('crypto');
const { sendMail, codeMail } = require('../mail');
const { Team, Answer } = require('../models');
const {
  OTP_MINUTES,
  newCode,
  fail,
  upload,
  saveImage,
  uploadMedia,
  saveMedia,
  isVideo,
  getSettings,
  clockOf,
  finalClockOf,
  phaseOf,
  reached,
  stationClockOf,
  stationFor,
  saveAutoAnswers,
  getQuestions,
  getDrops,
  assignPaths,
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

function waiting(settings) {
  return settings.state === 'live' && phaseOf(settings) === 'waiting';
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

function pathOf(team, paths) {
  return paths.get(`${team.location}:${team.path}`) || null;
}

async function trail(team, settings) {
  const { paths, tasks, finals } = await getQuestions();
  const phase = phaseOf(settings);
  const live = settings.state === 'live';
  if (phase === 'r1' && !pathOf(team, paths)) {
    await assignPaths();
    const fresh = await Team.findById(team._id, 'location path').lean();
    if (fresh) Object.assign(team, { location: fresh.location, path: fresh.path });
  }
  const path = pathOf(team, paths);
  const clues = path ? path.clues : [];
  const task = tasks.get(team.location) || null;
  const taskStatus = task ? team.results.get(String(task._id)) || '' : '';
  const limit = (settings.questionMinutes || 15) * 60000;
  const open = (list) => list.find((q) => !team.answered.has(String(q._id))) || null;
  const finalStage = phase === 'r3' || phase === 'treasure';
  const mine = reached(settings, 'ready2') ? (await leaderboard()).find((r) => String(r.id) === String(team._id)) || null : null;
  let next = null;
  let kind = '';
  if (!team.disqualified && phase === 'r1') {
    next = open(clues);
    if (live && next && team.current === String(next._id) && team.shownAt && Date.now() > new Date(team.shownAt).getTime() + limit) {
      await closeClue(team, String(next._id), 'timedout');
      next = open(clues);
    }
    if (next) kind = 'clue';
    else if (task && clues.length && (!taskStatus || taskStatus === 'rejected')) {
      next = task;
      kind = 'task';
    }
  } else if (finalStage && mine && mine.finalist) {
    next = open(finals);
    if (next) kind = 'final';
  }
  const currentId = next ? String(next._id) : null;
  if (live && next && kind !== 'task' && team.current !== currentId) {
    team.current = currentId;
    team.shownAt = new Date(Date.now() + DECRYPT_GRACE_MS);
    team.wrongTries = 0;
    await Team.updateOne({ _id: team._id }, { current: currentId, shownAt: team.shownAt, currentBonus: false, wrongTries: 0 });
  }
  const now = settings.state === 'paused' && settings.pausedAt ? new Date(settings.pausedAt).getTime() : Date.now();
  const timed = kind === 'clue' && team.current === currentId && team.shownAt;
  const secondsLeft = timed ? Math.max(0, Math.round((new Date(team.shownAt).getTime() + limit - now) / 1000)) : null;
  const list = finalStage ? finals : clues;
  const done = list.filter((q) => team.answered.has(String(q._id))).length;
  return { phase, next, kind, list, done, total: list.length, secondsLeft, durationSeconds: limit / 1000, task, taskStatus, mine };
}

function hms(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

const KICKERS = {
  waiting: 'TREASURE HUNT',
  r1: 'ROUND 1 · CAMPUS TREASURE HUNT',
  check1: 'ROUND 1 · CAMPUS TREASURE HUNT',
  ready2: 'ROUND 2 · CHALLENGE ROUND',
  r2: 'ROUND 2 · CHALLENGE ROUND',
  check2: 'ROUND 2 · CHALLENGE ROUND',
  ready3: 'ROUND 3 · FINAL TREASURE HUNT',
  r3: 'ROUND 3 · FINAL TREASURE HUNT',
  treasure: 'ROUND 3 · FINAL TREASURE HUNT',
  over: 'TREASURE HUNT',
};

function stageOf(t, team, settings) {
  const { phase, mine } = t;
  const place = settings.locations[team.location - 1] || 'your location';
  const card = (title, message, icon = '⏳') => ({ kicker: KICKERS[phase], title, message, icon });
  if (phase === 'waiting') return null;
  if (team.disqualified) return card('DISQUALIFIED', 'Your team has been disqualified by the organisers.', '⛔');
  if (phase === 'over') return null;
  if (phase === 'r1') {
    if (t.next) return null;
    if (!t.total) return card('PLEASE WAIT', 'Your path is not ready yet. Please ask the organisers.');
    if (t.taskStatus === 'accepted') return card('TASK ACCEPTED', `Well done! Your task at ${place} is accepted. The first ${settings.perLocation} teams at each location go to Round 2. The organisers announce them after Round 1 closes. Keep this page open.`, '✅');
    return card('TASK SENT', 'A volunteer is checking your task. Your place is decided by when you sent it, so waiting here costs you nothing. If it is rejected, you can send it again from this page.', '📨');
  }
  if (phase === 'check1') return card('ROUND 1 CLOSED', t.taskStatus ? `The organisers are checking the last tasks. The first ${settings.perLocation} accepted teams at each location go to Round 2.` : 'Time is up for Round 1. Your team did not send its location task. Thank you for playing!', '⏳');
  if (!mine || !mine.qualified) return card('ROUND 1 OVER', `Only the first ${settings.perLocation} teams at each location went to Round 2. Thank you for playing!`, '🏁');
  if (phase === 'ready2') return card('YOU ARE IN ROUND 2', 'Go to your first station now. The timer starts when the organisers start Round 2.', '🎉');
  if (phase === 'r2') return card('CHALLENGE ROUND', 'Finish the challenge at your station. The volunteer there writes down your points.', '⚡');
  if (phase === 'check2') return card('ROUND 2 OVER', `The organisers are adding up the points. The top ${settings.finalists} teams go to the final round. Keep this page open.`);
  if (!mine.finalist) return card('ROUND 2 OVER', `Your team finished #${mine.rank2} in Round 2 with ${mine.total} points. Only the top ${settings.finalists} go to the final. Thank you for playing!`, '🏁');
  if (phase === 'ready3') return card('YOU ARE A FINALIST', settings.mystery, '🔮');
  if (phase === 'r3' && !t.next) return card('ALL CLUES SOLVED', 'Go to the final location and wait there. The last clue appears on this page for all finalists at the same moment.', '📍');
  if (phase === 'treasure') return card('FIND THE BOX', `${settings.treasure}\n\nThe first team to show the box with the logo to a volunteer wins.`, '🏆');
  return null;
}

function stationOf(t, settings) {
  const count = settings.stations.length;
  if (!t.mine || !t.mine.qualified || !t.mine.group || !count || !['ready2', 'r2'].includes(t.phase)) return null;
  const route = settings.stations.map((_, i) => settings.stations[stationFor(t.mine.group, i, count)]);
  return {
    group: t.mine.group,
    number: settings.rotation + 1,
    total: count,
    now: { name: route[settings.rotation].name, about: route[settings.rotation].about },
    route: route.map((s) => s.name),
    started: t.phase === 'r2',
    secondsLeft: stationClockOf(settings),
    durationSeconds: settings.stationMinutes * 60,
  };
}

async function dropsOf(team, settings) {
  if (phaseOf(settings) !== 'r1' || team.disqualified) return [];
  const now = settings.state === 'paused' && settings.pausedAt ? new Date(settings.pausedAt) : new Date();
  const solved = new Map((team.bonus || []).map((b) => [b.drop, b.points]));
  return (await getDrops())
    .filter((d) => d.releaseAt && new Date(d.releaseAt) <= now)
    .sort((a, b) => new Date(b.releaseAt) - new Date(a.releaseAt))
    .map((d) => ({ id: d._id, kind: d.kind, text: d.text, points: d.kind === 'bonus' ? d.points : 0, solved: solved.has(String(d._id)) }));
}

async function resultOf(team, settings) {
  if (!settings.published || !reached(settings, 'ready2')) return null;
  const rows = await leaderboard();
  const r = rows.find((x) => String(x.id) === String(team._id));
  if (!r) return null;
  if (r.disqualified) return { big: '–', text: 'Disqualified', stats: [] };
  const points = ['Round 2 points', r.total];
  if (r.place) return { big: `#${r.place}`, text: r.place === 1 ? 'Winner of the treasure hunt!' : 'in the final round', stats: [points, ['Round 2 rank', `#${r.rank2}`]] };
  if (r.finalist && reached(settings, 'ready3')) return { big: 'TOP ' + settings.finalists, text: 'Finalist', stats: [points, ['Round 2 rank', `#${r.rank2}`]] };
  if (r.rank2 && reached(settings, 'ready3')) return { big: `#${r.rank2}`, text: 'in Round 2', stats: [points, ['Location', r.locationName]] };
  if (r.qualified) return { big: 'R2', text: 'Qualified for Round 2', stats: [['Location', r.locationName], ['Finished in', r.time === null ? '–' : hms(r.time)]] };
  return { big: 'R1', text: 'Played Round 1', stats: [['Clues solved', `${r.solved} of ${r.clues}`], ['Task', r.task === 'accepted' ? 'Accepted' : r.task === 'pending' ? 'Not checked' : r.task === 'rejected' ? 'Rejected' : 'Not sent']] };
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
  const team = req.team;
  const t = await trail(team, settings);
  const q = settings.state === 'live' ? t.next : null;
  const place = settings.locations[team.location - 1] || '';
  res.json({
    name: team.name,
    leader: team.leader,
    mobile: team.mobile,
    email: team.email || '',
    state: waiting(settings) ? 'waiting' : settings.state,
    phase: t.phase,
    round: { r1: 'ROUND 1', check1: 'ROUND 1', ready2: 'ROUND 2', r2: 'ROUND 2', check2: 'ROUND 2', ready3: 'ROUND 3', r3: 'ROUND 3', treasure: 'ROUND 3' }[t.phase] || '',
    published: settings.published,
    result: await resultOf(team, settings),
    refreshAt: settings.refreshAt,
    total: t.total,
    done: t.done,
    clock: t.phase === 'waiting' || t.phase === 'r1' ? clockOf(settings) : null,
    autoSent: Boolean(team.autoSent),
    stage: stageOf(t, team, settings),
    station: team.disqualified ? null : stationOf(t, settings),
    drops: await dropsOf(team, settings),
    draft: q && t.kind !== 'task' && team.draftQuestion === String(q._id) ? { text: team.draftText || '', photo: team.draftPhoto || '' } : null,
    question: q && {
      id: q._id,
      kind: t.kind,
      number: t.kind === 'task' ? null : t.done + 1,
      final: t.kind === 'final',
      location: t.kind === 'task' ? place : '',
      text: q.text,
      answerType: t.kind === 'task' ? 'media' : q.answerType === 'photo' || q.answerType === 'both' ? 'both' : 'text',
      bonus: false,
      secondsLeft: t.secondsLeft,
      durationSeconds: t.durationSeconds,
      tries: team.wrongTries || 0,
      rejected: t.kind === 'task' && t.taskStatus === 'rejected',
      note: t.kind === 'task' ? team.notes.get(String(q._id)) || '' : '',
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
  if (!q && t.phase !== 'r1') throw fail(409, t.phase === 'r3' || t.phase === 'treasure' ? 'Only finalists can answer the final clues.' : 'Round 1 is closed.');
  if (t.kind === 'task') throw fail(409, 'All clues are done. Send your location task instead.');
  if (!q || String(q._id) !== req.body.questionId) throw fail(409, 'This clue has changed. Here comes the current one.');
  const isFinal = t.kind === 'final';
  if (!isFinal && t.secondsLeft === 0) throw fail(409, "Time's up for this clue. Here comes the next one.");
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
    throw fail(422, isFinal ? 'Not the right answer. Try again.' : 'Not the right answer. Try again – the timer keeps running.');
  }
  team.answered.add(qid);
  team.results.set(qid, 'accepted');
  try {
    await Answer.create({ team: team._id, teamName: team.name, question: q._id, text, photo, status: 'accepted', tries: (team.wrongTries || 0) + 1, final: isFinal });
  } catch (err) {
    teamsChanged(team._id);
    throw err;
  }
  const clear = { wrongTries: 0, $unset: { draftQuestion: '', draftAt: '' }, $set: { draftText: '', draftPhoto: '' } };
  if (isFinal && t.done + 1 >= t.total) {
    clear.$set.finalAt = new Date();
    clear.$set.finalSeconds = finalClockOf(settings) || 0;
    team.finalSeconds = clear.$set.finalSeconds;
  }
  Object.assign(team, { draftQuestion: null, draftText: '', draftPhoto: '', wrongTries: 0 });
  await Team.updateOne({ _id: team._id }, clear);
  answersChanged();
  res.json({ ok: true, correct: true, final: isFinal, last: t.done + 1 >= t.total });
});

const stampTime = (req, res, next) => {
  req.sentAt = new Date();
  next();
};

router.post('/task', stampTime, uploadMedia.single('file'), async (req, res) => {
  const drop = () => (req.file ? fs.promises.unlink(req.file.path).catch(() => {}) : null);
  const team = req.team;
  let task = null;
  let status = '';
  try {
    const settings = await getSettings();
    if (settings.state === 'paused') throw fail(409, 'The hunt is paused. Send your task again when the hunt resumes.');
    if (settings.state !== 'live') throw fail(409, CLOSED);
    const phase = phaseOf(settings);
    const inTime = phase === 'r1' || (phase === 'check1' && req.sentAt <= new Date(settings.mainClosedAt));
    if (!inTime) throw fail(409, 'Round 1 is closed.');
    if (team.disqualified) throw fail(409, 'Your team has been disqualified by the organisers.');
    const { paths, tasks } = await getQuestions();
    const path = pathOf(team, paths);
    task = tasks.get(team.location);
    if (!task || !path || path.clues.some((q) => !team.answered.has(String(q._id)))) throw fail(409, 'Solve all the clues on your path first.');
    status = team.results.get(String(task._id)) || '';
    if (status && status !== 'rejected') throw fail(409, 'Your task was already sent.');
    if (!req.file) throw fail(400, 'Please add a photo or a video.');
  } catch (err) {
    await drop();
    throw err;
  }
  const video = isVideo(req.file);
  const photo = await saveMedia(req.file);
  const data = { photo, video, text: String(req.body.text || '').trim().slice(0, 500), status: 'pending', note: '', sentAt: req.sentAt };
  const settings = await getSettings();
  if (settings.state === 'ended' || !['r1', 'check1'].includes(phaseOf(settings))) throw fail(409, 'Round 1 is closed.');
  if (status === 'rejected') {
    const saved = await Answer.updateOne({ team: team._id, question: task._id, status: 'rejected' }, { $set: data, $inc: { tries: 1 } });
    if (!saved.modifiedCount) {
      teamsChanged(team._id);
      throw fail(409, 'Your task was already sent.');
    }
  } else await Answer.create({ ...data, team: team._id, teamName: team.name, question: task._id, task: true, tries: 1 });
  teamsChanged(team._id);
  res.json({ ok: true });
});

router.post('/drop', async (req, res) => {
  const settings = await getSettings();
  const team = req.team;
  if (settings.state !== 'live') throw fail(409, settings.state === 'paused' ? 'The hunt is paused.' : CLOSED);
  const shown = (await dropsOf(team, settings)).find((d) => String(d.id) === String(req.body.dropId));
  if (!shown || shown.kind !== 'bonus') throw fail(409, 'This mystery clue is no longer open.');
  if (shown.solved) throw fail(409, 'Your team already has these points.');
  const drop = (await getDrops()).find((d) => String(d._id) === String(shown.id));
  if (!isCorrect(String(req.body.answer || '').slice(0, 500), drop.answer)) throw fail(422, 'Not the right answer. Try again.');
  const id = String(drop._id);
  await Team.updateOne({ _id: team._id, 'bonus.drop': { $ne: id } }, { $push: { bonus: { drop: id, points: drop.points } } });
  teamsChanged(team._id);
  res.json({ ok: true, points: drop.points });
});

module.exports = router;
