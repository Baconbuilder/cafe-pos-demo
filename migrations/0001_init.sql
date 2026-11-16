-- Orders are stored whole as JSON, with a few columns pulled out for querying.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  business_date TEXT NOT NULL,
  number INTEGER NOT NULL,
  status TEXT NOT NULL,
  total INTEGER NOT NULL,
  payment_method TEXT,
  opened_at INTEGER NOT NULL,
  paid_at INTEGER,
  updated_at INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_business_date ON orders (business_date);
CREATE INDEX IF NOT EXISTS orders_received_at ON orders (received_at);

-- Menu, floor plan and shop settings, one JSON document per key.
CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  updated_at INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS config_received_at ON config (received_at);
