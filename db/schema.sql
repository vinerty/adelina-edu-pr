CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(180) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('user','psychologist','admin')),
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS psychologists (
  id SERIAL PRIMARY KEY,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  specialization VARCHAR(120) NOT NULL,
  experience INTEGER NOT NULL DEFAULT 1,
  description VARCHAR(1000) NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS slots (
  id SERIAL PRIMARY KEY,
  psychologist_id INTEGER NOT NULL REFERENCES psychologists(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK (ends_at > starts_at)
);
CREATE TABLE IF NOT EXISTS appointments (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  psychologist_id INTEGER NOT NULL REFERENCES psychologists(id),
  slot_id INTEGER NOT NULL REFERENCES slots(id),
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled','completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_booking_per_slot ON appointments(slot_id)
WHERE status IN ('pending','confirmed','completed');
CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  appointment_id INTEGER NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id),
  body VARCHAR(2000) NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS anonymous_requests (
  id SERIAL PRIMARY KEY,
  tracking_hash TEXT UNIQUE NOT NULL,
  message VARCHAR(2000) NOT NULL,\n  admin_reply VARCHAR(2000),
  status VARCHAR(30) NOT NULL DEFAULT 'Получено',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
