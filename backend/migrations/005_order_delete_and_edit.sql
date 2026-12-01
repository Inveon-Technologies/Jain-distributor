-- Migration 005: admins can delete orders.
-- A deleted order is moved here instead of being dropped, so it can be looked up or put back by hand.
-- It disappears from every list, count, report and export because those only read the orders table.
CREATE TABLE IF NOT EXISTS deleted_orders (
  LIKE orders,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_by UUID REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS deleted_orders_deleted_at_idx ON deleted_orders (deleted_at DESC);
