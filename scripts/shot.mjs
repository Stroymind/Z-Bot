// Usage: node scripts/shot.mjs <out-prefix> [setupJsFile]
// Serves outputs/Zone, opens it at a phone viewport and saves screenshots for visual review.
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserPath, serve } from './browser-support.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || 'test-results/shot';
const setup = process.argv[3] ? readFileSync(process.argv[3], 'utf8') : '';
const proxy = process.env.ZBOT_TEST_BROWSER_PROXY || 'http://127.0.0.1:10808';
const srv = await serve(root);
const browser = await puppeteer.launch({ executablePath: browserPath(), headless: 'new', args: [`--proxy-server=${proxy}`, '--no-first-run'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(srv.base + '/index.html', { waitUntil: 'networkidle2' });
  if (setup) {
    const steps = setup.split('\n---\n');
    for (let i = 0; i < steps.length; i++) {
      const res = await page.evaluate(new Function(`return (async () => { ${steps[i]} })()`));
      if (res === 'reload') await page.reload({ waitUntil: 'networkidle2' });
      await new Promise(r => setTimeout(r, 900));
      await page.screenshot({ path: `${out}-${i}.png` });
    }
  } else {
    await page.screenshot({ path: `${out}-0.png` });
  }
  console.log(JSON.stringify({ errors }, null, 1));
} finally {
  await browser.close();
  srv.close();
}
