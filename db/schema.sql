-- WhatAgenda schema
-- Ejecutar una vez contra la base de datos (psql -f db/schema.sql, o pegar en pgAdmin).

CREATE TABLE IF NOT EXISTS contacts (
  id                  SERIAL PRIMARY KEY,
  jid                 TEXT UNIQUE NOT NULL,
  phone_number        TEXT,
  display_name        TEXT,
  ai_enabled          BOOLEAN NOT NULL DEFAULT true,
  conversation_state  JSONB NOT NULL DEFAULT '{}',
  last_message_at     TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id             BIGSERIAL PRIMARY KEY,
  contact_id     INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  wa_message_id  TEXT,
  direction      TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender         TEXT NOT NULL CHECK (sender IN ('contact', 'ai', 'human')),
  body           TEXT,
  message_type   TEXT NOT NULL DEFAULT 'text',
  raw_payload    JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_contact_created ON messages (contact_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_wa_id ON messages (wa_message_id) WHERE wa_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS workers (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS appointments (
  id                 SERIAL PRIMARY KEY,
  contact_id         INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  worker_id          INTEGER REFERENCES workers(id) ON DELETE SET NULL,
  title              TEXT,
  status             TEXT NOT NULL DEFAULT 'confirmed'
                       CHECK (status IN ('confirmed', 'cancelled', 'completed', 'no_show')),
  scheduled_at       TIMESTAMPTZ NOT NULL,
  duration_minutes   INTEGER NOT NULL DEFAULT 30,
  notes              TEXT,
  created_by         TEXT NOT NULL DEFAULT 'ai' CHECK (created_by IN ('ai', 'human')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Si la base de datos ya existia antes de agregar trabajadores:
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS worker_id INTEGER REFERENCES workers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_appointments_scheduled_at ON appointments (scheduled_at);
CREATE INDEX IF NOT EXISTS idx_appointments_contact ON appointments (contact_id);
CREATE INDEX IF NOT EXISTS idx_appointments_worker ON appointments (worker_id);

CREATE TABLE IF NOT EXISTS catalog_items (
  id                SERIAL PRIMARY KEY,
  type              TEXT NOT NULL CHECK (type IN ('product', 'service')),
  name              TEXT NOT NULL,
  price             NUMERIC(10,2) NOT NULL,
  duration_minutes  INTEGER,
  active            BOOLEAN NOT NULL DEFAULT true,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS appointment_items (
  id                SERIAL PRIMARY KEY,
  appointment_id    INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  catalog_item_id   INTEGER REFERENCES catalog_items(id) ON DELETE SET NULL,
  name              TEXT NOT NULL,
  price             NUMERIC(10,2) NOT NULL,
  quantity          INTEGER NOT NULL DEFAULT 1,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_appointment_items_appointment ON appointment_items (appointment_id);

-- Usuarios del panel (admin: todo; operator: chats y calendario)
CREATE TABLE IF NOT EXISTS users (
  id             SERIAL PRIMARY KEY,
  username       TEXT UNIQUE NOT NULL,
  name           TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'operator' CHECK (role IN ('admin', 'operator')),
  active         BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Configuracion general (ej. business_hours)
CREATE TABLE IF NOT EXISTS settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS needs_attention BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS ai_paused_until TIMESTAMPTZ;
-- Horario propio del trabajador; NULL = usa el horario del negocio
ALTER TABLE workers ADD COLUMN IF NOT EXISTS schedule JSONB;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;

-- Otra forma del mismo contacto en WhatsApp (numero@s.whatsapp.net <-> id@lid)
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS alt_jid TEXT;
CREATE INDEX IF NOT EXISTS idx_contacts_alt_jid ON contacts (alt_jid);

-- Confirmacion de asistencia
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS confirmation_requested_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS client_confirmed_at TIMESTAMPTZ;

-- Programa de lealtad y referidos
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS loyalty_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS loyalty_visits INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS referred_by INTEGER REFERENCES contacts(id) ON DELETE SET NULL;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS referral_rewarded BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS rewards (
  id              SERIAL PRIMARY KEY,
  contact_id      INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('loyalty', 'referral_referrer', 'referral_new')),
  percent         INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 100),
  appointment_id  INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
  used_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rewards_contact ON rewards (contact_id);

-- Dispositivos de usuarios del panel que aceptaron notificaciones push
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    TEXT UNIQUE NOT NULL,
  keys        JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
