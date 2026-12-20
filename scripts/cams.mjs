// Headless stills: node cams.mjs outPrefix "t1,t2" [W] [H] [query]  -> outPrefix_<t>.png of the #frame canvas.
// Uses Playwright's Chrome if it is installed; when its download host is blocked, falls back to
// @sparticuz/chromium from npm (SwiftShader built in) with playwright-core.
// The page must expose window.__seek(t), window.__step(dt), window.__shotReady, and hide ALL UI (loader included,
// no fade) when ?step=1 - a fading overlay caught mid-transition darkens the check frame.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const root = process.cwd();
const [out, times = '0', W = '1344', H = '756', extra = ''] = process.argv.slice(2);
const { chromium } = require('playwright-core');
let launch = { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };
try { const Cm = require('@sparticuz/chromium'); const Ch = Cm.default || Cm; launch = { executablePath: await Ch.executablePath(), args: Ch.args.filter((a) => !a.startsWith('--headless')), headless: true }; } catch (e) { /* use Playwright's own browser */ }
const browser = await chromium.launch(launch);
const page = await browser.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|Automatic fallback|swiftshader/i.test(t)) logs.push('[' + m.type() + '] ' + t.slice(0, 400)); });
page.on('pageerror', (e) => { console.log('[pageerror] ' + e.message); process.exit(1); });
await page.route('http://app.local/**', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(root, 'dist/index.html')) }));
await page.route(/cdn\.jsdelivr\.net\/npm\/three@[^/]+\/build\//, (r) => { const f = r.request().url().split('/build/')[1]; r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'node_modules/three/build', f)) }); });
const t0 = Date.now();
await page.goto('http://app.local/?step=1&' + extra);
try { await page.waitForFunction('window.__shotReady || window.__shotError', null, { timeout: 600000 }); } catch (e) { console.log(logs.join('\n')); throw e; }
const err = await page.evaluate('window.__shotError || null'); if (err) { console.log('[shotError] ' + err); console.log(logs.join('\n')); process.exit(1); }
for (const t of times.split(',')) {
  await page.evaluate((tt) => { window.__seek(tt); window.__step(0); }, +t);
  await page.locator('#frame canvas').screenshot({ path: `${out}_${t}.png`, timeout: 300000 });
}
console.log('done in', ((Date.now() - t0) / 1000).toFixed(1) + 's');
console.log(logs.slice(0, 20).join('\n'));
await browser.close();
