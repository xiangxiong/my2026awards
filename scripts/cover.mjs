// Optional offline regeneration of the generic social card from our own local artwork.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { config } from '../lib/config.ts';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
try {
  const page = await browser.newPage({viewport:{width:1200,height:630}});
  const embed = (file,mime)=>'data:'+mime+';base64,'+readFileSync('public/bundle/'+file).toString('base64');
  const css=readFileSync('public/style.css','utf8').replaceAll(/\/bundle\/([a-z]+\.woff2)/g,(_,file)=>embed(file,'font/woff2'));
  await page.setContent(`<!doctype html><html lang="en"><style>${css}</style>
    <style>body{display:flex;align-items:center;justify-content:center;gap:22px;background:
    url('${embed('sky.svg','image/svg+xml')}') right center / 700px auto no-repeat,
    radial-gradient(ellipse 52% 91% at 76% 45%,#766657 0%,#223974 40%,#080f24 84%)}
    .intro{max-width:570px} .intro h1{font-size:135px}
    .question{margin-top:38px;font-size:34px}.kicker{font-size:16px}</style>
    <div class="intro"><div class="kicker"><span></span>THE FRIENDSHIP EDITION<span></span></div>
    <h1>My ${config.year} <em>Awards</em></h1>
    <p class="question">What award would your friends give you this year?</p></div>
    <img src="${embed('cup.svg','image/svg+xml')}" width="420" alt=""></html>`);
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:'public/share.png'});
} finally { await browser.close(); }
