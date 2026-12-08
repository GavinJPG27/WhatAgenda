const contactsDb = require('../db/contacts');
const rewardsDb = require('../db/rewards');
const business = require('../business');
const { notifyContact } = require('./notify');

const KIND_LABELS = {
  loyalty: 'premio por lealtad',
  referral_referrer: 'premio por recomendarnos',
  referral_new: 'descuento por venir recomendado',
};

function rewardLabel(reward) {
  const amount = reward.percent >= 100 ? 'gratis' : `${reward.percent}% de descuento`;
  return `${KIND_LABELS[reward.kind]} (${amount})`;
}

function contactName(contact) {
  return contact.display_name || contact.phone_number || 'cliente';
}

// aparta un premio disponible para la cita recien creada
async function onAppointmentCreated(appointment) {
  return rewardsDb.attachOldestFree(appointment.contact_id, appointment.id);
}

// la cita no se uso (cancelada o no asistio): el premio vuelve a quedar libre
async function onAppointmentReleased(appointmentId) {
  await rewardsDb.releaseForAppointment(appointmentId);
}

// cita completada: consume su premio, suma visita y da premios de lealtad o referido
async function onAppointmentCompleted(appointment) {
  const used = await rewardsDb.markUsedForAppointment(appointment.id);
  const contact = await contactsDb.getContact(appointment.contact_id);
  const settings = await business.getLoyalty();
  const toNotify = [];

  if (contact.loyalty_enabled && used.length === 0) {
    let visits = contact.loyalty_visits + 1;
    if (visits >= settings.visitsRequired) {
      const reward = await rewardsDb.createReward({ contactId: contact.id, kind: 'loyalty', percent: settings.rewardPercent });
      toNotify.push([contact, `¡Gracias por tu preferencia! Por tus ${settings.visitsRequired} visitas, tu próxima cita tiene ${rewardLabel(reward)}. 🎁`]);
      visits = 0;
    }
    await contactsDb.setLoyaltyVisits(contact.id, visits);
  }

  if (settings.referralEnabled && contact.referred_by && !contact.referral_rewarded) {
    await contactsDb.markReferralRewarded(contact.id);
    const referrer = await contactsDb.getContact(contact.referred_by);
    if (referrer) {
      const reward = await rewardsDb.createReward({ contactId: referrer.id, kind: 'referral_referrer', percent: settings.referrerPercent });
      toNotify.push([referrer, `¡Gracias por recomendarnos con ${contactName(contact)}! Tu próxima cita tiene ${rewardLabel(reward)}. 🎁`]);
    }
  }

  if (settings.notifyClient) {
    for (const [target, text] of toNotify) await notifyContact(target, text);
  }
}

// registra quien recomendo al contacto y le da su descuento de bienvenida
async function setReferral(contactId, referrerId) {
  const settings = await business.getLoyalty();
  if (!settings.referralEnabled) throw new Error('El programa de referidos está desactivado');

  const contact = await contactsDb.getContact(contactId);
  const referrer = await contactsDb.getContact(referrerId);
  if (!contact || !referrer) throw new Error('Contacto no encontrado');
  if (contact.id === referrer.id) throw new Error('Un cliente no puede recomendarse a sí mismo');
  if (contact.referred_by) throw new Error('Este cliente ya tiene registrado quién lo recomendó');
  if ((await contactsDb.countCompletedAppointments(contact.id)) > 0) throw new Error('Solo se registran referidos de clientes nuevos (sin citas completadas)');

  const updated = await contactsDb.setReferredBy(contact.id, referrer.id);
  const reward = await rewardsDb.createReward({ contactId: contact.id, kind: 'referral_new', percent: settings.referredPercent });
  if (settings.notifyClient) {
    await notifyContact(contact, `¡Bienvenido! Como vienes recomendado por ${contactName(referrer)}, tu primera cita tiene ${reward.percent}% de descuento. 🎁`);
  }
  return updated;
}

async function getSummary(contactId) {
  const [contact, settings, rewards] = await Promise.all([
    contactsDb.getContact(contactId),
    business.getLoyalty(),
    rewardsDb.listOpenRewards(contactId),
  ]);
  const referrer = contact.referred_by ? await contactsDb.getContact(contact.referred_by) : null;
  return {
    enabled: contact.loyalty_enabled,
    visits: contact.loyalty_visits,
    visitsRequired: settings.visitsRequired,
    rewardPercent: settings.rewardPercent,
    referralEnabled: settings.referralEnabled,
    referredBy: referrer ? { id: referrer.id, name: contactName(referrer) } : null,
    rewards: rewards.map((r) => ({ id: r.id, label: rewardLabel(r), percent: r.percent, appointmentId: r.appointment_id })),
  };
}

// texto para la IA con los premios disponibles del contacto
function describeRewardsForPrompt(rewards) {
  const free = rewards.filter((r) => !r.appointment_id);
  if (free.length === 0) return '';
  return `El contacto tiene ${free.length === 1 ? 'un premio disponible' : `${free.length} premios disponibles`}: ${free.map(rewardLabel).join(', ')}. Se aplica automaticamente a su siguiente cita; puedes mencionarlo al confirmar.`;
}

module.exports = {
  rewardLabel,
  onAppointmentCreated,
  onAppointmentReleased,
  onAppointmentCompleted,
  setReferral,
  getSummary,
  describeRewardsForPrompt,
};
