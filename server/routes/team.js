const router = require('express').Router();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { Team, Submission } = require('../models');
const { requireTeam } = require('../auth');
const {
  UPLOAD_DIR,
  cloudinary,
  useCloudinary,
  HttpError,
  checkAnswer,
  getSettings,
  getProgress,
  cloudinarySignature,
  isValidPhotoUrl,
} = require('../helpers');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

router.use(requireTeam);

async function requireLive() {
  const settings = await getSettings();
  if (settings.state === 'paused') throw new HttpError(423, 'The hunt is paused. Submit again when it resumes.');
  if (settings.state === 'ended') throw new HttpError(423, 'The hunt has ended. Submissions are closed.');
  if (settings.state !== 'live') throw new HttpError(423, 'The hunt has not started yet.');
}

function receipt(s) {
  return {
    code: String(s._id).slice(-8).toUpperCase(),
    answerText: s.answerText,
    hasPhoto: Boolean(s.photoUrl),
    submittedAt: s.submittedAt,
    locked: s.locked,
  };
}

router.get('/state', async (req, res) => {
  const team = req.team;
  team.lastActiveAt = new Date();
  await team.save();
  const settings = await getSettings();
  const progress = await getProgress(team._id);
  const result = {
    teamName: team.name,
    state: settings.state,
    broadcast: settings.broadcast,
    leaderboardPublished: settings.leaderboardPublished,
    completed: progress.completed,
    total: progress.total,
    finished: progress.finished,
    clue: null,
    submission: null,
  };
  if (settings.state === 'live' && progress.current) {
    const c = progress.current;
    const hintUsed = team.hintsUsed.some((h) => String(h.clue) === String(c._id));
    result.clue = {
      id: c._id,
      position: progress.position,
      title: c.title,
      prompt: c.prompt,
      points: c.points,
      photoMode: c.photoMode,
      hasHint: Boolean(c.hintText),
      hintPenalty: c.hintPenalty,
      hintText: hintUsed ? c.hintText : null,
    };
    if (progress.currentSubmission) result.submission = receipt(progress.currentSubmission);
  }
  res.json(result);
});

router.post('/submit', async (req, res) => {
  await requireLive();
  const team = req.team;
  const progress = await getProgress(team._id);
  const clue = progress.current;
  if (!clue || String(clue._id) !== req.body.clueId) throw new HttpError(409, 'This is not your current clue. The page will refresh.');
  if (progress.currentSubmission) return res.json(receipt(progress.currentSubmission));

  const answer = String(req.body.answer || '').trim();
  const photoUrl = req.body.photoUrl || null;
  if (!answer) throw new HttpError(400, 'Enter your answer before submitting.');
  if (clue.photoMode === 'compulsory' && !photoUrl) throw new HttpError(400, 'This clue needs a photo.');
  if (photoUrl && !isValidPhotoUrl(photoUrl, team._id)) throw new HttpError(400, 'Photo upload could not be verified. Upload it again.');

  try {
    const submission = await Submission.create({
      team: team._id,
      teamName: team.name,
      clue: clue._id,
      clueSequence: clue.sequence,
      answerText: answer.slice(0, 500),
      textCheck: checkAnswer(answer, clue.acceptedAnswers),
      photoUrl,
    });
    res.status(201).json(receipt(submission));
  } catch (err) {
    if (err.code !== 11000) throw err;
    const existing = await Submission.findOne({ team: team._id, clue: clue._id });
    res.json(receipt(existing));
  }
});

router.post('/next', async (req, res) => {
  await requireLive();
  const team = req.team;
  const submission = await Submission.findOne({ team: team._id, clue: req.body.clueId });
  if (!submission) throw new HttpError(409, 'Submit your answer before moving on.');
  submission.locked = true;
  await submission.save();
  const progress = await getProgress(team._id);
  team.currentClueIndex = progress.completed;
  if (progress.finished && !team.completedAt) team.completedAt = new Date();
  await team.save();
  res.json({ ok: true });
});

router.post('/hint', async (req, res) => {
  await requireLive();
  const team = req.team;
  const progress = await getProgress(team._id);
  const clue = progress.current;
  if (!clue || String(clue._id) !== req.body.clueId || !clue.hintText) throw new HttpError(409, 'No hint available.');
  if (progress.currentSubmission) throw new HttpError(409, 'You already submitted this clue.');
  if (!team.hintsUsed.some((h) => String(h.clue) === String(clue._id))) {
    team.hintsUsed.push({ clue: clue._id, penalty: clue.hintPenalty });
    await team.save();
  }
  res.json({ hintText: clue.hintText });
});

router.get('/history', async (req, res) => {
  const submissions = await Submission.find({ team: req.team._id }).sort({ submittedAt: 1 }).populate('clue', 'title').lean();
  res.json(submissions.map((s) => ({ ...receipt(s), clueTitle: s.clue ? s.clue.title : 'Removed clue' })));
});

router.post('/upload-signature', async (req, res) => {
  await requireLive();
  if (!useCloudinary) return res.json({ mode: 'local' });
  const params = { timestamp: Math.floor(Date.now() / 1000), folder: `paradox-hunt/${req.team._id}` };
  res.json({ mode: 'cloudinary', cloudName: cloudinary.cloudName, apiKey: cloudinary.apiKey, params, signature: cloudinarySignature(params) });
});

router.post('/upload', upload.single('photo'), async (req, res) => {
  await requireLive();
  if (useCloudinary) throw new HttpError(404, 'Not found');
  if (!req.file || !['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) {
    throw new HttpError(400, 'Choose a JPG, PNG or WEBP photo.');
  }
  const isJpeg = req.file.buffer[0] === 0xff && req.file.buffer[1] === 0xd8;
  const isPng = req.file.buffer.toString('hex', 0, 4) === '89504e47';
  const isWebp = req.file.buffer.toString('ascii', 8, 12) === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) throw new HttpError(400, 'That file is not a valid image.');
  const fileName = `${req.team._id}-${crypto.randomBytes(8).toString('hex')}.${isPng ? 'png' : isWebp ? 'webp' : 'jpg'}`;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, fileName), req.file.buffer);
  res.status(201).json({ url: `/uploads/${fileName}` });
});

module.exports = router;
