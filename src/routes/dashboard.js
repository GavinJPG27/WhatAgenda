const express = require('express');
const { DateTime } = require('luxon');
const contactsDb = require('../db/contacts');
const messagesDb = require('../db/messages');
const appointmentsDb = require('../db/appointments');
const config = require('../config');

const router = express.Router();

router.get('/', (req, res) => res.redirect('/chats'));

router.get('/chats', async (req, res) => {
  const contacts = await contactsDb.listContacts();
  res.render('chats', { contacts });
});

router.get('/chats/:id', async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).send('Chat no encontrado');
  const messages = await messagesDb.listMessagesForContact(contact.id, 50);
  res.render('chat', { contact, messages });
});

router.get('/calendar', async (req, res) => {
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
