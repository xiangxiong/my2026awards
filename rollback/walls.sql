-- Destructive on Awards data. Back up this isolated database first.
-- Roll back dependent payment migrations before applying this file.
DROP TABLE IF EXISTS ma_referrals;
DROP TABLE IF EXISTS ma_events;
DROP TABLE IF EXISTS ma_limits;
DROP TABLE IF EXISTS ma_reports;
DROP TABLE IF EXISTS ma_trophies;
DROP TABLE IF EXISTS ma_owners;
DROP TABLE IF EXISTS ma_walls;
