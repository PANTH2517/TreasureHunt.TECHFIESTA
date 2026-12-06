require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const { Staff } = require('./models');
const { UPLOAD_DIR, getSettings, computeStandings } = require('./helpers');

const app = express();
app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
        connectSrc: ["'self'", 'https://api.cloudinary.com'],
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
  })
);
app.use(express.json());
app.use(cookieParser());
app.use((req, res, next) => {
  req.body = req.body || {};
  next();
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/team', require('./routes/team'));
app.use('/api/admin', require('./routes/admin'));

app.get('/api/public/event', async (req, res) => {
  const settings = await getSettings();
  res.json({ state: settings.state, leaderboardPublished: settings.leaderboardPublished });
});

app.get('/api/public/leaderboard', async (req, res) => {
  const settings = await getSettings();
  if (!settings.leaderboardPublished) return res.json({ published: false, rows: [] });
  const rows = await computeStandings();
  res.json({ published: true, rows: rows.map((r) => ({ rank: r.rank, teamName: r.teamName, total: r.total })) });
});

app.get('/api/health', (req, res) => {
  res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({ ok: mongoose.connection.readyState === 1 });
});

app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

app.use((err, req, res, next) => {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'Photo is too large.' });
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid id' });
  console.error(err);
  res.status(500).json({ error: 'Server error. Please try again.' });
});

async function start(mongoUri = process.env.MONGODB_URI) {
  await mongoose.connect(mongoUri);
  await getSettings();
  const { ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
  if (ADMIN_USERNAME && ADMIN_PASSWORD && !(await Staff.exists({}))) {
    await Staff.create({ username: ADMIN_USERNAME.toLowerCase(), role: 'admin', passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10) });
    console.log(`Created admin account "${ADMIN_USERNAME}"`);
  }
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`PARADOX Treasure Hunt running on http://localhost:${port}`));
}

if (require.main === module) start();

module.exports = { start };
