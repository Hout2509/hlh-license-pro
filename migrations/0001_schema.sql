CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY,
  license_hash TEXT NOT NULL UNIQUE,
  product_code TEXT NOT NULL DEFAULT 'HLH-AUTO-MT5',
  plan TEXT NOT NULL CHECK (plan IN ('monthly','lifetime')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','suspended','revoked')),
  customer_label TEXT,
  bound_login TEXT,
  bound_broker_server TEXT,
  expires_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  last_validated_at TEXT,
  CHECK (
    (bound_login IS NULL AND bound_broker_server IS NULL)
    OR (bound_login IS NOT NULL AND bound_broker_server IS NOT NULL)
  ),
  CHECK (
    (plan = 'lifetime' AND expires_at IS NULL)
    OR (plan = 'monthly' AND expires_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_licenses_status ON licenses(status);
CREATE INDEX IF NOT EXISTS idx_licenses_expiry ON licenses(expires_at);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  license_id TEXT,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);
