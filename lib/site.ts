import { awards } from './awards.ts';
import { config, type settings } from './config.ts';
import { esc, icon } from './html.ts';

type Settings = ReturnType<typeof settings>;
const library = '/funny-awards-for-friends';
const { brand, year } = config;
// Only these pages are offered to search engines. Everything else, including
// invitation walls and parameterised home URLs, stays out of the index.
export const indexable = new Set(['/', library, '/pricing', '/help']);
export const pages = new Map<string, string[]>([
  [
    '/',
    [
      'Give your friends awards – ' + brand,
      'Make a free trophy wall, guess three awards and share one link. Friends can send you a trophy and a private note without signing up. Open now or on New Year’s Eve.',
    ],
  ],
  [
    library,
    [
      `${awards.length} Funny Awards for Friends`,
      `Find ${awards.length} awards to give friends, from Best Listener to Group Chat MVP. Browse award ideas, copy an award or choose your first prediction.`,
    ],
  ],
  [
    '/pricing',
    [
      'Pricing & Gold Wall Pass',
      `Collect up to ${config.free} trophies for free. Compare themes, reveal effects and the one-time Gold Wall Pass for up to ${config.gold} trophies.`,
    ],
  ],
  [
    '/help',
    [
      'How to use your trophy wall',
      'Find your wall, save a recovery code, invite friends, withdraw an award or manage your private notes.',
    ],
  ],
  [
    '/privacy',
    [
      'Privacy & anonymous awards',
      'See what your friends can see, how private notes and browser sessions work, and what happens when you delete a wall.',
    ],
  ],
  [
    '/terms',
    [
      'Terms of use',
      'Read the rules for sending awards, handling private links and using a personal trophy wall.',
    ],
  ],
  [
    '/refunds',
    [
      'Refunds & payment help',
      'Learn how to request help with a Gold Wall Pass and what happens to your trophies after a refund.',
    ],
  ],
  [
    '/contact',
    ['Contact & support', 'Find help with a lost wall, an unwanted message or a payment question.'],
  ],
]);

export function discovery(path: string, s: Settings) {
  if (path === '/robots.txt') {
    return new Response(
      'User-agent: *\nAllow: /\n' + (s.published ? `Sitemap: ${s.origin}/sitemap.xml\n` : ''),
      { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    );
  }
  if (path === '/sitemap.xml') {
    const urls = s.published
      ? [...indexable].map((p) => `<url><loc>${esc(s.origin + p)}</loc></url>`).join('')
      : '';
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`,
      { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
    );
  }
}

function showcase() {
  const cup = (style: string, award: string) => {
    const name = awards.find((a) => a.id === award)!.name;
    return `<button type="button" class="piece ${style}" data-sample="${award}" aria-label="Reveal Maya’s ${name} sample">
     <img src="/bundle/${style}.svg" alt=""><span>${name}</span></button>`;
  };
  return `<section class="showcase" aria-label="Maya’s sample wall">
    <div class="scene">
      <div class="spotlights"></div><div class="dust"></div>
      <div class="stage"><i></i></div>
      ${cup('star', 'meme-curator')}${cup('heart', 'snack-hero')}${cup('cup', 'best-listener')}
    </div>
    <div class="sample-actions"><span>Sample wall</span>
    <button type="button" class="btn play" data-sample="best-listener">${icon('play')} Try a sample reveal</button></div>
  </section>`;
}

export function home() {
  return `<div id="create" class="hero">
    <div class="intro"><div class="kicker"><span></span> THE FRIENDSHIP EDITION <span></span></div>
    <h1>Give your friends an <em>award</em></h1>
    <p class="question">What award would your friends give you this year?</p>
    <p class="pitch">Guess your top three. Share one link. Let your friends surprise you with a trophy and a note.</p></div>
    <form id="start" class="start" autocomplete="off">
      <label class="name">${icon('user-round')}<input id="nickname" aria-label="Your name or nickname" placeholder="Your name or nickname" required enterkeyhint="next" autocomplete="off"></label>
      <button class="btn primary wide" type="submit">Create my trophy wall ${icon('arrow-right')}</button>
      <p class="trust">Free to start <i>·</i> No account needed <i>·</i> One friend is enough</p>
    </form>
    ${showcase()}
  </div>`;
}

// The home document later becomes the private owner view without a reload.
// Give the tracker its own document at the public path, without the query or fragment.
export const analyticsDocument = `<!doctype html><html lang="en"><head>
  <meta charset="utf-8"><title>Page statistics</title>
  <script defer src="https://www.pvuv.ai/f.js" data-site="fSLXto2M" data-api="https://in.pvuv.ai"
    data-cookieless="always" data-sensors="off"></script>
</head><body></body></html>`;

export function frame(s: Settings, path: string, body: string, kind: string, paid: boolean, query = '') {
  const meta = pages.get(path);
  const title = meta
    ? meta[0] + (path === '/' ? '' : ' | ' + brand)
    : brand + ' – A trophy wall for friends';
  const description =
    meta?.[1] || 'Choose a trophy and send a private note to a friend. No account needed.';
  const canonical = s.origin + path;
  const graph = [
    { '@type': 'WebSite', name: brand, url: s.origin + '/', inLanguage: s.lang },
    {
      '@type': 'WebApplication',
      name: brand,
      url: s.origin + '/',
      description: pages.get('/')![1],
      applicationCategory: 'EntertainmentApplication',
      operatingSystem: 'Web',
      offers: [
        { '@type': 'Offer', name: 'Free trophy wall', price: '0', priceCurrency: s.currency },
        ...(paid
          ? [
              {
                '@type': 'Offer',
                name: 'Gold Wall Pass',
                price: (s.price / 100).toFixed(2),
                priceCurrency: s.currency,
              },
            ]
          : []),
      ],
    },
  ];
  return `<!doctype html><html lang="${s.lang}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>${esc(title)}</title><meta name="description" content="${esc(description)}">
    <meta name="theme-color" content="#080f24"><link rel="icon" href="/favicon.svg">
    ${s.published && indexable.has(path) && !query ? '' : '<meta name="robots" content="noindex, nofollow">'}
    ${meta ? `<link rel="canonical" href="${esc(canonical)}"><meta property="og:url" content="${esc(canonical)}">` : ''}
    <meta property="og:site_name" content="${brand}"><meta property="og:type" content="website">
    <meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
    <meta property="og:image" content="${esc(s.origin)}/share.png"><meta property="og:image:alt" content="${brand}"><meta name="twitter:card" content="summary_large_image">
    ${path === '/' ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c')}</script>` : ''}
    <link rel="preload" href="/bundle/serif.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/content.css">
    ${['home', 'm', 'w'].includes(kind) ? '<link rel="stylesheet" href="/invite.css">' : ''}
    <script type="module" src="/bundle/main.js"></script>
  </head><body data-page="${kind}" data-events="${s.events ? '1' : '0'}">
    <header><nav aria-label="Main">
    <a href="/" class="brand"><img src="/favicon.svg" width="31" height="31" alt="">My ${year} Awards</a>
    <div class="nav-links"><a href="/#how-it-works">How it works</a><a href="${library}">Award ideas</a><a href="/pricing"${path === '/pricing' ? ' aria-current="page"' : ''}>Pricing</a></div>
    <a class="mine btn secondary" href="/mine">${icon('trophy')} My walls</a>
    <button class="mobile" id="menu" aria-label="Toggle navigation" aria-expanded="false">${icon('menu')}</button>
    </nav></header><main>
    <noscript>Enable JavaScript to create, send and open trophies.</noscript>
    ${body}
    </main>
    <footer><div>${brand}</div>
    <nav aria-label="More">${[
      [library, 'Award ideas'],
      ['/mine', 'My walls'],
      ['/recover', 'Recover'],
      ['/pricing', 'Pricing'],
      ['/help', 'Help'],
      ['/privacy', 'Privacy'],
      ['/terms', 'Terms'],
      ['/refunds', 'Refunds'],
      ['/contact', 'Contact'],
    ]
      .map(([url, name]) => `<a href="${url}">${name}</a>`)
      .join('')}</nav></footer>
    <dialog aria-labelledby="dialog-title" id="dialog"></dialog>
    <div role="status" aria-live="polite" id="toast"></div>
    ${meta && s.published ? `<iframe hidden id="analytics" title="Page statistics" sandbox="allow-scripts" referrerpolicy="no-referrer" src="${esc(path)}"></iframe>` : ''}
  </body></html>`;
}
