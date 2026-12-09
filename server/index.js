require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const { Team, Question } = require('./models');
const { UPLOADS, getSettings, leaderboard, cloudinary, readCookie } = require('./common');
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
  const rows = settings.published ? await leaderboard() : [];
  const me = readCookie(req, 'team');
  res.json({
    published: settings.published,
    loggedIn: Boolean(me),
    rows: rows.map((r) => ({ rank: r.rank, name: r.name, score: r.score, solved: r.solved, me: Boolean(me && String(r.id) === String(me.id)) })),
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
  if (!(await Question.exists({}))) {
    await Question.insertMany(require('./questions').map((q, i) => ({ ...q, order: i + 1 })));
  }
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Treasure Hunt running at http://localhost:${port}`));
  setInterval(() => getSettings().catch((err) => console.error(err)), 5000);
}

if (require.main === module) start();

module.exports = { start };
