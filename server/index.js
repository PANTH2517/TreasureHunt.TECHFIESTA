require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const { Team, Question } = require('./models');
const { UPLOADS, getSettings, leaderboard } = require('./common');

fs.mkdirSync(UPLOADS, { recursive: true });

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use((req, res, next) => {
  req.body = req.body || {};
  next();
});

app.use('/api/team', require('./routes/team'));
app.use('/api/admin', require('./routes/admin'));

app.get('/api/leaderboard', async (req, res) => {
  const settings = await getSettings();
  const rows = settings.published ? await leaderboard() : [];
  res.json({ published: settings.published, rows: rows.map((r) => ({ rank: r.rank, name: r.name, score: r.score, solved: r.solved })) });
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

async function start(uri) {
  await mongoose.connect(uri || process.env.MONGODB_URI);
  await getSettings();
  await Question.collection.updateMany({ answerType: { $exists: false }, needsPhoto: true }, { $set: { answerType: 'photo' } });
  await Question.collection.updateMany({ answerType: { $exists: false } }, { $set: { answerType: 'any' } });
  await Question.collection.updateMany({}, { $unset: { needsPhoto: '', bonus: '', bonusPoints: '', bonusMinutes: '' } });
  if (!(await Team.exists({}))) {
    for (const t of require('./teams')) {
      await Team.create({ name: t.name, nameKey: t.name.toLowerCase(), passwordHash: await bcrypt.hash(t.password, 10) });
    }
  }
  if (!(await Question.exists({}))) {
    await Question.insertMany(require('./questions').map((q, i) => ({ ...q, order: i + 1 })));
  }
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Treasure Hunt running at http://localhost:${port}`));
}

if (require.main === module) start();

module.exports = { start };
