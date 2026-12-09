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
  res.json({
    state: settings.state,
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
  if (settings.clockStart) change.clockStart = new Date(new Date(settings.clockStart).getTime() + pausedFor);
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
  await finishHunt();
  res.json({ ok: true });
});

router.post('/restart', async (req, res) => {
  await Answer.deleteMany({});
  await Team.updateMany(
    {},
    {
      $set: { order: [], draftText: '', draftPhoto: '' },
      $unset: { current: '', shownAt: '', currentBonus: '', seed: '', finishedAt: '', draftQuestion: '', draftAt: '' },
    }
  );
  teamsChanged();
  await updateSettings({ state: 'live', published: false, pausedAt: null, clockStart: null, endedAt: null, refreshAt: Date.now() });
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
  };
  if (req.file) data.image = await saveImage(req.file);
  else if (req.body.removeImage === 'true') data.image = '';
  return data;
}

router.post('/questions', upload.single('image'), async (req, res) => {
  const data = await questionData(req);
  const last = await Question.findOne().sort({ order: -1 });
  await Question.create({ ...data, order: last ? last.order + 1 : 1 });
  questionsChanged();
  res.json({ ok: true });
});

router.put('/questions/:id', upload.single('image'), async (req, res) => {
  await Question.updateOne({ _id: req.params.id }, await questionData(req));
  questionsChanged();
  res.json({ ok: true });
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
  const total = (await getQuestions()).list.length;
  rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  res.json(rows.map((r) => ({ id: r.id, name: r.name, leader: r.leader, mobile: r.mobile, email: r.email, score: r.score, answered: r.answered, pending: r.pending, total })));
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
  const reuse = team.otpCode && team.otpExpires && new Date(team.otpExpires).getTime() - now > 2 * 60000;
  const code = reuse ? team.otpCode : newCode();
  const change = { otpCode: code, otpExpires: new Date(now + OTP_MINUTES * 60000) };
  if (!reuse) change.otpTries = 0;
  await Team.updateOne({ _id: team._id }, change);
  res.json({ code, minutes: OTP_MINUTES });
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
