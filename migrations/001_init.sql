CREATE TYPE payment_status AS ENUM ('PENDING', 'PROCESSING', 'APPROVED', 'FAILED', 'CANCELLED');

CREATE TABLE payments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  amount_cents     INTEGER        NOT NULL CHECK (amount_cents >= 10 AND amount_cents <= 5000000),
  currency         CHAR(3)        NOT NULL DEFAULT 'BRL',
  description      VARCHAR(128)   NOT NULL,
  buyer_id         VARCHAR(64)    NOT NULL,
  customer_name    VARCHAR(120),
  document_type    VARCHAR(4)     NOT NULL CHECK (document_type IN ('CPF', 'CNPJ')),
  document_number  VARCHAR(14)    NOT NULL,
  status           payment_status NOT NULL DEFAULT 'PENDING',
  gateway_trade_no VARCHAR(64),
  pay_url          TEXT,
  failure_reason   TEXT,
  idempotency_key  VARCHAR(128) UNIQUE,
  created_at       TIMESTAMPTZ    NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ    NOT NULL DEFAULT now()
);

CREATE INDEX payments_status_idx     ON payments (status);
CREATE INDEX payments_buyer_idx      ON payments (buyer_id);
CREATE INDEX payments_created_at_idx ON payments (created_at DESC);

-- Histórico/auditoria: cada criação, envio ao gateway, erro e webhook recebido.
CREATE TABLE payment_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id  UUID        NOT NULL REFERENCES payments (id) ON DELETE CASCADE,
  type        VARCHAR(32) NOT NULL,
  from_status payment_status,
  to_status   payment_status,
  payload     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX payment_events_payment_idx ON payment_events (payment_id, created_at);
