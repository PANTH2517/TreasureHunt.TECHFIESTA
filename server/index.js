require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const { Team, Question, Drop } = require('./models');
const hunt = require('./hunt');
const { UPLOADS, getSettings, updateSettings, reached, leaderboard, cloudinary, readCookie } = require('./common');
const { mailServices } = require('./mail');

fs.mkdirSync(UPLOADS, { recursive: true });

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use(cookieParser());
app.use((req, res, next) => {
  req.body = req.body || {};
  next();
});

app.use('/api/team', require('./routes/team'));
app.use('/api/admin', require('./routes/admin'));

app.get('/api/health', (req, res) => {
  const ok = mongoose.connection.readyState === 1;
  res.status(ok ? 200 : 503).json({ ok });
});

app.get('/api/leaderboard', async (req, res) => {
  const settings = await getSettings();
  const me = readCookie(req, 'team');
  const show = { r1: settings.published && reached(settings, 'ready2'), r2: settings.published && reached(settings, 'ready3'), r3: settings.published && reached(settings, 'treasure') };
  const rows = show.r1 ? await leaderboard() : [];
  const mine = (r) => Boolean(me && String(r.id) === String(me.id));
  res.json({
    published: show.r1,
    loggedIn: Boolean(me),
    locations: settings.locations,
    round1: rows.filter((r) => r.group).sort((a, b) => a.location - b.location || a.sentAt - b.sentAt).map((r) => ({ name: r.name, location: r.location, time: r.time, disqualified: r.disqualified, me: mine(r) })),
    round2: show.r2 ? rows.filter((r) => r.rank2).sort((a, b) => a.rank2 - b.rank2).map((r) => ({ name: r.name, rank: r.rank2, points: r.total, finalist: r.finalist, me: mine(r) })) : null,
    final: show.r3 ? rows.filter((r) => r.place).sort((a, b) => a.place - b.place).map((r) => ({ name: r.name, place: r.place, me: mine(r) })) : null,
  });
});

app.use((req, res, next) => {
  if (req.method === 'GET' && req.path.length > 1 && req.path.endsWith('/')) return res.redirect(req.path.slice(0, -1));
  next();
});

app.use('/uploads', express.static(UPLOADS));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'Photo is too big. Maximum is 10 MB.' });
  if (err.code === 11000) return res.status(409).json({ error: 'This answer was already sent.' });
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Please try again.' });
});

function checkSettings(uri) {
  const missing = [];
  if (!uri) missing.push('MONGODB_URI');
  if (!process.env.ADMIN_PASSWORD) missing.push('ADMIN_PASSWORD');
  if (process.env.NODE_ENV === 'production' && (process.env.JWT_SECRET || '').length < 16) missing.push('JWT_SECRET (at least 16 characters)');
  if (missing.length) throw new Error('Missing settings: ' + missing.join(', '));
  const mail = mailServices();
  if (mail.length) console.log(`Login code emails go through: ${mail.join(', then ')}`);
  else if (process.env.NODE_ENV === 'production') console.warn('No email service is set up. Teams cannot get login codes by email; use "Show login code" in Team Management.');
  else console.log('No email service set up: login codes are printed here instead of emailed.');
  if (process.env.CLOUDINARY_URL) cloudinary();
  else if (process.env.NODE_ENV === 'production') console.warn('CLOUDINARY_URL is not set. Photos are saved on the server disk and are lost when it restarts.');
}

async function start(uri) {
  uri = uri || process.env.MONGODB_URI;
  checkSettings(uri);
  await mongoose.connect(uri);
  await getSettings();
  await Question.collection.updateMany({ answerType: { $exists: false }, needsPhoto: true }, { $set: { answerType: 'photo' } });
  await Question.collection.updateMany({ answerType: { $exists: false } }, { $set: { answerType: 'any' } });
  await Question.collection.updateMany({}, { $unset: { needsPhoto: '', bonus: '', bonusPoints: '', bonusMinutes: '' } });
  if (process.env.NODE_ENV !== 'production' && !(await Team.exists({}))) {
    for (const t of require('./teams')) {
      await Team.create({ name: t.name, nameKey: t.name.toLowerCase(), leader: t.leader, mobile: t.mobile, email: t.email });
    }
  }
  if (!(await Question.exists({ location: { $gt: 0 } }))) {
    const old = await Question.updateMany({ role: { $in: ['main', 'final'] } }, { role: 'off' });
    const last = await Question.findOne().sort({ order: -1 }).lean();
    const from = last ? last.order : 0;
    await Question.insertMany([...hunt.clues, ...hunt.tasks, ...hunt.finals].map((q, i) => ({ points: 10, ...q, order: from + i + 1 })));
    if (!(await Drop.exists({}))) await Drop.insertMany(hunt.drops);
    console.log(`Added the 3-round draft clues, tasks and mystery clues from server/hunt.js.${old.modifiedCount ? ` ${old.modifiedCount} clues of the old format are now "Not used".` : ''}`);
  }
  const settings = await getSettings();
  if (!settings.locations.length) {
    const change = { locations: hunt.locations, stations: hunt.stations, mystery: hunt.mystery, treasure: hunt.treasure };
    if (settings.phase === 'waiting' && settings.clockStart) Object.assign(change, { clockStart: null, mainClosedAt: null, finalStartedAt: null, endedAt: null, pausedAt: null, state: 'live', published: false });
    await updateSettings(change);
  }
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Treasure Hunt running at http://localhost:${port}`));
  setInterval(() => getSettings().catch((err) => console.error(err)), 5000);
}

if (require.main === module) start();

module.exports = { start };
