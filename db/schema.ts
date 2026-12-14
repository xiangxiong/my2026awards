import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// Nullable private columns let a deleted wall keep a non-reusable public code
// and an idempotency tombstone without keeping its nickname or credentials.
export const walls = sqliteTable(
  'ma_walls',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(),
    requestHash: text('request_hash').notNull().unique(),
    name: text('name'),
    recoveryHash: text('recovery_hash').unique(),
    year: integer('year').notNull(),
    theme: text('theme').notNull(),
    predictions: text('predictions'),
    mode: text('mode').notNull(),
    timeZone: text('time_zone'),
    unlockAt: integer('unlock_at'),
    capacity: integer('capacity').notNull(),
    goldAt: integer('gold_at'),
    firstAwardAt: integer('first_award_at'),
    createdAt: integer('created_at').notNull(),
    closedAt: integer('closed_at'),
    deletedAt: integer('deleted_at'),
  },
  (t) => [
    check(
      'ma_mode',
      sql`(${t.mode} = 'anytime' AND ${t.unlockAt} IS NULL) OR (${t.mode} = 'nye' AND ${t.unlockAt} IS NOT NULL)`,
    ),
  ],
);

export const owners = sqliteTable(
  'ma_owners',
  {
    wallId: text('wall_id')
      .notNull()
      .references(() => walls.id),
    sessionHash: text('session_hash').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.wallId, t.sessionHash] }), index('ma_owner_lookup').on(t.sessionHash)],
);

export const trophies = sqliteTable(
  'ma_trophies',
  {
    id: text('id').primaryKey(),
    wallId: text('wall_id')
      .notNull()
      .references(() => walls.id),
    awardId: text('award_id'),
    note: text('note'),
    anonymous: integer('anonymous').notNull(),
    signature: text('signature'),
    senderHash: text('sender_hash').notNull(),
    requestHash: text('request_hash').notNull(),
    createdAt: integer('created_at').notNull(),
    openedAt: integer('opened_at'),
    state: text('state').notNull().default('active'),
    removedAt: integer('removed_at'),
  },
  (t) => [
    check('ma_valid_state', sql`${t.state} IN ('active','withdrawn','blocked')`),
    check('ma_no_anonymous_signature', sql`${t.anonymous}=0 OR ${t.signature} IS NULL`),
    uniqueIndex('ma_trophy_request').on(t.wallId, t.senderHash, t.requestHash),
    // Voluntary withdrawal permits a new award. Removal by the owner blocks it.
    uniqueIndex('ma_sender_slot')
      .on(t.wallId, t.senderHash)
      .where(sql`${t.state} <> 'withdrawn'`),
    index('ma_active_slots').on(t.wallId, t.state),
  ],
);

export const reports = sqliteTable('ma_reports', {
  trophyId: text('trophy_id')
    .primaryKey()
    .references(() => trophies.id, { onDelete: 'cascade' }),
  createdAt: integer('created_at').notNull(),
});

export const limits = sqliteTable(
  'ma_limits',
  {
    hash: text('hash').primaryKey(),
    hits: integer('hits').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (t) => [index('ma_limits_expiry').on(t.expiresAt)],
);

export const events = sqliteTable(
  'ma_events',
  {
    id: text('id').primaryKey(),
    event: text('event').notNull(),
    wallId: text('wall_id'),
    actor: text('actor'),
    detail: text('detail'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('ma_wall_events').on(t.wallId), index('ma_event_period').on(t.event, t.createdAt)],
);

export const referrals = sqliteTable(
  'ma_referrals',
  {
    wallId: text('wall_id')
      .primaryKey()
      .references(() => walls.id),
    sourceWallId: text('source_wall_id')
      .notNull()
      .references(() => walls.id),
    channel: text('channel').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('ma_origin_wall').on(t.sourceWallId)],
);

export * from './payments.ts';
