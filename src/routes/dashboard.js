const express = require('express');
const contactsDb = require('../db/contacts');
const messagesDb = require('../db/messages');
const workersDb = require('../db/workers');
const catalogDb = require('../db/catalog');
const config = require('../config');
const { getStatus, getQr } = require('../whatsapp/state');
const { qrToDataUrl } = require('../whatsapp/qr');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

router.use((req, res, next) => {
  res.locals.currentPath = req.path;
  next();
});

function requireWhatsappConnected(req, res, next) {
  if (getStatus() !== 'open') {
    return res.redirect('/login');
  }
  next();
}

router.get('/', (req, res) => res.redirect('/chats'));

router.get('/login', asyncHandler(async (req, res) => {
  if (getStatus() === 'open') {
    return res.redirect('/chats');
  }
  const status = getStatus();
  const qr = getQr();
  res.render('login', { status, qrDataUrl: qr ? await qrToDataUrl(qr) : null });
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

router.get('/calendar', requireWhatsappConnected, asyncHandler(async (req, res) => {
  res.render('calendar', { businessTz: config.businessTz });
}));

router.get('/workers', requireWhatsappConnected, asyncHandler(async (req, res) => {
  const workers = await workersDb.listWorkers();
  res.render('workers', { workers });
}));

router.get('/catalog', requireWhatsappConnected, asyncHandler(async (req, res) => {
  const items = await catalogDb.listCatalogItems();
  res.render('catalog', { items });
}));

module.exports = router;
