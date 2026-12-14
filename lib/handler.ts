import { settings } from './config.ts';
import { content } from './content.ts';
import { esc } from './html.ts';
import { pages, indexable, home, frame, discovery, analyticsDocument } from './site.ts';
import { session, handleWalls } from './walls.ts';
import { handlePayments, paymentsEnabled } from './payments.ts';

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const unavailable = () =>
  Response.json(
    { message: 'The trophy service is unavailable. Please try again shortly.' },
    { status: 503, headers: privateHeaders },
  );

export async function serve(request: Request, env: Cloudflare.Env) {
  try {
    const url = new URL(request.url);
    const s = settings(env, url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const read = ['GET', 'HEAD'].includes(request.method);
    if ((s.published && s.origin !== url.origin) || (read && path !== url.pathname)) {
      if (!read) return new Response(null, { status: 403, headers: privateHeaders });
      return new Response(null, {
        status: 308,
        headers: { ...privateHeaders, Location: s.origin + path + url.search },
      });
    }
    if (path.startsWith('/api/')) {
      const DB = env.DB;
      if (!DB) return unavailable();
      if (path.startsWith('/api/pay/'))
        return await handlePayments(request, env as Cloudflare.Env & { DB: D1Database });
      if (
        !read &&
        (request.headers.get('origin') !== url.origin || request.headers.get('x-awards') !== '1')
      ) {
        return Response.json(
          { message: 'Please open this page directly and retry.' },
          { status: 403, headers: privateHeaders },
        );
      }
      return await handleWalls(request, DB, Date.now(), s.events);
    }
    if (!read) return new Response(null, { status: 405, headers: privateHeaders });
    const crawler = discovery(path, s);
    if (crawler) return crawler;
    const headers = new Headers({
      ...privateHeaders,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy':
        "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:",
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    let status = 200,
      kind = 'content',
      body = '';
    const paid = paymentsEnabled(env) && s.published;
    if (pages.has(path)) {
      if (s.published && !url.search) {
        headers.set('Vary', 'Sec-Fetch-Dest');
        if (request.headers.get('Sec-Fetch-Dest') === 'iframe') {
          // Only the isolated frame can contact PVUV. It doesn't need an awards session.
          headers.set(
            'Content-Security-Policy',
            "default-src 'none'; sandbox allow-scripts; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; script-src https://www.pvuv.ai/f.js; connect-src https://in.pvuv.ai",
          );
          return new Response(request.method === 'HEAD' ? null : analyticsDocument, { headers });
        }
      }
      if (s.published && indexable.has(path) && !url.search) headers.delete('X-Robots-Tag');
      if (path === '/') {
        kind = 'home';
        body = home();
      }
      body += content(path, paid, s.contact, s.operator);
    } else if (['/mine', '/recover', '/code'].includes(path) || /^\/[wm]\/[A-Za-z0-9_-]{16}$/.test(path)) {
      kind = path.split('/')[1];
      let placeholder = 'Loading your trophy wall…';
      if (kind === 'w' || kind === 'm') {
        // Use only the invitation projection on first paint, even for owners.
        if (!env.DB) return unavailable();
        const lookup = new Request(url.origin + '/api/w/' + path.slice(3), { headers: request.headers });
        const result = await handleWalls(lookup, env.DB);
        const data = await result.json<{ name: string; year: number; message: string; owner: boolean }>();
        if (!result.ok || (kind === 'm' && !data.owner)) {
          status = result.ok ? 403 : result.status;
          kind = 'error';
          placeholder = result.ok ? 'Use your private recovery code to manage this wall.' : data.message;
        } else if (kind === 'w') {
          placeholder = `Give ${data.name} a ${data.year} award`;
        }
      }
      body = `<section class="flow" id="app"><h1>${esc(placeholder)}</h1>${kind === 'error' ? '<div class="actions"><a class="btn secondary" href="/recover">Recover a wall</a><a href="/" class="btn primary">Make my own wall</a></div>' : ''}</section>`;
    } else {
      status = 404;
      kind = 'error';
      body =
        '<section class="flow"><h1>We couldn’t find that page.</h1><p>Check the address or ask your friend for a new link.</p><a href="/code" class="btn secondary">Enter a wall code</a> <a class="btn primary" href="/">Make my own wall</a></section>';
    }
    if (env.DB && request.method === 'GET') {
      const { cookie } = await session(request, env.DB);
      if (cookie) headers.set('Set-Cookie', cookie);
    }
    return new Response(request.method === 'HEAD' ? null : frame(s, path, body, kind, paid, url.search), {
      status,
      headers,
    });
  } catch {
    // Never forward a D1 error, third-party response or request identifier.
    return unavailable();
  }
}
