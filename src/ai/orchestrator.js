const groq = require('./groq');
const config = require('../config');
const { ALL_TOOLS } = require('./tools');
const { buildMessages } = require('./prompt');
const messagesDb = require('../db/messages');
const appointmentsDb = require('../db/appointments');
const { localNaiveToUtcIso } = require('./timezone');
const hub = require('../realtime/hub');

function emitAppointment(action, appointment, contact) {
  hub.emit('appointment', { action, appointment, contact: { id: contact.id, display_name: contact.display_name, phone_number: contact.phone_number } });
}

async function dispatchToolCall(contact, name, args) {
  switch (name) {
    case 'reply_text':
      return args.message;

    case 'ask_clarification':
      return args.question;

    case 'create_appointment': {
      const durationMinutes = args.duration_minutes || 30;
      const scheduledAtUtc = localNaiveToUtcIso(args.scheduled_at);
      const conflicts = await appointmentsDb.findConflicts(scheduledAtUtc, durationMinutes);
      if (conflicts.length > 0) {
        return 'Ese horario ya esta ocupado, ¿tienes otro horario en mente?';
      }
      const created = await appointmentsDb.createAppointment({
        contactId: contact.id,
        scheduledAt: scheduledAtUtc,
        durationMinutes,
        title: args.title,
        notes: args.notes,
        createdBy: 'ai',
      });
      emitAppointment('created', created, contact);
      return args.reply_message;
    }

    case 'reschedule_appointment': {
      const appointment = await appointmentsDb.getAppointment(args.appointment_id);
      if (!appointment || appointment.contact_id !== contact.id) {
        return 'No encontre esa cita, ¿me confirmas cual quieres cambiar?';
      }
      const newScheduledAtUtc = localNaiveToUtcIso(args.new_scheduled_at);
      const conflicts = await appointmentsDb.findConflicts(newScheduledAtUtc, appointment.duration_minutes, appointment.id);
      if (conflicts.length > 0) {
        return 'Ese nuevo horario ya esta ocupado, ¿tienes otro horario en mente?';
      }
      const rescheduled = await appointmentsDb.rescheduleAppointment(appointment.id, newScheduledAtUtc);
      emitAppointment('rescheduled', rescheduled, contact);
      return args.reply_message;
    }

    case 'cancel_appointment': {
      const appointment = await appointmentsDb.getAppointment(args.appointment_id);
      if (!appointment || appointment.contact_id !== contact.id) {
        return 'No encontre esa cita, ¿me confirmas cual quieres cancelar?';
      }
      const cancelled = await appointmentsDb.cancelAppointment(appointment.id);
      emitAppointment('cancelled', cancelled, contact);
      return args.reply_message;
    }

    default:
      return null;
  }
}

async function handleIncomingMessage(contact) {
  if (!contact.ai_enabled) {
    return null;
  }

  const [history, upcomingAppointments] = await Promise.all([
    messagesDb.listMessagesForContact(contact.id, 20),
    appointmentsDb.listUpcomingForContact(contact.id),
  ]);
  const messages = buildMessages(history, upcomingAppointments);

  const completion = await groq.chat.completions.create({
    model: config.groqModel,
    messages,
    tools: ALL_TOOLS,
    tool_choice: 'required',
    parallel_tool_calls: false,
  });

  const toolCall = completion.choices[0].message.tool_calls?.[0];
  if (!toolCall) {
    return completion.choices[0].message.content || null;
  }

  const args = JSON.parse(toolCall.function.arguments);
  return dispatchToolCall(contact, toolCall.function.name, args);
}

module.exports = { handleIncomingMessage };
