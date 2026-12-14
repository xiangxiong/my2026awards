-- Only after backing up and reconciling the Awards database. A rollback must
-- not silently remove paid entitlements or any existing trophies.
DROP TRIGGER IF EXISTS ma_remove_checkout;
DROP TABLE IF EXISTS ma_payment_events;
DROP TABLE IF EXISTS ma_orders;
