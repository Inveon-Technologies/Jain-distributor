-- Migration 006: each time an admin prints an order receipt, a row is added here.
-- The order list shows WhatsApp-style ticks from the count (1 print = one tick, 2 or more = two ticks).
CREATE TABLE IF NOT EXISTS order_prints (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id   UUID NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  printed_by UUID REFERENCES users (id),
  language   TEXT,
  printed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_prints_order_idx ON order_prints (order_id);
