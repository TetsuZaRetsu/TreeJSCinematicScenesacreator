// probe.mjs - look at every model from every side, close up and under light from every side; export it to GLB;
// sweep the free camera's whole range. Headless Chrome (SwiftShader), so it runs in a sandbox.
//
// Sources (pick one):
//   --page dist/index.html   a scene page that calls installReviewHooks(...) from review-hooks.js
//   --glb  model.glb         any GLB/glTF, shown in a neutral studio (grey backdrop, room environment, key light)
//   --module model.js        an ES module whose default export builds the model: export default function build() {...}
//
// Commands:
//   node probe.mjs views  <source> --out dir [--object a,b|all] [--az 8] [--el 15,45,-20] [--close] [--lights 4]
//                         [--size 480x360] [--fov 30] [--query "quality=low"]
//        -> dir/<object>_<view>.png and dir/<object>_sheet.png (all views on one labelled sheet)
//   node probe.mjs export <source> --out model.glb [--object name]      (whole scene when no --object)
//   node probe.mjs sweep  --page dist/index.html --out dir [--size 640x360]
//        -> the corners of the free camera's range (window.__camLimits) on one sheet: what users can reach
//   node probe.mjs anim   --glb model.glb --out dir [--clip name] [--frames 8]   (posed frames of each animation clip)
//
// Needs in the project: npm i playwright-core three esbuild (and @sparticuz/chromium when Playwright's own browser
// cannot be downloaded). Run from the project folder (node_modules is looked up from the current directory).
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(process.cwd(), 'package.json'));
const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const flag = (k) => argv.includes('--' + k);
const out = opt('out');
if (!['views', 'export', 'sweep', 'anim'].includes(cmd) || !out) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 22).join('\n')); process.exit(2);
}
const [W, H] = (opt('size', cmd === 'sweep' ? '640x360' : '480x360')).split('x').map(Number);
const src = opt('page') ? 'page' : opt('glb') ? 'glb' : opt('module') ? 'module' : null;
if (!src) { console.log('give --page, --glb or --module'); process.exit(2); }
const threeDir = path.resolve(path.dirname(require.resolve('three')), '..'); // node_modules/three

// ---- browser --------------------------------------------------------------------------------------------------------
const { chromium } = require('playwright-core');
let launch = { headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };
try { const Cm = require('@sparticuz/chromium'); const Ch = Cm.default || Cm; launch = { executablePath: await Ch.executablePath(), args: Ch.args.filter((a) => !a.startsWith('--headless')), headless: true }; } catch (e) { /* Playwright's own browser */ }
const browser = await chromium.launch(launch);
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { const t = m.text(); if (!/GPU stall|Automatic fallback|swiftshader|WebGL/i.test(t)) logs.push('[' + m.type() + '] ' + t.slice(0, 300)); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
const serve = (r, file, type) => r.fulfill({ contentType: type, body: fs.readFileSync(file) });
await page.route(/cdn\.jsdelivr\.net\/npm\/three@[^/]+\/(build|examples)\//, (r) => { const u = r.request().url(); const rel = u.slice(u.indexOf('/three@') + 1).replace(/^three@[^/]+\//, ''); serve(r, path.join(threeDir, rel.split('?')[0]), 'text/javascript'); });
await page.route('http://probe.local/three/**', (r) => serve(r, path.join(threeDir, new URL(r.request().url()).pathname.slice('/three/'.length)), 'text/javascript'));
await page.route('http://probe.local/hooks/review-hooks.js', (r) => serve(r, path.join(here, 'review-hooks.js'), 'text/javascript'));

let url;
if (src === 'page') {
  const file = path.resolve(opt('page'));
  await page.route('http://app.local/**', (r) => { const p = new URL(r.request().url()).pathname; const f = p === '/' ? file : path.join(path.dirname(file), p);
    fs.existsSync(f) ? serve(r, f, f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream') : r.fulfill({ status: 404, body: '' }); });
  url = 'http://app.local/?step=1&review=1&' + opt('query', '');
} else {
  if (src === 'glb') { const f = path.resolve(opt('glb')); await page.route('http://probe.local/model.glb', (r) => serve(r, f, 'model/gltf-binary')); }
  if (src === 'module') {
    const esbuild = require('esbuild');
    const r = await esbuild.build({ entryPoints: [path.resolve(opt('module'))], bundle: true, format: 'esm', write: false, target: 'es2022', nodePaths: [path.join(process.cwd(), 'node_modules')], // the module may live outside the project
      plugins: [{ name: 'bare-three', setup(b) { b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true })); } }],
      loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' } });
    await page.route('http://probe.local/model.js', (rr) => rr.fulfill({ contentType: 'text/javascript', body: r.outputFiles[0].text }));
  }
  await page.route('http://probe.local/', (r) => r.fulfill({ contentType: 'text/html', body: viewerHTML(src) }));
  url = 'http://probe.local/';
}
const t0 = Date.now();
await page.goto(url);
try { await page.waitForFunction('window.__shotReady || window.__shotError', null, { timeout: 600000 }); }
catch (e) { console.log(logs.join('\n')); throw e; }
const err = await page.evaluate('window.__shotError || null'); if (err) { console.log('[shotError] ' + err + '\n' + logs.join('\n')); process.exit(1); }
const hasHooks = await page.evaluate('typeof window.__solo === "function"');
if (!hasHooks) { console.log('the page has no review hooks: import installReviewHooks from review-hooks.js and call it (see the file header)'); process.exit(1); }
fs.mkdirSync(cmd === 'export' ? path.dirname(path.resolve(out)) : out, { recursive: true });
const canvasSel = opt('canvas', src === 'page' ? '#frame canvas, canvas' : 'canvas');

async function shot(cam, file) {
  await page.evaluate((c) => { window.__cam(c); if (window.__step) window.__step(0); else if (window.__draw) window.__draw(); }, cam);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.locator(canvasSel).first().screenshot({ path: file, timeout: 300000 });
}
async function sheet(items, file, title) { // items: [{file, label}]
  const cells = items.map((it) => `<figure><img src="data:image/png;base64,${fs.readFileSync(it.file).toString('base64')}"><figcaption>${it.label}</figcaption></figure>`).join('');
  const p2 = await browser.newPage({ viewport: { width: Math.min(4, items.length) * (W + 8) + 8, height: 200 } });
  await p2.setContent(`<style>body{margin:0;background:#1d1f22;font:13px system-ui,sans-serif;color:#ddd}h1{font-size:15px;margin:8px}
    div{display:flex;flex-wrap:wrap;gap:8px;padding:0 8px 8px}figure{margin:0}img{display:block;width:${W}px;height:${H}px}figcaption{padding:3px 0}</style>
    <h1>${title}</h1><div>${cells}</div>`);
  await p2.screenshot({ path: file, fullPage: true }); await p2.close();
}
const deg = Math.PI / 180;
const fov = +opt('fov', 30);

if (cmd === 'export') {
  // a page exports the whole scene unless --object is given; the studio (--glb/--module) exports only the model
  const name = opt('object') || (src === 'page' ? undefined : (await page.evaluate('window.__objects()'))[0]);
  const b64 = await page.evaluate((n) => window.__exportGLB(n || undefined), name);
  fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  console.log('wrote', out, (fs.statSync(out).size / 1024).toFixed(0) + ' KB');
}

if (cmd === 'views') {
  let names = opt('object', 'all') === 'all' ? await page.evaluate('window.__objects()') : opt('object').split(',');
  const nAz = +opt('az', 8), els = opt('el', '15,45,-20').split(',').map(Number);
  for (const name of names) {
    const bb = await page.evaluate((n) => window.__solo(n), name);
    const c = bb.slice(0, 3), s = bb.slice(3); const R = 0.5 * Math.hypot(s[0], s[1], s[2]) || 1;
    const dist = R / Math.sin(fov * deg / 2) * 1.1;
    await page.evaluate((v) => window.__near && window.__near(v), Math.max(0.001, dist * 0.01));
    const items = [];
    const safe = name.replace(/[^\w.-]+/g, '_');
    for (const el of els) for (let i = 0; i < nAz; i++) {
      const az = i * 360 / nAz; const p = [c[0] + dist * Math.cos(el * deg) * Math.sin(az * deg), c[1] + dist * Math.sin(el * deg), c[2] + dist * Math.cos(el * deg) * Math.cos(az * deg)];
      const f = path.join(out, `${safe}_az${String(az).padStart(3, '0')}_el${el}.png`);
      await shot([...p, ...c, fov, dist, 0], f); items.push({ file: f, label: `az ${az}° el ${el}°${az === 0 ? ' (front, +Z)' : az === 180 ? ' (back)' : ''}` });
    }
    if (flag('close')) { // close-ups: each side face and the top, from a hand's length
      const faces = [['front', [0, 0, 1]], ['right', [1, 0, 0]], ['back', [0, 0, -1]], ['left', [-1, 0, 0]], ['top', [0, 1, 0]]];
      for (const [label, d] of faces) {
        const fp = [c[0] + d[0] * s[0] / 2, c[1] + d[1] * s[1] / 2, c[2] + d[2] * s[2] / 2];
        const away = Math.max(0.12 * dist, 0.05); const up = d[1] ? [0, 0, 0.2 * away] : [0, 0.25 * away, 0];
        const p = [fp[0] + d[0] * away + up[0], fp[1] + d[1] * away + up[1], fp[2] + d[2] * away + up[2]];
        const f = path.join(out, `${safe}_close_${label}.png`);
        await shot([...p, ...fp, fov * 1.6, away, 0], f); items.push({ file: f, label: 'close-up ' + label });
      }
    }
    const nl = +opt('lights', 0);
    if (nl) for (let i = 0; i < nl; i++) {
      const a = i * 360 / nl; const ok = await page.evaluate(([x, cc]) => window.__keyAz && window.__keyAz(x, cc), [a, c]);
      if (!ok) { console.log('no keyLight passed to installReviewHooks: lighting views skipped'); break; }
      const p = [c[0] + dist * Math.cos(20 * deg) * Math.sin(35 * deg), c[1] + dist * Math.sin(20 * deg), c[2] + dist * Math.cos(20 * deg) * Math.cos(35 * deg)];
      const f = path.join(out, `${safe}_light${a}.png`); await shot([...p, ...c, fov, dist, 0], f); items.push({ file: f, label: `key light turned ${a}°` });
    }
    if (nl) await page.evaluate(() => window.__keyAz && window.__keyAz(null));
    await sheet(items, path.join(out, `${safe}_sheet.png`), `${name} - every side${flag('close') ? ', close-ups' : ''}${nl ? ', light from every side' : ''}`);
    console.log(name + ': ' + items.length + ' views -> ' + path.join(out, `${safe}_sheet.png`));
  }
  await page.evaluate(() => window.__solo(null));
}

if (cmd === 'sweep') {
  const L = await page.evaluate('window.__camLimits()');
  if (!L) { console.log('the page passed no limits to installReviewHooks: give the free camera limits and pass them'); process.exit(1); }
  await page.evaluate(() => window.__solo(null));
  const views = [];
  if (L.type === 'orbit') {
    const az = [L.azRange[0], (L.azRange[0] + L.azRange[1]) / 2, L.azRange[1]], pol = L.polarRange, dd = L.distRange;
    for (const d of dd) for (const p of pol) for (const a of az) views.push({ cam: [L.target[0] + d * Math.sin(p) * Math.sin(a), L.target[1] + d * Math.cos(p), L.target[2] + d * Math.sin(p) * Math.cos(a), ...L.target, L.fov || fov, d, 0], label: `dist ${d.toFixed(2)} polar ${(p / deg).toFixed(0)}° az ${(a / deg).toFixed(0)}°` });
  } else {
    const fovs = L.fovRange || [L.fov];
    for (const fv of fovs) for (const dp of L.pitchRange) for (const dy of [L.yawRange[0], 0, L.yawRange[1]]) {
      const yaw = L.yaw + dy, pitch = L.pitch + dp; const fw = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
      views.push({ cam: [...L.pos, L.pos[0] + fw[0] * 5, L.pos[1] + fw[1] * 5, L.pos[2] + fw[2] * 5, fv, 3, 0], label: `yaw ${dy >= 0 ? '+' : ''}${(dy / deg).toFixed(0)}° pitch ${dp >= 0 ? '+' : ''}${(dp / deg).toFixed(0)}° fov ${fv}` });
    }
  }
  const items = [];
  for (const [i, v] of views.entries()) { const f = path.join(out, `sweep_${i}.png`); await shot(v.cam, f); items.push({ file: f, label: v.label }); }
  await sheet(items, path.join(out, 'sweep_sheet.png'), 'free camera range: every corner a user can reach');
  console.log(items.length + ' views -> ' + path.join(out, 'sweep_sheet.png'));
}

if (cmd === 'anim') {
  const clips = await page.evaluate('window.__clips ? window.__clips() : []');
  if (!clips.length) { console.log('no animation clips'); process.exit(1); }
  const want = opt('clip') ? [opt('clip')] : clips; const nf = +opt('frames', 8);
  const first = (await page.evaluate('window.__objects()'))[0]; const bb = await page.evaluate((n) => window.__bbox(n), first); const c = bb.slice(0, 3), s = bb.slice(3);
  const dist = 0.5 * Math.hypot(...s) / Math.sin(fov * deg / 2) * 1.25;
  const p = [c[0] + dist * Math.cos(12 * deg) * Math.sin(35 * deg), c[1] + dist * Math.sin(12 * deg), c[2] + dist * Math.cos(12 * deg) * Math.cos(35 * deg)];
  for (const clip of want) {
    const dur = await page.evaluate((n) => window.__pose(n, 0), clip); const items = [];
    for (let i = 0; i < nf; i++) { const t = dur * i / nf; await page.evaluate(([n, tt]) => window.__pose(n, tt), [clip, t]);
      const f = path.join(out, `${clip.replace(/[^\w.-]+/g, '_')}_${i}.png`); await shot([...p, ...c, fov, dist, 0], f); items.push({ file: f, label: `${clip} t=${t.toFixed(2)}s` }); }
    await sheet(items, path.join(out, `${clip.replace(/[^\w.-]+/g, '_')}_sheet.png`), `${clip} (${dur.toFixed(2)} s)`);
    console.log(clip + ': ' + nf + ' frames');
  }
}
const bad = logs.filter((l) => /error/i.test(l)); if (bad.length) console.log(bad.slice(0, 10).join('\n'));
console.log('done in', ((Date.now() - t0) / 1000).toFixed(1) + 's');
await browser.close();

// ---- the neutral studio used for --glb and --module ----------------------------------------------------------------
function viewerHTML(kind) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:#8a8d91}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script></head><body>
<script type="module">
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { installReviewHooks } from '/hooks/review-hooks.js';
try {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(innerWidth, innerHeight); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap; document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8a8d91);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;
  const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.01, 1000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3a3a, 0.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0002; key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  let model, clips = [];
  ${kind === 'glb' ? "const g = await new GLTFLoader().loadAsync('/model.glb'); model = g.scene; clips = g.animations || [];"
    : "const mod = await import('/model.js'); const r = await (mod.default || mod.build)(THREE); model = r.isObject3D ? r : r.model; clips = (r.animations || model.animations || []);"}
  model.name = model.name || 'model'; model.animations = clips;
  model.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  scene.add(model);
  const b = new THREE.Box3().setFromObject(model, true), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()), R = sz.length() / 2 || 1;
  key.position.set(c.x + R * 2.2, c.y + R * 3.2, c.z + R * 2.6); key.target.position.copy(c);
  Object.assign(key.shadow.camera, { left: -R * 1.6, right: R * 1.6, top: R * 1.6, bottom: -R * 1.6, near: 0.01, far: R * 12 }); key.shadow.camera.updateProjectionMatrix();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(R * 12, R * 12), new THREE.ShadowMaterial({ opacity: 0.32 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(c.x, b.min.y - R * 0.001, c.z); ground.receiveShadow = true; scene.add(ground);
  const mixer = new THREE.AnimationMixer(model);
  window.__clips = () => clips.map((a) => a.name);
  window.__pose = (name, t) => { const clip = clips.find((a) => a.name === name); mixer.stopAllAction(); const act = mixer.clipAction(clip); act.play(); mixer.setTime(t); return clip.duration; };
  const render = () => renderer.render(scene, camera);
  installReviewHooks({ scene, camera, renderer, render, objects: { [model.name]: model }, keyLight: key });
  camera.position.set(c.x, c.y + R * 0.4, c.z + R * 4); camera.lookAt(c); render();
  window.__shotReady = true;
} catch (e) { window.__shotError = String(e && e.stack || e); }
</script></body></html>`;
}
