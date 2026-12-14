import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { config } from "../lib/config.ts";
import { handleWalls } from "../lib/walls.ts";
import { handlePayments, paymentsEnabled } from "../lib/payments.ts";
import { createTestEnvironment } from "./d1-fixture.mjs";

// Ephemeral local RSA keys exercise the real SDK's signing, validation and
// webhook verifier. The SDK's injected fetch never reaches a payment service.
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const site = "https://awards.example.test";
const merchant = "MER_" + "x".repeat(22), store = "STO_" + "T".repeat(22), product = "PROD_" + "P".repeat(22);
const settings = {
  AWARDS_STAGE: "preview", AWARDS_ORIGIN: site, AWARDS_CHECKOUT: "test", AWARDS_EVENTS: "1",
  AWARDS_WAFFO_ENVIRONMENT: "test", AWARDS_WAFFO_MERCHANT_ID: merchant,
  AWARDS_WAFFO_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }),
  AWARDS_WAFFO_STORE_ID: store, AWARDS_WAFFO_STORE_SLUG: "unit", AWARDS_WAFFO_PRODUCT_ID: product,
};

async function fixture(context) {
  const { env, sqlite, close } = createTestEnvironment();
  context.after(close);
  Object.assign(env, settings);
  const sessions = new Map();
  const switchboard = {
    product, merchant, network: true, badUrl: false, previous: [], catalog: [product],
    publicKey: publicKey.export({ type: "spki", format: "pem" }),
    async fetch(url, init) {
      const payload = JSON.parse(init.body);
      const headers = new Headers(init.headers);
      assert.ok(headers.get("x-signature"));
      assert.equal(headers.get("x-merchant-id"), merchant);
      if (!switchboard.network) throw new Error("Test network offline");
      if (payload.query) {
        if (payload.query.includes("onetimeProducts(")) {
          return Response.json({ data: { onetimeProducts: switchboard.catalog.map(id => ({ id })) } });
        }
        if (payload.query.includes("payments(filter:")) {
          return Response.json({ data: { payments: switchboard.previous } });
        }
        const id = payload.variables.id;
        const order = id.slice(4);
        return Response.json({ data: {
          merchant: { id: switchboard.merchant, storeMerchants: [{ store: { id: store } }] },
          onetimeOrder: { id, orderMerchantExternalId: order, testMode: true, currency: "USD",
            status: "completed", onetimeProduct: { id: switchboard.product },
            payments: [{ id: "PAY_" + order, status: "succeeded" }] },
        } });
      }
      const id = payload.orderMerchantExternalId;
      assert.equal(headers.get("x-idempotency-key"), id);
      sessions.set(id, payload);
      const sessionId = "cs_" + id;
      const destination = switchboard.badUrl ? site : "https://pancake.waffo.ai";
      return Response.json({ data: { sessionId, expiresAt: new Date(Date.now() + 900000).toISOString(),
        checkoutUrl: destination + "/store/unit/checkout/" + sessionId } });
    },
  };
  const payment = request => handlePayments(request, env, switchboard);
  function browser() {
    let cookie;
    return async (path, body, extra = {}) => {
      const headers = new Headers({ origin: site, "x-awards": "1", "content-type": "application/json", ...extra });
      if (cookie) headers.set("cookie", cookie);
      const r = new Request(site + path, { method: body ? "POST" : "GET", body: JSON.stringify(body), headers });
      const result = await (path.startsWith("/api/pay/") ? payment(r) : handleWalls(r, env.DB));
      cookie = result.headers.get("set-cookie")?.split(";")[0] || cookie;
      return { status: result.status, data: result.status === 303 ? result.headers.get("location") : await result.json() };
    };
  }
  function event(id, refund = false, override = {}) {
    const kind = refund ? "refund.succeeded" : "order.completed";
    const price = { total: "4.99", subtotal: "4.50", taxAmount: "0.49", discountAmount: "0.00" };
    return {
      id: crypto.randomUUID(), eventId: (refund ? "REF_" : "PAY_") + id,
      eventType: kind, mode: "test", storeId: store, timestamp: new Date().toISOString(),
      data: {
        orderId: "ORD_" + id, orderStatus: "completed", currency: "USD",
        orderMerchantExternalId: id, orderMetadata: sessions.get(id).metadata,
        ...(refund ? { refundStatus: "succeeded", refundedAmount: "4.99", originalChargedAmount: "4.99", originalPayment: price }
          : { paymentStatus: "succeeded", paymentId: "PAY_" + id, chargedAmount: "4.99", listPrice: price }),
        ...override,
      },
    };
  }
  function deliver(payload, alteration) {
    const raw = JSON.stringify(payload);
    const now = Date.now() - (alteration === "stale" ? 86400000 : 0);
    const signature = "t=" + now + ",v1=" + sign("RSA-SHA256", Buffer.from(now + "." + raw), privateKey).toString("base64");
    return payment(new Request(site + "/api/pay/webhook", {
      method: "POST", headers: { "X-Waffo-Signature": alteration === "unsigned" ? "" : signature },
      body: alteration === "tamper" ? raw + " " : raw,
    }));
  }
  const owner = browser();
  async function create() {
    const wall = await owner("/api/create", {
      name: "Maya", mode: "anytime", theme: "Midnight", timeZone: "UTC", predictions: [], requestId: crypto.randomUUID(),
    });
    assert.equal(wall.status, 200);
    return wall.data;
  }
  const { code, recoveryCode } = await create();
  const checkout = (as = owner, target = code) => as("/api/pay/checkout", { code: target, sku: config.sku });
  const begin = async () => {
    const result = await checkout();
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data.url.split("/cs_")[1];
  };
  const status = async () => (await owner("/api/pay/status/" + code)).data.status;
  const view = async (as = owner) => (await as("/api/m/" + code)).data;
  const send = async () => browser()("/api/w/" + code + "/send", {
    anonymous: true, note: "private", awardId: "best-listener", requestId: crypto.randomUUID(),
  });
  return { owner, code, recoveryCode, create, browser, checkout, begin, event, deliver, status, view,
    env, sqlite, sessions, switchboard, send };
}

test("checkout is closed by default, requires matching stage, credentials and HTTPS", async t => {
  const f = await fixture(t);
  assert.equal(paymentsEnabled({}), false);
  assert.equal(paymentsEnabled(settings), true);
  const prod = { ...settings, AWARDS_WAFFO_ENVIRONMENT: "prod", AWARDS_CHECKOUT: "prod" };
  assert.equal(paymentsEnabled(prod), false);
  assert.equal(paymentsEnabled({ ...prod, AWARDS_STAGE: "production" }), true);
  for (const override of [{ AWARDS_STAGE: "production" }, { AWARDS_ORIGIN: "http://localhost" },
    { AWARDS_CHECKOUT: "off" }, { AWARDS_WAFFO_PRIVATE_KEY: "" }, { AWARDS_WAFFO_PRODUCT_ID: "" }]) {
    Object.assign(f.env, settings, override);
    assert.equal(paymentsEnabled(f.env), false);
    assert.notEqual((await f.checkout()).status, 200);
  }
  assert.equal(f.sessions.size, 0);
});

test("owner and SKU checks, CSRF protection, trusted destination, closure and deadline", async t => {
  const { owner, code, browser, checkout, sessions, switchboard, status, sqlite } = await fixture(t);
  assert.equal((await checkout(browser())).status, 404);
  assert.equal((await browser()("/api/pay/status/" + code)).status, 404);
  for (const extra of [{ sku: "unknown" }, { amount: 1 }, { currency: "EUR" }]) {
    assert.equal((await owner("/api/pay/checkout", { code, sku: config.sku, ...extra })).status, 400);
  }
  for (const headers of [{ origin: "https://another.example.test" }, { "x-awards": "" }]) {
    assert.equal((await owner("/api/pay/checkout", { code, sku: config.sku }, headers)).status, 403);
  }
  switchboard.network = false;
  assert.equal((await checkout()).status, 503);
  assert.equal(await status(), "failed");
  switchboard.network = true;
  switchboard.catalog = [];
  assert.equal((await checkout()).status, 503);
  assert.equal(sessions.size, 0);
  switchboard.catalog = [product];
  switchboard.badUrl = true;
  assert.equal((await checkout()).status, 503);
  switchboard.badUrl = false;
  assert.equal((await checkout()).status, 200);
  assert.equal(sessions.size, 1);
  sqlite.exec("UPDATE ma_walls SET mode='nye',unlock_at=1");
  assert.equal((await checkout()).status, 409);
  sqlite.exec("UPDATE ma_walls SET mode='anytime',unlock_at=NULL");
  await owner("/api/m/" + code + "/close", {});
  assert.equal((await checkout()).status, 409);
});

test("resume or cancel the same checkout, return URL never grants access, delayed receipt wins", async t => {
  const { begin, code, owner, sessions, browser, status, deliver, event, view, env, sqlite, switchboard, checkout } = await fixture(t);
  const [id, duplicate] = await Promise.all([begin(), begin()]);
  assert.equal(id, duplicate);
  const params = sessions.get(id);
  assert.equal(params.priceSnapshot.amount, "4.99");
  assert.equal(params.productId, product);
  assert.equal(params.currency, "USD");
  assert.equal(params.allowPromotionCodes, false);
  assert.equal(params.successUrl, site + "/api/pay/return?order=" + id);
  assert.ok(!JSON.stringify(params).includes(code));
  const path = params.successUrl.slice(site.length);
  assert.equal((await browser()(path)).data, "/recover");
  assert.equal((await owner(path)).data, "/m/" + code + "?checkout=return");
  assert.equal(await status(), "pending");
  await owner("/api/pay/cancel", { code });
  assert.equal(await status(), "canceled");
  assert.equal((await view()).capacity, 12);
  assert.equal(await begin(), id);
  sqlite.exec("UPDATE ma_orders SET expires_at=1");
  assert.equal(await status(), "expired");
  for (const state of ["pending", "succeeded"]) {
    switchboard.previous = [{ status: state }];
    assert.equal((await checkout()).data.error, "confirming");
    assert.equal(sessions.size, 1);
  }
  env.AWARDS_CHECKOUT = "off";
  assert.equal((await deliver(event(id))).status, 200);
  assert.equal(await status(), "paid");
});

test("tampering, wrong environment, merchant, store, product, amount and status fail closed", async t => {
  const { begin, deliver, event, switchboard, status, view } = await fixture(t);
  const id = await begin(), e = event(id);
  for (const reason of ["unsigned", "tamper", "stale"]) assert.equal((await deliver(e, reason)).status, 401);
  for (const wrong of [
    { ...e, storeId: "unknown" }, { ...e, mode: "prod" }, event(id, false, { paymentStatus: "failed" }),
    event(id, false, { orderMetadata: {} }), event(id, false, { chargedAmount: "4.98" }),
    event(id, false, { currency: "CAD" }), event(id, false, { chargedAmount: undefined }),
    event(id, false, { listPrice: { total: "6", taxAmount: "1.01" } }),
  ]) assert.ok((await deliver(wrong)).status >= 400);
  switchboard.merchant = "wrong";
  assert.equal((await deliver(e)).status, 409);
  switchboard.merchant = merchant;
  switchboard.product = "wrong";
  assert.equal((await deliver(e)).status, 409);
  assert.equal(await status(), "review");
  assert.equal((await view()).capacity, 12);
});

test("atomic fulfillment, event dedupe, recovery, wall isolation and non-destructive refund", async t => {
  const { checkout, begin, event, deliver, owner, create, browser, recoveryCode, view, send, status, sqlite } = await fixture(t);
  const second = await create();
  assert.equal((await send()).status, 200);
  const id = await begin(), paid = event(id);
  for (const result of await Promise.all([deliver(paid), deliver(paid)])) assert.equal(result.status, 200);
  assert.equal((await deliver({ ...paid, id: crypto.randomUUID() })).status, 200);
  assert.equal((await checkout()).status, 409);
  const recovered = browser();
  assert.equal((await recovered("/api/recover", { recoveryCode })).status, 200);
  const wall = await view(recovered);
  assert.equal(wall.capacity, 30);
  assert.equal(wall.theme, "Gold Spotlight");
  assert.equal(wall.trophies.length, 1);
  assert.equal((await owner("/api/m/" + second.code)).data.capacity, 12);
  for (let i = 1; i < 13; i++) assert.equal((await send()).status, 200);
  const refund = event(id, true);
  assert.equal((await deliver(refund, "tamper")).status, 401);
  assert.equal(await status(), "paid");
  assert.equal((await deliver(refund)).status, 200);
  assert.equal((await deliver(refund)).status, 200);
  assert.equal((await deliver(paid)).status, 200);
  assert.equal(await status(), "refunded");
  const restored = await view();
  assert.equal(restored.theme, "Midnight");
  assert.equal(restored.capacity, 12);
  assert.equal(restored.trophies.length, 13);
  assert.equal((await send()).status, 409);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM ma_payment_events").get().n, 2);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM ma_events WHERE event='purchase'").get().n, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM ma_events WHERE event='begin_checkout'").get().n, 1);
});

test("partial refunds accumulate only once, refund-first delivery cannot re-grant", async t => {
  const { begin, deliver, event, status, view } = await fixture(t);
  const id = await begin();
  const partial = event(id, true, { refundedAmount: "2.50" });
  await deliver(partial);
  await deliver(partial);
  assert.equal((await deliver(event(id))).status, 200);
  assert.equal(await status(), "paid");
  await deliver({ ...event(id, true, { refundedAmount: "2.49" }), eventId: "second" });
  assert.equal(await status(), "refunded");
  const next = await begin();
  await deliver(event(next, true));
  await deliver(event(next));
  assert.equal(await status(), "refunded");
  assert.equal((await view()).capacity, 12);
});

test("a delayed receipt cannot recreate deleted walls, metrics or checkout secrets", async t => {
  const { begin, owner, code, sqlite, deliver, event } = await fixture(t);
  const id = await begin();
  assert.equal((await owner("/api/m/" + code + "/delete", { confirm: true })).status, 200);
  assert.equal(sqlite.prepare("SELECT checkout_url FROM ma_orders").get().checkout_url, null);
  await deliver(event(id));
  assert.equal(sqlite.prepare("SELECT status FROM ma_orders").get().status, "review");
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM ma_events").get().n, 0);
  assert.equal(sqlite.prepare("SELECT gold_at FROM ma_walls").get().gold_at, null);
});

test("a failed batch grants nothing; a retry can still settle after service recovery", async t => {
  const { begin, event, deliver, switchboard, view, status, sqlite } = await fixture(t);
  const receipt = event(await begin());
  switchboard.network = false;
  assert.equal((await deliver(receipt)).status, 503);
  switchboard.network = true;
  sqlite.exec(`CREATE TRIGGER abort_grant BEFORE UPDATE OF gold_at ON ma_walls
    BEGIN SELECT RAISE(ABORT,'unavailable'); END`);
  assert.equal((await deliver(receipt)).status, 503);
  assert.equal(await status(), "pending");
  assert.equal((await view()).capacity, 12);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM ma_payment_events").get().n, 0);
  sqlite.exec("DROP TRIGGER abort_grant");
  assert.equal((await deliver(receipt)).status, 200);
  assert.equal((await view()).capacity, 30);
});

test("rollback against a disposable DB leaves other tables and wall content intact", async t => {
  const { begin, deliver, event, send, view, sqlite } = await fixture(t);
  await send();
  await deliver(event(await begin()));
  sqlite.exec(readFileSync(new URL("../rollback/payments.sql", import.meta.url), "utf8"));
  assert.equal((await view()).capacity, 30);
  assert.equal((await view()).trophies.length, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name IN ('ma_orders','ma_payment_events','ma_remove_checkout')").get().n, 0);
});
