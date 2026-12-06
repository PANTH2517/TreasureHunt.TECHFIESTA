const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const multer = require('multer');
const { Team, Question, Answer } = require('../models');
const { UPLOADS, fail, getSettings, setCookie, readCookie, sameText } = require('../common');

const extensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic' };
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${extensions[file.mimetype] || '.jpg'}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(file.mimetype.startsWith('image/') ? null : fail(400, 'Please choose a photo.'), true),
});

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
  const questions = await Question.find().sort({ order: 1 });
  const q = settings.state === 'live' ? questions[req.team.current] : null;
  res.json({
    name: req.team.name,
    state: settings.state,
    published: settings.published,
    refreshAt: settings.refreshAt,
    total: questions.length,
    done: Math.min(req.team.current, questions.length),
    question: q ? { id: q._id, number: req.team.current + 1, text: q.text, points: q.points, needsPhoto: q.needsPhoto } : null,
  });
});

router.post('/answer', upload.single('photo'), async (req, res) => {
  const settings = await getSettings();
  if (settings.state === 'paused') throw fail(409, 'The hunt is paused. Your answer is still here, send it again when the hunt resumes.');
  if (settings.state !== 'live') throw fail(409, 'The hunt has ended.');
  const questions = await Question.find().sort({ order: 1 });
  const q = questions[req.team.current];
  if (!q || String(q._id) !== req.body.questionId) throw fail(409, 'This question has changed. Refresh the page.');
  const text = String(req.body.answer || '').trim();
  if (!text) throw fail(400, 'Please type an answer.');
  if (q.needsPhoto && !req.file) throw fail(400, 'This question needs a photo.');
  await Answer.create({
    team: req.team._id,
    teamName: req.team.name,
    question: q._id,
    questionNumber: req.team.current + 1,
    text,
    photo: req.file ? `/uploads/${req.file.filename}` : '',
    correct: sameText(text, q.answer),
  });
  req.team.current += 1;
  if (req.team.current >= questions.length) req.team.finishedAt = new Date();
  await req.team.save();
  res.json({ ok: true });
});

module.exports = router;
