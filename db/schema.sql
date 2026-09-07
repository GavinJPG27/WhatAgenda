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
