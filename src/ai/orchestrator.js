const groq = require('./groq');
const config = require('../config');
const { ALL_TOOLS } = require('./tools');
const { buildMessages } = require('./prompt');
const messagesDb = require('../db/messages');
const appointmentsDb = require('../db/appointments');
const workersDb = require('../db/workers');
const catalogDb = require('../db/catalog');
const { resolveCatalogItems } = require('../appointments/catalogSelection');
const { localNaiveToUtcIso } = require('./timezone');
const availability = require('../appointments/availability');
const hub = require('../realtime/hub');

function emitAppointment(action, appointment, contact) {
  hub.emit('appointment', { action, appointment, contact: { id: contact.id, display_name: contact.display_name, phone_number: contact.phone_number } });
}

// arma la respuesta cuando el horario no se puede, con opciones libres
async function unavailableReply(check, { scheduledAtUtc, durationMinutes, workerId, excludeId }) {
  const slots = await availability.suggestSlots({ fromUtc: scheduledAtUtc, durationMinutes, workerId, excludeId });
  if (slots.length === 0) {
    return `${check.message} No encontré horarios libres en los próximos días, ¿qué otra fecha te acomoda?`;
  }
  return `${check.message} Te puedo ofrecer: ${slots.map(availability.formatSlot).join(', ')}. ¿Cuál te acomoda?`;
}

async function dispatchToolCall(contact, name, args) {
  switch (name) {
    case 'reply_text':
      return args.message;

    case 'ask_clarification':
      return args.question;

    case 'create_appointment': {
      const scheduledAtUtc = localNaiveToUtcIso(args.scheduled_at);

      let workerId = null;
      if (args.worker_id) {
        const worker = await workersDb.getWorker(args.worker_id);
        if (!worker || !worker.active) {
          return 'Ese trabajador ya no esta disponible, ¿con cual otro te gustaria agendar?';
        }
        workerId = worker.id;
      }

      const items = await resolveCatalogItems(args.item_ids);
      const summedDuration = items.reduce((sum, item) => sum + item.durationMinutes, 0);
      const durationMinutes = summedDuration > 0 ? summedDuration : (args.duration_minutes || 30);

      const check = await availability.checkAvailability({ scheduledAtUtc, durationMinutes, workerId });
      if (!check.ok) {
        return unavailableReply(check, { scheduledAtUtc, durationMinutes, workerId });
      }
      const created = await appointmentsDb.createAppointment({
        contactId: contact.id,
        workerId,
        scheduledAt: scheduledAtUtc,
        durationMinutes,
        title: args.title,
        notes: args.notes,
        createdBy: 'ai',
      });
      if (items.length > 0) {
        await appointmentsDb.addAppointmentItems(created.id, items);
      }
      emitAppointment('created', created, contact);
      return args.reply_message;
    }

    case 'reschedule_appointment': {
      const appointment = await appointmentsDb.getAppointment(args.appointment_id);
      if (!appointment || appointment.contact_id !== contact.id) {
        return 'No encontre esa cita, ¿me confirmas cual quieres cambiar?';
      }
      const newScheduledAtUtc = localNaiveToUtcIso(args.new_scheduled_at);
      const slotArgs = {
        scheduledAtUtc: newScheduledAtUtc,
        durationMinutes: appointment.duration_minutes,
        workerId: appointment.worker_id,
        excludeId: appointment.id,
      };
      const check = await availability.checkAvailability(slotArgs);
      if (!check.ok) {
        return unavailableReply(check, slotArgs);
      }
      const rescheduled = await appointmentsDb.rescheduleAppointment(appointment.id, newScheduledAtUtc, appointment.worker_id);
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
  const [history, upcomingAppointments, activeWorkers, activeCatalog, businessHours] = await Promise.all([
    messagesDb.listMessagesForContact(contact.id, 20),
    appointmentsDb.listUpcomingForContact(contact.id),
    workersDb.listActiveWorkers(),
    catalogDb.listActiveCatalogItems(),
    availability.getBusinessHours(),
  ]);
  const messages = buildMessages(history, upcomingAppointments, activeWorkers, activeCatalog, businessHours);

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
