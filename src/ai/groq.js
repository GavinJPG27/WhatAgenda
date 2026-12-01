const Groq = require('groq-sdk');
const { toFile } = require('groq-sdk');
const config = require('../config');

const groq = new Groq({ apiKey: config.groqApiKey });

// transcribe una nota de voz de WhatsApp (ogg/opus) a texto
async function transcribeAudio(buffer) {
  const result = await groq.audio.transcriptions.create({
    file: await toFile(buffer, 'audio.ogg'),
    model: config.groqWhisperModel,
    language: 'es',
  });
  return (result.text || '').trim();
}

groq.transcribeAudio = transcribeAudio;

module.exports = groq;
