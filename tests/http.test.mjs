import assert from "node:assert/strict";
import test from "node:test";
import { serve } from "../lib/handler.ts";
import { createTestEnvironment } from "./d1-fixture.mjs";

// Exercise the complete Worker route and SQLite migrations in process. The
// reserved origin lets us verify HTTPS cookies and origin rules without I/O.
const origin = "https://awards.example.test";
const other = "https://another.example.test";
const deadline = Date.parse("2027-01-01T01:00:00Z"); // 8 PM in New York
const predictions = ["meme-curator", "chat-mvp", "best-listener"];
const award = { anonymous: false, signature: "Kepler-847", note: "Amber notebook 931", awardId: "late-night-lifeline" };

function privateResponse(response) {
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
}

function absent(text, forbidden) {
  for (const value of forbidden) assert.ok(!text.includes(value), "A private field was disclosed.");
}

function fixture(t) {
  const { env, sqlite, close } = createTestEnvironment();
  t.after(close);
  Object.assign(env, { AWARDS_STAGE: "production", AWARDS_ORIGIN: origin, AWARDS_EVENTS: "1" });
  let time = deadline - 60000;
  t.mock.method(Date, "now", () => time);
  function browser() {
    let cookie;
    return async function request(path, body, status = 200, options = {}) {
      const headers = new Headers(body ? { origin, "x-awards": "1", "content-type": "application/json" } : {});
      if (cookie) headers.set("cookie", cookie);
      for (const [key, value] of Object.entries(options.headers || {})) {
        if (value === null) headers.delete(key);
        else headers.set(key, value);
      }
      const req = new Request((options.host || origin) + path, {
        method: options.method || (body ? "POST" : "GET"), headers, body: JSON.stringify(body),
      });
      const response = await serve(req, env);
      assert.equal(response.status, status);
      privateResponse(response);
      const nextCookie = response.headers.get("Set-Cookie");
      if (nextCookie) {
        assert.match(nextCookie, /^__Host-ma_session=.*; Path=\/;.*HttpOnly; SameSite=Lax; Secure$/);
        cookie = nextCookie.split(";")[0];
      }
      const raw = await response.text();
      if (cookie) absent(raw, [cookie.split("=")[1]]);
      const type = response.headers.get("content-type") || "";
      if (type.includes("text/html")) {
        const csp = response.headers.get("Content-Security-Policy");
        assert.match(csp, /frame-ancestors 'none'/);
        assert.match(csp, /script-src 'self'/);
        assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
      }
      return { raw, headers: response.headers, data: type.includes("application/json") ? JSON.parse(raw) : null };
    };
  }
  async function create(owner) {
    const { data } = await owner("/api/create", {
      name: "River & Co", predictions, mode: "nye", timeZone: "America/New_York", requestId: crypto.randomUUID(),
    });
    return { ...data, invite: "/w/" + data.code, manage: "/m/" + data.code };
  }
  return { env, sqlite, browser, create, setTime: value => { time = value; } };
}

test("only a production public frame gets the cookieless PVUV script and network access", async t => {
  const { env } = fixture(t);
  const frame = path => serve(new Request(origin + path, { headers: { "Sec-Fetch-Dest": "iframe" } }), env);
  const page = await serve(new Request(origin + "/pricing"), env);
  assert.doesNotMatch(page.headers.get("Content-Security-Policy"), /pvuv/);
  assert.match(await page.text(), /<iframe[^>]+src="\/pricing"/);
  const response = await frame("/pricing");
  privateResponse(response);
  assert.equal(response.headers.has("Set-Cookie"), false);
  const policy = response.headers.get("Content-Security-Policy");
  assert.match(policy, /sandbox allow-scripts;/);
  assert.match(policy, /script-src https:\/\/www\.pvuv\.ai\/f\.js; connect-src https:\/\/in\.pvuv\.ai/);
  const html = await response.text();
  assert.match(html, /<script defer src="https:\/\/www\.pvuv\.ai\/f\.js" data-site="fSLXto2M" data-api="https:\/\/in\.pvuv\.ai"/);
  assert.match(html, /data-cookieless="always"/);
  assert.doesNotMatch(html, /<iframe|main\.js|<form/);
  for (const path of ["/mine", "/recover", "/code", "/missing", "/pricing?test=private"]) {
    const other = await frame(path);
    assert.doesNotMatch(other.headers.get("Content-Security-Policy"), /pvuv/);
    assert.doesNotMatch(await other.text(), /pvuv\.ai/);
  }
  env.AWARDS_STAGE = "preview";
  assert.doesNotMatch(await (await frame("/pricing")).text(), /<iframe|pvuv\.ai/);
});

test("router requires same origin, JSON and custom header, including account recovery and checkout", async t => {
  const { browser, create, sqlite } = fixture(t);
  const owner = browser(), guest = browser();
  const { code, invite, manage, recoveryCode } = await create(owner);
  for (const headers of [{ origin: null }, { origin: other }, { "x-awards": null }, { "sec-fetch-site": "cross-site" }]) {
    await guest("/api/recover", { recoveryCode }, 403, { headers });
    await owner("/api" + manage + "/delete", { confirm: true }, 403, { headers });
    await guest("/api" + invite + "/send", { ...award, requestId: crypto.randomUUID() }, 403, { headers });
    await owner("/api/pay/checkout", { code }, 403, { headers });
  }
  await guest("/api/recover", { recoveryCode }, 415, { headers: { "content-type": "text/plain" } });
  await guest("/api/recover", { recoveryCode }, 403, { host: other, headers: { origin: other } });
  await guest("/api/pay/status/" + code, undefined, 404);
  assert.equal((await owner("/api/pay/status/" + code)).data.enabled, false);
  const redirect = await guest("/api/pay/return?order=unknown", undefined, 303);
  assert.equal(redirect.headers.get("Location"), "/recover");
  await guest(manage, undefined, 403);
  assert.equal((await owner("/api" + manage)).data.count, 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ma_owners").get().n, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ma_orders").get().n, 0);
});

test("server-rendered previews, GET, HEAD and locked APIs never disclose a timed award or open it", async t => {
  const { browser, create, sqlite, setTime } = fixture(t);
  const owner = browser(), friend = browser(), crawler = browser();
  const { code, invite, manage, recoveryCode } = await create(owner);
  const secret = [award.signature, award.note, award.awardId, "Late-Night Lifeline", recoveryCode];
  const visitorSecret = [...secret, ...predictions, "predictions"];
  const firstPaint = await friend(invite);
  assert.match(firstPaint.raw, /Give River &amp; Co a 2026 award/);
  const header = firstPaint.raw.split("</head>")[0];
  assert.match(header, /property="og:title"/);
  absent(header, [...visitorSecret, "River", code, "application/ld+json"]);
  absent((await friend("/api" + invite + "/send", { ...award, requestId: crypto.randomUUID() })).raw, visitorSecret);
  setTime(deadline - 1);
  const spoof = { headers: { date: new Date(deadline + 86400000).toUTCString(), "x-aw-timezone": "Asia/Shanghai" } };
  for (const who of [owner, friend, crawler]) {
    const preview = await who(invite, undefined, 200, { headers: { "user-agent": "OAI-SearchBot" } });
    assert.equal(preview.raw, firstPaint.raw);
    absent(preview.raw, visitorSecret);
    absent((await who("/api" + invite)).raw, visitorSecret);
    absent((await who(manage, undefined, who === owner ? 200 : 403)).raw, visitorSecret);
  }
  const head = await crawler(invite, undefined, 200, { method: "HEAD" });
  assert.equal(head.raw, "");
  assert.equal(head.headers.has("Set-Cookie"), false);
  await crawler("/api" + invite + "/send", undefined, 404);
  await owner("/api" + manage + "/open", undefined, 404);
  const locked = await owner("/api" + manage, undefined, 200, spoof);
  assert.equal(locked.data.locked, true);
  assert.equal(locked.data.count, 1);
  assert.deepEqual(locked.data.predictions, predictions);
  absent(locked.raw, secret);
  absent((await owner("/api" + manage + "/open", { all: true, now: deadline }, 409, spoof)).raw, secret);
  assert.equal(sqlite.prepare("SELECT opened_at FROM ma_trophies").get().opened_at, null);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ma_events WHERE event='invite_opened'").get().n, 0);
  setTime(deadline);
  absent((await owner("/api" + manage)).raw, secret);
  const opened = await owner("/api" + manage + "/open", { all: true });
  assert.equal(opened.data.trophies[0].signature, award.signature);
  assert.equal(opened.data.trophies[0].note, award.note);
  absent((await owner(manage)).raw, visitorSecret);
  absent((await friend("/api" + invite)).raw, visitorSecret);
  absent((await friend("/api" + manage, undefined, 403)).raw, visitorSecret);
});

test("private HTML requires a real owner session and deletion disables all previously usable routes", async t => {
  const { browser, create } = fixture(t);
  const owner = browser(), recovered = browser();
  const { code, recoveryCode, invite, manage } = await create(owner);
  for (const path of ["/recover", "/mine", "/code"]) {
    absent((await recovered(path)).raw, [code, recoveryCode, "River"]);
  }
  await recovered("/w", undefined, 404);
  await recovered("/w/invalid", undefined, 404);
  await recovered("/api/recover", { recoveryCode: code }, 403);
  await recovered(manage, undefined, 403);
  const response = await recovered("/api/recover", { recoveryCode });
  assert.deepEqual(response.data, { code });
  absent((await recovered(manage)).raw, [recoveryCode]);
  await recovered("/api" + manage + "/delete", { confirm: true });
  for (const who of [owner, recovered, browser()]) {
    for (const path of [invite, manage, "/api" + invite, "/api" + manage]) {
      const gone = await who(path, undefined, 410);
      absent(gone.raw, ["River", recoveryCode]);
      assert.match(gone.raw, /deleted/);
    }
    assert.deepEqual((await who("/api/me")).data.walls, []);
  }
  await browser()("/api/recover", { recoveryCode }, 403);
});

test("missing or failed storage returns a private retryable response without infrastructure details", async t => {
  const { env, browser } = fixture(t);
  for (const db of [undefined, { prepare() { throw new Error("private infrastructure marker"); } }]) {
    env.DB = db;
    for (const path of ["/api/me", "/w/0123456789abcdef"]) {
      const response = await browser()(path, undefined, 503);
      assert.match(response.data.message, /try again/i);
      absent(response.raw, ["private infrastructure marker", "0123456789abcdef", "D1"]);
    }
  }
});
