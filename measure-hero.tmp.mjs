import { chromium } from 'playwright-core';

const executablePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const origin = 'http://127.0.0.1:5186';
const browser = await chromium.launch({ executablePath, headless: true });
for (const [w, h, mobile] of [[1440, 960, false], [390, 844, true], [360, 800, true], [1024, 768, false]]) {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('/', { waitUntil: 'load' });
  const box = await page.locator('#start button').boundingBox();
  const h1 = await page.locator('h1').boundingBox();
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  console.log(JSON.stringify({ w, h, h1Bottom: h1 && Math.round(h1.y + h1.height), buttonTop: box && Math.round(box.y), buttonBottom: box && Math.round(box.y + box.height), buttonHeight: box && Math.round(box.height), overflowX: scrollWidth > w, errors }));
  await context.close();
}
await browser.close();
