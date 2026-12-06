const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { Team, Clue, Submission, Evaluation, Settings, AuditLog, Staff } = require('../models');
const { requireStaff, adminOnly } = require('../auth');
const { HttpError, getSettings, activityStatus, audit, computeStandings, toCsv } = require('../helpers');

router.use(requireStaff);

router.get('/overview', async (req, res) => {
  const settings = await getSettings();
  const teams = await Team.find().lean();
  const clues = await Clue.find().sort({ sequence: 1 }).lean();
  const submissions = await Submission.find().lean();
  const count = (list, fn) => list.filter(fn).length;
  const activeClues = clues.filter((c) => c.active).map((c) => String(c._id));
  res.json({
    state: settings.state,
    teams: {
      registered: teams.length,
      active: count(teams, (t) => activityStatus(t.lastActiveAt) === 'active'),
      idle: count(teams, (t) => activityStatus(t.lastActiveAt) === 'idle'),
      disconnected: count(teams, (t) => activityStatus(t.lastActiveAt) === 'disconnected'),
      completed: count(teams, (t) => t.completedAt),
    },
    submissions: {
      total: submissions.length,
      pending: count(submissions, (s) => s.reviewStatus === 'pending'),
      approved: count(submissions, (s) => s.reviewStatus === 'approved'),
      partial: count(submissions, (s) => s.reviewStatus === 'partial'),
      rejected: count(submissions, (s) => s.reviewStatus === 'rejected'),
      textMatch: count(submissions, (s) => s.textCheck === 'match'),
    },
    clues: clues.map((c) => ({
      sequence: c.sequence,
      title: c.title,
      active: c.active,
      teamsOnClue: c.active ? count(teams, (t) => !t.completedAt && t.currentClueIndex === activeClues.indexOf(String(c._id))) : 0,
      submissions: count(submissions, (s) => String(s.clue) === String(c._id)),
    })),
  });
});

router.get('/teams', async (req, res) => {
  const search = String(req.query.search || '').toLowerCase();
  const teams = await Team.find().sort({ nameKey: 1 }).lean();
  const submissions = await Submission.find().select('team').lean();
  res.json(
    teams
      .filter((t) => t.nameKey.includes(search))
      .map((t) => ({
        id: t._id,
        name: t.name,
        status: activityStatus(t.lastActiveAt),
        lastActiveAt: t.lastActiveAt,
        completedClues: t.currentClueIndex,
        completedAt: t.completedAt,
        submissions: submissions.filter((s) => String(s.team) === String(t._id)).length,
      }))
  );
});

router.get('/teams/:id', async (req, res) => {
  const team = await Team.findById(req.params.id).lean();
  if (!team) throw new HttpError(404, 'Team not found');
  const submissions = await Submission.find({ team: team._id }).sort({ submittedAt: 1 }).lean();
  res.json({
    name: team.name,
    status: activityStatus(team.lastActiveAt),
    registeredAt: team.createdAt,
    lastActiveAt: team.lastActiveAt,
    hintsUsed: team.hintsUsed.length,
    submissions,
  });
});

router.post('/teams/:id/reset-password', adminOnly, async (req, res) => {
  const password = String(req.body.password || '');
  if (password.length < 6) throw new HttpError(400, 'New password must be at least 6 characters.');
  const team = await Team.findById(req.params.id);
  if (!team) throw new HttpError(404, 'Team not found');
  team.passwordHash = await bcrypt.hash(password, 10);
  team.sessionVersion += 1;
  await team.save();
  await audit(req.staff, 'team.password_reset', { team: team.name });
  res.json({ ok: true });
});

function clueData(body) {
  if (!body.title || !body.prompt || !body.sequence) throw new HttpError(400, 'Sequence, title and prompt are required.');
  return {
    sequence: Number(body.sequence),
    title: String(body.title).trim(),
    prompt: String(body.prompt).trim(),
    acceptedAnswers: String(body.acceptedAnswers || '').split('\n').map((a) => a.trim()).filter(Boolean),
    points: Number(body.points) || 0,
    hintText: String(body.hintText || '').trim(),
    hintPenalty: Number(body.hintPenalty) || 0,
    photoMode: body.photoMode === 'compulsory' ? 'compulsory' : 'optional',
    active: body.active !== false,
  };
}

async function blockWhileRunning() {
  const settings = await getSettings();
  if (settings.state === 'live' || settings.state === 'paused') {
    throw new HttpError(409, 'Clues cannot be added or deleted while the hunt is running. You can still edit them.');
  }
}

router.get('/clues', async (req, res) => {
  res.json(await Clue.find().sort({ sequence: 1 }).lean());
});

router.post('/clues', adminOnly, async (req, res) => {
  await blockWhileRunning();
  const data = clueData(req.body);
  if (await Clue.exists({ sequence: data.sequence })) throw new HttpError(409, `Sequence ${data.sequence} is already used.`);
  const clue = await Clue.create(data);
  await audit(req.staff, 'clue.create', data);
  res.status(201).json(clue);
});

router.put('/clues/:id', adminOnly, async (req, res) => {
  const data = clueData(req.body);
  if (await Clue.exists({ sequence: data.sequence, _id: { $ne: req.params.id } })) {
    throw new HttpError(409, `Sequence ${data.sequence} is already used.`);
  }
  const before = await Clue.findByIdAndUpdate(req.params.id, data).lean();
  if (!before) throw new HttpError(404, 'Clue not found');
  await audit(req.staff, 'clue.update', { before, after: data });
  res.json({ ok: true });
});

router.delete('/clues/:id', adminOnly, async (req, res) => {
  await blockWhileRunning();
  if (await Submission.exists({ clue: req.params.id })) throw new HttpError(409, 'This clue has submissions. Mark it inactive instead.');
  const clue = await Clue.findByIdAndDelete(req.params.id).lean();
  await audit(req.staff, 'clue.delete', { title: clue && clue.title });
  res.json({ ok: true });
});

router.post('/event/broadcast', adminOnly, async (req, res) => {
  const message = String(req.body.message || '').trim().slice(0, 500);
  await Settings.updateOne({ key: 'event' }, { broadcast: message });
  await audit(req.staff, 'event.broadcast', { message });
  res.json({ ok: true });
});

router.post('/event/:action', adminOnly, async (req, res) => {
  const settings = await getSettings();
  const allowed = { start: ['waiting'], pause: ['live'], resume: ['paused'], end: ['live', 'paused'] };
  const next = { start: 'live', pause: 'paused', resume: 'live', end: 'ended' };
  const action = req.params.action;
  if (!allowed[action]) throw new HttpError(404, 'Unknown action');
  if (!allowed[action].includes(settings.state)) throw new HttpError(409, `Cannot ${action} while the hunt is ${settings.state}.`);
  if (action === 'start' && !(await Clue.exists({ active: true }))) throw new HttpError(409, 'Add at least one clue first.');
  if (action === 'end' && req.body.confirmText !== 'END') throw new HttpError(400, 'Type END to confirm.');

  const update = { state: next[action] };
  if (action === 'start') update.startedAt = new Date();
  if (action === 'end') update.endedAt = new Date();
  await Settings.updateOne({ key: 'event' }, update);
  if (action === 'end') await Submission.updateMany({ locked: false }, { locked: true });
  await audit(req.staff, `event.${action}`, { from: settings.state, to: next[action] });
  res.json({ state: next[action] });
});

router.get('/submissions', async (req, res) => {
  const filter = {};
  if (req.query.clue) filter.clueSequence = Number(req.query.clue);
  if (req.query.status) filter.reviewStatus = req.query.status;
  if (req.query.textCheck) filter.textCheck = req.query.textCheck;
  if (req.query.team) filter.teamName = { $regex: req.query.team.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 20;
  const total = await Submission.countDocuments(filter);
  const items = await Submission.find(filter)
    .sort({ clueSequence: 1, submittedAt: 1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .populate('clue', 'title points photoMode acceptedAnswers')
    .lean();
  res.json({ page, pages: Math.max(1, Math.ceil(total / limit)), total, items });
});

router.post('/submissions/:id/evaluate', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'ended') throw new HttpError(409, 'Judging opens after the hunt has ended.');
  const verdict = req.body.verdict;
  if (!['approved', 'partial', 'rejected'].includes(verdict)) throw new HttpError(400, 'Invalid verdict.');
  const submission = await Submission.findById(req.params.id).populate('clue', 'points');
  if (!submission) throw new HttpError(404, 'Submission not found');
  const max = submission.clue ? submission.clue.points : 0;
  const points = verdict === 'approved' ? max : verdict === 'partial' ? Math.round(max / 2) : 0;
  const notes = String(req.body.notes || '').slice(0, 500);
  await Evaluation.create({ submission: submission._id, reviewerName: req.staff.username, verdict, awardedPoints: points, notes });
  submission.reviewStatus = verdict;
  submission.awardedPoints = points;
  submission.reviewerName = req.staff.username;
  submission.reviewedAt = new Date();
  await submission.save();
  res.json({ ok: true });
});

router.get('/leaderboard', adminOnly, async (req, res) => {
  const settings = await getSettings();
  res.json({ published: settings.leaderboardPublished, state: settings.state, rows: await computeStandings() });
});

router.post('/leaderboard/publish', adminOnly, async (req, res) => {
  const settings = await getSettings();
  const publish = req.body.publish === true;
  if (publish && settings.state !== 'ended') throw new HttpError(409, 'End the hunt before publishing results.');
  await Settings.updateOne({ key: 'event' }, { leaderboardPublished: publish });
  await audit(req.staff, publish ? 'leaderboard.publish' : 'leaderboard.unpublish');
  res.json({ published: publish });
});

router.get('/export/:dataset', adminOnly, async (req, res) => {
  let rows;
  if (req.params.dataset === 'teams') {
    rows = (await Team.find().lean()).map((t) => ({
      name: t.name,
      registeredAt: t.createdAt,
      completedClues: t.currentClueIndex,
      completedAt: t.completedAt,
      hintsUsed: t.hintsUsed.length,
    }));
  } else if (req.params.dataset === 'submissions') {
    rows = (await Submission.find().sort({ clueSequence: 1 }).lean()).map((s) => ({
      team: s.teamName,
      clue: s.clueSequence,
      answer: s.answerText,
      textCheck: s.textCheck,
      photoUrl: s.photoUrl,
      submittedAt: s.submittedAt,
      reviewStatus: s.reviewStatus,
      points: s.awardedPoints,
      reviewer: s.reviewerName,
    }));
  } else if (req.params.dataset === 'standings') {
    rows = await computeStandings();
  } else if (req.params.dataset === 'audit') {
    rows = (await AuditLog.find().sort({ createdAt: 1 }).lean()).map((a) => ({
      time: a.createdAt,
      who: a.actorName,
      action: a.action,
      details: JSON.stringify(a.details),
    }));
  } else {
    throw new HttpError(404, 'Unknown export');
  }
  await audit(req.staff, 'data.export', { dataset: req.params.dataset });
  res.attachment(`paradox-${req.params.dataset}.csv`).type('text/csv').send(toCsv(rows));
});

router.get('/staff', adminOnly, async (req, res) => {
  res.json(await Staff.find().select('username role createdAt').lean());
});

router.post('/staff', adminOnly, async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const role = req.body.role === 'admin' ? 'admin' : 'judge';
  if (username.length < 3) throw new HttpError(400, 'Username must be at least 3 characters.');
  if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters.');
  if (await Staff.exists({ username })) throw new HttpError(409, 'That username already exists.');
  await Staff.create({ username, role, passwordHash: await bcrypt.hash(password, 10) });
  await audit(req.staff, 'staff.create', { username, role });
  res.status(201).json({ ok: true });
});

router.get('/audit', adminOnly, async (req, res) => {
  res.json(await AuditLog.find().sort({ createdAt: -1 }).limit(200).lean());
});

module.exports = router;
