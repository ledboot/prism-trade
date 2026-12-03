-- 004: Explicit open/close trading fees & perpetual funding fee tracking on positions
ALTER TABLE positions
    ADD COLUMN IF NOT EXISTS open_fee DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS close_fee DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS funding_fee DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    ADD COLUMN IF NOT EXISTS last_funding_at TIMESTAMPTZ;

-- Backfill open_fee from OPEN_* trades where open_fee has not yet been populated
UPDATE positions p
SET open_fee = COALESCE(t.sum_fee, 0)
FROM (
    SELECT position_id, SUM(fee) AS sum_fee
    FROM trades
    WHERE position_id IS NOT NULL AND position_action LIKE 'OPEN_%'
    GROUP BY position_id
) t
WHERE p.id = t.position_id
  AND p.open_fee = 0
  AND COALESCE(t.sum_fee, 0) > 0;

-- Backfill close_fee from CLOSE_* trades where close_fee has not yet been populated
UPDATE positions p
SET close_fee = COALESCE(t.sum_fee, 0)
FROM (
    SELECT position_id, SUM(fee) AS sum_fee
    FROM trades
    WHERE position_id IS NOT NULL AND position_action LIKE 'CLOSE_%'
    GROUP BY position_id
) t
WHERE p.id = t.position_id
  AND p.close_fee = 0
  AND COALESCE(t.sum_fee, 0) > 0;

-- Fallback backfill for legacy/seeded positions without linked trade records
UPDATE positions
SET open_fee = fees_paid
WHERE status = 'OPEN' AND open_fee = 0 AND fees_paid > 0;

UPDATE positions
SET open_fee = ROUND((fees_paid / 2.0)::numeric, 4)::float8,
    close_fee = ROUND((fees_paid - ROUND((fees_paid / 2.0)::numeric, 4))::numeric, 4)::float8
WHERE status = 'CLOSED' AND open_fee = 0 AND close_fee = 0 AND fees_paid > 0;

-- Seed last_funding_at for currently open positions so funding accrues seamlessly
UPDATE positions
SET last_funding_at = opened_at
WHERE status = 'OPEN' AND last_funding_at IS NULL;
