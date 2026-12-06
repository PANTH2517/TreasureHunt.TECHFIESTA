const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { Team, Question, Answer, Settings } = require('../models');
const { fail, getSettings, setCookie, readCookie, leaderboard } = require('../common');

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
  res.json({ state: settings.state, published: settings.published, teams: await Team.countDocuments(), answers: await Answer.countDocuments() });
});

router.post('/pause', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'live') throw fail(409, 'The hunt is not running.');
  await Settings.updateOne({}, { state: 'paused' });
  res.json({ ok: true });
});

router.post('/resume', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'paused') throw fail(409, 'The hunt is not paused.');
  await Settings.updateOne({}, { state: 'live' });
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

router.post('/publish', async (req, res) => {
  await Settings.updateOne({}, { published: req.body.published === true });
  res.json({ ok: true });
});

router.get('/questions', async (req, res) => {
  res.json(await Question.find().sort({ order: 1 }));
});

function questionData(body) {
  const text = String(body.text || '').trim();
  if (!text) throw fail(400, 'Please type the question.');
  return {
    text,
    answer: String(body.answer || '').trim(),
    points: Number(body.points) || 10,
    needsPhoto: body.needsPhoto === true,
  };
}

router.post('/questions', async (req, res) => {
  const data = questionData(req.body);
  const last = await Question.findOne().sort({ order: -1 });
  await Question.create({ ...data, order: last ? last.order + 1 : 1 });
  res.json({ ok: true });
});

router.put('/questions/:id', async (req, res) => {
  await Question.updateOne({ _id: req.params.id }, questionData(req.body));
  res.json({ ok: true });
});

router.delete('/questions/:id', async (req, res) => {
  await Question.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

router.get('/teams', async (req, res) => {
  const teams = await Team.find().sort({ nameKey: 1 }).lean();
  const total = await Question.countDocuments();
  res.json(teams.map((t) => ({ id: t._id, name: t.name, done: Math.min(t.current, total), total })));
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

router.get('/answers', async (req, res) => {
  res.json(await Answer.find().sort({ teamName: 1, questionNumber: 1 }).populate('question', 'answer points').lean());
});

router.post('/answers/:id', async (req, res) => {
  await Answer.updateOne({ _id: req.params.id }, { correct: req.body.correct === true });
  res.json({ ok: true });
});

router.get('/leaderboard', async (req, res) => {
  res.json(await leaderboard());
});

module.exports = router;
