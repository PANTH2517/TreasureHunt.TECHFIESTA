const router = require('express').Router();
const { Team, Question, Answer, Drop } = require('../models');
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
  phaseOf,
  reached,
  stationClockOf,
  stationFor,
  shiftTimes,
  finishHunt,
  getQuestions,
  questionsChanged,
  getDrops,
  dropsChanged,
  assignPaths,
  hasAnswer,
  teamsChanged,
  answersChanged,
  setCookie,
  readCookie,
  leaderboard,
  openReviews,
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

function setupProblems(settings, questions) {
  const problems = [];
  settings.locations.forEach((name, i) => {
    const paths = [...questions.paths.values()].filter((p) => p.location === i + 1);
    if (!paths.length) problems.push(`${name}: no path has any clues.`);
    if (!questions.tasks.has(i + 1)) problems.push(`${name}: no location task is set.`);
  });
  return problems;
}

router.get('/status', async (req, res) => {
  const settings = await getSettings();
  const questions = await getQuestions();
  const { main, finals, tasks } = questions;
  const empty = [...main, ...finals].filter((q) => !hasAnswer(q.answer)).length;
  const warnings = setupProblems(settings, questions);
  if (!finals.length) warnings.push('Round 3 has no clues.');
  if (finals.some((q) => /^DRAFT/i.test(q.text))) warnings.push('Round 3 still has DRAFT clues. Put the real clues in before the event.');
  if (empty) warnings.push(`${empty} ${empty === 1 ? 'clue has' : 'clues have'} no expected answer, so any typed answer is accepted.`);
  const longest = Math.max(0, ...[...questions.paths.values()].map((p) => p.clues.length));
  if (settings.huntMinutes < longest * settings.questionMinutes) warnings.push(`Round 1 (${settings.huntMinutes} min) is shorter than ${longest} clues × ${settings.questionMinutes} min, so slow teams may not reach their task.`);
  const answers = await Answer.countDocuments({});
  if (phaseOf(settings) === 'waiting' && answers) warnings.push('There are answers from an earlier run. Press "Restart hunt (testing)" before you start.');
  res.json({
    questionMinutes: settings.questionMinutes || 15,
    mainCount: main.length,
    pathCount: questions.paths.size,
    taskCount: tasks.size,
    finalCount: finals.length,
    warnings,
    state: settings.state,
    phase: phaseOf(settings),
    published: settings.published,
    teams: await Team.estimatedDocumentCount(),
    answers,
    pending: await Answer.countDocuments({ task: true, status: 'pending' }),
    bonusEvery: settings.bonusEvery,
    bonusPoints: settings.bonusPoints,
    bonusMinutes: settings.bonusMinutes,
    huntMinutes: settings.huntMinutes,
    clock: clockOf(settings),
    locations: settings.locations,
    stations: settings.stations,
    perLocation: settings.perLocation,
    finalists: settings.finalists,
    stationMinutes: settings.stationMinutes,
    rotation: settings.rotation,
    stationSeconds: stationClockOf(settings),
    mystery: settings.mystery,
    treasure: settings.treasure,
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

const FINISH_FIRST = 'Resume the hunt first.';

async function startRoundOne(settings) {
  const problems = setupProblems(settings, await getQuestions());
  if (problems.length) throw fail(409, `Round 1 is not ready. ${problems.join(' ')}`);
  if (await Answer.exists({})) throw fail(409, 'There are answers from an earlier run. Press "Restart hunt (testing)" first.');
  await Team.updateMany({}, { $unset: { current: '', shownAt: '', currentBonus: '', location: '', path: '' } });
  await assignPaths();
  await updateSettings({ clockStart: new Date(), phase: 'r1' });
  await logDecision('Round 1 started', '', '');
}

async function announceRoundTwo(settings) {
  answersChanged();
  const waiting = await openReviews(settings);
  if (waiting.length) throw fail(409, `${waiting.length} location ${waiting.length === 1 ? 'task is' : 'tasks are'} still waiting to be checked and could change who qualifies. Check them in the Task Check tab first.`);
  const rows = (await leaderboard()).filter((r) => r.qualified);
  if (!rows.length) throw fail(409, 'No team qualified: no location task was accepted.');
  const count = settings.stations.length;
  if (!count) throw fail(409, 'Set the challenge stations first.');
  const sorted = [...rows].sort((a, b) => a.spot - b.spot || a.location - b.location);
  const ops = sorted.map((r, i) => {
    const lap = Math.floor(i / count);
    return { updateOne: { filter: { _id: r.id }, update: { group: ((i + lap) % count) + 1 } } };
  });
  await Team.updateMany({}, { $unset: { group: '', scores: '' } });
  await Team.bulkWrite(ops);
  await updateSettings({ phase: 'ready2', rotation: 0, rotationAt: null });
  await logDecision('Round 2 teams announced', `${rows.length} teams`, '');
}

async function announceFinalists() {
  answersChanged();
  const rows = (await leaderboard()).filter((r) => r.qualified);
  const missing = rows.filter((r) => r.scored < r.scores.length);
  if (missing.length) throw fail(409, `${missing.length} ${missing.length === 1 ? 'team has' : 'teams have'} missing station points: ${missing.slice(0, 5).map((r) => r.name).join(', ')}${missing.length > 5 ? '…' : ''}. Enter 0 if a team missed a station.`);
  const top = rows.filter((r) => r.finalist);
  if (!top.length) throw fail(409, 'No team is left for the final.');
  await updateSettings({ phase: 'ready3' });
  await logDecision('Finalists announced', top.map((r) => r.name).join(', '), '');
}

const NEXT_STEP = {
  waiting: startRoundOne,
  r1: async () => {
    await finishHunt('main');
    await logDecision('Round 1 closed', '', '');
  },
  check1: announceRoundTwo,
  ready2: async () => {
    await updateSettings({ phase: 'r2', rotation: 0, rotationAt: new Date() });
    await logDecision('Round 2 started', '', '');
  },
  r2: async () => {
    await updateSettings({ phase: 'check2' });
    await logDecision('Round 2 closed', '', '');
  },
  check2: announceFinalists,
  ready3: async () => {
    if (!(await getQuestions()).finals.length) throw fail(409, 'Round 3 has no clues. Add them in Add Question (Use in hunt: Round 3 clue).');
    await updateSettings({ phase: 'r3', finalStartedAt: new Date() });
    await logDecision('Round 3 started', '', '');
  },
  r3: async () => {
    await updateSettings({ phase: 'treasure' });
    await logDecision('Final clue released', '', '');
  },
  treasure: async () => {
    if (!(await leaderboard()).some((r) => r.place === 1)) throw fail(409, 'Save the winner first.');
    await finishHunt('all');
    await logDecision('Hunt ended', '', '');
  },
};

let stepping = false;

router.post('/next', async (req, res) => {
  if (stepping) throw fail(409, 'The last step is still being saved. Try again in a moment.');
  stepping = true;
  try {
    const settings = await getSettings();
    const phase = phaseOf(settings);
    if (phase === 'over') throw fail(409, 'The hunt has already ended.');
    if (req.body.from !== phase) throw fail(409, 'The hunt has already moved on. The page is now up to date.');
    if (settings.state !== 'live') throw fail(409, FINISH_FIRST);
    await NEXT_STEP[phase](settings);
    teamsChanged();
  } finally {
    stepping = false;
  }
  res.json({ ok: true, phase: phaseOf(await getSettings()) });
});

router.post('/clock/start', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'live') throw fail(409, 'The hunt must not be paused or ended to start it.');
  if (phaseOf(settings) !== 'waiting') throw fail(409, 'The hunt has already started.');
  await startRoundOne(settings);
  res.json({ ok: true });
});

router.post('/rotation', async (req, res) => {
  const settings = await getSettings();
  if (phaseOf(settings) !== 'r2') throw fail(409, 'Round 2 is not running.');
  if (settings.state !== 'live') throw fail(409, FINISH_FIRST);
  if (Number(req.body.from) !== settings.rotation) throw fail(409, 'The stations have already moved on.');
  if (settings.rotation >= settings.stations.length - 1) throw fail(409, 'This is the last station. Close Round 2 when it is done.');
  await updateSettings({ rotation: settings.rotation + 1, rotationAt: new Date() });
  await logDecision(`Moved to station ${settings.rotation + 2} of ${settings.stations.length}`, '', '');
  res.json({ ok: true });
});

router.post('/scores', async (req, res) => {
  const settings = await getSettings();
  if (!['ready2', 'r2', 'check2'].includes(phaseOf(settings))) throw fail(409, 'Points can only be entered during Round 2, until the finalists are announced.');
  const station = Number(req.body.station);
  const clear = req.body.points === '' || req.body.points === null;
  const points = Number(req.body.points);
  if (!Number.isInteger(station) || station < 0 || station >= settings.stations.length) throw fail(400, 'Unknown station.');
  if (!clear && (!Number.isInteger(points) || points < 0 || points > 1000)) throw fail(400, 'Points must be a whole number from 0 to 1000.');
  const saved = await Team.updateOne({ _id: req.body.team, group: { $gt: 0 } }, clear ? { $unset: { [`scores.${station}`]: '' } } : { $set: { [`scores.${station}`]: points } });
  if (!saved.matchedCount) throw fail(404, 'That team is not in Round 2.');
  answersChanged();
  res.json({ ok: true });
});

router.post('/places', async (req, res) => {
  const settings = await getSettings();
  if (!reached(settings, 'treasure')) throw fail(409, 'Release the final clue first.');
  const ids = [req.body.first, req.body.second, req.body.third].map((id) => String(id || ''));
  if (!ids[0]) throw fail(400, 'Pick the winning team.');
  if (ids[2] && !ids[1]) throw fail(400, 'Pick the second place before the third.');
  const used = ids.filter(Boolean);
  if (new Set(used).size !== used.length) throw fail(400, 'A team can only have one place.');
  answersChanged();
  const finalists = new Map((await leaderboard()).filter((r) => r.finalist).map((r) => [String(r.id), r.name]));
  if (used.some((id) => !finalists.has(id))) throw fail(400, 'Only finalists can get a place.');
  await Team.updateMany({}, { $unset: { place: '' } });
  await Team.bulkWrite(used.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { place: i + 1 } } })));
  teamsChanged();
  await logDecision('Places saved', used.map((id, i) => `${i + 1}. ${finalists.get(id)}`).join(', '), '');
  res.json({ ok: true });
});

router.post('/competition', async (req, res) => {
  const whole = (value, min, max, message) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) throw fail(400, message);
    return n;
  };
  const settings = await getSettings();
  const change = {
    questionMinutes: whole(req.body.questionMinutes, 1, 120, 'Time per clue must be a whole number of minutes, from 1 to 120.'),
    perLocation: whole(req.body.perLocation, 1, 200, 'Teams per location must be a whole number from 1 to 200.'),
    finalists: whole(req.body.finalists, 1, 200, 'Finalists must be a whole number from 1 to 200.'),
    stationMinutes: whole(req.body.stationMinutes, 1, 60, 'Time per station must be a whole number of minutes, from 1 to 60.'),
  };
  if (reached(settings, 'ready2') && change.perLocation !== settings.perLocation) throw fail(409, 'The Round 2 teams are already announced.');
  if (reached(settings, 'ready3') && change.finalists !== settings.finalists) throw fail(409, 'The finalists are already announced.');
  await updateSettings(change);
  res.json({ ok: true });
});

router.post('/texts', async (req, res) => {
  const settings = await getSettings();
  const clean = (value, max) => String(value || '').trim().slice(0, max);
  const locations = (Array.isArray(req.body.locations) ? req.body.locations : []).map((x) => clean(x, 80));
  const stations = (Array.isArray(req.body.stations) ? req.body.stations : []).map((s) => ({ name: clean(s && s.name, 60), about: clean(s && s.about, 300) }));
  if (locations.length !== settings.locations.length || locations.some((x) => !x)) throw fail(400, 'Every location needs a name.');
  if (stations.length !== settings.stations.length || stations.some((s) => !s.name)) throw fail(400, 'Every station needs a name.');
  const mystery = clean(req.body.mystery, 2000);
  const treasure = clean(req.body.treasure, 2000);
  if (!mystery || !treasure) throw fail(400, 'The mystery message and the final clue cannot be empty.');
  await updateSettings({ locations, stations, mystery, treasure });
  res.json({ ok: true });
});

router.get('/tasks', async (req, res) => {
  const settings = await getSettings();
  const rows = new Map((await leaderboard()).map((r) => [String(r.id), r]));
  const tasks = await Answer.find({ task: true }).sort({ sentAt: 1 }).lean();
  res.json({
    open: ['r1', 'check1'].includes(phaseOf(settings)),
    perLocation: settings.perLocation,
    locations: settings.locations,
    tasks: tasks
      .filter((a) => rows.has(String(a.team)))
      .map((a) => {
        const r = rows.get(String(a.team));
        return { id: a._id, team: r.name, location: r.location, status: a.status, photo: a.photo, video: a.video, text: a.text, note: a.note, tries: a.tries, sentAt: a.sentAt, spot: a.status === 'accepted' ? r.spot : null, qualified: r.qualified, disqualified: r.disqualified };
      }),
  });
});

router.get('/drops', async (req, res) => {
  const counts = await Team.aggregate([{ $unwind: '$bonus' }, { $group: { _id: '$bonus.drop', n: { $sum: 1 } } }]);
  const solved = new Map(counts.map((c) => [c._id, c.n]));
  res.json((await getDrops()).map((d) => ({ ...d, solved: solved.get(String(d._id)) || 0 })));
});

function dropData(body) {
  const text = String(body.text || '').trim().slice(0, 1000);
  const kind = body.kind === 'bonus' ? 'bonus' : 'hint';
  const answer = String(body.answer || '').trim();
  const points = Number(body.points);
  if (!text) throw fail(400, 'Please type the mystery clue.');
  if (kind === 'hint') return { kind, text, answer: '', points: 0 };
  if (!hasAnswer(answer)) throw fail(400, 'A bonus clue needs an expected answer.');
  if (!Number.isInteger(points) || points < 1 || points > 1000) throw fail(400, 'Bonus points must be a whole number from 1 to 1000.');
  return { kind, text, answer, points };
}

router.post('/drops', async (req, res) => {
  await Drop.create(dropData(req.body));
  dropsChanged();
  res.json({ ok: true });
});

router.post('/drops/shuffle', async (req, res) => {
  const settings = await getSettings();
  if (phaseOf(settings) !== 'r1' || settings.state !== 'live') throw fail(409, 'Mystery clues can only be released while Round 1 is running.');
  const now = Date.now();
  const waiting = (await getDrops()).filter((d) => !d.releaseAt || new Date(d.releaseAt).getTime() > now);
  if (!waiting.length) throw fail(409, 'All mystery clues are already released.');
  const span = clockOf(settings).left * 1000 * 0.8;
  await Drop.bulkWrite(waiting.map((d) => ({ updateOne: { filter: { _id: d._id }, update: { releaseAt: new Date(now + Math.random() * span) } } })));
  dropsChanged();
  await logDecision('Mystery clues set to appear at random times', `${waiting.length} clues`, '');
  res.json({ ok: true, count: waiting.length });
});

router.post('/drops/:id/release', async (req, res) => {
  const settings = await getSettings();
  if (phaseOf(settings) !== 'r1' || settings.state !== 'live') throw fail(409, 'Mystery clues can only be released while Round 1 is running.');
  const drop = await Drop.findOneAndUpdate({ _id: req.params.id, $or: [{ releaseAt: null }, { releaseAt: { $gt: new Date() } }] }, { releaseAt: new Date() });
  dropsChanged();
  if (!drop) throw fail(409, 'That mystery clue is already released.');
  await logDecision('Mystery clue released', '', drop.text.slice(0, 80));
  res.json({ ok: true });
});

router.put('/drops/:id', async (req, res) => {
  await Drop.updateOne({ _id: req.params.id }, dropData(req.body));
  dropsChanged();
  res.json({ ok: true });
});

router.delete('/drops/:id', async (req, res) => {
  await Drop.deleteOne({ _id: req.params.id });
  dropsChanged();
  res.json({ ok: true });
});

async function logDecision(action, team, reason) {
  await updateSettings({ $push: { audit: { at: new Date(), action, team, reason: reason || '' } } });
}

router.get('/competition', async (req, res) => {
  const settings = await getSettings();
  const rows = await leaderboard();
  const count = settings.stations.length;
  res.json({
    phase: phaseOf(settings),
    reached: { ready2: reached(settings, 'ready2'), ready3: reached(settings, 'ready3'), treasure: reached(settings, 'treasure') },
    rows: rows.map((r) => ({ ...r, station: r.group && count ? stationFor(r.group, settings.rotation, count) : null, mobile: undefined, email: undefined })),
    audit: [...(settings.audit || [])].reverse(),
  });
});

function throughNow(settings, rows) {
  if (reached(settings, 'ready3')) return rows.filter((r) => r.finalist);
  return phaseOf(settings) === 'check1' ? rows.filter((r) => r.qualified) : [];
}

router.post('/teams/:id/disqualify', async (req, res) => {
  const reason = String(req.body.reason || '').trim().slice(0, 200);
  if (!reason) throw fail(400, 'Please type a reason for the disqualification.');
  const team = await Team.findById(req.params.id, 'name disqualified').lean();
  if (!team) throw fail(404, 'Team not found.');
  if (team.disqualified) throw fail(409, 'That team is already disqualified.');
  const settings = await getSettings();
  const before = new Set(throughNow(settings, await leaderboard()).map((r) => String(r.id)));
  await Team.updateOne({ _id: team._id }, { $set: { disqualified: true, dqReason: reason, dqAt: new Date() }, $unset: { place: '' } });
  teamsChanged(team._id);
  await logDecision('Disqualified', team.name, reason);
  const moved = throughNow(settings, await leaderboard()).filter((r) => !before.has(String(r.id)));
  for (const r of moved) await logDecision('Moved up', r.name, `Replaces ${team.name}`);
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
  if (phaseOf(settings) === 'waiting') throw fail(409, 'The hunt has not started yet.');
  await updateSettings({ state: 'paused', pausedAt: new Date() });
  res.json({ ok: true });
});

router.post('/resume', async (req, res) => {
  const settings = await getSettings();
  if (settings.state !== 'paused') throw fail(409, 'The hunt is not paused.');
  const pausedFor = settings.pausedAt ? Date.now() - new Date(settings.pausedAt).getTime() : 0;
  const change = { state: 'live', pausedAt: null, ...(settings.pausedAt ? await shiftTimes(settings, pausedFor) : {}) };
  teamsChanged();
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
      $unset: { current: '', shownAt: '', currentBonus: '', seed: '', finishedAt: '', draftQuestion: '', draftAt: '', finalAt: '', finalSeconds: '', mainSeconds: '', location: '', path: '', group: '', scores: '', bonus: '', place: '', dqReason: '', dqAt: '' },
    }
  );
  teamsChanged();
  await Drop.updateMany({}, { $unset: { releaseAt: '' } });
  dropsChanged();
  await updateSettings({ phase: 'waiting', rotation: 0, rotationAt: null, state: 'live', published: false, pausedAt: null, clockStart: null, endedAt: null, mainClosedAt: null, finalStartedAt: null, refreshAt: Date.now(), audit: [] });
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
    role: ['main', 'task', 'final', 'off'].includes(req.body.role) ? req.body.role : 'off',
    location: 0,
    path: 0,
    step: 0,
  };
  const settings = await getSettings();
  const whole = (value, max, message) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > max) throw fail(400, message);
    return n;
  };
  if (data.role === 'main' || data.role === 'task') data.location = whole(req.body.location, settings.locations.length, 'Please pick a location.');
  if (data.role === 'main') data.path = whole(req.body.path, 9, 'Path must be a whole number from 1 to 9.');
  if (data.role === 'main' || data.role === 'final') data.step = whole(req.body.step, 20, 'Clue number must be a whole number from 1 to 20.');
  if (data.role === 'task') data.answerType = 'photo';
  if (req.file) data.image = await saveImage(req.file);
  else if (req.body.removeImage === 'true') data.image = '';
  return data;
}

async function oneTask(id, data) {
  if (data.role === 'task') await Question.updateMany({ role: 'task', location: data.location, _id: { $ne: id } }, { role: 'off', location: 0 });
  questionsChanged();
  teamsChanged();
}

router.post('/questions', upload.single('image'), async (req, res) => {
  const data = await questionData(req);
  const last = await Question.findOne().sort({ order: -1 });
  const q = await Question.create({ ...data, order: last ? last.order + 1 : 1 });
  await oneTask(q._id, data);
  res.json({ ok: true });
});

router.put('/questions/:id', upload.single('image'), async (req, res) => {
  const data = await questionData(req);
  await Question.updateOne({ _id: req.params.id }, data);
  await oneTask(req.params.id, data);
  res.json({ ok: true });
});

router.post('/questions/delete-unused', async (req, res) => {
  const unused = await Question.find({ role: { $nin: ['main', 'task', 'final'] } }, '_id').lean();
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
  rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  res.json(rows.map((r) => ({ id: r.id, name: r.name, leader: r.leader, mobile: r.mobile, email: r.email, locationName: r.locationName, path: r.path, solved: r.solved, missed: r.missed, answered: r.answered, task: r.task, total: r.clues, points: r.total, qualified: r.qualified, finalist: r.finalist, place: r.place, disqualified: r.disqualified })));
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
  const { status } = req.body;
  if (!['pending', 'accepted', 'rejected'].includes(status)) throw fail(400, 'Unknown status.');
  const answer = await Answer.findById(req.params.id, 'team task sentAt').lean();
  if (!answer) throw fail(404, 'Answer not found.');
  const filter = { _id: answer._id };
  if (answer.task) {
    if (!['r1', 'check1'].includes(phaseOf(await getSettings()))) throw fail(409, 'The Round 2 teams are already announced, so tasks can no longer be changed.');
    if (req.body.sentAt) filter.sentAt = new Date(req.body.sentAt);
  }
  const saved = await Answer.updateOne(filter, { status, note: status === 'rejected' ? String(req.body.note || '').trim().slice(0, 200) : '' });
  if (!saved.matchedCount) throw fail(409, 'This team has just sent a new photo or video. Please look at the new one.');
  teamsChanged(answer.team);
  res.json({ ok: true });
});

router.get('/leaderboard', async (req, res) => {
  res.json(await leaderboard());
});

module.exports = router;
