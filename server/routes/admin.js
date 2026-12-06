const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { Team, Question, Answer, Settings } = require('../models');
const { fail, upload, getSettings, setCookie, readCookie, leaderboard } = require('../common');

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
    teams: await Team.countDocuments(),
    answers: await Answer.countDocuments(),
    pending: await Answer.countDocuments({ status: 'pending' }),
    bonusEvery: settings.bonusEvery,
    bonusPoints: settings.bonusPoints,
    bonusMinutes: settings.bonusMinutes,
  });
});

router.post('/bonus', async (req, res) => {
  const every = Number(req.body.every);
  const points = Number(req.body.points);
  const minutes = Number(req.body.minutes);
  if (!Number.isInteger(every) || every < 1) throw fail(400, 'Bonus chance must be a whole number, 1 or more.');
  if (!Number.isInteger(points) || points < 1) throw fail(400, 'Bonus points must be a whole number above 0.');
  if (!(minutes > 0)) throw fail(400, 'Time limit must be more than 0 minutes.');
  await Settings.updateOne({}, { bonusEvery: every, bonusPoints: points, bonusMinutes: minutes });
  res.json({ ok: true });
});

router.post('/pause', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'live') throw fail(409, 'The hunt is not running.');
  await Settings.updateOne({}, { state: 'paused', pausedAt: new Date() });
  res.json({ ok: true });
});

router.post('/resume', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'paused') throw fail(409, 'The hunt is not paused.');
  const pausedFor = settings.pausedAt ? Date.now() - settings.pausedAt.getTime() : 0;
  await Team.updateMany({ shownAt: { $ne: null } }, [{ $set: { shownAt: { $add: ['$shownAt', pausedFor] } } }]);
  await Settings.updateOne({}, { state: 'live', pausedAt: null });
  res.json({ ok: true });
});

router.post('/refresh', async (req, res) => {
  await Settings.updateOne({}, { refreshAt: Date.now() });
  res.json({ ok: true });
});

router.post('/end', async (req, res) => {
  const settings = await getSettings();
  if (settings.state === 'ended') throw fail(409, 'The hunt has already ended.');
  await Settings.updateOne({}, { state: 'ended' });
  res.json({ ok: true });
});

router.post('/restart', async (req, res) => {
  await Answer.deleteMany({});
  await Team.updateMany({}, { $set: { order: [] }, $unset: { current: '', shownAt: '', currentBonus: '', seed: '', finishedAt: '' } });
  await Settings.updateOne({}, { state: 'live', published: false, pausedAt: null, refreshAt: Date.now() });
  res.json({ ok: true });
});

router.post('/publish', async (req, res) => {
  await Settings.updateOne({}, { published: req.body.published === true });
  res.json({ ok: true });
});

router.get('/questions', async (req, res) => {
  res.json(await Question.find().sort({ order: 1 }));
});

function questionData(req) {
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
  if (req.file) data.image = `/uploads/${req.file.filename}`;
  else if (req.body.removeImage === 'true') data.image = '';
  return data;
}

router.post('/questions', upload.single('image'), async (req, res) => {
  const data = questionData(req);
  const last = await Question.findOne().sort({ order: -1 });
  await Question.create({ ...data, order: last ? last.order + 1 : 1 });
  res.json({ ok: true });
});

router.put('/questions/:id', upload.single('image'), async (req, res) => {
  await Question.updateOne({ _id: req.params.id }, questionData(req));
  res.json({ ok: true });
});

router.delete('/questions/:id', async (req, res) => {
  await Answer.deleteMany({ question: req.params.id });
  await Question.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

router.get('/teams', async (req, res) => {
  const rows = await leaderboard();
  const total = await Question.countDocuments();
  rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  res.json(rows.map((r) => ({ id: r.id, name: r.name, score: r.score, answered: r.answered, pending: r.pending, total })));
});

router.post('/teams', async (req, res) => {
  const name = String(req.body.name || '').trim();
  const password = String(req.body.password || '');
  if (name.length < 2 || name.length > 40) throw fail(400, 'Team name must be 2 to 40 characters.');
  if (password.length < 4) throw fail(400, 'Password must be at least 4 characters.');
  if (await Team.exists({ nameKey: name.toLowerCase() })) throw fail(409, 'That team name is already taken.');
  await Team.create({ name, nameKey: name.toLowerCase(), passwordHash: await bcrypt.hash(password, 10) });
  res.json({ ok: true });
});

router.post('/teams/:id/password', async (req, res) => {
  const password = String(req.body.password || '');
  if (password.length < 4) throw fail(400, 'Password must be at least 4 characters.');
  await Team.updateOne({ _id: req.params.id }, { passwordHash: await bcrypt.hash(password, 10) });
  res.json({ ok: true });
});

router.delete('/teams/:id', async (req, res) => {
  await Answer.deleteMany({ team: req.params.id });
  await Team.findByIdAndDelete(req.params.id);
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
  res.json({ ok: true });
});

router.get('/leaderboard', async (req, res) => {
  res.json(await leaderboard());
});

module.exports = router;
