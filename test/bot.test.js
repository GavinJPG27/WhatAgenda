const test = require('node:test');
const assert = require('node:assert/strict');
const { identityOf, normalizeReply, YES_RE, NO_RE } = require('../src/whatsapp/handlers');
const { buildSystemPrompt } = require('../src/ai/prompt');
const loyalty = require('../src/appointments/loyalty');
const auth = require('../src/auth');

test('contacto @lid: toma el numero real de senderPn', () => {
  const id = identityOf({ remoteJid: '225912345678901@lid', senderPn: '5215512345678:12@s.whatsapp.net' });
  assert.deepEqual(id, { jid: '225912345678901@lid', altJid: '5215512345678@s.whatsapp.net', phoneNumber: '5215512345678' });
});

test('contacto @lid sin numero conocido: no inventa telefono', () => {
  const id = identityOf({ remoteJid: '225912345678901@lid' });
  assert.equal(id.phoneNumber, null);
  assert.equal(id.altJid, null);
});

test('contacto con numero: guarda su @lid como alterno', () => {
  const id = identityOf({ remoteJid: '5215512345678@s.whatsapp.net', senderLid: '225912345678901@lid' });
  assert.deepEqual(id, { jid: '5215512345678@s.whatsapp.net', altJid: '225912345678901@lid', phoneNumber: '5215512345678' });
});

test('entiende respuestas de confirmacion', () => {
  const yes = (t) => YES_RE.test(normalizeReply(t));
  const no = (t) => NO_RE.test(normalizeReply(t));
  ['Sí', 'si!', 'SI', 'Claro que sí', 'Confirmo', 'ok 👍', 'Ahí estaré'].forEach((t) => assert.ok(yes(t), t));
  ['No', 'no puedo', 'NO!!', 'Cancelar'].forEach((t) => assert.ok(no(t), t));
  ['si pero llego tarde', 'no sé', 'a qué hora era?', 'nose'].forEach((t) => assert.ok(!yes(t) && !no(t), t));
});

test('el prompt incluye perfil, festivos y confirmacion pendiente', () => {
  const prompt = buildSystemPrompt({
    profile: { name: 'Barbería Prueba', address: 'Calle 1', botInstructions: 'Trata de usted' },
    holidays: [{ date: '2099-12-25', name: 'Navidad' }],
    upcomingAppointments: [{ id: 7, title: 'Corte', scheduled_at: '2099-12-20T16:00:00Z', duration_minutes: 30, confirmation_requested_at: '2099-12-19T16:00:00Z' }],
    rewardsText: 'El contacto tiene un premio disponible',
  });
  assert.match(prompt, /"Barbería Prueba"/);
  assert.match(prompt, /Direccion: Calle 1/);
  assert.match(prompt, /Trata de usted/);
  assert.match(prompt, /2099-12-25 \(Navidad\)/);
  assert.match(prompt, /id 7: .*PENDIENTE de que confirme asistencia/);
  assert.match(prompt, /premio disponible/);
});

test('sin perfil, el bot no inventa datos del negocio', () => {
  const prompt = buildSystemPrompt({ profile: { name: '' } });
  assert.match(prompt, /no lo inventes/);
});

test('etiquetas de premios', () => {
  assert.equal(loyalty.rewardLabel({ kind: 'loyalty', percent: 100 }), 'premio por lealtad (gratis)');
  assert.equal(loyalty.rewardLabel({ kind: 'referral_new', percent: 15 }), 'descuento por venir recomendado (15% de descuento)');
  assert.equal(loyalty.describeRewardsForPrompt([{ kind: 'loyalty', percent: 100, appointment_id: 3 }]), '', 'apartado: no se ofrece de nuevo');
  assert.match(loyalty.describeRewardsForPrompt([{ kind: 'loyalty', percent: 100, appointment_id: null }]), /un premio disponible/);
});

test('contraseñas: se guardan con hash y se verifican', () => {
  const hash = auth.hashPassword('Secreta123');
  assert.ok(hash.startsWith('scrypt$'));
  assert.ok(!hash.includes('Secreta123'));
  assert.equal(auth.verifyPassword('Secreta123', hash), true);
  assert.equal(auth.verifyPassword('otra', hash), false);
  assert.equal(auth.verifyPassword('x', 'basura'), false);
  assert.ok(auth.validatePassword('corta'));
  assert.equal(auth.validatePassword('suficiente'), null);
});
