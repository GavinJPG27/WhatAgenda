const settingsDb = require('./db/settings');

const PROFILE_FIELDS = ['name', 'description', 'address', 'mapsUrl', 'phone', 'payments', 'policies', 'faqs', 'botInstructions'];
const MAX_FIELD_LENGTH = 4000;

const DEFAULT_NOTIFICATIONS = {
  confirmationEnabled: true,
  confirmationHours: 24,
  reminderEnabled: true,
  reminderMinutes: 30,
};

const DEFAULT_LOYALTY = {
  visitsRequired: 5,
  rewardPercent: 100,
  referralEnabled: false,
  referrerPercent: 10,
  referredPercent: 10,
  notifyClient: true,
};

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

async function getProfile() {
  const stored = (await settingsDb.getSetting('business_profile')) || {};
  return Object.fromEntries(PROFILE_FIELDS.map((f) => [f, stored[f] || '']));
}

async function setProfile(input) {
  const profile = Object.fromEntries(PROFILE_FIELDS.map((f) => [f, String(input[f] || '').trim().slice(0, MAX_FIELD_LENGTH)]));
  return settingsDb.setSetting('business_profile', profile);
}

async function getNotifications() {
  return { ...DEFAULT_NOTIFICATIONS, ...((await settingsDb.getSetting('notifications')) || {}) };
}

async function setNotifications(input) {
  return settingsDb.setSetting('notifications', {
    confirmationEnabled: Boolean(input.confirmationEnabled),
    confirmationHours: clampInt(input.confirmationHours, 2, 72, DEFAULT_NOTIFICATIONS.confirmationHours),
    reminderEnabled: Boolean(input.reminderEnabled),
    reminderMinutes: clampInt(input.reminderMinutes, 10, 240, DEFAULT_NOTIFICATIONS.reminderMinutes),
  });
}

async function getLoyalty() {
  return { ...DEFAULT_LOYALTY, ...((await settingsDb.getSetting('loyalty')) || {}) };
}

async function setLoyalty(input) {
  return settingsDb.setSetting('loyalty', {
    visitsRequired: clampInt(input.visitsRequired, 1, 100, DEFAULT_LOYALTY.visitsRequired),
    rewardPercent: clampInt(input.rewardPercent, 1, 100, DEFAULT_LOYALTY.rewardPercent),
    referralEnabled: Boolean(input.referralEnabled),
    referrerPercent: clampInt(input.referrerPercent, 1, 100, DEFAULT_LOYALTY.referrerPercent),
    referredPercent: clampInt(input.referredPercent, 1, 100, DEFAULT_LOYALTY.referredPercent),
    notifyClient: Boolean(input.notifyClient),
  });
}

module.exports = {
  getProfile,
  setProfile,
  getNotifications,
  setNotifications,
  getLoyalty,
  setLoyalty,
};
