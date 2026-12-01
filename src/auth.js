const crypto = require('crypto');
const usersDb = require('./db/users');

const COOKIE_NAME = 'wa_session';
const SESSION_DAYS = 7;
const MAX_FAILED_LOGINS = 10;
const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000;

const failedLogins = new Map();

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const candidate = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(candidate, expected);
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'La contraseña debe tener al menos 8 caracteres';
  }
  return null;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function readSessionToken(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE_NAME) return decodeURIComponent(rest.join('='));
  }
  return null;
}

// abre una sesion nueva y deja la cookie en la respuesta
async function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await usersDb.createSession(hashToken(token), userId, SESSION_DAYS);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
  });
}

async function endSession(req, res) {
  const token = readSessionToken(req);
  if (token) await usersDb.deleteSession(hashToken(token));
  res.clearCookie(COOKIE_NAME);
}

// carga req.user a partir de la cookie de sesion
async function loadUser(req, res, next) {
  try {
    const token = readSessionToken(req);
    req.user = token ? await usersDb.getUserBySession(hashToken(token)) : null;
    res.locals.user = req.user;
    next();
  } catch (err) {
    next(err);
  }
}

function wantsJson(req) {
  return req.originalUrl.startsWith('/api/');
}

function requireAuth(req, res, next) {
  if (req.user) return next();
  if (wantsJson(req)) return res.status(401).json({ error: 'Tu sesión expiró, vuelve a iniciar sesión' });
  res.redirect('/login');
}

function requireAdmin(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  if (wantsJson(req)) return res.status(403).json({ error: 'Solo un administrador puede hacer esto' });
  res.redirect('/chats');
}

function isLoginBlocked(ip) {
  const entry = failedLogins.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.firstAt > FAILED_LOGIN_WINDOW_MS) {
    failedLogins.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILED_LOGINS;
}

function registerFailedLogin(ip) {
  const entry = failedLogins.get(ip);
  if (!entry || Date.now() - entry.firstAt > FAILED_LOGIN_WINDOW_MS) {
    failedLogins.set(ip, { count: 1, firstAt: Date.now() });
  } else {
    entry.count += 1;
  }
}

function clearFailedLogins(ip) {
  failedLogins.delete(ip);
}

module.exports = {
  hashPassword,
  verifyPassword,
  validatePassword,
  startSession,
  endSession,
  loadUser,
  requireAuth,
  requireAdmin,
  isLoginBlocked,
  registerFailedLogin,
  clearFailedLogins,
};
