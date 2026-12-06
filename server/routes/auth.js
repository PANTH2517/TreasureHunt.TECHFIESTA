const router = require('express').Router();
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { Team, Staff } = require('../models');
const { HttpError } = require('../helpers');
const { setCookie, requireTeam, requireStaff } = require('../auth');

router.use(rateLimit({ windowMs: 60 * 1000, limit: 120, message: { error: 'Too many attempts. Wait a minute and try again.' } }));

function cleanName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

router.post('/team/register', async (req, res) => {
  const name = cleanName(req.body.name);
  const password = String(req.body.password || '');
  if (name.length < 2 || name.length > 40) throw new HttpError(400, 'Team name must be 2 to 40 characters.');
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');
  let team;
  try {
    team = await Team.create({ name, nameKey: name.toLowerCase(), passwordHash: await bcrypt.hash(password, 10) });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'That team name is already taken.');
    throw err;
  }
  setCookie(res, 'team', { id: team._id, v: team.sessionVersion });
  res.status(201).json({ name: team.name });
});

router.post('/team/login', async (req, res) => {
  const team = await Team.findOne({ nameKey: cleanName(req.body.name).toLowerCase() });
  if (!team || !(await bcrypt.compare(String(req.body.password || ''), team.passwordHash))) {
    throw new HttpError(401, 'Team name or password is incorrect.');
  }
  setCookie(res, 'team', { id: team._id, v: team.sessionVersion });
  res.json({ name: team.name });
});

router.post('/team/logout', (req, res) => {
  res.clearCookie('team');
  res.json({ ok: true });
});

router.get('/team/me', requireTeam, (req, res) => {
  res.json({ name: req.team.name });
});

router.post('/staff/login', async (req, res) => {
  const staff = await Staff.findOne({ username: String(req.body.username || '').trim().toLowerCase() });
  if (!staff || !(await bcrypt.compare(String(req.body.password || ''), staff.passwordHash))) {
    throw new HttpError(401, 'Username or password is incorrect.');
  }
  setCookie(res, 'staff', { id: staff._id });
  res.json({ username: staff.username, role: staff.role });
});

router.post('/staff/logout', (req, res) => {
  res.clearCookie('staff');
  res.json({ ok: true });
});

router.get('/staff/me', requireStaff, (req, res) => {
  res.json({ username: req.staff.username, role: req.staff.role });
});

module.exports = router;
