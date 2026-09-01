const groq = require('./groq');
const config = require('../config');
const { REPLY_TEXT } = require('./tools');
const { buildMessages } = require('./prompt');
const messagesDb = require('../db/messages');

async function handleIncomingMessage(contact) {
  if (!contact.ai_enabled) {
    return null;
  }

  const history = await messagesDb.listMessagesForContact(contact.id, 20);
  const messages = buildMessages(history);

  const completion = await groq.chat.completions.create({
    model: config.groqModel,
    messages,
    tools: [REPLY_TEXT],
    tool_choice: { type: 'function', function: { name: 'reply_text' } },
  });

  const toolCall = completion.choices[0].message.tool_calls?.[0];
  if (!toolCall) {
    return completion.choices[0].message.content || null;
  }

  const args = JSON.parse(toolCall.function.arguments);
  return args.message || null;
}

module.exports = { handleIncomingMessage };
