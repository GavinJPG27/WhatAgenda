const REPLY_TEXT = {
  type: 'function',
  function: {
    name: 'reply_text',
    description: 'Responde al contacto con un mensaje de texto conversacional (sin agendar nada).',
    parameters: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'Texto a enviar por WhatsApp al contacto.' },
      },
      required: ['message'],
    },
  },
};

module.exports = { REPLY_TEXT };
