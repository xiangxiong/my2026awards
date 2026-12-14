import { TaxCategory, verifyWebhook, WaffoPancake, type WebhookEventData } from '@waffo/pancake-ts';
import { config } from './config.ts';
import { fail, identity, readBody, WallError } from './wall-security.ts';

export type PaymentEnv = {
  DB: D1Database;
  AWARDS_STAGE?: string;
  AWARDS_ORIGIN?: string;
  AWARDS_EVENTS?: string;
  AWARDS_CHECKOUT?: string;
  AWARDS_WAFFO_ENVIRONMENT?: string;
  AWARDS_WAFFO_MERCHANT_ID?: string;
  AWARDS_WAFFO_PRIVATE_KEY?: string;
  AWARDS_WAFFO_STORE_ID?: string;
  AWARDS_WAFFO_STORE_SLUG?: string;
  AWARDS_WAFFO_PRODUCT_ID?: string;
};

type Provider = {
  mode: 'test' | 'prod';
  site: string;
  merchant: string;
  key: string;
  store: string;
  slug: string;
  product: string;
};

type Order = {
  id: string;
  wall_id: string;
  site: string;
  mode: string;
  merchant_id: string;
  store_id: string;
  product_id: string;
  sku: string;
  amount: number;
  currency: string;
  binding: string;
  status: string;
  checkout_url: string | null;
  expires_at: number;
  provider_order_id: string | null;
  payment_id: string | null;
};

const headers = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
const validId = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const live = "status IN ('pending','failed','canceled')";
const lifetime = 15 * 60;
const eligible = `deleted_at IS NULL AND closed_at IS NULL AND gold_at IS NULL
    AND (unlock_at IS NULL OR unlock_at>?)`;

// Pausing checkout must leave previously initiated payments and refunds routable.
function provider(env: Partial<PaymentEnv>): Provider | null {
  const site = env.AWARDS_ORIGIN?.trim().replace(/\/$/, '');
  const mode = env.AWARDS_WAFFO_ENVIRONMENT;
  const merchant = env.AWARDS_WAFFO_MERCHANT_ID?.trim();
  const key = env.AWARDS_WAFFO_PRIVATE_KEY?.trim();
  const store = env.AWARDS_WAFFO_STORE_ID?.trim();
  const slug = env.AWARDS_WAFFO_STORE_SLUG?.trim();
  const product = env.AWARDS_WAFFO_PRODUCT_ID?.trim();
  if (
    !site ||
    !site.startsWith('https://') ||
    !URL.canParse(site) ||
    new URL(site).origin !== site ||
    !merchant ||
    !/^MER_[a-zA-Z0-9]{22}$/.test(merchant) ||
    !key ||
    !store ||
    !/^STO_[a-zA-Z0-9]{22}$/.test(store) ||
    !validId(slug) ||
    !product ||
    !/^PROD_[a-zA-Z0-9]{22}$/.test(product)
  )
    return null;
  if (
    (mode === 'prod' && env.AWARDS_STAGE === 'production') ||
    (mode === 'test' && ['preview', 'local'].includes(env.AWARDS_STAGE || ''))
  ) {
    return { site, mode, merchant, key, store, slug, product };
  }
  return null;
}

export function paymentsEnabled(env: Partial<PaymentEnv>) {
  const service = provider(env);
  return !!service && service.mode === env.AWARDS_CHECKOUT;
}

function matches(order: Order, service: Provider) {
  return (
    order.mode === service.mode &&
    order.site === service.site &&
    order.merchant_id === service.merchant &&
    order.store_id === service.store &&
    order.product_id === service.product &&
    order.sku === config.sku &&
    order.amount === config.price &&
    order.currency === config.currency
  );
}

function hostedCheckout(raw: string, slug: string, sessionId?: string) {
  const target = new URL(raw);
  const path = `/store/${slug}/checkout/`;
  const id = target.pathname.slice(path.length);
  if (
    target.origin !== 'https://pancake.waffo.ai' ||
    target.username ||
    target.password ||
    !target.pathname.startsWith(path) ||
    !validId(id) ||
    (sessionId && id !== sessionId)
  ) {
    throw new Error('Unexpected checkout URL.');
  }
  return target.href;
}

function metric(db: D1Database, event: 'begin_checkout' | 'purchase', order: Order, now: number) {
  // Join a live wall in the transaction so deletion cannot be undone by a late event.
  return db
    .prepare(
      `INSERT OR IGNORE INTO ma_events(id,event,wall_id,created_at)
    SELECT ?,?,wall_id,? FROM ma_orders o INNER JOIN ma_walls w ON w.id=o.wall_id
    WHERE o.id=? AND w.deleted_at IS NULL
    AND ${event === 'purchase' ? 'paid_at IS NOT NULL' : 'checkout_url IS NOT NULL'}`,
    )
    .bind(event + ':' + order.id, event, now, order.id);
}

// Session expiry is not proof of non-payment. A successful or still unsettled
// payment takes precedence over a local timeout or cancellation.
async function checkExpired(db: D1Database, client: WaffoPancake, wallId: string, now: number) {
  const expired = await db
    .prepare(
      `SELECT id FROM ma_orders WHERE wall_id=?
    AND ${live} AND expires_at<=?`,
    )
    .bind(wallId, now)
    .first<{ id: string }>();
  if (!expired) return;
  const previous = await client.graphql.query<{ payments: { status: string }[] }>({
    query: `query ($ref: String!) {
      payments(filter: { orderMerchantExternalId: { eq: $ref } }) { status }
    }`,
    variables: { ref: expired.id },
  });
  if (
    previous.errors?.length ||
    !Array.isArray(previous.data?.payments) ||
    previous.data.payments.some((p) => !['canceled', 'failed'].includes(p.status))
  ) {
    fail(
      'confirming',
      'We’re still confirming your last payment. Please check back before trying again.',
      409,
    );
  }
}

async function checkout(
  env: PaymentEnv,
  service: Provider,
  client: WaffoPancake,
  wallId: string,
  actor: string,
) {
  const db = env.DB,
    now = Date.now();
  await checkExpired(db, client, wallId, now);
  // The partial unique index serializes competing browser tabs and recovered
  // owners. Retry an interrupted provider call with the same idempotency key.
  await db.batch([
    db
      .prepare(
        `UPDATE ma_orders SET status='expired', checkout_url=NULL, updated_at=?
      WHERE wall_id=? AND ${live} AND expires_at<=?`,
      )
      .bind(now, wallId, now),
    db
      .prepare(
        `INSERT OR IGNORE INTO ma_orders
      (id,wall_id,site,mode,merchant_id,store_id,product_id,sku,amount,currency,binding,status,expires_at,created_at,updated_at)
      SELECT ?,id,?,?,?,?,?,?,?,?,?,'pending',?,?,? FROM ma_walls
      WHERE id=? AND ${eligible} AND EXISTS(SELECT 1 FROM ma_owners WHERE wall_id=ma_walls.id AND session_hash=?)
      AND NOT EXISTS(SELECT 1 FROM ma_orders WHERE wall_id=ma_walls.id AND status='review')`,
      )
      .bind(
        'ma_' + crypto.randomUUID(),
        service.site,
        service.mode,
        service.merchant,
        service.store,
        service.product,
        config.sku,
        config.price,
        config.currency,
        crypto.randomUUID(),
        now + (lifetime + 60) * 1000,
        now,
        now,
        wallId,
        now,
        actor,
      ),
  ]);
  const order = await db
    .prepare(
      `SELECT * FROM ma_orders WHERE wall_id=? AND ${live}
    AND EXISTS(SELECT 1 FROM ma_walls WHERE id=? AND ${eligible})
    AND NOT EXISTS(SELECT 1 FROM ma_orders WHERE wall_id=? AND status='review')`,
    )
    .bind(wallId, wallId, Date.now(), wallId)
    .first<Order>();
  if (!order || !matches(order, service)) {
    fail(
      'unavailable',
      'This wall is no longer eligible for a new checkout. Refresh to check its status.',
      409,
    );
  }

  let destination = order.checkout_url;
  let expires = order.expires_at;
  if (!destination) {
    try {
      // A mistaken subscription ID must never reach the cashier.
      const catalog = await client.graphql.query<{ onetimeProducts: { id: string }[] }>({
        query: `query ($storeId: String!) {
          onetimeProducts(storeId: $storeId, filter: { status: { eq: "active" } }) { id }
        }`,
        variables: { storeId: service.store },
      });
      if (
        catalog.errors?.length ||
        !catalog.data?.onetimeProducts?.some((p) => p.id === order.product_id)
      ) {
        throw new Error('One-time product unavailable.');
      }
      const result = await client.checkout.createSession(
        {
          productId: order.product_id,
          currency: order.currency,
          priceSnapshot: { amount: (order.amount / 100).toFixed(2), taxCategory: TaxCategory.DigitalGoods },
          orderMerchantExternalId: order.id,
          allowPromotionCodes: false,
          expiresInSeconds: lifetime,
          successUrl: service.site + '/api/pay/return?order=' + order.id,
          metadata: { ma_binding: order.binding, ma_sku: order.sku, ma_product: order.product_id },
        },
        { idempotencyKey: order.id },
      );
      expires = Date.parse(result.expiresAt);
      if (!validId(result.sessionId) || !Number.isFinite(expires) || expires <= Date.now())
        throw new Error();
      destination = hostedCheckout(result.checkoutUrl, service.slug, result.sessionId);
    } catch {
      await db
        .prepare(
          `UPDATE ma_orders SET status='failed',updated_at=?
        WHERE id=? AND status='pending' AND checkout_url IS NULL`,
        )
        .bind(Date.now(), order.id)
        .run();
      fail('failed', 'Checkout couldn’t start. Check your wall and try again.', 503);
    }
  }
  const commands = [
    db
      .prepare(
        `UPDATE ma_orders SET status='pending',checkout_url=?,expires_at=?,updated_at=?
    WHERE id=? AND ${live} AND (checkout_url IS NULL OR checkout_url=?)
    AND EXISTS(SELECT 1 FROM ma_walls WHERE id=? AND ${eligible})`,
      )
      .bind(destination, expires, Date.now(), order.id, destination, wallId, Date.now()),
  ];
  if (env.AWARDS_EVENTS === '1') commands.push(metric(db, 'begin_checkout', order, now));
  const [result] = await db.batch(commands);
  if (!result.meta.changes) fail('changed', 'Your wall changed. Refresh to check its status.', 409);
  return json({ url: hostedCheckout(destination, service.slug) });
}

// Avoid loose numeric conversion of customer-reported or signed money fields.
function cents(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) return -1;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

function amountMatches(data: WebhookEventData, expected: number, refund: boolean) {
  const price = refund ? data.originalPayment : data.listPrice;
  const charged = refund ? data.originalChargedAmount : data.chargedAmount;
  if (charged != null && cents(charged) !== expected) return false;
  if (data.amount != null && cents(data.amount) !== cents(refund ? data.refundedAmount : charged))
    return false;
  if (price) {
    if (
      cents(price.total) !== expected ||
      (price.discountAmount != null && cents(price.discountAmount) !== 0) ||
      (price.listTotal != null && cents(price.listTotal) !== expected)
    )
      return false;
    const tax = cents(price.taxAmount);
    if (tax < 0 || tax > expected || (price.subtotal != null && cents(price.subtotal) + tax !== expected))
      return false;
  }
  if (refund) return cents(data.refundedAmount) > 0 && cents(data.refundedAmount) <= expected;
  return cents(charged) === expected;
}

// Signed events identify the store. Check the actual one-time product and the
// merchant-store association via the merchant-authenticated SDK as well.
type Verification = {
  merchant: { id: string; storeMerchants: { store: { id: string } }[] };
  onetimeOrder: {
    id: string;
    orderMerchantExternalId: string;
    currency: string;
    testMode: boolean;
    status: string;
    onetimeProduct: { id: string };
    payments: { id: string; status: string }[];
  };
};
async function verifyOrder(client: WaffoPancake, data: WebhookEventData, order: Order, refund: boolean) {
  const response = await client.graphql.query<Verification>({
    query: `query ($id: ID!, $merchant: ID!) {
      merchant(id: $merchant) { id storeMerchants { store { id } } }
      onetimeOrder(id: $id) {
        id orderMerchantExternalId currency testMode status onetimeProduct { id }
        payments { id status }
      }
    }`,
    variables: { id: data.orderId, merchant: order.merchant_id },
  });
  const receipt = response.data?.onetimeOrder;
  const account = response.data?.merchant;
  if (response.errors?.length || !receipt || !account) throw new Error('Verification unavailable');
  return (
    account.id === order.merchant_id &&
    account.storeMerchants.some(({ store }) => store.id === order.store_id) &&
    receipt.id === data.orderId &&
    receipt.orderMerchantExternalId === order.id &&
    receipt.testMode === (order.mode === 'test') &&
    receipt.currency === order.currency &&
    receipt.onetimeProduct?.id === order.product_id &&
    (refund ||
      (receipt.status === 'completed' &&
        receipt.payments.some((p) => p.id === data.paymentId && p.status === 'succeeded')))
  );
}

async function rawWebhook(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) fail('empty', 'Missing webhook.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let length = 0,
    raw = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return raw + decoder.decode();
    length += value.byteLength;
    if (length > 128 * 1024) {
      await reader.cancel();
      fail('too_large', 'Payload too large.', 413);
    }
    raw += decoder.decode(value, { stream: true });
  }
}

// The entire event, financial transition, entitlement and metrics commit as one
// D1 batch. A full refund is terminal, even when the receipt arrives later.
async function webhook(
  request: Request,
  env: PaymentEnv,
  service: Provider,
  client: WaffoPancake,
  testKey?: string,
) {
  const signature = request.headers.get('X-Waffo-Signature');
  if (!signature) fail('signature', 'Missing signature.', 401);
  const raw = await rawWebhook(request);
  let event;
  try {
    event = verifyWebhook<WebhookEventData>(raw, signature, {
      environment: service.mode,
      publicKey: testKey,
    });
  } catch {
    fail('signature', 'Invalid signature.', 401);
  }
  if (
    event.mode !== service.mode ||
    event.storeId !== service.store ||
    !validId(event.id) ||
    !validId(event.eventId)
  )
    fail('scope', 'Unexpected event scope.', 401);
  const refund = event.eventType === 'refund.succeeded';
  if (!refund && event.eventType !== 'order.completed') return json({ ignored: true });
  const data = event.data,
    db = env.DB;
  const id = data?.orderMerchantExternalId;
  if (!id || !/^ma_[a-f0-9-]{36}$/.test(id)) return json({ ignored: true });
  const order = await db.prepare('SELECT * FROM ma_orders WHERE id=?').bind(id).first<Order>();
  if (
    !order ||
    !matches(order, service) ||
    !validId(data.orderId) ||
    (order.provider_order_id && order.provider_order_id !== data.orderId) ||
    data.orderMetadata?.ma_binding !== order.binding ||
    data.orderMetadata.ma_sku !== order.sku ||
    data.orderMetadata.ma_product !== order.product_id
  ) {
    fail('binding', 'Event does not match this order.', 409);
  }
  if (
    refund
      ? data.refundStatus !== 'succeeded'
      : data.orderStatus !== 'completed' ||
        data.paymentStatus !== 'succeeded' ||
        !validId(data.paymentId) ||
        (order.payment_id && order.payment_id !== data.paymentId)
  ) {
    fail('state', 'Payment state could not be confirmed.', 409);
  }
  const { eventId, eventType, mode } = event;
  const prior = await db
    .prepare(
      `SELECT order_id FROM ma_payment_events
    WHERE mode=? AND (delivery_id=? OR (kind=? AND event_id=?))`,
    )
    .bind(mode, event.id, eventType, eventId)
    .first<{ order_id: string }>();
  if (prior) {
    if (prior.order_id !== id) fail('duplicate', 'Mismatched event.', 409);
    return json({ ok: true });
  }
  const now = Date.now();
  if (
    data.currency !== order.currency ||
    !amountMatches(data, order.amount, refund) ||
    !(await verifyOrder(client, data, order, refund))
  ) {
    await db
      .prepare(
        `UPDATE ma_orders SET status='review',checkout_url=NULL,updated_at=?
      WHERE id=? AND status NOT IN ('paid','refunded')`,
      )
      .bind(now, id)
      .run();
    fail('review', 'Payment requires reconciliation.', 409);
  }

  const statements = [
    db
      .prepare(
        `INSERT OR IGNORE INTO ma_payment_events
      (mode,kind,event_id,delivery_id,order_id,amount,created_at)
      SELECT ?,?,?,?,id,?,? FROM ma_orders WHERE id=?
        AND (provider_order_id IS NULL OR provider_order_id=?)
        AND (?=1 OR payment_id IS NULL OR payment_id=?)`,
      )
      .bind(
        mode,
        eventType,
        eventId,
        event.id,
        refund ? cents(data.refundedAmount) : order.amount,
        now,
        id,
        data.orderId,
        Number(refund),
        data.paymentId ?? null,
      ),
  ];
  const bound = `id=? AND EXISTS(SELECT 1 FROM ma_payment_events
    WHERE order_id=ma_orders.id AND kind=? AND event_id=? AND delivery_id=?)`;
  if (refund) {
    const complete = `(SELECT SUM(amount) FROM ma_payment_events
      WHERE order_id=ma_orders.id AND kind='refund.succeeded') >= amount`;
    statements.push(
      db
        .prepare(
          `UPDATE ma_orders SET provider_order_id=?,updated_at=?,checkout_url=NULL,
        status=CASE WHEN ${complete} THEN 'refunded' WHEN paid_at IS NULL THEN 'review' ELSE status END,
        revoked_at=CASE WHEN ${complete} THEN COALESCE(revoked_at,?) ELSE revoked_at END
        WHERE ${bound}`,
        )
        .bind(data.orderId, now, now, id, eventType, eventId, event.id),
      db
        .prepare(
          `UPDATE ma_walls SET capacity=?,gold_at=NULL WHERE id=? AND deleted_at IS NULL
        AND EXISTS(SELECT 1 FROM ma_orders WHERE id=? AND status='refunded' AND granted_at IS NOT NULL)
        AND NOT EXISTS(SELECT 1 FROM ma_orders WHERE wall_id=? AND granted_at IS NOT NULL AND revoked_at IS NULL)`,
        )
        .bind(config.free, order.wall_id, id, order.wall_id),
    );
  } else {
    // A late receipt for a deleted wall or a second charge needs operator
    // reconciliation. Never resurrect the wall or grant a second pass.
    const canGrant = `revoked_at IS NULL AND EXISTS(SELECT 1 FROM ma_walls
      WHERE id=ma_orders.wall_id AND deleted_at IS NULL AND gold_at IS NULL)`;
    statements.push(
      db
        .prepare(
          `UPDATE ma_orders SET provider_order_id=?,payment_id=?,paid_at=?,updated_at=?,checkout_url=NULL,
        status=CASE WHEN revoked_at IS NOT NULL THEN 'refunded' WHEN ${canGrant} THEN 'paid' ELSE 'review' END,
        granted_at=CASE WHEN ${canGrant} THEN ? ELSE NULL END
        WHERE paid_at IS NULL AND ${bound}`,
        )
        .bind(data.orderId, data.paymentId!, now, now, now, id, eventType, eventId, event.id),
      db
        .prepare(
          `UPDATE ma_walls SET capacity=?,gold_at=(SELECT granted_at FROM ma_orders WHERE id=?)
        WHERE id=? AND deleted_at IS NULL AND gold_at IS NULL
        AND EXISTS(SELECT 1 FROM ma_orders WHERE id=? AND status='paid' AND revoked_at IS NULL)`,
        )
        .bind(config.gold, id, order.wall_id, id),
      db
        .prepare(
          `UPDATE ma_orders SET status='expired',checkout_url=NULL,updated_at=?
        WHERE wall_id=? AND ${live} AND EXISTS(SELECT 1 FROM ma_orders WHERE id=? AND status='paid')`,
        )
        .bind(now, order.wall_id, id),
    );
    if (env.AWARDS_EVENTS === '1') statements.push(metric(db, 'purchase', order, now));
  }
  await db.batch(statements);
  return json({ ok: true });
}

type LocalTest = { fetch: typeof fetch; publicKey: string };

export async function handlePayments(
  request: Request,
  env: PaymentEnv,
  test?: LocalTest,
): Promise<Response> {
  try {
    const url = new URL(request.url),
      path = url.pathname,
      db = env.DB;
    const service = provider(env);
    const post = request.method === 'POST';
    const get = request.method === 'GET';
    const enabled = paymentsEnabled(env);
    if (service && service.site !== url.origin) fail('origin', 'Open checkout from the secure site.', 403);
    if (test && service?.mode !== 'test') fail('mode', 'Invalid checkout environment.', 403);
    function client(p: Provider) {
      return new WaffoPancake({
        merchantId: p.merchant,
        privateKey: p.key,
        environment: p.mode,
        fetch: test?.fetch,
      });
    }
    if (path === '/api/pay/webhook') {
      if (!post) fail('method', 'Use POST.', 405);
      if (!service) fail('disabled', 'Payment confirmation is unavailable.', 503);
      return await webhook(request, env, service, client(service), test?.publicKey);
    }
    const { hash } = await identity(request);
    if (get && path === '/api/pay/return') {
      const wall = await db
        .prepare(
          `SELECT w.code FROM ma_orders o JOIN ma_walls w ON w.id=o.wall_id
        JOIN ma_owners a ON w.id=a.wall_id WHERE o.id=? AND o.site=? AND a.session_hash=? AND w.deleted_at IS NULL`,
        )
        .bind(url.searchParams.get('order') || '', url.origin, hash)
        .first<{ code: string }>();
      return new Response(null, {
        status: 303,
        headers: {
          ...headers,
          Location: wall ? '/m/' + wall.code + '?checkout=return' : '/recover',
        },
      });
    }
    const status = get && path.startsWith('/api/pay/status/');
    if (!status && !(post && ['/api/pay/checkout', '/api/pay/cancel'].includes(path))) {
      fail('route', 'No such payment request.', 404);
    }
    if (post && (request.headers.get('origin') !== url.origin || request.headers.get('x-awards') !== '1')) {
      fail('origin', 'Open checkout from this site.', 403);
    }
    const input = post ? await readBody(request) : {};
    const code = status ? path.slice('/api/pay/status/'.length) : input.code;
    if (!validId(code)) fail('wall', 'Check your wall code.');
    const wall = await db
      .prepare(
        `SELECT w.id,w.gold_at FROM ma_walls w JOIN ma_owners a ON w.id=a.wall_id
      WHERE w.code=? AND a.session_hash=? AND w.deleted_at IS NULL`,
      )
      .bind(code, hash)
      .first<{ id: string; gold_at: number | null }>();
    if (!wall) fail('wall', 'Open this wall as its owner.', 404);
    if (path === '/api/pay/checkout') {
      if (!enabled || !service) fail('disabled', 'Checkout isn’t available yet.', 503);
      if (input.sku !== config.sku || Object.keys(input).some((k) => !['sku', 'code'].includes(k))) {
        fail('product', 'Choose the Gold Wall Pass.');
      }
      return await checkout(env, service, client(service), wall.id, hash);
    }
    if (path === '/api/pay/cancel') {
      // This only leaves the checkout. Waffo can still settle that session.
      await db
        .prepare(
          `UPDATE ma_orders SET status='canceled',updated_at=?
        WHERE wall_id=? AND site=? AND status='pending' AND expires_at>?`,
        )
        .bind(Date.now(), wall.id, url.origin, Date.now())
        .run();
    }
    const order = await db
      .prepare(
        `SELECT CASE WHEN ${live} AND expires_at<=? THEN 'expired' ELSE status END AS state,
      expires_at FROM ma_orders WHERE wall_id=? AND site=? AND mode=?
      ORDER BY (status='review') DESC,created_at DESC,rowid DESC LIMIT 1`,
      )
      .bind(Date.now(), wall.id, url.origin, service?.mode || '')
      .first<{ state: string; expires_at: number }>();
    return json({
      enabled,
      mode: service?.mode ?? null,
      status: wall.gold_at != null ? 'paid' : order?.state || 'none',
      expiresAt: order?.expires_at,
    });
  } catch (e) {
    if (e instanceof WallError) return json({ error: e.code, message: e.message }, e.status);
    // SDK and database failures can contain credentials or customer details.
    return json(
      { error: 'unavailable', message: 'Payment confirmation is unavailable. Please try again.' },
      503,
    );
  }
}
