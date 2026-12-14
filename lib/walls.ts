import { config } from './config.ts';
import { awards, canonicalAwardId, gefeiHero, previousHeroId } from './awards.ts';
import {
  WallError,
  digest,
  fail,
  identity,
  plainText,
  randomToken,
  rateLimit,
  readBody,
  recovery,
  requestKey,
  revealTime,
  type Input,
} from './wall-security.ts';

type Context = {
  db: D1Database;
  request: Request;
  now: number;
  hash: string;
  actor: string | null;
};
type Wall = {
  id: string;
  code: string;
  name: string;
  mode: 'anytime' | 'nye';
  theme: string;
  year: number;
  time_zone: string | null;
  capacity: number;
  unlock_at: number | null;
  closed_at: number | null;
  deleted_at: number | null;
  gold_at: number | null;
  count: number;
  owner: number;
  sender_state: string | null;
};

const ids = new Set(awards.map((a) => a.id));
const awardDetail = (id: string) => ({
  award_id: id,
  award_type: id === gefeiHero.id ? 'special_edition' : 'standard',
});
// Opening several trophies is one transaction. Look up each award's allowed
// fields in SQL so unknown legacy IDs can never become analytics payloads.
const detailsById = JSON.stringify({
  ...Object.fromEntries(awards.map(({ id }) => [id, awardDetail(id)])),
  [previousHeroId]: awardDetail(gefeiHero.id),
});
const validCode = /^[a-zA-Z0-9_-]{16}$/;
const ok = { ok: true };

export async function session(
  request: Request,
  db: D1Database,
): Promise<{ hash: string; cookie?: string }> {
  if (!db) fail('service', 'Please try again later.', 503);
  const { hash, cookie } = await identity(request);
  return { hash, cookie };
}

const recoveryHash = (credential: string) => digest('awards:recovery:' + credential);
const senderHash = (code: string, hash: string) => digest(`awards:sender:${code}:${hash}`);

function notFound(): never {
  fail('not_found', 'This invitation is invalid. Ask your friend for a new link.', 404);
}
function deleted(): never {
  fail('deleted', 'This trophy wall has been deleted.', 410);
}

async function loadWall({ db, hash }: Context, code: unknown, requireOwner = false) {
  if (typeof code !== 'string' || !validCode.test(code)) notFound();
  const wall = await db
    .prepare(
      `SELECT w.id,w.code,w.name,w.theme,w.year,w.mode,w.time_zone,w.unlock_at,w.closed_at,
        w.deleted_at,w.capacity,w.gold_at,
        EXISTS(SELECT 1 FROM ma_owners WHERE wall_id=w.id AND session_hash=?) AS owner,
        (SELECT COUNT(*) FROM ma_trophies WHERE wall_id=w.id AND state='active') AS count,
        (SELECT state FROM ma_trophies WHERE wall_id=w.id AND sender_hash=? AND state<>'withdrawn') AS sender_state
     FROM ma_walls w WHERE w.code=?`,
    )
    .bind(hash, await senderHash(code, hash), code)
    .first<Wall>();
  if (!wall) notFound();
  if (wall.deleted_at !== null) deleted();
  if (requireOwner && !wall.owner) fail('forbidden', 'Use your recovery code to manage this wall.', 403);
  return wall;
}

// Explicit public projection. Even a send or withdraw response must not
// expose an award, signature, internal identifier, or prediction.
function publicView(w: Wall, now: number) {
  const locked = w.unlock_at !== null && now < w.unlock_at;
  return {
    code: w.code,
    name: w.name,
    theme: w.gold_at === null ? w.theme : 'Gold Spotlight',
    year: w.year,
    count: w.count,
    capacity: w.capacity,
    mode: w.mode,
    timeZone: w.mode === 'nye' ? w.time_zone : 'UTC',
    unlockAt: w.unlock_at,
    now,
    locked,
    closed: w.closed_at !== null || (w.unlock_at !== null && !locked),
    full: w.count >= w.capacity,
    owner: !!w.owner,
    sent: w.sender_state === 'active',
    blocked: w.sender_state === 'blocked',
  };
}

async function ownerView(ctx: Context, w: Wall) {
  const view = publicView(w, ctx.now);
  const privateData = await ctx.db
    .prepare('SELECT predictions FROM ma_walls WHERE id=? AND deleted_at IS NULL')
    .bind(w.id)
    .first<{ predictions: string }>();
  if (!privateData) deleted();
  const predictions = (JSON.parse(privateData.predictions) as string[]).map(canonicalAwardId);
  const { results: rows } = await ctx.db
    .prepare(
      `SELECT id, opened_at,
       CASE WHEN opened_at IS NOT NULL AND ? THEN award_id END AS award_id,
       CASE WHEN opened_at IS NOT NULL AND ? THEN note END AS note,
       CASE WHEN opened_at IS NOT NULL AND ? AND anonymous=0 THEN signature END AS signature
     FROM ma_trophies WHERE wall_id=? AND state='active' ORDER BY rowid`,
    )
    .bind(+!view.locked, +!view.locked, +!view.locked, w.id)
    .all<{
      id: string;
      opened_at: number | null;
      award_id: string | null;
      note: string;
      signature: string | null;
    }>();
  const totals = new Map<string, number>();
  const trophies = rows.map((row) => {
    if (!row.award_id) return { id: row.id, openedAt: null };
    const awardId = canonicalAwardId(row.award_id);
    totals.set(awardId, (totals.get(awardId) || 0) + 1);
    return {
      id: row.id,
      openedAt: row.opened_at,
      awardId,
      note: row.note,
      signature: row.signature,
    };
  });
  const results = [...totals]
    .map(([awardId, count]) => ({ awardId, count }))
    .sort((a, b) => b.count - a.count);
  const matches = predictions.length ? predictions.filter((id) => totals.has(id)).length : null;
  return {
    ...view,
    count: trophies.length,
    full: trophies.length >= w.capacity,
    gold: w.gold_at !== null,
    predictions,
    trophies,
    matches,
    results,
  };
}

async function create(ctx: Context, input: Input, secret: string) {
  const { hash, request, db, actor, now } = ctx;
  await rateLimit(db, request, hash, 'create', now);
  const requestId = requestKey(input.requestId);
  const key = await digest(`create:${hash}:${requestId}`);
  const recoveryCode = await recovery(secret, requestId);
  const existing = () =>
    db
      .prepare('SELECT code,deleted_at FROM ma_walls WHERE request_hash=?')
      .bind(key)
      .first<{ code: string; deleted_at: number | null }>();
  const previous = await existing();
  if (previous) {
    if (previous.deleted_at !== null) deleted();
    return { code: previous.code, recoveryCode };
  }
  const name = plainText(input.name, 24, true);
  const { predictions, mode = 'anytime', theme = config.themes[0] } = input;
  if (
    !Array.isArray(predictions) ||
    ![0, 3].includes(predictions.length) ||
    predictions.some((id) => !ids.has(id)) ||
    new Set(predictions).size !== predictions.length
  ) {
    fail('predictions', 'Choose three different awards or skip predictions.');
  }
  if (typeof theme !== 'string' || !config.themes.includes(theme)) fail('theme', 'Choose a free theme.');
  if (mode !== 'anytime' && mode !== 'nye') fail('mode', 'Choose when to open your awards.');
  // The caller's location is irrelevant to an anytime wall.
  const { timeZone, unlockAt } =
    mode === 'nye' ? revealTime(input.timeZone) : { timeZone: null, unlockAt: null };
  if (unlockAt !== null && now >= unlockAt) fail('expired', 'That date has passed. Choose Open anytime.');
  const id = crypto.randomUUID();
  const code = randomToken(12);
  // D1 batch is a single transaction. Statements following a create conflict
  // match no row, since they use this attempt's fresh internal ID.
  const batch = [
    db
      .prepare(
        `INSERT INTO ma_walls(id,code,request_hash,name,recovery_hash,year,theme,predictions,mode,
      time_zone,unlock_at,capacity,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(request_hash) DO NOTHING`,
      )
      .bind(
        id,
        code,
        key,
        name,
        await recoveryHash(recoveryCode),
        config.year,
        theme,
        JSON.stringify(predictions),
        mode,
        timeZone,
        unlockAt,
        config.free,
        now,
      ),
    db
      .prepare(
        'INSERT INTO ma_owners(wall_id,session_hash,created_at) SELECT id,?,? FROM ma_walls WHERE id=?',
      )
      .bind(hash, now, id),
  ];
  if (actor) {
    batch.push(
      db
        .prepare(
          `INSERT INTO ma_events(id,event,wall_id,actor,detail,created_at)
      SELECT 'create:'||id,'wall_created',id,?,?,? FROM ma_walls WHERE id=?`,
        )
        .bind(actor, JSON.stringify({ predictions: !!predictions.length, mode, theme }), now, id),
    );
    if (typeof input.source === 'string' && validCode.test(input.source)) {
      batch.push(
        db
          .prepare(
            `INSERT INTO ma_referrals(wall_id,source_wall_id,channel,created_at)
          SELECT ?,w.id,'success',? FROM ma_walls w JOIN ma_trophies t ON t.wall_id=w.id
          WHERE w.code=? AND w.deleted_at IS NULL AND t.sender_hash=? AND t.state='active'
          AND EXISTS(SELECT 1 FROM ma_walls WHERE id=?)`,
          )
          .bind(id, now, input.source, await senderHash(input.source, hash), id),
        db
          .prepare(
            `INSERT INTO ma_events(id,event,wall_id,actor,created_at)
          SELECT 'child:'||wall_id,'child_wall_created',wall_id,?,? FROM ma_referrals WHERE wall_id=?`,
          )
          .bind(actor, now, id),
      );
    }
  }
  const [result] = await db.batch(batch);
  if (result.meta.changes) return { code, recoveryCode };
  const duplicate = await existing();
  if (!duplicate || duplicate.deleted_at !== null) deleted();
  return { code: duplicate.code, recoveryCode };
}

async function recover(ctx: Context, input: Input) {
  const { db, request, hash, now } = ctx;
  await rateLimit(db, request, hash, 'recover', now);
  const credential = typeof input.recoveryCode === 'string' ? input.recoveryCode.trim() : '';
  const key = await recoveryHash(credential);
  await db
    .prepare(
      `INSERT OR IGNORE INTO ma_owners(wall_id,session_hash,created_at)
    SELECT id,?,? FROM ma_walls WHERE recovery_hash=? AND deleted_at IS NULL`,
    )
    .bind(hash, now, key)
    .run();
  const wall = await db
    .prepare('SELECT code FROM ma_walls WHERE recovery_hash=? AND deleted_at IS NULL')
    .bind(key)
    .first<{ code: string }>();
  if (!wall) fail('recovery', 'That recovery code didn’t work. Check it and try again.', 403);
  return wall;
}

async function send(ctx: Context, w: Wall, input: Input) {
  const { request, db, hash, now, actor } = ctx;
  await rateLimit(db, request, hash, 'send', now);
  const { awardId, anonymous } = input;
  if (typeof awardId !== 'string' || !ids.has(awardId)) fail('award', 'Choose an award from the list.');
  if (typeof anonymous !== 'boolean') fail('anonymous', 'Choose whether to sign your award.');
  const note = plainText(input.note ?? '', 200, false);
  const signature = anonymous ? null : plainText(input.signature, 24, true);
  const id = crypto.randomUUID();
  const sender = await senderHash(w.code, hash);
  const key = await digest('send:' + requestKey(input.requestId));

  // Read capacity, cutoff, ownership and occupied slots in the same SQLite
  // write. Partial uniqueness prevents a second slot and preserves abuse blocks.
  const batch = [
    db
      .prepare(
        `INSERT INTO ma_trophies(
    id,wall_id,award_id,note,anonymous,signature,sender_hash,request_hash,created_at)
    SELECT ?,w.id,?,?,?,?,?,?,? FROM ma_walls w
    WHERE w.id=? AND w.deleted_at IS NULL AND w.closed_at IS NULL
      AND (w.unlock_at IS NULL OR w.unlock_at>?)
      AND NOT EXISTS (SELECT 1 FROM ma_owners WHERE wall_id=w.id AND session_hash=?)
      AND (SELECT COUNT(*) FROM ma_trophies WHERE wall_id=w.id AND state='active') < w.capacity
    ON CONFLICT DO NOTHING`,
      )
      .bind(id, awardId, note, +anonymous, signature, sender, key, now, w.id, now, hash),
  ];
  if (actor) {
    batch.push(
      db
        .prepare(
          `INSERT INTO ma_events(id,event,wall_id,actor,detail,created_at)
        SELECT 'sent:'||id,'award_sent',wall_id,?,?,? FROM ma_trophies WHERE id=?`,
        )
        .bind(actor, JSON.stringify(awardDetail(awardId)), now, id),
      db
        .prepare(
          `INSERT INTO ma_events(id,event,wall_id,created_at)
        SELECT 'first:'||w.id,'first_award_received',w.id,? FROM ma_walls w JOIN ma_trophies t
        ON t.wall_id=w.id WHERE t.id=? AND w.first_award_at IS NULL`,
        )
        .bind(now, id),
    );
  }
  batch.push(
    db
      .prepare(
        `UPDATE ma_walls SET first_award_at=?
    WHERE first_award_at IS NULL AND id=? AND EXISTS(SELECT 1 FROM ma_trophies WHERE id=?)`,
      )
      .bind(now, w.id, id),
  );
  const [result] = await db.batch(batch);
  if (result.meta.changes) return ok;
  const view = publicView(await loadWall(ctx, w.code), now);
  if (view.owner) fail('owner', 'You can’t give an award to your own wall.', 403);
  if (view.blocked) fail('blocked', 'You can’t send another award to this wall.', 403);
  if (view.sent) {
    const replay = await db
      .prepare(
        `SELECT 1 AS valid FROM ma_trophies WHERE wall_id=? AND sender_hash=?
      AND request_hash=? AND state='active' AND award_id=? AND note=? AND signature IS ?`,
      )
      .bind(w.id, sender, key, awardId, note, signature)
      .first();
    if (replay) return ok;
    fail('already_sent', 'You’ve already given an award to this wall.', 409);
  }
  if (view.closed) fail('closed', 'This wall has stopped accepting awards.', 409);
  if (view.full) fail('full', 'This wall is full.', 409);
  fail('withdrawn', 'This award was withdrawn. Start a new award to send again.', 409);
}

// Clear the choice in analytics too, even if metrics have since been disabled.
// Keep the original sent/opened counts without their award metadata.
async function clearTrophy(ctx: Context, w: Wall, state: 'blocked' | 'withdrawn', key: string) {
  const { db, now } = ctx;
  const where = `wall_id=? AND state='active' AND ${state === 'blocked' ? 'id' : 'sender_hash'}=?`;
  const [, , result] = await db.batch([
    db
      .prepare(
        `DELETE FROM ma_events WHERE wall_id=? AND event='award_selected'
         AND instr(id, (SELECT 'selected:'||sender_hash||':' FROM ma_trophies WHERE ${where}))=1`,
      )
      .bind(w.id, w.id, key),
    db
      .prepare(
        `WITH target AS (SELECT id FROM ma_trophies WHERE ${where})
         UPDATE ma_events SET detail=NULL WHERE id IN (
           SELECT 'sent:'||id FROM target UNION ALL SELECT 'opened:'||id FROM target
         )`,
      )
      .bind(w.id, key),
    db
      .prepare(
        `UPDATE ma_trophies SET state=?, removed_at=?, note=NULL, signature=NULL,
          anonymous=1, award_id=NULL, opened_at=NULL WHERE ${where}`,
      )
      .bind(state, now, w.id, key),
  ]);
  return result.meta.changes;
}

async function manage(ctx: Context, w: Wall, action: string, input: Input) {
  const { db, hash, request, now, actor } = ctx;
  if (action === 'close') {
    await db
      .prepare('UPDATE ma_walls SET closed_at=? WHERE id=? AND closed_at IS NULL AND deleted_at IS NULL')
      .bind(now, w.id)
      .run();
    return ok;
  }
  if (action === 'delete') {
    if (input.confirm !== true) fail('confirm', 'Confirm that you want to delete this wall.');
    await db.batch([
      db
        .prepare(
          `UPDATE ma_walls SET deleted_at=?, name=NULL, recovery_hash=NULL, predictions=NULL,
        time_zone=NULL, unlock_at=NULL, mode='anytime', theme='', first_award_at=NULL
        WHERE id=? AND deleted_at IS NULL`,
        )
        .bind(now, w.id),
      db.prepare('DELETE FROM ma_owners WHERE wall_id=?').bind(w.id),
      db.prepare('DELETE FROM ma_trophies WHERE wall_id=?').bind(w.id),
      db.prepare('DELETE FROM ma_events WHERE wall_id=?').bind(w.id),
      db
        .prepare(
          `DELETE FROM ma_events WHERE event='child_wall_created'
        AND wall_id IN (SELECT wall_id FROM ma_referrals WHERE source_wall_id=?)`,
        )
        .bind(w.id),
      db.prepare('DELETE FROM ma_referrals WHERE wall_id=? OR source_wall_id=?').bind(w.id, w.id),
    ]);
    return ok;
  }

  const id = typeof input.id === 'string' ? input.id : '';
  const missing = () =>
    fail('missing_trophy', 'That trophy is no longer available. Refresh your wall.', 404);
  if (action === 'open') {
    if (publicView(w, now).locked)
      fail('locked', 'Your trophies are still sealed until New Year’s Eve.', 409);
    const all = input.all === true;
    if (!all && !id) missing();
    const where = "wall_id=? AND state='active' AND (?=1 OR id=?) AND opened_at IS NULL";
    const batch = [];
    if (actor) {
      batch.push(
        db
          .prepare(
            `INSERT INTO ma_events(id,event,wall_id,actor,detail,created_at)
        SELECT 'opened:'||id,'award_opened',wall_id,?,
          (SELECT value FROM json_each(?) WHERE key=ma_trophies.award_id),?
        FROM ma_trophies WHERE ${where}`,
          )
          .bind(actor, detailsById, now, w.id, +all, id),
      );
    }
    batch.push(db.prepare(`UPDATE ma_trophies SET opened_at=? WHERE ${where}`).bind(now, w.id, +all, id));
    await db.batch(batch);
    const view = await ownerView(ctx, await loadWall(ctx, w.code, true));
    if (!all && !view.trophies.some((t) => t.id === id)) missing();
    return view;
  }
  if (action === 'report') {
    await rateLimit(db, request, hash, 'report', now);
    const trophy = await db
      .prepare(
        `INSERT INTO ma_reports(trophy_id,created_at)
      SELECT id,? FROM ma_trophies WHERE wall_id=? AND id=? AND state='active' AND opened_at IS NOT NULL
      ON CONFLICT(trophy_id) DO UPDATE SET created_at=ma_reports.created_at RETURNING trophy_id`,
      )
      .bind(now, w.id, id)
      .first();
    if (!trophy) missing();
    return ok;
  }
  if (action === 'remove') {
    if (!(await clearTrophy(ctx, w, 'blocked', id))) missing();
    return ok;
  }
  notFound();
}

async function recordEvent(ctx: Context, input: Input) {
  const { actor, db, now, hash, request } = ctx;
  if (!actor) return ok;
  await rateLimit(db, request, hash, 'event', now);
  const { event, action, code } = input;
  if (event === 'landing_view' || event === 'sample_reveal') {
    const id =
      event === 'landing_view' ? `landing:${actor}:${Math.floor(now / 86400000)}` : crypto.randomUUID();
    await db
      .prepare('INSERT OR IGNORE INTO ma_events(id,event,actor,created_at) VALUES(?,?,?,?)')
      .bind(id, event, actor, now)
      .run();
    return ok;
  }
  const w = await loadWall(ctx, code, event !== 'invite_opened' && event !== 'award_selected');
  let id: string = crypto.randomUUID();
  let detail: string | null = null;
  if (event === 'invite_opened') {
    if (w.owner) return ok;
    id = `visit:${w.id}:${actor}`;
  } else if (event === 'award_selected') {
    const awardId = input.award_id;
    if (typeof awardId !== 'string' || !ids.has(awardId)) fail('award', 'Choose an award from the list.');
    const view = publicView(w, now);
    if (view.owner || view.sent || view.blocked || view.closed || view.full) return ok;
    id = `selected:${await senderHash(w.code, hash)}:${awardId}`;
    detail = JSON.stringify(awardDetail(awardId));
  } else if (
    event === 'invite_action' &&
    typeof action === 'string' &&
    ['share', 'link', 'text', 'qr', 'qr_download'].includes(action)
  ) {
    detail = action;
  } else if (event === 'result_shared' && (action === 'copy' || action === 'share' || action === 'card')) {
    const opened = await db
      .prepare("SELECT 1 FROM ma_trophies WHERE wall_id=? AND state='active' AND opened_at IS NOT NULL")
      .bind(w.id)
      .first();
    if (!opened) fail('unavailable', 'Open a trophy first.');
    detail = action;
  } else {
    fail('invalid_event', 'Unknown action.');
  }
  await db
    .prepare(
      `INSERT OR IGNORE INTO ma_events(id,event,wall_id,actor,detail,created_at)
    SELECT ?,?,id,?,?,? FROM ma_walls WHERE id=? AND deleted_at IS NULL`,
    )
    .bind(id, event, actor, detail, now, w.id)
    .run();
  return ok;
}

async function route(ctx: Context, secret: string) {
  const { request, db, hash, now } = ctx;
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === 'GET') {
    if (path === '/api/me') {
      const { results: walls } = await db
        .prepare(
          `SELECT w.code,w.name,w.year FROM ma_owners o
        JOIN ma_walls w ON w.id=o.wall_id WHERE o.session_hash=? AND w.deleted_at IS NULL
        ORDER BY o.created_at DESC, o.rowid DESC`,
        )
        .bind(hash)
        .all();
      return { walls, now };
    }
    if (path === '/api/time') {
      const { unlockAt } = revealTime(url.searchParams.get('zone'));
      return { now, unlockAt, available: now < unlockAt };
    }
    const view = /^\/api\/(w|m)\/([^/]+)$/.exec(path);
    if (!view) notFound();
    const owner = view[1] === 'm';
    const wall = await loadWall(ctx, view[2], owner);
    return owner ? ownerView(ctx, wall) : publicView(wall, now);
  }
  if (request.method !== 'POST') fail('method', 'This action is not supported.', 405);
  const input = await readBody(request);
  if (path === '/api/create') return create(ctx, input, secret);
  if (path === '/api/recover') return recover(ctx, input);
  if (path === '/api/event') return recordEvent(ctx, input);
  const match = /^\/api\/(w|m)\/([^/]+)\/([a-z]+)$/.exec(path);
  if (!match) notFound();
  const [, scope, code, action] = match;
  const wall = await loadWall(ctx, code, scope === 'm');
  if (scope === 'm') return manage(ctx, wall, action, input);
  if (action === 'send') return send(ctx, wall, input);
  if (action === 'withdraw') {
    if (!(await clearTrophy(ctx, wall, 'withdrawn', await senderHash(code, hash))))
      fail('not_sent', 'You have no active award on this wall.', 409);
    return ok;
  }
  notFound();
}

export async function handleWalls(request: Request, db: D1Database, now = Date.now(), metrics = false) {
  const { secret, hash, cookie } = await identity(request);
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  if (cookie) headers.set('Set-Cookie', cookie);
  const bot =
    /bot|crawler|spider|preview|facebookexternalhit|chatgpt-user|claude-user|slurp|^whatsapp\//i.test(
      request.headers.get('user-agent') || '',
    );
  const actor = metrics && !bot ? await digest('awards:metric:' + hash) : null;
  try {
    return Response.json(await route({ request, db, now, hash, actor }, secret), { headers });
  } catch (error) {
    if (!(error instanceof WallError)) throw error;
    return Response.json({ error: error.code, message: error.message }, { status: error.status, headers });
  }
}
