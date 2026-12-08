const express = require('express');
const contactsDb = require('../db/contacts');
const messagesDb = require('../db/messages');
const workersDb = require('../db/workers');
const catalogDb = require('../db/catalog');
const usersDb = require('../db/users');
const config = require('../config');
const auth = require('../auth');
const availability = require('../appointments/availability');
const business = require('../business');
const { getStatus, getQr } = require('../whatsapp/state');
const { qrToDataUrl } = require('../whatsapp/qr');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();
let setupDone = false;

// mientras no exista ningun usuario, todo lleva a la configuracion inicial
router.use(asyncHandler(async (req, res, next) => {
  if (!setupDone) setupDone = (await usersDb.countUsers()) > 0;
  if (!setupDone && req.path !== '/setup') return res.redirect('/setup');
  res.locals.currentPath = req.path;
  res.locals.alertCount = req.user ? await contactsDb.countNeedsAttention() : 0;
  res.locals.whatsappStatus = getStatus();
  next();
}));

function requireWhatsappConnected(req, res, next) {
  if (getStatus() !== 'open') return res.redirect('/whatsapp');
  next();
}

router.get('/setup', (req, res) => {
  if (setupDone) return res.redirect('/login');
  res.render('setup', { error: null, values: {} });
});

router.post('/setup', asyncHandler(async (req, res) => {
  if (setupDone) return res.redirect('/login');
  const name = (req.body.name || '').trim();
  const username = (req.body.username || '').trim();
  const password = req.body.password || '';
  const values = { name, username };

  const passwordError = auth.validatePassword(password);
  if (!name || !username) return res.status(400).render('setup', { error: 'Escribe tu nombre y un usuario', values });
  if (passwordError) return res.status(400).render('setup', { error: passwordError, values });
  if (password !== req.body.password_confirm) return res.status(400).render('setup', { error: 'Las contraseñas no coinciden', values });

  const user = await usersDb.createUser({ username, name, passwordHash: auth.hashPassword(password), role: 'admin' });
  setupDone = true;
  await auth.startSession(req, res, user.id);
  res.redirect('/whatsapp');
}));

router.get('/login', (req, res) => {
  if (req.user) return res.redirect('/chats');
  res.render('login', { error: null, username: '' });
});

router.post('/login', asyncHandler(async (req, res) => {
  const username = (req.body.username || '').trim();
  const password = req.body.password || '';

  if (auth.isLoginBlocked(req.ip)) {
    return res.status(429).render('login', { error: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.', username });
  }

  const user = username ? await usersDb.getUserWithPasswordByUsername(username) : null;
  if (!user || !user.active || !auth.verifyPassword(password, user.password_hash)) {
    auth.registerFailedLogin(req.ip);
    return res.status(401).render('login', { error: 'Usuario o contraseña incorrectos', username });
  }

  auth.clearFailedLogins(req.ip);
  await auth.startSession(req, res, user.id);
  res.redirect('/chats');
}));

router.post('/logout', asyncHandler(async (req, res) => {
  await auth.endSession(req, res);
  res.redirect('/login');
}));

router.use(auth.requireAuth);

router.get('/', (req, res) => res.redirect('/chats'));

router.get('/whatsapp', asyncHandler(async (req, res) => {
  if (getStatus() === 'open') return res.redirect('/chats');
  const status = getStatus();
  const qr = getQr();
  res.render('whatsapp', { status, qrDataUrl: qr ? await qrToDataUrl(qr) : null });
}));

router.get('/chats', requireWhatsappConnected, asyncHandler(async (req, res) => {
  const contacts = await contactsDb.listContacts();
  res.render('chats', { contacts });
}));

router.get('/chats/:id', requireWhatsappConnected, asyncHandler(async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).send('Chat no encontrado');
  const messages = await messagesDb.listMessagesForContact(contact.id, 50);
  res.render('chat', { contact, messages });
}));

router.get('/calendar', requireWhatsappConnected, (req, res) => {
  res.render('calendar', { businessTz: config.businessTz });
});

router.get('/workers', auth.requireAdmin, asyncHandler(async (req, res) => {
  const [workers, businessHours] = await Promise.all([workersDb.listWorkers(), availability.getBusinessHours()]);
  res.render('workers', { workers, businessHours });
}));

router.get('/catalog', auth.requireAdmin, asyncHandler(async (req, res) => {
  const items = await catalogDb.listCatalogItems();
  res.render('catalog', { items });
}));

router.get('/schedule', auth.requireAdmin, asyncHandler(async (req, res) => {
  const [businessHours, holidays] = await Promise.all([availability.getBusinessHours(), availability.getHolidays()]);
  res.render('schedule', { businessHours, holidays });
}));

router.get('/business', auth.requireAdmin, asyncHandler(async (req, res) => {
  const [profile, notifications] = await Promise.all([business.getProfile(), business.getNotifications()]);
  res.render('business', { profile, notifications });
}));

router.get('/loyalty', auth.requireAdmin, asyncHandler(async (req, res) => {
  res.render('loyalty', { loyalty: await business.getLoyalty() });
}));

router.get('/metrics', auth.requireAdmin, (req, res) => {
  res.render('metrics');
});

router.get('/users', auth.requireAdmin, asyncHandler(async (req, res) => {
  const users = await usersDb.listUsers();
  res.render('users', { users });
}));

module.exports = router;
