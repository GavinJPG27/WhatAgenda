require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Falta la variable de entorno ${name} (revisa tu .env, ver .env.example)`);
  }
  return value;
}

module.exports = {
  port: parseInt(process.env.PORT || '3000', 10),
  databaseUrl: required('DATABASE_URL'),
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
  groqWhisperModel: process.env.GROQ_WHISPER_MODEL || 'whisper-large-v3-turbo',
  businessTz: process.env.BUSINESS_TZ || 'America/Mexico_City',
  authDir: process.env.AUTH_DIR || './auth',
  // detras de nginx: 'loopback'; sin proxy, dejar vacio
  trustProxy: process.env.TRUST_PROXY || '',
  // contacto para los servicios de notificaciones push (mailto: o https://)
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
};
