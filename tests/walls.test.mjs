import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleWalls, session } from "../lib/walls.ts";
import { createTestEnvironment, createTestClient } from "./d1-fixture.mjs";

const start = Date.parse("2026-12-14T14:30:00Z");
const picks = ["best-listener", "meme-curator", "chat-mvp"];
const hero = "gefei-hackathon-hero";
const greeting = "You stayed on the phone until I got home. I still remember that.";
const create = (options = {}) => ({
  requestId: crypto.randomUUID(), name: "  Maya  ", predictions: picks, theme: "Midnight",
  mode: "anytime", timeZone: "America/New_York", ...options,
});
const give = (options = {}) => ({
  requestId: crypto.randomUUID(), awardId: "best-listener", anonymous: true, note: greeting, ...options,
});

function setup(t, metrics = true) {
  const fx = createTestEnvironment();
  t.after(() => fx.close());
  let now = start;
  const client = () => createTestClient((r, env) => handleWalls(r, env.DB, now, metrics), fx.env);
  const owner = client(), friend = client();
  const one = (sql, ...values) => fx.sqlite.prepare(sql).get(...values);
  const events = (name) => one("SELECT COUNT(*) n FROM ma_events WHERE event=?", name).n;
  const wall = async (options) => {
    const result = await owner.request("/api/create", create(options));
    assert.equal(result.status, 200);
    const { code, recoveryCode } = result.data;
    const invite = "/api/w/" + code, manage = "/api/m/" + code;
    return {
      code, recoveryCode, invite, manage,
      view: async () => (await owner.request(manage)).data,
      send: (body = give(), who = friend) => who.request(invite + "/send", body),
      open: async (body = { all: true }) => (await owner.request(manage + "/open", body)).data,
    };
  };
  return {
    ...fx, owner, friend, client, wall, one, events,
    clock: ms => { now = ms; },
    track: enabled => { metrics = enabled; },
  };
}

test("isolated visitors, private award, browser revisit, recovery and independent child wall", async t => {
  const { owner, friend, client, wall, one, events, env } = setup(t);
  const { code, recoveryCode, invite, manage, view, send, open } = await wall();
  assert.match(code, /^[A-Za-z0-9_-]{16}$/);
  assert.match(recoveryCode, /^MA-[A-Za-z0-9_-]{43}$/);
  assert.match(owner.cookie, /^__Host-ma_session=/);
  const device = await session(new Request("https://local.test/", { headers: { cookie: owner.cookie } }), env.DB);
  assert.equal(device.cookie, undefined);
  assert.equal(device.hash, one("SELECT session_hash FROM ma_owners").session_hash);
  assert.notEqual(device.hash, owner.cookie.split("=")[1]);
  assert.notEqual(one("SELECT recovery_hash FROM ma_walls").recovery_hash, recoveryCode);
  assert.equal(one("SELECT time_zone FROM ma_walls").time_zone, null);
  assert.deepEqual((await owner.request("/api/me")).data.walls, [{ code, name: "Maya", year: 2026 }]);
  assert.deepEqual((await friend.request("/api/me")).data.walls, []);
  assert.equal((await owner.request(manage + "/open")).status, 404);
  assert.equal((await friend.request(manage)).status, 403);
  assert.equal((await friend.request(manage + "/delete", { confirm: true })).status, 403);
  assert.equal((await friend.request("/api/recover", { recoveryCode: code })).status, 403);
  assert.equal((await friend.request("/api/recover", { recoveryCode: "Maya" })).status, 403);
  assert.equal((await send(give(), owner)).status, 403);
  assert.equal((await view()).count, 0);
  const attempt = give({ signature: "Discard me" });
  const sent = await send(attempt);
  assert.equal(sent.status, 200);
  assert.deepEqual(sent.data, { ok: true });
  assert.equal(one("SELECT signature FROM ma_trophies").signature, null);
  assert.equal((await send(attempt)).status, 200);
  assert.equal((await send({ ...attempt, note: "Changed" })).status, 409);
  assert.equal((await send()).status, 409);
  const sealed = await view();
  assert.equal(sealed.count, 1);
  assert.equal(sealed.matches, 0);
  assert.deepEqual(sealed.results, []);
  assert.deepEqual(Object.keys(sealed.trophies[0]).sort(), ["id", "openedAt"]);
  const id = sealed.trophies[0].id;
  assert.equal((await friend.request(manage + "/open", { id })).status, 403);
  const opened = await open({ id });
  assert.equal(opened.matches, 1);
  assert.deepEqual(opened.results, [{ awardId: "best-listener", count: 1 }]);
  assert.equal(opened.trophies[0].note, greeting);
  assert.equal(opened.trophies[0].signature, null);
  assert.deepEqual(await open({ id }), opened);
  assert.equal(events("award_opened"), 1);
  assert.equal(events("award_sent"), 1);
  assert.equal(events("first_award_received"), 1);
  for (const who of [owner, friend, client()]) {
    const result = await who.request(invite);
    assert.equal(result.response.headers.get("Cache-Control"), "private, no-store");
    assert.equal(result.response.headers.get("Referrer-Policy"), "no-referrer");
    assert.equal(result.response.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.deepEqual(Object.keys(result.data).sort(), [
      "blocked", "capacity", "closed", "code", "count", "full", "locked", "mode",
      "name", "now", "owner", "sent", "theme", "timeZone", "unlockAt", "year",
    ]);
    assert.equal(result.data.sent, who === friend);
    assert.equal(result.data.owner, who === owner);
    assert.ok(!JSON.stringify(result.data).includes(greeting));
  }
  const device2 = client();
  assert.equal((await device2.request("/api/recover", { recoveryCode })).data.code, code);
  assert.deepEqual((await device2.request(manage)).data, opened);
  assert.equal((await send(give(), device2)).status, 403);
  const child = await friend.request("/api/create", create({ name: "Eli", predictions: [], source: code }));
  const other = "/api/m/" + child.data.code;
  assert.notEqual(child.data.code, code);
  const empty = (await friend.request(other)).data;
  assert.equal(empty.count, 0);
  assert.equal(empty.matches, null);
  assert.deepEqual(empty.predictions, []);
  assert.equal((await owner.request(other)).status, 403);
  assert.equal((await friend.request(manage)).status, 403);
  assert.equal((await client().request("/api/create", create({ source: code }))).status, 200);
  assert.equal(events("child_wall_created"), 1);
  assert.equal(one("SELECT COUNT(*) n FROM ma_referrals").n, 1);
});

test("Gefei gifts keep anonymous notes private, count repeats once in predictions and track real actions", async t => {
  const { owner, friend, client, wall, sqlite, events } = setup(t);
  const { code, recoveryCode, invite, manage, view, send, open } = await wall({
    predictions: [hero, "best-listener", "chat-mvp"],
  });
  const log = (who, event, action, award_id = hero) => who.request("/api/event", {
    event, action, code, award_id, award_type: "forged", note: greeting, recoveryCode, name: "Maya",
  });
  for (const action of ["link", "qr", "qr_download"])
    assert.equal((await log(owner, "invite_action", action)).status, 200);
  assert.equal((await log(friend, "invite_action", "qr_download")).status, 403);
  assert.equal((await log(owner, "result_shared", "card")).status, 400);
  for (const bad of [null, [hero], "unknown", recoveryCode])
    assert.equal((await log(friend, "award_selected", null, bad)).status, 400);
  await log(owner, "award_selected");
  assert.equal(events("award_selected"), 0);
  await log(friend, "award_selected");
  await log(friend, "award_selected");
  assert.equal(events("award_selected"), 1);
  const gift = give({ awardId: hero, signature: "Discard me" });
  assert.equal((await send(gift)).status, 200);
  assert.equal((await send(gift)).status, 200);
  assert.equal((await send(give({ awardId: hero }))).data.error, "already_sent");
  await log(friend, "award_selected", null, "brave");
  await send(give({ awardId: hero, anonymous: false, signature: "Finch" }), client());
  await send(give(), client());
  const sealed = await view();
  assert.equal(sealed.matches, 0);
  assert.equal(sealed.count, 3);
  assert.ok(sealed.trophies.every(trophy => !trophy.awardId && !trophy.note && !trophy.signature));
  const first = await open({ id: sealed.trophies[0].id });
  assert.equal(first.matches, 1);
  assert.equal(first.trophies[0].signature, null);
  assert.equal(first.trophies[0].note, greeting);
  const opened = await open();
  assert.equal(opened.matches, 2);
  assert.equal(opened.trophies[1].signature, "Finch");
  assert.deepEqual(opened.results, [{ awardId: hero, count: 2 }, { awardId: "best-listener", count: 1 }]);
  assert.deepEqual(await view(), opened);
  assert.deepEqual(await open(), opened);
  assert.equal((await friend.request(manage)).status, 403);
  const preview = JSON.stringify((await friend.request(invite)).data);
  for (const secret of [greeting, recoveryCode, "/m/", hero, "Finch", "Discard me"]) assert.ok(!preview.includes(secret));
  assert.equal((await log(owner, "result_shared", "card")).status, 200);
  const child = create({ source: code, predictions: [] });
  const result = await friend.request("/api/create", child);
  assert.equal(result.status, 200);
  assert.deepEqual((await friend.request("/api/create", child)).data, result.data);
  assert.equal(events("child_wall_created"), 1);
  const details = event => sqlite.prepare("SELECT detail FROM ma_events WHERE event=? ORDER BY rowid")
    .all(event).map(r => r.detail);
  const special = { award_id: hero, award_type: "special_edition" };
  const standard = { award_id: "best-listener", award_type: "standard" };
  assert.deepEqual(details("invite_action"), ["link", "qr", "qr_download"]);
  assert.deepEqual(details("result_shared"), ["card"]);
  assert.deepEqual(details("award_selected").map(JSON.parse), [special]);
  for (const event of ["award_sent", "award_opened"])
    assert.deepEqual(details(event).map(JSON.parse), [special, special, standard]);
  const logs = JSON.stringify(sqlite.prepare("SELECT * FROM ma_events").all());
  for (const secret of [greeting, code, recoveryCode, "Maya", "chat-mvp", "forged", "Finch", "Discard me"])
    assert.ok(!logs.includes(secret));
});

test("withdraw and remove erase the choice from analytics even after tracking is turned off", async t => {
  const { owner, friend, client, wall, sqlite, events, track } = setup(t);
  const { code, invite, manage, send, open } = await wall({ predictions: [] });
  const other = client();
  for (const [who, awardId] of [[friend, hero], [other, "brave"]]) {
    await who.request("/api/event", { code, event: "award_selected", award_id: awardId });
    await send(give({ awardId }), who);
  }
  const { trophies } = await open();
  const logs = () => JSON.stringify(sqlite.prepare("SELECT * FROM ma_events").all());
  assert.equal(events("award_selected"), 2);
  assert.ok(logs().includes(hero));
  track(false);
  assert.equal((await friend.request(invite + "/withdraw", {})).status, 200);
  assert.ok(!logs().includes(hero));
  assert.ok(logs().includes("brave"));
  assert.equal(events("award_selected"), 1);
  assert.equal((await owner.request(manage + "/remove", { id: trophies[1].id })).status, 200);
  assert.ok(!logs().includes("brave"));
  assert.equal(events("award_selected"), 0);
  assert.equal(events("award_sent"), 2);
  assert.equal(events("award_opened"), 2);
});

test("a saved Gold wall and invitation keep their original data, permissions and 30 slots", async t => {
  const { env, sqlite, owner, friend } = setup(t);
  await owner.request("/api/me");
  const device = await session(new Request("https://local.test/", { headers: { cookie: owner.cookie } }), env.DB);
  sqlite.exec(`
    INSERT INTO ma_walls(id,code,request_hash,name,year,theme,predictions,mode,capacity,gold_at,created_at)
      VALUES ('old','0123456789abcdef','hash','Maya',2026,'Midnight','["brave","chat-mvp","best-listener"]','anytime',30,2,1);
    INSERT INTO ma_trophies(id,wall_id,award_id,note,anonymous,sender_hash,request_hash,created_at,opened_at)
      VALUES ('gift','old','brave','A private message',1,'sender','gift-hash',3,4);
  `);
  sqlite.prepare("INSERT INTO ma_owners(wall_id,session_hash,created_at) VALUES('old',?,1)").run(device.hash);
  const invite = "/api/w/0123456789abcdef", manage = "/api/m/0123456789abcdef";
  const preview = (await friend.request(invite)).data;
  assert.equal(preview.capacity, 30);
  assert.equal(preview.count, 1);
  assert.equal((await friend.request(manage)).status, 403);
  assert.equal((await friend.request(invite + "/send", give({ awardId: hero }))).status, 200);
  const opened = (await owner.request(manage + "/open", { all: true })).data;
  assert.equal(opened.gold, true);
  assert.equal(opened.capacity, 30);
  assert.equal(opened.matches, 1);
  assert.equal(opened.trophies[0].note, "A private message");
  assert.equal(opened.trophies[1].awardId, hero);
});

test("previous Hackathon Hero IDs and new gifts count as one prediction without rewriting old data", async t => {
  const { client, wall, sqlite, one } = setup(t);
  const { send, open } = await wall();
  await send();
  sqlite.exec(`
    UPDATE ma_walls SET predictions='["hackathon-hero","chat-mvp","brave"]';
    UPDATE ma_trophies SET award_id='hackathon-hero';
  `);
  await send(give({ awardId: hero }), client());
  const result = await open();
  assert.deepEqual(result.predictions, [hero, "chat-mvp", "brave"]);
  assert.deepEqual(result.results, [{ awardId: hero, count: 2 }]);
  assert.equal(result.matches, 1);
  assert.ok(result.trophies.every(t => t.awardId === hero));
  assert.equal(one("SELECT count(*) n FROM ma_trophies WHERE award_id='hackathon-hero'").n, 1);
});

test("timed Gefei gifts unlock alongside older awards and preserve their original score", async t => {
  const { owner, client, wall, events, clock } = setup(t);
  const { manage, invite, send, view, open } = await wall({ mode: "nye", timeZone: "Asia/Shanghai" });
  await send();
  assert.equal((await send(give({ awardId: hero }), client())).status, 200);
  assert.equal((await owner.request(manage + "/open", { all: true })).data.error, "locked");
  assert.equal(events("award_opened"), 0);
  assert.ok(!JSON.stringify(await view()).includes(hero));
  clock(Date.parse("2026-12-31T12:00:00Z"));
  assert.equal((await client().request(invite)).data.closed, true);
  const opened = await open();
  assert.deepEqual(opened.predictions, picks);
  assert.equal(opened.matches, 1);
  assert.deepEqual(opened.results, [{ awardId: "best-listener", count: 1 }, { awardId: hero, count: 1 }]);
});

test("Maya’s 4 awards, ties, opened-only scoring, removal and anti-abuse block", async t => {
  const { owner, friend, client, wall, events, one } = setup(t);
  const { send, open, view, manage, invite } = await wall();
  await send();
  await send(give({ awardId: "meme-curator", anonymous: false, signature: "  Eli " }), client());
  await send(give(), client());
  await send(give({ awardId: "snack-hero" }), client());
  const initial = await view();
  assert.equal(initial.matches, 0);
  const [first, second] = initial.trophies;
  await open({ id: first.id });
  const tied = await open({ id: second.id });
  assert.deepEqual(tied.results, [{ awardId: "best-listener", count: 1 }, { awardId: "meme-curator", count: 1 }]);
  assert.equal(tied.trophies[1].signature, "Eli");
  assert.equal(tied.matches, 2);
  const final = await open();
  assert.equal(final.matches, 2);
  assert.equal(final.count, 4);
  assert.deepEqual(final.results, [
    { awardId: "best-listener", count: 2 }, { awardId: "meme-curator", count: 1 }, { awardId: "snack-hero", count: 1 },
  ]);
  assert.equal(events("award_opened"), 4);
  assert.equal(events("first_award_received"), 1);
  assert.equal((await owner.request(manage + "/report", { id: first.id })).status, 200);
  assert.equal((await owner.request(manage + "/report", { id: first.id })).status, 200);
  assert.equal(one("SELECT COUNT(*) n FROM ma_reports").n, 1);
  assert.equal((await owner.request(manage + "/remove", { id: first.id })).status, 200);
  assert.equal((await friend.request(invite)).data.blocked, true);
  assert.equal((await send()).status, 403);
  assert.equal((await friend.request(invite + "/withdraw", {})).status, 409);
  assert.equal((await view()).matches, 2);
  assert.equal((await owner.request(manage + "/remove", { id: second.id })).status, 200);
  assert.equal((await view()).matches, 1);
  assert.equal((await view()).count, 2);
  assert.equal(one("SELECT COUNT(*) n FROM ma_trophies WHERE state='blocked' AND note IS NULL AND signature IS NULL AND award_id IS NULL").n, 2);
});

test("withdrawal erases content, retry cannot resurrect it, resending preserves first-ever event", async t => {
  const { friend, client, wall, one, events } = setup(t);
  const { invite, send, open, view } = await wall({ predictions: [] });
  const original = give({ anonymous: false, signature: "Finch" });
  await send(original);
  const revealed = await open();
  assert.equal(revealed.matches, null);
  assert.equal(revealed.trophies[0].signature, "Finch");
  assert.equal((await client().request(invite + "/withdraw", {})).status, 409);
  assert.equal((await friend.request(invite + "/withdraw", {})).status, 200);
  assert.equal((await view()).count, 0);
  assert.deepEqual((await view()).results, []);
  assert.equal(one("SELECT signature FROM ma_trophies").signature, null);
  assert.equal((await send(original)).status, 409);
  assert.equal((await send(give({ awardId: "chat-mvp" }))).status, 200);
  assert.equal((await view()).count, 1);
  assert.equal(events("first_award_received"), 1);
  assert.equal(events("award_sent"), 2);
});

test("idempotent create and send under contention, final slot race, reopening after removal and stopping", async t => {
  const { owner, client, friend, one, events } = setup(t);
  await owner.request("/api/me");
  const intent = create();
  const creations = await Promise.all(Array.from({ length: 4 }, () => owner.request("/api/create", intent)));
  for (const response of creations) assert.deepEqual(response.data, creations[0].data);
  assert.equal(one("SELECT COUNT(*) n FROM ma_walls").n, 1);
  assert.equal(events("wall_created"), 1);
  const code = creations[0].data.code;
  const manage = "/api/m/" + code, invite = "/api/w/" + code;
  const send = (visitor, body = give()) => visitor.request(invite + "/send", body);
  await friend.request(invite);
  const gift = give();
  const repeated = await Promise.all(Array.from({ length: 5 }, () => send(friend, gift)));
  assert.ok(repeated.every(r => r.status === 200));
  assert.equal(events("award_sent"), 1);
  await Promise.all(Array.from({ length: 10 }, () => send(client())));
  const lastSlot = await Promise.all(Array.from({ length: 6 }, () => send(client())));
  assert.equal(lastSlot.filter(r => r.status === 200).length, 1);
  assert.equal(lastSlot.filter(r => r.data.error === "full").length, 5);
  assert.equal(events("award_sent"), 12);
  const full = (await owner.request(manage)).data;
  assert.equal(full.trophies.length, 12);
  assert.equal(full.full, true);
  assert.equal(full.closed, false);
  await owner.request(manage + "/remove", { id: full.trophies[0].id });
  assert.equal((await send(client())).status, 200);
  await owner.request(manage + "/close", {});
  await owner.request(manage + "/remove", { id: full.trophies[1].id });
  assert.equal((await send(client())).data.error, "closed");
  assert.equal((await owner.request(manage + "/open", { all: true })).data.trophies.length, 11);
});

for (const [zone, target] of [
  ["America/New_York", "2027-01-01T01:00:00.000Z"],
  ["Asia/Shanghai", "2026-12-31T12:00:00.000Z"],
  ["Asia/Kathmandu", "2026-12-31T14:15:00.000Z"],
]) {
  test("fixed UTC, server lock and receiving cutoff in " + zone, async t => {
    const { owner, client, wall, clock, one } = setup(t);
    const deadline = Date.parse(target);
    const config = { timeZone: zone, mode: "nye", predictions: [] };
    const preview = await owner.request("/api/time?zone=" + encodeURIComponent(zone));
    assert.deepEqual(preview.data, { now: start, unlockAt: deadline, available: true });
    const { invite, manage, view, send, open } = await wall(config);
    assert.equal(one("SELECT unlock_at FROM ma_walls").unlock_at, deadline);
    clock(deadline - 1);
    assert.equal((await send(give({ anonymous: false, signature: "Hidden" }))).status, 200);
    const before = await view();
    assert.equal(before.locked, true);
    assert.equal(before.closed, false);
    const spoof = { headers: { "x-aw-timezone": "Pacific/Kiritimati", "date": "Thu, 01 Jan 2099 00:00:00 GMT" } };
    const attempted = await owner.request(manage + "/open", { all: true, now: deadline + 1000 }, spoof);
    assert.equal(attempted.data.error, "locked");
    for (const response of [before, attempted.data, (await owner.request(invite)).data]) {
      assert.doesNotMatch(JSON.stringify(response), /Hidden|best-listener|stayed on the phone/);
    }
    assert.equal(one("SELECT opened_at FROM ma_trophies").opened_at, null);
    clock(deadline);
    assert.equal((await view()).closed, true);
    assert.equal((await view()).locked, false);
    assert.equal((await view()).trophies[0].awardId, undefined);
    assert.equal((await send(give(), client())).data.error, "closed");
    assert.equal((await owner.request("/api/create", create(config))).data.error, "expired");
    const actual = await open();
    assert.equal(actual.trophies[0].signature, "Hidden");
    assert.equal(actual.trophies[0].openedAt, deadline);
    clock(deadline + 1);
    assert.equal((await send(give(), client())).data.error, "closed");
    assert.equal((await view()).trophies[0].note, greeting);
    assert.equal((await owner.request("/api/time?zone=" + zone)).data.available, false);
  });
}

test("plain text, grapheme length, validation, browser security, network limits and no public recovery", async t => {
  const { owner, friend, wall, clock, client, one } = setup(t);
  const handshake = await owner.request("/api/me");
  assert.match(handshake.response.headers.get("Set-Cookie"), /^__Host-ma_session=.*HttpOnly; SameSite=Lax; Secure/);
  assert.equal(handshake.response.headers.get("x-gf-v"), null);
  assert.equal((await owner.request("/api/create", create(), { headers: { origin: "https://other.test" } })).status, 403);
  assert.equal((await owner.request("/api/w/")).status, 404);
  assert.equal((await owner.request("/api/w/missing")).status, 404);
  assert.equal((await owner.request("/api/m/invalid")).status, 404);
  const family = "👨‍👩‍👦‍👦";
  for (const bad of [
    { name: " " }, { name: "\u200d" }, { name: "x".repeat(25) }, { name: "x\ny" }, { name: "<b>x</b>" },
    { predictions: picks.slice(1) }, { predictions: [...picks, "brave"] },
    { predictions: ["chat-mvp", "chat-mvp", "chat-mvp"] }, { predictions: ["1", "2", "3"] },
    { mode: "nye", timeZone: "Fake/Place" }, { mode: "nye", timeZone: "" }, { theme: "Gold Spotlight" },
  ]) {
    assert.equal((await owner.request("/api/create", create(bad))).status, 400);
  }
  const { send, open, recoveryCode } = await wall({ name: family.repeat(24), theme: "Berry" });
  for (const bad of [
    { awardId: "missing" }, { note: "a".repeat(201) }, { note: "<script>alert(1)</script>" },
    { note: "<svg/onload=confirm(1)>" }, { anonymous: "false" }, { anonymous: false, signature: "" },
    { anonymous: false, signature: "a".repeat(25) },
  ]) assert.equal((await send(give(bad))).status, 400);
  const note = family.repeat(198) + "\n!";
  assert.equal((await send(give({ note }))).status, 200);
  assert.equal((await open()).trophies[0].note, note);
  for (let i = 0; i < 10; i++) assert.equal((await friend.request("/api/recover", { recoveryCode: "bad" })).status, 403);
  assert.equal((await friend.request("/api/recover", { recoveryCode })).status, 429);
  clock(start + 900001);
  assert.equal((await friend.request("/api/recover", { recoveryCode })).status, 200);
  const ip = "203.0.113.77";
  const attempt = () => client().request("/api/recover", { recoveryCode: "bad" }, { headers: { "cf-connecting-ip": ip } });
  for (let i = 0; i < 50; i++) await attempt();
  assert.equal((await attempt()).status, 429);
  assert.equal(one("SELECT COUNT(*) n FROM ma_limits WHERE hash LIKE ?", "%" + ip + "%").n, 0);
});

test("delete needs confirmation, revokes all owners, removes notes, reports, events and referrals", async t => {
  const { owner, client, friend, wall, one } = setup(t);
  const { code, recoveryCode, send, open, invite, manage } = await wall();
  await send();
  const id = (await open()).trophies[0].id;
  await owner.request(manage + "/report", { id });
  const restored = client();
  await restored.request("/api/recover", { recoveryCode });
  await friend.request("/api/create", create({ source: code }));
  assert.equal((await owner.request(manage + "/delete", {})).status, 400);
  assert.equal((await owner.request(manage + "/delete", { confirm: true })).status, 200);
  assert.equal((await friend.request(invite)).status, 410);
  assert.equal((await send()).status, 410);
  assert.equal((await restored.request(manage)).status, 410);
  assert.equal((await restored.request("/api/recover", { recoveryCode })).status, 403);
  assert.deepEqual((await owner.request("/api/me")).data.walls, []);
  assert.equal(one("SELECT COUNT(*) n FROM ma_reports").n, 0);
  assert.equal(one("SELECT COUNT(*) n FROM ma_trophies").n, 0);
  assert.equal(one("SELECT COUNT(*) n FROM ma_referrals").n, 0);
  assert.equal(one("SELECT COUNT(*) n FROM ma_events WHERE event='child_wall_created'").n, 0);
  assert.equal(one("SELECT COUNT(*) n FROM ma_events WHERE wall_id=(SELECT id FROM ma_walls WHERE code=?)", code).n, 0);
  const tombstone = one("SELECT * FROM ma_walls WHERE code=?", code);
  assert.equal(tombstone.recovery_hash, null);
  assert.equal(tombstone.name, null);
  assert.equal(tombstone.predictions, null);
});

test("analytics are opt-in, allowlisted and separate from sample data and link previews", async t => {
  const { owner, friend, wall, client, sqlite, events } = setup(t);
  const { code, send, open } = await wall();
  const log = (who, event, action, options) => who.request("/api/event",
    { code, event, action, note: greeting, rawUrl: "/w/" + code }, options);
  await log(owner, "landing_view");
  await log(owner, "landing_view");
  await log(owner, "sample_reveal");
  await log(owner, "invite_action", "qr");
  await log(owner, "invite_opened");
  await log(client(), "invite_opened", undefined, { headers: { "user-agent": "Googlebot" } });
  assert.equal(events("invite_opened"), 0);
  await log(friend, "invite_opened");
  await log(friend, "invite_opened");
  assert.equal(events("landing_view"), 1);
  assert.equal(events("invite_opened"), 1);
  assert.equal(events("award_sent"), 0);
  assert.equal(events("invite_action"), 1);
  assert.equal(events("sample_reveal"), 1);
  assert.equal((await log(owner, "invite_action", "private info")).status, 400);
  assert.equal((await log(owner, "purchase")).status, 400);
  assert.equal((await log(friend, "result_shared", "share")).status, 403);
  assert.equal((await log(owner, "result_shared", "copy")).status, 400);
  await send();
  await open();
  await log(owner, "result_shared", "copy");
  assert.equal(events("result_shared"), 1);
  const logs = JSON.stringify(sqlite.prepare("SELECT * FROM ma_events").all());
  assert.ok(!logs.includes(code));
  assert.doesNotMatch(logs, /Maya|stayed on the phone|meme-curator|chat-mvp|private info/);
  const disabled = setup(t, false);
  const second = await disabled.wall();
  await second.send();
  await second.open();
  assert.equal(disabled.one("SELECT COUNT(*) n FROM ma_events").n, 0);
});

test("local rollback drops only awards tables", t => {
  const fixture = createTestEnvironment({ maxMigration: 0 });
  t.after(() => fixture.close());
  fixture.sqlite.exec("CREATE TABLE unrelated(id TEXT PRIMARY KEY)");
  fixture.sqlite.exec(readFileSync(new URL("../rollback/walls.sql", import.meta.url), "utf8"));
  assert.deepEqual(fixture.sqlite.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(r => r.name), ["unrelated"]);
});
