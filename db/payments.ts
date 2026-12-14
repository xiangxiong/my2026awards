import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// Payment records have an independent lifecycle. Never store visitor identities,
// contact details, card information, or raw Waffo payloads here.
export const orders = sqliteTable(
  'ma_orders',
  {
    id: text('id').primaryKey(),
    wallId: text('wall_id').notNull(),
    site: text('site').notNull(),
    mode: text('mode').notNull(),
    merchantId: text('merchant_id').notNull(),
    storeId: text('store_id').notNull(),
    productId: text('product_id').notNull(),
    sku: text('sku').notNull(),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull(),
    binding: text('binding').notNull(),
    status: text('status').notNull(),
    checkoutUrl: text('checkout_url'),
    providerOrderId: text('provider_order_id'),
    paymentId: text('payment_id'),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    paidAt: integer('paid_at'),
    grantedAt: integer('granted_at'),
    revokedAt: integer('revoked_at'),
  },
  (t) => [
    check(
      'ma_order_status',
      sql`${t.status} IN ('pending','paid','canceled','failed','expired','refunded','review')`,
    ),
    check('ma_order_mode', sql`${t.mode} IN ('test','prod')`),
    check('ma_order_amount', sql`${t.amount}>0`),
    index('ma_wall_orders').on(t.wallId, t.createdAt),
    uniqueIndex('ma_checkout_active')
      .on(t.wallId)
      .where(sql`${t.status} IN ('pending','canceled','failed')`),
    uniqueIndex('ma_gold_active')
      .on(t.wallId)
      .where(sql`${t.grantedAt} IS NOT NULL AND ${t.revokedAt} IS NULL`),
    uniqueIndex('ma_provider_order').on(t.mode, t.providerOrderId),
    uniqueIndex('ma_provider_payment').on(t.mode, t.paymentId),
  ],
);

export const paymentEvents = sqliteTable(
  'ma_payment_events',
  {
    mode: text('mode').notNull(),
    kind: text('kind').notNull(),
    eventId: text('event_id').notNull(),
    deliveryId: text('delivery_id').notNull(),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id),
    amount: integer('amount').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.mode, t.kind, t.eventId] }),
    uniqueIndex('ma_delivery').on(t.mode, t.deliveryId),
    index('ma_order_events').on(t.orderId, t.kind),
  ],
);
