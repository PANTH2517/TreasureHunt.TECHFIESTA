const router = require('express').Router();
const { Team, Question, Answer } = require('../models');
const {
  OTP_MINUTES,
  newCode,
  cleanEmail,
  fail,
  upload,
  saveImage,
  getSettings,
  updateSettings,
  clockOf,
  finalClockOf,
  phaseOf,
  finishHunt,
  getQuestions,
  questionsChanged,
  teamsChanged,
  answersChanged,
  setCookie,
  readCookie,
  leaderboard,
} = require('../common');

router.post('/login', (req, res) => {
  if (!process.env.ADMIN_PASSWORD || req.body.password !== process.env.ADMIN_PASSWORD) throw fail(401, 'Wrong password.');
  setCookie(res, 'admin', { admin: true });
  res.json({ ok: true });
});

router.post('/logout', (req, res) => {
  res.clearCookie('admin');
  res.json({ ok: true });
});

router.use((req, res, next) => {
  if (!readCookie(req, 'admin')) throw fail(401, 'Please log in.');
  next();
});

router.get('/status', async (req, res) => {
  const settings = await getSettings();
  const { main, final } = await getQuestions();
  res.json({
    questionMinutes: settings.questionMinutes || 15,
    mainCount: main.length,
    missingAnswers: [...main, ...(final ? [final] : [])].filter((q) => !String(q.answer || '').trim()).length,
    final: final ? { id: final._id, text: final.text, answer: final.answer } : null,
    state: settings.state,
    phase: phaseOf(settings),
    finalSeconds: finalClockOf(settings),
    published: settings.published,
    teams: await Team.estimatedDocumentCount(),
    answers: await Answer.estimatedDocumentCount(),
    pending: await Answer.countDocuments({ status: 'pending' }),
    bonusEvery: settings.bonusEvery,
    bonusPoints: settings.bonusPoints,
    bonusMinutes: settings.bonusMinutes,
    huntMinutes: settings.huntMinutes,
    clock: clockOf(settings),
  });
});

router.post('/clock', async (req, res) => {
  const minutes = Number(req.body.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) throw fail(400, 'Hunt length must be a whole number of minutes, from 1 to 1440.');
  const settings = await getSettings();
  if (settings.state === 'ended') throw fail(409, 'The hunt has already ended.');
  await updateSettings({ huntMinutes: minutes });
  res.json({ ok: true });
});

router.post('/clock/start', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'live') throw fail(409, 'The hunt must not be paused or ended to start it.');
  if (settings.clockStart) throw fail(409, 'The hunt has already started.');
  await Team.updateMany({}, { $unset: { current: '', shownAt: '', currentBonus: '' } });
  teamsChanged();
  await updateSettings({ clockStart: new Date() });
  res.json({ ok: true });
});

router.post('/main/close', async (req, res) => {
  const settings = await getSettings();
  const phase = phaseOf(settings);
  if (phase === 'waiting') throw fail(409, 'The hunt has not started yet.');
  if (phase !== 'main') throw fail(409, 'The main round is already closed.');
  await finishHunt('main');
  await logDecision('Main round closed', '', '');
  answersChanged();
  res.json({ ok: true });
});

router.post('/final/start', async (req, res) => {
  const settings = await getSettings();
  const phase = phaseOf(settings);
  if (phase === 'main' || phase === 'waiting') throw fail(409, 'Close the main round first.');
  if (phase !== 'break') throw fail(409, 'The final round has already started.');
  if (settings.state !== 'live') throw fail(409, 'Resume the hunt first.');
  if (!(await getQuestions()).final) throw fail(409, 'No final question is set. Mark one clue as "Final" in View Questions.');
  const top = (await leaderboard()).filter((r) => r.status === 'qualified');
  if (!top.length) throw fail(409, 'No team qualified: no team solved a main clue.');
  await updateSettings({ finalStartedAt: new Date() });
  await logDecision('Final round started', top.map((r) => r.name).join(', '), '');
  teamsChanged();
  res.json({ ok: true });
});

router.post('/competition', async (req, res) => {
  const minutes = Number(req.body.questionMinutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) throw fail(400, 'Time per clue must be a whole number of minutes, from 1 to 120.');
  await updateSettings({ questionMinutes: minutes });
  res.json({ ok: true });
});

async function logDecision(action, team, reason) {
  await updateSettings({ $push: { audit: { at: new Date(), action, team, reason: reason || '' } } });
}

router.get('/competition', async (req, res) => {
  const settings = await getSettings();
  const rows = await leaderboard();
  res.json({
    closed: settings.state === 'ended',
    phase: phaseOf(settings),
    finalSeconds: finalClockOf(settings),
    rows: rows.map((r) => ({
      place: settings.finalStartedAt ? r.place : null,
      finalTime: r.finalTime,
      id: r.id,
      rank: r.rank,
      name: r.name,
      solved: r.solved,
      missed: r.missed,
      answered: r.answered,
      finalDone: r.finalDone,
      time: r.time,
      status: r.status,
      disqualified: r.disqualified,
      dqReason: r.dqReason,
    })),
    audit: [...(settings.audit || [])].reverse(),
  });
});

router.post('/teams/:id/disqualify', async (req, res) => {
  const reason = String(req.body.reason || '').trim().slice(0, 200);
  if (!reason) throw fail(400, 'Please type a reason for the disqualification.');
  const team = await Team.findById(req.params.id, 'name disqualified').lean();
  if (!team) throw fail(404, 'Team not found.');
  if (team.disqualified) throw fail(409, 'That team is already disqualified.');
  const before = new Set((await leaderboard()).filter((r) => r.status === 'qualified').map((r) => String(r.id)));
  await Team.updateOne({ _id: team._id }, { disqualified: true, dqReason: reason, dqAt: new Date() });
  teamsChanged(team._id);
  await logDecision('Disqualified', team.name, reason);
  const moved = (await leaderboard()).filter((r) => r.status === 'qualified' && !before.has(String(r.id)));
  for (const r of moved) await logDecision('Promoted from standby', r.name, `Replaces ${team.name}`);
  res.json({ ok: true, promoted: moved.map((r) => r.name) });
});

router.post('/teams/:id/reinstate', async (req, res) => {
  const team = await Team.findById(req.params.id, 'name disqualified').lean();
  if (!team) throw fail(404, 'Team not found.');
  if (!team.disqualified) throw fail(409, 'That team is not disqualified.');
  await Team.updateOne({ _id: team._id }, { disqualified: false, $unset: { dqReason: '', dqAt: '' } });
  teamsChanged(team._id);
  await logDecision('Reinstated', team.name, String(req.body.reason || '').trim().slice(0, 200));
  res.json({ ok: true });
});

router.post('/bonus', async (req, res) => {
  const every = Number(req.body.every);
  const points = Number(req.body.points);
  const minutes = Number(req.body.minutes);
  if (!Number.isInteger(every) || every < 1) throw fail(400, 'Bonus chance must be a whole number, 1 or more.');
  if (!Number.isInteger(points) || points < 1) throw fail(400, 'Bonus points must be a whole number above 0.');
  if (!(minutes > 0)) throw fail(400, 'Time limit must be more than 0 minutes.');
  await updateSettings({ bonusEvery: every, bonusPoints: points, bonusMinutes: minutes });
  res.json({ ok: true });
});

router.post('/pause', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'live') throw fail(409, 'The hunt is not running.');
  if (!settings.clockStart) throw fail(409, 'The hunt has not started yet.');
  await updateSettings({ state: 'paused', pausedAt: new Date() });
  res.json({ ok: true });
});

router.post('/resume', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'paused') throw fail(409, 'The hunt is not paused.');
  const pausedFor = settings.pausedAt ? Date.now() - settings.pausedAt.getTime() : 0;
  await Team.updateMany({ shownAt: { $ne: null } }, [{ $set: { shownAt: { $add: ['$shownAt', pausedFor] } } }]);
  teamsChanged();
  const change = { state: 'live', pausedAt: null };
  if (settings.clockStart && !settings.mainClosedAt) change.clockStart = new Date(new Date(settings.clockStart).getTime() + pausedFor);
  if (settings.finalStartedAt) change.finalStartedAt = new Date(new Date(settings.finalStartedAt).getTime() + pausedFor);
  await updateSettings(change);
  res.json({ ok: true });
});

router.post('/refresh', async (req, res) => {
  await updateSettings({ refreshAt: Date.now() });
  res.json({ ok: true });
});

router.post('/end', async (req, res) => {
  const settings = await getSettings();
  if (settings.state === 'ended') throw fail(409, 'The hunt has already ended.');
  await finishHunt('all');
  await logDecision('Hunt ended', '', '');
  res.json({ ok: true });
});

router.post('/restart', async (req, res) => {
  await Answer.deleteMany({});
  await Team.updateMany(
    {},
    {
      $set: { order: [], draftText: '', draftPhoto: '', wrongTries: 0, disqualified: false },
      $unset: { current: '', shownAt: '', currentBonus: '', seed: '', finishedAt: '', draftQuestion: '', draftAt: '', finalAt: '', finalSeconds: '', mainSeconds: '', dqReason: '', dqAt: '' },
    }
  );
  teamsChanged();
  await updateSettings({ state: 'live', published: false, pausedAt: null, clockStart: null, endedAt: null, mainClosedAt: null, finalStartedAt: null, refreshAt: Date.now(), audit: [] });
  res.json({ ok: true });
});

router.post('/publish', async (req, res) => {
  await updateSettings({ published: req.body.published === true });
  res.json({ ok: true });
});

router.get('/questions', async (req, res) => {
  res.json((await getQuestions()).list);
});

async function questionData(req) {
  const text = String(req.body.text || '').trim();
  if (!text) throw fail(400, 'Please type the clue.');
  const points = Number(req.body.points);
  if (!Number.isInteger(points) || points < 1) throw fail(400, 'Points must be a whole number above 0.');
  const data = {
    text,
    answer: String(req.body.answer || '').trim(),
    points,
    answerType: ['text', 'photo', 'both', 'any'].includes(req.body.answerType) ? req.body.answerType : 'any',
    role: ['main', 'final', 'off'].includes(req.body.role) ? req.body.role : 'off',
  };
  if (req.file) data.image = await saveImage(req.file);
  else if (req.body.removeImage === 'true') data.image = '';
  return data;
}

async function oneFinal(id, role) {
  if (role === 'final') await Question.updateMany({ role: 'final', _id: { $ne: id } }, { role: 'off' });
  questionsChanged();
  teamsChanged();
}

router.post('/questions', upload.single('image'), async (req, res) => {
  const data = await questionData(req);
  const last = await Question.findOne().sort({ order: -1 });
  const q = await Question.create({ ...data, order: last ? last.order + 1 : 1 });
  await oneFinal(q._id, data.role);
  res.json({ ok: true });
});

router.put('/questions/:id', upload.single('image'), async (req, res) => {
  const data = await questionData(req);
  await Question.updateOne({ _id: req.params.id }, data);
  await oneFinal(req.params.id, data.role);
  res.json({ ok: true });
});

router.post('/questions/delete-unused', async (req, res) => {
  const unused = await Question.find({ role: { $nin: ['main', 'final'] } }, '_id').lean();
  const ids = unused.map((q) => q._id);
  await Answer.deleteMany({ question: { $in: ids } });
  await Question.deleteMany({ _id: { $in: ids } });
  questionsChanged();
  teamsChanged();
  res.json({ deleted: ids.length });
});

router.delete('/questions/:id', async (req, res) => {
  await Answer.deleteMany({ question: req.params.id });
  await Question.findByIdAndDelete(req.params.id);
  questionsChanged();
  teamsChanged();
  res.json({ ok: true });
});

router.get('/teams', async (req, res) => {
  const rows = [...(await leaderboard())];
  const total = (await getQuestions()).main.length;
  rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  res.json(rows.map((r) => ({ id: r.id, name: r.name, leader: r.leader, mobile: r.mobile, email: r.email, score: r.score, solved: r.solved, missed: r.missed, answered: r.answered, pending: r.pending, status: r.status, total })));
});

function cleanMobile(value) {
  const mobile = String(value || '').trim();
  const digits = mobile.replace(/\D/g, '').length;
  if (mobile && (!/^\+?[\d\s-]+$/.test(mobile) || digits < 7 || digits > 15)) throw fail(400, 'Mobile number should be 7 to 15 digits, for example 9876543210.');
  return mobile;
}

router.post('/teams', async (req, res) => {
  const name = String(req.body.name || '').trim();
  const leader = String(req.body.leader || '').trim();
  const mobile = cleanMobile(req.body.mobile);
  const email = cleanEmail(req.body.email);
  if (name.length < 2 || name.length > 40) throw fail(400, 'Team name must be 2 to 40 characters.');
  if (leader.length > 60) throw fail(400, 'Team leader name must be 60 characters or less.');
  if (!email) throw fail(400, "Please enter the leader's email. The login code is sent there.");
  if (await Team.exists({ nameKey: name.toLowerCase() })) throw fail(409, 'That team name is already taken.');
  await Team.create({ name, nameKey: name.toLowerCase(), leader, mobile, email });
  teamsChanged();
  res.json({ ok: true });
});

router.post('/teams/:id/leader', async (req, res) => {
  const leader = String(req.body.leader || '').trim();
  if (leader.length > 60) throw fail(400, 'Team leader name must be 60 characters or less.');
  await Team.updateOne({ _id: req.params.id }, { leader, mobile: cleanMobile(req.body.mobile), email: cleanEmail(req.body.email) });
  teamsChanged(req.params.id);
  res.json({ ok: true });
});

router.post('/teams/:id/code', async (req, res) => {
  const team = await Team.findById(req.params.id, 'otpCode otpExpires').lean();
  if (!team) throw fail(404, 'Team not found.');
  const now = Date.now();
  const valid = team.otpCode && team.otpExpires && new Date(team.otpExpires).getTime() > now;
  const code = valid ? team.otpCode : newCode();
  if (!valid) await Team.updateOne({ _id: team._id }, { otpCode: code, otpExpires: new Date(now + OTP_MINUTES * 60000), otpTries: 0 });
  res.json({ code, hours: OTP_MINUTES / 60 });
});

router.delete('/teams/:id', async (req, res) => {
  await Answer.deleteMany({ team: req.params.id });
  await Team.findByIdAndDelete(req.params.id);
  teamsChanged(req.params.id);
  res.json({ ok: true });
});

router.get('/teams/:id/answers', async (req, res) => {
  res.json(
    await Answer.find({ team: req.params.id })
      .sort({ createdAt: -1 })
      .populate('question', 'text answer points image')
      .lean()
  );
});

router.post('/answers/:id', async (req, res) => {
  if (!['pending', 'accepted', 'rejected'].includes(req.body.status)) throw fail(400, 'Unknown status.');
  await Answer.updateOne({ _id: req.params.id }, { status: req.body.status });
  answersChanged();
  res.json({ ok: true });
});

router.get('/leaderboard', async (req, res) => {
  res.json(await leaderboard());
});

module.exports = router;
