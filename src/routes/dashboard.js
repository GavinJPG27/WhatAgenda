const express = require('express');
const { DateTime } = require('luxon');
const contactsDb = require('../db/contacts');
const messagesDb = require('../db/messages');
const appointmentsDb = require('../db/appointments');
const config = require('../config');
const { getStatus, getQr } = require('../whatsapp/state');
const { qrToDataUrl } = require('../whatsapp/qr');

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

router.get('/login', async (req, res) => {
  if (getStatus() === 'open') {
    return res.redirect('/chats');
  }
  const status = getStatus();
  const qr = getQr();
  res.render('login', { status, qrDataUrl: qr ? await qrToDataUrl(qr) : null });
});

router.get('/chats', requireWhatsappConnected, async (req, res) => {
  const contacts = await contactsDb.listContacts();
  res.render('chats', { contacts });
});

router.get('/chats/:id', requireWhatsappConnected, async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).send('Chat no encontrado');
  const messages = await messagesDb.listMessagesForContact(contact.id, 50);
  res.render('chat', { contact, messages });
});

router.get('/calendar', requireWhatsappConnected, async (req, res) => {
  const startOfToday = DateTime.now().setZone(config.businessTz).startOf('day').toJSDate();
  const appointments = await appointmentsDb.listAppointments({ from: startOfToday, status: 'confirmed' });

  const groups = [];
  const groupsByDay = new Map();
  for (const appt of appointments) {
    const dayKey = DateTime.fromJSDate(new Date(appt.scheduled_at)).setZone(config.businessTz).toFormat('yyyy-MM-dd');
    if (!groupsByDay.has(dayKey)) {
      const label = DateTime.fromJSDate(new Date(appt.scheduled_at)).setZone(config.businessTz).setLocale('es-MX').toFormat("cccc d 'de' LLLL");
      const group = { dayKey, label, appointments: [] };
      groupsByDay.set(dayKey, group);
      groups.push(group);
    }
    groupsByDay.get(dayKey).appointments.push(appt);
  }

  res.render('calendar', { groups, businessTz: config.businessTz });
});

module.exports = router;
