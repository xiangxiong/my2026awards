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
  page.on('console', message => {
    // The lost-response test deliberately triggers a failed network request.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource:'))
      problems.add('browser console error');
  });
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

async function checkPng(page, button, image) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
  assert.match(download.suggestedFilename(), /\.png$/);
  const bytes = await readFile(await download.path());
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.ok((await image.getAttribute('src')) === 'data:image/png;base64,' + bytes.toString('base64'));
}

async function checkInviteQR(page, invitation) {
  await page.click('#qr');
  const image = page.locator('#qr-image img');
  await image.waitFor();
  const matches = await image.evaluate(async (img, url) => {
    await img.decode();
    if (window.BarcodeDetector && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
      const codes = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(img);
      return codes.length === 1 && codes[0].rawValue === url;
    }
    // Chrome without a QR reader: compare every module, including the four-module quiet zone.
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
  const modal = await page.locator('dialog').innerText();
  assert.match(modal, /What award would you give me\?/);
  assert.match(modal, /Scan to give me an award\./);
  assert.doesNotMatch(modal, /\/m\/|MA-[A-Za-z0-9_-]{43}/);
  if (await page.evaluate(() => navigator.userAgent.includes('MicroMessenger'))) {
    await page.locator('#qr-save').waitFor();
    await page.click('#copy-link');
    await page.getByText('Link copied', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), invitation);
  }
  await checkPng(page, '#download-qr', image);
  await checkWidth(page);
  await page.click('#close');
}

async function gefei(sender) {
  step = 'predicting Gefei Hackathon Hero with a mobile WeChat user agent';
  const id = 'gefei-hackathon-hero';
  const owner = await device(360, 800, 'Asia/Shanghai', 'no-preference',
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36 MicroMessenger/8.0.49');
  // Intercept the OS share sheet locally and verify only the chosen preview is passed to it.
  await owner.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { value: () => true });
    Object.defineProperty(navigator, 'share', { value: async ({ files, text }) => {
      const reader = new FileReader();
      reader.onload = () => {
        window.sharedPreviewMatches = files.length === 1 &&
          reader.result === document.querySelector('#award-card').src &&
          text === document.querySelector('.share-text').textContent;
      };
      reader.readAsDataURL(files[0]);
    }});
  });
  await owner.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await owner.bringToFront();
  await owner.goto('/');
  await checkHero(owner);
  await owner.locator('main').getByText('Gefei Hackathon Hero', { exact: true }).first().waitFor();
  await registerCreator(owner);
  await owner.fill('#nickname', 'Kai 星火');
  await owner.click('#start button');
  const picks = [id, ...predictions.slice(0, 2)];
  for (const pick of picks) await owner.click('[data-choice="' + pick + '"]');
  await checkWidth(owner);
  await owner.click('#finish');
  const { code, recoveryCode } = await createdWall(owner);
  const getWall = async () => (await get(owner, '/api/m/' + code)).json();
  assert.deepEqual((await getWall()).predictions, picks);

  step = 'checking the Gefei recipient’s invitation and downloadable QR';
  const invitation = origin + '/w/' + code;
  await owner.click('#invite');
  await checkInviteQR(owner, invitation);

  step = 'sending an anonymous Gefei Hackathon Hero trophy';
  const privateNote = 'A private demo-day memory';
  await sender.bringToFront();
  checkHeaders(await sender.goto(invitation));
  assert.equal(await sender.locator('[data-choice]').first().getAttribute('data-choice'), id);
  await checkWidth(sender);
  await sender.click('[data-choice="' + id + '"]');
  assert.ok(await sender.isChecked('#anonymous'));
  await sender.fill('#note', privateNote);
  await sender.click('#preview');
  await checkWidth(sender);
  await sender.click('#give');
  await sender.locator('#own').filter({ hasText: 'Create My Own Award Wall' }).waitFor();
  assert.match(await sender.locator('main').innerText(), /You just made someone['’]s day!/);
  await checkWidth(sender);
  assert.equal((await getWall()).trophies[0].awardId, undefined);

  step = 'revealing the special trophy and checking predictions after reload';
  await owner.bringToFront();
  await owner.click('#refresh');
  await owner.click('[data-open]');
  await owner.locator('#reveal:not(.opening)').filter({ hasText: privateNote }).waitFor();
  assert.match(await owner.locator('#reveal').innerText(), /You['’]re a Gefei Hackathon Hero!/);
  await owner.click('#preview-card');
  await owner.locator('#award-card').waitFor();
  await owner.click('#share-card');
  await owner.waitForFunction(() => window.sharedPreviewMatches);
  await checkWidth(owner);
  checkHeaders(await owner.reload());
  await owner.getByText(/1 of 3 predictions matched/).first().waitFor();
  const opened = await getWall();
  assert.deepEqual(opened.results, [{ awardId: id, count: 1 }]);
  assert.equal(opened.trophies[0].signature, null);

  step = 'downloading the special award card and checking sharing privacy';
  await owner.click('#share-results');
  const card = owner.locator('#award-card');
  await card.waitFor();
  await checkWidth(owner);
  await checkPng(owner, '#download-card', card);
  await owner.click('#copy-summary');
  await owner.getByText('Results copied', { exact: true }).waitFor();
  const summary = await owner.evaluate(() => navigator.clipboard.readText());
  assert.match(summary, /I just received the Gefei Hackathon Hero Award!/);
  assert.match(summary, /Built and shipped at Gefei Hackathon 2026\./);
  const publicData = await (await get(sender, '/api/w/' + code)).text();
  for (const secret of [privateNote, recoveryCode, '/m/' + code]) {
    assert.ok(!summary.includes(secret) && !publicData.includes(secret));
  }
  await owner.click('#toggle-summary');
  assert.match(await owner.locator('.share-text').innerText(), /I guessed 1 out of 3!.*Gefei Hackathon Hero/);

  step = 'creating a new wall and invitation after giving the special trophy';
  await sender.bringToFront();
  await sender.click('#own');
  await sender.waitForURL(origin + '/#create');
  await sender.fill('#nickname', 'Robin');
  await sender.click('#start button');
  const [request] = await Promise.all([sender.waitForRequest(origin + '/api/create'), sender.click('#skip')]);
  const child = await createdWall(sender);
  if ((await sender.locator('body').getAttribute('data-events')) === '1')
    assert.equal(request.postDataJSON().source, code);
  assert.notEqual(child.code, code);
  await sender.click('#invite');
  await checkInviteQR(sender, origin + '/w/' + child.code);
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
  assert.equal(await c.locator('[data-award]:visible').count(), 31);
  await c.locator('#gefei-hackathon-hero[data-award]').waitFor();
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
  await checkInviteQR(a, invitation);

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
  await gefei(b);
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
if (!process.exitCode) console.log('Regular and Gefei award flows, QR and card downloads, privacy, recovery and deletion passed.');
