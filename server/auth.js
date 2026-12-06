const jwt = require('jsonwebtoken');
const { Team, Staff } = require('./models');
const { HttpError } = require('./helpers');

const SECRET = process.env.JWT_SECRET || 'dev-only-secret';
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 24 * 3600 * 1000 };

function setCookie(res, name, payload) {
  res.cookie(name, jwt.sign(payload, SECRET, { expiresIn: '24h' }), cookieOptions);
}

function readCookie(req, name) {
  try {
    return jwt.verify(req.cookies[name], SECRET);
  } catch {
    return null;
  }
}

async function requireTeam(req, res, next) {
  const payload = readCookie(req, 'team');
  const team = payload && (await Team.findById(payload.id));
  if (!team || team.sessionVersion !== payload.v) throw new HttpError(401, 'Please log in again.');
  req.team = team;
  next();
}

async function requireStaff(req, res, next) {
  const payload = readCookie(req, 'staff');
  const staff = payload && (await Staff.findById(payload.id).lean());
  if (!staff) throw new HttpError(401, 'Please log in to the dashboard.');
  req.staff = staff;
  next();
}

function adminOnly(req, res, next) {
  if (req.staff.role !== 'admin') throw new HttpError(403, 'Only admins can do this.');
  next();
}

module.exports = { setCookie, requireTeam, requireStaff, adminOnly };
