import { config } from './config.ts';

export type Input = Record<string, unknown>;
export class WallError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export function fail(code: string, message: string, status = 400): never {
  throw new WallError(code, message, status);
}

const encoder = new TextEncoder();
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export function randomToken(bytes = 32) {
  return encode(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function digest(value: string) {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}

// Adapted from the original Worker session pattern. The cookie is a random
// bearer secret, never the public wall code or a JavaScript-readable visitor ID.
export async function identity(request: Request) {
  const secure = new URL(request.url).protocol === 'https:';
  const name = secure ? '__Host-ma_session' : 'ma_session';
  const raw = request.headers.get('cookie') || '';
  const token = new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]{43})(?:;|$)`).exec(raw)?.[1];
  const secret = token || randomToken();
  const hash = await digest('awards:session:' + secret);
  const cookie = token
    ? undefined
    : `${name}=${secret}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  return { secret, hash, cookie };
}

// A timeout retry with the same cookie and request ID reproduces the same
// recovery credential. Neither component nor the credential is stored in D1.
export async function recovery(secret: string, requestId: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode('awards:recovery:' + requestId));
  return 'MA-' + encode(new Uint8Array(mac));
}

export function requestKey(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{16,80}$/.test(value)) {
    fail('request_id', 'Refresh this page and try again.');
  }
  return value;
}

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
export function plainText(value: unknown, limit: number, required: boolean) {
  if (typeof value !== 'string') fail('invalid_text', 'Please enter plain text.');
  const text = value.replace(/\r\n?/g, '\n').trim().normalize('NFC');
  if (
    /<\s*[a-z!/]|javascript\s*:|data\s*:\s*text\/html/i.test(text) ||
    /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(required ? text : text.replaceAll('\n', ''))
  ) {
    fail('invalid_text', 'Please use plain text without HTML or scripts.');
  }
  if (!/[^\s\p{Default_Ignorable_Code_Point}\p{Mark}]/u.test(text)) {
    if (required) fail('invalid_name', 'Enter a name or nickname.');
    return '';
  }
  let count = 0;
  for (const part of segmenter.segment(text)) {
    if (part.segment && ++count > limit) fail('too_long', `Use up to ${limit} characters.`);
  }
  return text;
}

export async function readBody(request: Request): Promise<Input> {
  const maxBytes = 16384;
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) {
    fail('invalid_format', 'Send a JSON request.', 415);
  }
  const origin = request.headers.get('origin');
  if (
    (origin && origin !== new URL(request.url).origin) ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  ) {
    fail('origin', 'Open this page directly and try again.', 403);
  }
  const body = request.body?.getReader();
  if (!body) fail('invalid_body', 'Please try again.');
  let length = 0;
  const decoder = new TextDecoder();
  let raw = '';
  while (true) {
    const { value, done } = await body.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await body.cancel();
      fail('too_large', 'That message is too large.', 413);
    }
    raw += decoder.decode(value, { stream: true });
  }
  try {
    const data: unknown = JSON.parse(raw + decoder.decode());
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Input;
  } catch {
    /* Use the same short error for malformed or non-object JSON. */
  }
  fail('invalid_body', 'Please send valid JSON.');
}

const limits = {
  create: [20, 120],
  send: [60, 500],
  recover: [10, 50],
  report: [12, 80],
  event: [240, 3000],
};
export async function rateLimit(
  db: D1Database,
  request: Request,
  actor: string,
  action: keyof typeof limits,
  now: number,
) {
  const [perSession, perNetwork] = limits[action];
  const interval = action === 'recover' ? 900_000 : 3_600_000;
  const expiry = (Math.floor(now / interval) + 1) * interval;
  const statements = [db.prepare('DELETE FROM ma_limits WHERE expires_at<=?').bind(now)];
  // Only use the edge-supplied address. Never store an IP or trust X-Forwarded-For.
  const network = request.headers.get('cf-connecting-ip');
  const increment = async (key: string, max: number) =>
    db
      .prepare(
        `INSERT INTO ma_limits(hash,hits,expires_at) VALUES(?,1,?)
     ON CONFLICT(hash) DO UPDATE SET hits=hits+1 WHERE hits<?`,
      )
      .bind(await digest(`awards:limit:${action}:${expiry}:${key}`), expiry, max);
  statements.push(await increment('session:' + actor, perSession));
  if (network) statements.push(await increment('network:' + network, perNetwork));
  const [, ...results] = await db.batch(statements);
  if (results.some((result) => !result.meta.changes)) {
    fail('rate_limited', 'Too many attempts. Please try again later.', 429);
  }
}

// Interpret the configured local date in the creator's IANA zone, including
// fractional-hour offsets. The UTC instant is persisted, never recalculated.
export function revealTime(zone: unknown) {
  if (typeof zone !== 'string' || !/^[a-z][a-z0-9_+/-]{0,79}$/i.test(zone)) {
    fail('time_zone', 'Choose a valid time zone.');
  }
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      hourCycle: 'h23',
      minute: 'numeric',
    });
  } catch {
    fail('time_zone', 'Choose a valid time zone.');
  }
  const target = Date.UTC(config.year, 11, 31, config.hour);
  let utc = target;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(utc).map((p) => [p.type, Number(p.value)]));
    const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    if (local === target) return { timeZone: zone, unlockAt: utc };
    utc += target - local;
  }
  fail('time_zone', 'Choose another time zone or Open anytime.');
}
