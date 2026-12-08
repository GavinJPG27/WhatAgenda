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

const CREATE_APPOINTMENT = {
  type: 'function',
  function: {
    name: 'create_appointment',
    description: 'Crea una cita nueva para el contacto.',
    parameters: {
      type: 'object',
      properties: {
        scheduled_at: { type: 'string', description: 'Fecha y hora LOCAL del negocio, SIN offset ni zona horaria, formato YYYY-MM-DDTHH:mm:ss, ej. 2026-09-03T15:00:00' },
        duration_minutes: { type: 'integer', description: 'Duracion en minutos, por defecto 30' },
        title: { type: 'string', description: 'Titulo o servicio de la cita' },
        worker_id: { type: 'integer', description: 'ID del trabajador elegido, tomado de la lista de trabajadores disponibles. Omitir solo si no hay trabajadores disponibles.' },
        item_ids: {
          type: 'array',
          items: { type: 'integer' },
          description: 'IDs exactos de los productos/servicios elegidos por el contacto, tomados del catalogo activo. Omitir o dejar vacio si no hay catalogo o el contacto no especifico nada.',
        },
        notes: { type: 'string' },
        reply_message: { type: 'string', description: 'Mensaje de confirmacion a enviar por WhatsApp' },
      },
      required: ['scheduled_at', 'reply_message'],
    },
  },
};

const RESCHEDULE_APPOINTMENT = {
  type: 'function',
  function: {
    name: 'reschedule_appointment',
    description: 'Cambia la fecha/hora de una cita existente del contacto.',
    parameters: {
      type: 'object',
      properties: {
        appointment_id: { type: 'integer', description: 'ID de la cita a reagendar, tomado de la lista de citas proximas del contacto' },
        new_scheduled_at: { type: 'string', description: 'Nueva fecha y hora LOCAL del negocio, SIN offset ni zona horaria, formato YYYY-MM-DDTHH:mm:ss' },
        reply_message: { type: 'string' },
      },
      required: ['appointment_id', 'new_scheduled_at', 'reply_message'],
    },
  },
};

const CANCEL_APPOINTMENT = {
  type: 'function',
  function: {
    name: 'cancel_appointment',
    description: 'Cancela una cita existente del contacto.',
    parameters: {
      type: 'object',
      properties: {
        appointment_id: { type: 'integer', description: 'ID de la cita a cancelar, tomado de la lista de citas proximas del contacto' },
        reply_message: { type: 'string' },
      },
      required: ['appointment_id', 'reply_message'],
    },
  },
};

const ASK_CLARIFICATION = {
  type: 'function',
  function: {
    name: 'ask_clarification',
    description: 'Usa esto cuando la intencion es agendar/reagendar/cancelar pero falta informacion necesaria (fecha, hora, o cual cita).',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string' },
      },
      required: ['question'],
    },
  },
};

const CONFIRM_ATTENDANCE = {
  type: 'function',
  function: {
    name: 'confirm_attendance',
    description: 'Registra la respuesta del contacto a la pregunta de confirmacion de asistencia de una cita marcada como pendiente de confirmar. Si dice que no asistira, la cita se cancela.',
    parameters: {
      type: 'object',
      properties: {
        appointment_id: { type: 'integer', description: 'ID de la cita pendiente de confirmar, tomado de la lista de citas proximas' },
        attending: { type: 'boolean', description: 'true si confirma que asistira, false si dice que no podra ir' },
        reply_message: { type: 'string', description: 'Mensaje para el contacto' },
      },
      required: ['appointment_id', 'attending', 'reply_message'],
    },
  },
};

const ALL_TOOLS = [REPLY_TEXT, CREATE_APPOINTMENT, RESCHEDULE_APPOINTMENT, CANCEL_APPOINTMENT, CONFIRM_ATTENDANCE, ASK_CLARIFICATION];

module.exports = {
  REPLY_TEXT,
  CREATE_APPOINTMENT,
  RESCHEDULE_APPOINTMENT,
  CANCEL_APPOINTMENT,
  ASK_CLARIFICATION,
  ALL_TOOLS,
};
