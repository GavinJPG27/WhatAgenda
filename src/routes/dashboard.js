const express = require('express');
const contactsDb = require('../db/contacts');
const messagesDb = require('../db/messages');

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

module.exports = router;
