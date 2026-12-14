import { chromium } from 'playwright-core';
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';

const target = process.env.AWARDS_TEST_URL || 'http://127.0.0.1:5186';
if (!URL.canParse(target)) throw Error('AWARDS_TEST_URL must be a local preview origin.');
const base = new URL(target);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) ||
    !['http:', 'https:'].includes(base.protocol) || base.username || base.password ||
    base.pathname !== '/' || base.search || base.hash) {
  throw Error('AWARDS_TEST_URL must be a local preview origin.');
}
const { origin } = base;
const executablePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const predictions = ['best-listener', 'meme-curator', 'chat-mvp'];
const note = 'I remember that night you waited on the phone.\n'.padEnd(200, 'x');
const longName = 'W'.repeat(24);
const ownerPath = /^\/m\/[A-Za-z0-9_-]{16}$/;
let step = 'launching Chrome';
let browser;
const owners = [];
const problems = new Set();
const writes = [];

function checkHeaders(response) {
  const headers = response.headers();
  assert.match(headers['cache-control'], /private/i);
  assert.match(headers['cache-control'], /no-store/i);
  assert.match(headers['x-robots-tag'], /noindex/i);
  assert.match(headers['x-robots-tag'], /nofollow/i);
  assert.equal(headers['referrer-policy'], 'no-referrer');
}

async function device(width, height, timezoneId, reducedMotion = 'no-preference', userAgent) {
  const context = await browser.newContext({
    baseURL: origin, viewport: { width, height }, timezoneId, reducedMotion, userAgent,
    isMobile: width < 500, hasTouch: width < 500, serviceWorkers: 'block',
  });
  context.setDefaultTimeout(12_000);
  // Refuse any external navigation, including a misconfigured canonical redirect.
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    problems.add('nonlocal request');
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', () => problems.add('uncaught browser exception'));
  page.on('response', response => {
    if (response.status() >= 400) problems.add('failed page request (' + response.status() + ')');
  });
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && path !== '/api/event') writes.push(path);
  });
  return page;
}

async function checkWidth(page) {
  const fits = await page.evaluate(async () => {
    await document.fonts.ready;
    const root = document.documentElement;
    const dialog = document.querySelector('dialog[open]');
    return root.scrollWidth <= window.innerWidth &&
      (!dialog || dialog.scrollWidth <= dialog.clientWidth + 1);
  });
  assert.ok(fits, 'horizontal overflow');
}

async function checkHero(page) {
  await page.locator('#nickname').waitFor();
  await checkWidth(page);
  const button = await page.locator('#start button').boundingBox();
  assert.ok(button && button.height >= 44 && button.y >= 0 && button.y + button.height <= page.viewportSize().height,
    'create button outside initial viewport');
}

async function get(page, path, status = 200) {
  const response = await page.request.get(path, { maxRedirects: 0 });
  assert.equal(response.status(), status);
  checkHeaders(response);
  return response;
}

// Only register fresh, isolated browser sessions that started with no walls.
// Query the session again during cleanup to cover creation followed by a timeout.
async function registerCreator(page) {
  const { walls } = await (await get(page, '/api/me')).json();
  assert.equal(walls.length, 0);
  owners.push(page);
}

async function cleanup(page) {
  const { walls } = await (await page.request.get('/api/me', { maxRedirects: 0 })).json();
  for (const { code } of walls) {
    assert.match(code, /^[A-Za-z0-9_-]{16}$/);
    const response = await page.request.post('/api/m/' + code + '/delete', {
      data: { confirm: true }, headers: { Origin: origin, 'X-Awards': '1' }, maxRedirects: 0,
    });
    assert.ok(response.ok());
    await get(page, '/w/' + code, 410);
  }
}

async function createdWall(page) {
  await page.waitForURL(url => url.origin === origin && ownerPath.test(url.pathname));
  const code = new URL(page.url()).pathname.slice(3);
  const field = page.locator('#recovery');
  await field.waitFor();
  const recoveryCode = await field.evaluate(node => (node.value || node.textContent).trim());
  assert.match(recoveryCode, /^MA-[A-Za-z0-9_-]{43}$/);
  await checkWidth(page);
  await page.click('#saved');
  await page.locator('#invite').waitFor();
  await page.getByText('0 of 12 trophies collected', { exact: true }).waitFor();
  await checkWidth(page);
  return { code, recoveryCode };
}

async function retryLostResponse(sender, owner, code) {
  // Let D1 commit the request, but drop its response before the page sees it.
  // The browser must not display success until a retry is acknowledged.
  const path = '/api/w/' + code + '/send';
  const ownerView = async () => (await get(owner, '/api/m/' + code)).json();
  let committed = false;
  await sender.route(origin + path, async route => {
    try {
      const response = await route.fetch({ maxRedirects: 0 });
      committed = response.ok();
    } catch { committed = false; }
    await route.abort('timedout');
  }, { times: 1 });
  await sender.goto('/w/' + code);
  await sender.click('[data-choice="snack-hero"]');
  await sender.click('#preview');
  await sender.click('#give');
  await sender.locator('#toast').filter({ hasText: /try again|retry/i }).waitFor();
  assert.ok(committed);
  assert.equal(await sender.locator('#own').isVisible(), false);
  const before = await ownerView();
  assert.equal(before.count, 1);
  await sender.click('#give');
  await sender.locator('#own').waitFor();
  const after = await ownerView();
  assert.equal(writes.filter(url => url === path).length, 2);
  assert.equal(after.count, 1);
  assert.equal(after.trophies[0].id, before.trophies[0].id);
  await sender.click('#withdraw');
  await sender.click('#yes');
  await sender.locator('[data-choice="snack-hero"]').waitFor();
  assert.equal((await ownerView()).count, 0);
}

async function checkInviteQR(page, invitation) {
  // Compare the displayed pixels with the public URL's QR matrix, including the quiet zone.
  const image = page.locator('#qr-image img');
  await image.waitFor();
  const matches = await image.evaluate(async (img, url) => {
    await img.decode();
    const expected = window.qrcode(0, 'M');
    expected.addData(url);
    expected.make();
    const n = expected.getModuleCount();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n + 8;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const dark = x >= 4 && y >= 4 && x < n + 4 && y < n + 4 && expected.isDark(y - 4, x - 4);
        if ((data[(y * canvas.width + x) * 4] < 128) !== dark) return false;
      }
    }
    return true;
  }, invitation);
  assert.ok(matches, 'QR did not match the public invitation');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download-qr')]);
  assert.match(download.suggestedFilename(), /\.png$/);
  const bytes = await readFile(await download.path());
  assert.equal(await image.getAttribute('src'), 'data:image/png;base64,' + bytes.toString('base64'));
}

async function hackathon(sender) {
  step = 'creating a Hackathon wall with a mobile WeChat user agent';
  const owner = await device(360, 800, 'Asia/Shanghai', 'no-preference',
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36 MicroMessenger/8.0.49');
  await owner.goto('/');
  await owner.click('a[href="/hackathon-awards"]');
  await checkHero(owner);
  await registerCreator(owner);
  await owner.fill('#nickname', 'Project 星火');
  await owner.click('#start button');
  await owner.click('#skip');
  const { code, recoveryCode } = await createdWall(owner);
  const wall = await (await get(owner, '/api/m/' + code)).json();
  assert.equal(wall.scene, 'hackathon');
  assert.equal(wall.mode, 'anytime');
  assert.deepEqual(wall.predictions, []);

  step = 'checking the automatic Hackathon invitation and downloadable QR';
  const invitation = origin + '/w/' + code;
  await checkInviteQR(owner, invitation);
  await checkWidth(owner);
  const invite = await owner.locator('dialog').innerText();
  assert.ok(invite.includes(invitation) && !invite.includes('/m/') && !invite.includes(recoveryCode));
  await owner.click('#close');

  step = 'sending an anonymous Hackathon trophy';
  const awards = ['hackathon-hero', 'ship-it', 'creative-genius', 'future-millionaire', 'vibe-coding-master', 'midnight-builder'];
  const privateNote = 'A private demo-day memory';
  await sender.bringToFront();
  checkHeaders(await sender.goto(invitation));
  await sender.locator('[data-choice]').first().waitFor();
  assert.deepEqual(await sender.locator('[data-choice]').evaluateAll(nodes => nodes.map(n => n.dataset.choice)), awards);
  await checkWidth(sender);
  await sender.click('[data-choice="ship-it"]');
  assert.ok(await sender.isChecked('#anonymous'));
  await sender.fill('#note', privateNote);
  await sender.click('#preview');
  await sender.click('#give');
  await sender.locator('#own').filter({ hasText: 'Create My Own Award Wall' }).waitFor();
  await checkWidth(sender);

  step = 'revealing a Hackathon trophy and checking sharing privacy';
  await owner.bringToFront();
  await owner.click('#refresh');
  await owner.click('[data-open]');
  await owner.locator('#reveal:not(.opening)').filter({ hasText: privateNote }).waitFor();
  assert.match(await owner.locator('#reveal').innerText(), /Ship It Award/);
  await owner.click('#close');
  await owner.click('#share-results');
  const summary = await owner.locator('dialog .share-text').innerText();
  assert.ok(summary.includes(origin + '/hackathon-awards') && !summary.includes(code));
  const publicData = await (await get(sender, '/api/w/' + code)).text();
  for (const secret of [privateNote, recoveryCode, '/m/' + code]) {
    assert.ok(!summary.includes(secret) && !publicData.includes(secret));
  }

  step = 'creating a second Hackathon wall after sending and checking both scenes in My walls';
  await sender.bringToFront();
  await sender.click('#own');
  await sender.waitForURL(origin + '/hackathon-awards#create');
  await sender.fill('#nickname', 'Kai');
  await sender.click('#start button');
  const picks = awards.slice(3);
  for (const id of picks) await sender.click('[data-choice="' + id + '"]');
  const [request] = await Promise.all([
    sender.waitForRequest(origin + '/api/create'),
    sender.click('#finish'),
  ]);
  const child = await createdWall(sender);
  if (await sender.locator('body').getAttribute('data-events') === '1') assert.equal(request.postDataJSON().source, code);
  const next = await (await get(sender, '/api/m/' + child.code)).json();
  assert.equal(next.scene, 'hackathon');
  assert.deepEqual(next.predictions, picks);
  await sender.goto('/mine');
  await sender.locator('a[href="/m/' + child.code + '"]').filter({ hasText: /Hackathon/ }).waitFor();
  assert.equal(await sender.locator('a[href^="/m/"]').count(), 2);
  await checkWidth(sender);
}

async function exercise() {
  browser = await chromium.launch({ executablePath, headless: true });
  const a = await device(390, 844, 'America/New_York');
  const b = await device(360, 800, 'Asia/Shanghai');
  const c = await device(1440, 960, 'America/Los_Angeles', 'reduce');
  await a.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });

  step = 'desktop sample reveal with keyboard';
  await c.goto('/');
  await checkHero(c);
  await c.locator('[data-sample="best-listener"]').first().press('Enter');
  await c.locator('dialog[open]').getByText(/You stayed on the phone until I got home/).waitFor();
  assert.equal(await c.locator('#reveal.opening').count(), 0, 'reduced-motion preference ignored');
  await c.locator('#view-guest').press('Enter');
  await c.locator('[data-choice="meme-curator"]').press('Enter');
  assert.match(await c.locator('#demo').innerText(), /Nothing will be sent/);
  await checkWidth(c);
  await c.keyboard.press('Escape');
  await c.locator('dialog[open]').waitFor({ state: 'hidden' });
  assert.equal(writes.length, 0, 'sample triggered a real write');

  step = 'searching the award library and clearing a preselected prediction';
  await c.goto('/funny-awards-for-friends');
  assert.equal(await c.locator('[data-award]:visible').count(), 30);
  await c.selectOption('#award-category', 'Funny');
  await c.fill('#award-search', 'Meme Curator');
  assert.equal(await c.locator('[data-award]:visible').count(), 1);
  await c.click('[data-award="meme-curator"] a');
  await c.fill('#nickname', 'Sample');
  await c.click('#start button');
  await c.locator('[data-choice="meme-curator"][aria-pressed=true]').waitFor();
  assert.equal(await c.locator('[data-choice][aria-pressed=true]').count(), 1);
  assert.ok(await c.isDisabled('#finish'));
  await c.click('[data-clear="meme-curator"]');
  assert.equal(await c.locator('[data-choice][aria-pressed=true]').count(), 0);
  await checkWidth(c);

  step = 'A creating a wall at 390px';
  await a.bringToFront();
  await a.goto('/');
  await checkHero(a);
  await registerCreator(a);
  await a.fill('#nickname', 'Maya');
  await a.click('#start button');
  for (const id of predictions) await a.click('[data-choice="' + id + '"]');
  await checkWidth(a);
  await a.click('#finish');
  const { code, recoveryCode } = await createdWall(a);
  const getOwner = async page => (await get(page, '/api/m/' + code)).json();
  const initial = await getOwner(a);
  assert.deepEqual(initial.predictions, predictions);
  assert.equal(initial.count, 0);
  assert.equal(initial.capacity, 12);

  step = 'A copying a public invitation';
  await a.click('#invite');
  await a.click('#copy-link');
  await a.getByText('Link copied', { exact: true }).waitFor();
  const invitation = await a.evaluate(() => navigator.clipboard.readText());
  assert.equal(invitation, origin + '/w/' + code);
  await a.click('#copy-text');
  await a.getByText('Invite copied', { exact: true }).waitFor();
  assert.equal(await a.evaluate(() => navigator.clipboard.readText()),
    'I guessed which 3 awards I’d get this year. Give me one and tell me why 🏆 You can stay anonymous. ' + invitation);
  await a.click('#qr');
  await a.locator('#qr-image svg').waitFor();
  await checkWidth(a);
  await a.click('#close');

  step = 'B viewing an invitation at 360px';
  await b.bringToFront();
  const landing = await b.goto(invitation);
  checkHeaders(landing);
  await registerCreator(b);
  assert.equal(landing.status(), 200);
  await b.getByRole('heading', { name: 'Give Maya a 2026 award' }).waitFor();
  await checkWidth(b);
  await get(b, '/m/' + code, 403);
  await get(b, '/api/m/' + code, 403);

  step = 'B sending a 200-character anonymous note';
  await b.click('[data-choice="best-listener"]');
  assert.ok(await b.isChecked('#anonymous'));
  await b.uncheck('#anonymous');
  await b.fill('#signature', 'Temporary signature');
  await b.check('#anonymous');
  assert.equal(await b.inputValue('#signature'), '');
  await b.fill('#note', note + '!');
  assert.ok(await b.isDisabled('#preview'));
  await b.fill('#note', note);
  assert.equal(await b.locator('#counter').innerText(), '200 / 200');
  await b.click('#preview');
  await b.locator('#give').waitFor();
  await checkWidth(b);
  await b.click('#give');
  await b.locator('#own').waitFor();
  await b.getByText('You gave Maya the Best Listener award!', { exact: true }).waitFor();
  await checkWidth(b);
  checkHeaders(await b.reload());
  await b.locator('#own').waitFor();
  assert.equal(writes.filter(path => path.endsWith('/send')).length, 1);

  step = 'A checking sealed state and opening the first trophy';
  await a.bringToFront();
  checkHeaders(await a.reload());
  await a.locator('[data-open]').first().waitFor();
  assert.equal(await a.locator('#recovery').isVisible(), false);
  const sealed = await getOwner(a);
  assert.equal(sealed.count, 1);
  assert.equal(sealed.matches, 0);
  assert.deepEqual(sealed.results, []);
  assert.deepEqual(Object.keys(sealed.trophies[0]).sort(), ['id', 'openedAt']);
  assert.equal(sealed.trophies[0].openedAt, null);
  await a.locator('[data-open]').first().click();
  await a.locator('dialog[open]').getByText(/I remember that night you waited on the phone/).waitFor();
  await a.locator('#reveal:not(.opening)').waitFor();
  await checkWidth(a);
  await a.click('#close');
  await a.getByText(/1 of 3 predictions matched/).first().waitFor();
  const opened = await getOwner(a);
  assert.equal(opened.matches, 1);
  assert.equal(opened.trophies[0].note, note);
  assert.equal(opened.trophies[0].signature, null);
  await checkWidth(a);
  step = 'A sharing a summary without the note or wall code';
  await a.click('#share-results');
  const summary = await a.locator('dialog .share-text').innerText();
  assert.equal(summary, 'I guessed 1 out of 3! My friends voted me Best Listener. What would yours say? ' + origin + '/');
  await a.click('#copy-summary');
  await a.getByText('Results copied', { exact: true }).waitFor();
  assert.equal(await a.evaluate(() => navigator.clipboard.readText()), summary);
  await a.click('#close');

  step = 'B checking post-reveal privacy';
  const publicView = await (await get(b, '/api/w/' + code)).json();
  assert.equal(publicView.sent, true);
  assert.equal(publicView.owner, false);
  assert.equal(publicView.count, 1);
  for (const field of ['trophies', 'predictions', 'matches', 'results', 'signature', 'note', 'recoveryCode']) {
    assert.ok(!(field in publicView));
  }
  const html = await (await get(b, '/w/' + code)).text();
  for (const secret of [recoveryCode, 'I remember that night', ...predictions]) {
    assert.ok(!html.includes(secret) && !JSON.stringify(publicView).includes(secret));
  }
  await get(b, '/api/m/' + code, 403);

  step = 'B creating an independent wall with a 24-character name';
  await b.bringToFront();
  await b.click('#own');
  await b.locator('#nickname').waitFor();
  assert.equal(await b.inputValue('#nickname'), '');
  await checkHero(b);
  await b.fill('#nickname', longName);
  await b.click('#start button');
  await b.locator('#skip').waitFor();
  assert.equal(await b.locator('[data-choice][aria-pressed=true]').count(), 0);
  await b.click('#skip');
  const child = await createdWall(b);
  assert.notEqual(child.code, code);
  assert.notEqual(child.recoveryCode, recoveryCode);
  const own = await (await get(b, '/api/m/' + child.code)).json();
  assert.equal(own.name, longName);
  assert.equal(own.count, 0);
  assert.equal(own.matches, null);
  assert.deepEqual(own.predictions, []);
  await get(a, '/api/m/' + child.code, 403);
  await checkWidth(b);
  assert.equal(writes.filter(path => path === '/api/create').length, 2);

  step = 'C restoring A’s wall in a third browser';
  await c.bringToFront();
  checkHeaders(await c.goto('/recover'));
  await get(c, '/api/m/' + code, 403);
  await c.fill('#recovery-input', recoveryCode);
  await c.locator('#recovery-input').press('Enter');
  await c.waitForURL(url => url.pathname === '/m/' + code);
  await c.getByText(/1 of 3 predictions matched/).first().waitFor();
  assert.equal((await getOwner(c)).trophies[0].note, note);
  await checkWidth(c);
  step = 'retrying a lost response and withdrawing on the new wall';
  await retryLostResponse(c, b, child.code);
  await hackathon(b);
  step = 'checking browser errors';
  assert.equal(problems.size, 0, [...problems].join(', '));
}

try {
  await exercise();
} catch (error) {
  // Playwright call logs can contain invites, input values and private responses.
  // Report only the fixed step name, error type and source location.
  const line = error.stack?.match(/two-browsers\.mjs:(\d+)/)?.[1] || '?';
  console.error(`E2E failed while ${step} (${error.name}, line ${line})`, [...problems]);
  process.exitCode = 1;
} finally {
  for (const page of owners) {
    try { await cleanup(page); }
    catch {
      console.error('Test wall cleanup failed in one browser context.');
      process.exitCode = 1;
    }
  }
  await browser?.close();
}
if (!process.exitCode) console.log('Friendship and Hackathon mobile flows, QR download, privacy, recovery and deletion passed.');
