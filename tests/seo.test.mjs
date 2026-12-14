import assert from 'node:assert/strict';
import test from 'node:test';
import { awards, gefeiHero } from '../lib/awards.ts';
import { config, settings } from '../lib/config.ts';
import { content } from '../lib/content.ts';
import { discovery, frame, home, pages } from '../lib/site.ts';

const library = '/funny-awards-for-friends';
const testCheckoutUrl = 'https://pancake.waffo.ai/store/my-2026-awards-01xgzc0e/checkout/cs_f552135a-bf96-7fc1-3cd4-844853aacde9?pid=PROD_7JXTwpSgXxwYxz3UQAh8vL&test=true';
const publicPaths = ['/', library, '/pricing', '/help', '/privacy', '/terms', '/refunds', '/contact'];
const indexablePaths = ['/', library, '/pricing', '/help'];
const request = new URL('http://127.0.0.1:5178/?award=best-listener&utm_campaign=not-canonical');
const local = settings({}, request);
// Reserved test origin exercises deployment behavior without any network or credentials.
const origin = 'https://awards.example.test';
const live = settings({ AWARDS_STAGE: 'production', AWARDS_ORIGIN: origin + '/' },
  new URL(origin + request.pathname + request.search));

function render(path, site = live, paid = false) {
  const body = (path === '/' ? home() : '') + content(path, paid, site.contact, site.operator);
  return frame(site, path, body, path === '/' ? 'home' : 'content', paid);
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
function text(html) {
  return html.replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, entity) => entities[entity])
    .replace(/\s+/g, ' ').trim();
}

function metadata(html, key) {
  const tags = [...html.matchAll(/<meta\s+[^>]+>/gi)].map(match => match[0]);
  const tag = tags.filter(item => item.includes(`name="${key}"`) || item.includes(`property="${key}"`));
  assert.equal(tag.length, 1, `Expected one ${key} tag`);
  const value = tag[0].match(/content="([^"]+)"/)?.[1];
  assert.ok(value?.trim(), `Missing ${key} value`);
  return value;
}

test('only the four indexable pages appear in the sitemap', async () => {
  assert.deepEqual(new Set(pages.keys()), new Set(publicPaths));
  assert.equal(live.published, true);
  assert.equal(live.origin, origin);
  const response = discovery('/sitemap.xml', live);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /xml/);
  const xml = await response.text();
  assert.match(xml, /<urlset[^>]+sitemaps.org\/schemas\/sitemap\/0.9/);
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(urls.sort(), indexablePaths.map(path => origin + path).sort());
});

test('public resources and invitations stay crawlable so robots can read page directives', async () => {
  const response = discovery('/robots.txt', live);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/plain/);
  const rules = await response.text();
  assert.ok(rules.includes(`Sitemap: ${origin}/sitemap.xml`));
  // These agents currently inherit the wildcard group, without an identity bypass.
  assert.match(rules, /^User-agent:\s*\*\s*\nAllow:\s*\/\s*$/im);
  assert.doesNotMatch(rules, /^User-agent:\s*(Googlebot|OAI-SearchBot|Claude-SearchBot|ChatGPT-User|Claude-User)\s*$/im);
  const wildcard = rules.split(/^User-agent:\s*\*\s*$/im)[1].split(/^User-agent:/im)[0];
  assert.doesNotMatch(wildcard, /^Disallow:\s*\//im);
});

test('nonproduction, missing or invalid origins cannot advertise indexable pages', async () => {
  const previews = [
    local,
    settings({ AWARDS_STAGE: 'preview', AWARDS_ORIGIN: origin }, request),
    ...['', 'bad origin', 'http://awards.example.test', origin + '/other'].map(value =>
      settings({ AWARDS_STAGE: 'production', AWARDS_ORIGIN: value }, request)),
  ];
  for (const site of previews) {
    assert.equal(site.published, false);
    assert.equal(site.origin, request.origin);
    assert.doesNotMatch(await discovery('/robots.txt', site).text(), /Sitemap:/i);
    assert.doesNotMatch(await discovery('/sitemap.xml', site).text(), /<loc>/i);
    for (const path of publicPaths) {
      const html = render(path, site);
      assert.equal(metadata(html, 'robots'), 'noindex, nofollow');
      assert.ok(html.includes(`rel="canonical" href="${site.origin + path}"`));
      assert.doesNotMatch(html, /<iframe|pvuv\.ai/);
    }
  }
});

test('public initial HTML has unique metadata, a canonical URL, one heading and valid links', () => {
  const titles = new Set();
  const descriptions = new Set();
  const bodies = new Map(publicPaths.map(path => [path, render(path)]));
  for (const [path, html] of bodies) {
    assert.match(html, /<html lang="en-US">/);
    assert.equal(html.match(/<h1\b/g)?.length, 1, path);
    assert.doesNotMatch(html, /localhost|127\.0\.0\.1|not-canonical|\badvent\b|adventwithfriends|christmas|snowflakes?|undefined|\[object Object\]/i);
    if (indexablePaths.includes(path)) {
      assert.doesNotMatch(html, /name="robots"/, path);
    } else {
      assert.equal(metadata(html, 'robots'), 'noindex, nofollow', path);
    }
    assert.equal(html.match(/rel="canonical"/g)?.length, 1, path);
    assert.ok(html.includes(`rel="canonical" href="${origin + path}"`), path);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title?.includes(config.brand));
    const description = metadata(html, 'description');
    assert.equal(metadata(html, 'og:title'), title);
    assert.equal(metadata(html, 'og:description'), description);
    assert.equal(metadata(html, 'og:url'), origin + path);
    titles.add(title);
    descriptions.add(description);
    const externalScripts = [...html.matchAll(/<script[^>]+src="((?:https?:)?\/\/[^"]+)"/gi)].map(m => m[1]);
    assert.deepEqual(externalScripts, [], path);
    assert.ok(html.includes(`sandbox="allow-scripts" referrerpolicy="no-referrer" src="${path}"`), path);

    for (const [anchor] of html.matchAll(/<a\b[^>]*>/gi)) {
      const href = anchor.match(/href="([^"]+)"/)?.[1];
      assert.ok(href?.trim() && href !== '#', `Empty link on ${path}`);
      const url = new URL(href.replaceAll('&amp;', '&'), origin + path);
      if (['/', '/pricing'].includes(path) && url.href === testCheckoutUrl) continue;
      assert.equal(url.origin, origin, href);
      if (['/mine', '/recover'].includes(url.pathname)) continue;
      const target = bodies.get(url.pathname);
      assert.ok(target, `Broken link on ${path} to ${href}`);
      if (url.hash) assert.ok(target.includes(`id="${url.hash.slice(1)}"`), href);
      if (url.search) {
        assert.equal(url.pathname, '/');
        assert.ok(awards.some(item => url.search === '?award=' + item.id), href);
      }
    }
  }
  assert.equal(titles.size, publicPaths.length);
  assert.equal(descriptions.size, publicPaths.length);
});

test('parameterised home URLs stay out of the index', () => {
  const html = frame(live, '/', home(), 'home', false, '?award=best-listener');
  assert.equal(metadata(html, 'robots'), 'noindex, nofollow');
  assert.ok(html.includes(`rel="canonical" href="${origin}/"`));
  assert.match(html, /<iframe[^>]+src="\/"/);
});

test('home includes the creator, interactive sample, scoring explanation and FAQ without JS', () => {
  const html = render('/');
  assert.ok(html.includes('<title>Anonymous Message Website for Friends – My 2026 Awards</title>'));
  assert.equal(text(html.match(/<h1[^>]*>(.*?)<\/h1>/s)[1]), 'Anonymous Message Website for Friends');
  assert.equal(metadata(html, 'description'), 'Create a free anonymous message link and let friends send you virtual awards and private notes. Discover what your friends think of you in 2026. No signup needed.');
  assert.match(html, /<button[^>]*data-sample="best-listener"/);
  const body = text(html.match(/<main>(.*?)<\/main>/s)[1]);
  const order = [
    'Create My Award Wall', 'Sample wall',
    'What Is an Anonymous Message Website?',
    'How to Receive Anonymous Messages From Friends',
    'My 2026 Awards is a personal trophy wall your friends fill for you.',
    'Create your award wall', 'Share your anonymous message link', 'Reveal your awards and messages',
    'What Makes MyAwardWall Different?',
    '31 Funny Awards for Friends',
    'Anonymous Message Examples for Friends',
    'Maya', '2 of 3 predictions matched', 'Best Listener × 2',
    'Who can see what?', 'Gold Wall Pass', 'Frequently asked questions', 'Create My Award Wall',
  ];
  let position = -1;
  for (const phrase of order) {
    position = body.indexOf(phrase, position + 1);
    assert.notEqual(position, -1, `Missing or out of order: ${phrase}`);
  }
  assert.equal(html.match(/<summary\b/g)?.length, 10);
  assert.match(body, /Is MyAwardWall free to use\?.*12 trophies.*Paid upgrades are currently unavailable/);
  assert.match(body, /Every different award you guessed right counts once.*one match/);
  assert.match(body, /December 31.*8 PM.*time zone/);
});

test('homepage structured data reflects the visible FAQ and available offers', () => {
  for (const paid of [false, true]) {
    const html = render('/', live, paid);
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/g)];
    assert.equal(scripts.length, 1);
    const data = JSON.parse(scripts[0][1]);
    assert.equal(data['@context'], 'https://schema.org');
    const graph = data['@graph'];
    assert.deepEqual(graph.map(item => item['@type']).sort(), ['FAQPage', 'WebApplication', 'WebSite']);
    for (const item of graph.filter(item => item['@type'] !== 'FAQPage')) {
      assert.equal(item.name, config.brand);
      assert.equal(item.alternateName, 'MyAwardWall');
      assert.equal(item.url, origin + '/');
    }
    const visible = [...html.matchAll(/<details\b[^>]*>\s*<summary\b[^>]*>(.*?)<\/summary>\s*<p\b[^>]*>(.*?)<\/p>\s*<\/details>/gs)]
      .map(([, question, answer]) => [text(question), text(answer)]);
    assert.equal(visible.length, 10);
    assert.equal(new Set(visible.map(([question]) => question)).size, 10);
    const faq = graph.find(item => item['@type'] === 'FAQPage');
    assert.equal(faq.mainEntity.length, visible.length);
    for (const [index, [question, answer]] of visible.entries()) {
      const words = answer.split(/\s+/).length;
      assert.ok(words >= 30 && words <= 70, `${question} has ${words} words`);
      const entry = faq.mainEntity[index];
      assert.equal(entry['@type'], 'Question');
      assert.equal(entry.name, question);
      assert.equal(entry.acceptedAnswer['@type'], 'Answer');
      assert.equal(entry.acceptedAnswer.text, answer);
    }
    const app = graph.find(item => item['@type'] === 'WebApplication');
    assert.equal(app.description, text(metadata(html, 'description')));
    assert.deepEqual(app.offers.map(item => [item.price, item.priceCurrency]),
      paid ? [['0', 'USD'], ['4.99', 'USD']] : [['0', 'USD']]);
    assert.doesNotMatch(scripts[0][1], /"(?:aggregateRating|review|ratingValue)"\s*:/i);
    assert.equal(html.includes('Test checkout only'), !paid);
    assert.match(text(html), /\$4\.99 USD once per wall/);
  }
});

test('Gold prices and checkout links open the same Waffo test session in a new tab', () => {
  for (const paid of [false, true]) {
    for (const path of ['/', '/pricing']) {
      const html = content(path, paid, '', '');
      const links = [...html.matchAll(/<a\b[^>]*href="(https:\/\/[^"]+)"[^>]*>.*?<\/a>/gs)];
      assert.deepEqual(links.map(([link]) => text(link)), ['$4.99 USD once per wall', 'Open Waffo test checkout']);
      for (const [link, href] of links) {
        assert.equal(href.replaceAll('&amp;', '&'), testCheckoutUrl);
        assert.match(link, /target="_blank"/);
        assert.match(link, /rel="noopener noreferrer"/);
      }
    }
  }
});

test('pricing compares the configured walls and only links to real upgrades when checkout is open', () => {
  for (const paid of [false, true]) {
    const html = content('/pricing', paid, '', '');
    const table = html.match(/<table aria-labelledby="wall-plans"[^>]*>(.*?)<\/table>/s)?.[1];
    assert.ok(table);
    assert.match(text(table), /Free wall.*Gold Wall Pass/);
    assert.ok(table.includes(`<td>${config.free} trophies</td><td>${config.gold} trophies</td>`));
    assert.match(text(table), /Gold Spotlight.*Celebration effect/);
    assert.ok(html.includes(`all ${awards.length} awards`));
    assert.equal(html.includes('href="/mine"'), paid);
    assert.match(table, /<td><strong>\$0<\/strong><\/td>/);
    for (const link of ['/#create', '/recover', '/refunds']) assert.ok(html.includes(`href="${link}"`));
  }
});

test('the special edition links to Award Ideas and leaves the homepage hero and capacity unchanged', () => {
  const html = render('/');
  assert.doesNotMatch(home(), /gefei|hackathon/i);
  assert.match(html, /31 Funny Awards for Friends[\s\S]+Special Edition · 2026[\s\S]+Gefei Hackathon Hero/);
  assert.ok(html.includes(gefeiHero.description));
  assert.ok(html.includes(`href="${library}#gefei-hackathon-hero"`));
  assert.ok(html.includes(`Browse all ${awards.length} funny awards for friends`));
  assert.equal(config.gold, 30);
  assert.equal(config.free, 12);
  assert.equal(awards.filter(award => award.id !== gefeiHero.id).length, 30);
  assert.equal(awards.filter(award => award.id === 'gefei-hackathon-hero').length, 1);
  const ideas = render(library);
  assert.ok(ideas.includes('id="gefei-hackathon-hero"'));
  assert.match(ideas, /<title>31 Funny Awards for Friends/);
  assert.match(metadata(ideas, 'description'), /31 awards/);
});

test('all award IDs, prompts, example notes and preselection links are available in HTML', () => {
  const html = render(library);
  assert.equal(awards.length, 31);
  assert.equal(new Set(awards.map(item => item.id)).size, awards.length);
  const categories = new Set(awards.map(item => item.category));
  assert.equal(html.match(/data-category=/g)?.length, categories.size);
  assert.equal(html.match(/Sample note/g)?.length, categories.size);
  assert.match(html, /type="search"/);
  for (const award of awards) {
    assert.ok(html.includes(award.prompt));
    assert.ok(html.includes(award.occasion));
    assert.ok(html.includes(award.example));
    assert.ok(html.includes(`data-copy-name="${award.name}"`));
    assert.ok(html.includes(`href="/?award=${award.id}" rel="nofollow"`));
  }
});

test('help, policies and payment support disclose the free limits and recovery requirements', () => {
  assert.match(text(render('/help')), /recovery code.*nickname.*can’t restore access.*withdraw.*delete/i);
  assert.match(text(render('/privacy')), /browser cookie.*withdraw.*Deleting a wall.*card details/i);
  assert.match(text(render('/terms')), /one award.*removal.*recovery code/i);
  assert.match(text(render('/refunds')), /unavailable.*full refund.*12-trophy limit.*keep all 15/i);
  assert.match(text(render('/contact')), /support address is not available/i);
  const contact = content('/contact', false, 'help@example.test', '<script>alert(1)</script>');
  assert.match(contact, /href="mailto:help@example.test"/);
  assert.doesNotMatch(contact, /<script>/);
});

test('terms disclose liability limits and consequences of violations with checkout on or off', () => {
  for (const paid of [false, true]) {
    const terms = text(content('/terms', paid, '', ''));
    assert.match(terms, /Disclaimer and limitation of liability.*as is.*uninterrupted or error-free/i);
    assert.match(terms, /direct, reasonably foreseeable losses.*indirect and consequential losses/i);
    assert.match(terms, /total liability.*greater of US\$4\.99 or.*amount you paid.*12 months/i);
    assert.match(terms, /for free, the limit is US\$4\.99/);
    assert.match(terms, /do not affect your refund rights or statutory consumer rights/i);
    assert.match(terms, /Term and termination.*violate these terms.*remove offending trophies, notes/i);
    assert.match(terms, /restrict you from sending further awards.*suspend or permanently close your trophy wall/i);
  }
});

test('private and invitation metadata omit the wall code, nickname, notes, predictions and commerce', () => {
  const code = 'secretPublicCode';
  for (const path of ['/mine', '/recover', '/checkout', '/order', '/result', '/w/' + code, '/m/' + code]) {
    const html = frame(live, path, 'Private nickname and note', 'private', true);
    assert.equal(metadata(html, 'robots'), 'noindex, nofollow');
    assert.doesNotMatch(html, /<iframe|pvuv\.ai/);
    const head = html.split('</head>')[0];
    assert.doesNotMatch(head, /canonical|og:url|secretPublicCode|Private nickname|Maya|Best Listener|application\/ld\+json|Gold Wall Pass/);
  }
});
