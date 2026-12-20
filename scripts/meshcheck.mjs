// meshcheck.mjs - find the model bugs that only show from another angle or up close, in a GLB/glTF file.
//
//   node meshcheck.mjs model.glb [--expect sizes.json] [--budget web|mobile|pc|roblox] [--pivot base|center|any]
//                      [--ground 0|none] [--open name1,name2] [--json report.json]
//
// Needs: npm i @gltf-transform/core (+ @gltf-transform/extensions meshoptimizer to read compressed/quantized files)   (a scene built in code: export it first with probe.mjs export ...)
//
// What it finds (FAIL = must fix, WARN = look at it in probe.mjs views and decide):
//   holes / open shells (facade-only models)  - boundary edges after welding        FAIL unless listed in --open
//   inside-out meshes                          - negative signed volume of a closed mesh   FAIL
//   flipped / bad normals, NaN, degenerate triangles                                   FAIL / WARN
//   smooth shading across hard corners ("blob" look up close)                          WARN
//   z-fighting                                 - coplanar overlapping triangles < 0.3 mm apart, any two meshes  WARN
//   floating objects                           - gap under an object's lowest points to whatever is below  WARN
//   objects pushing into each other            - vertices of one object inside another's closed mesh  WARN
//   wrong scale                                - sizes vs --expect, or outside 5 mm .. 100 m             FAIL / WARN
//   texture stretching / smearing              - UV area vs surface area spread, zero-area UVs, missing UVs  WARN / FAIL
//   budgets (games)                            - triangles, draw calls, materials, texture sizes, bones  WARN
//   pivot (games)                              - origin at base centre (--pivot base) or bbox centre      WARN
// Exit code 1 when there is any FAIL.
import { NodeIO } from '@gltf-transform/core';
import fs from 'fs';

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--') && /\.(glb|gltf)$/i.test(a));
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
if (!file) { console.log('usage: node meshcheck.mjs model.glb [--expect sizes.json] [--budget web|mobile|pc|roblox] [--pivot base|center|any] [--ground 0|none] [--open a,b] [--json out.json]'); process.exit(2); }
const expect = opt('expect') ? JSON.parse(fs.readFileSync(opt('expect'), 'utf8')) : null;
const budgetName = opt('budget');
const pivot = opt('pivot', 'any');
const groundArg = opt('ground', '0');
const openOk = (opt('open', '') || '').split(',').filter(Boolean);

// Budgets per model (one asset), not per scene. Sources: engine docs and common practice (see the game-models skill).
const BUDGETS = {
  web: { tris: 50000, drawCalls: 12, materials: 6, tex: 2048, bones: 64 },
  mobile: { tris: 20000, drawCalls: 6, materials: 4, tex: 1024, bones: 50 },
  pc: { tris: 150000, drawCalls: 24, materials: 10, tex: 4096, bones: 150 },
  roblox: { trisPerMesh: 20000, tris: 60000, drawCalls: 12, materials: 6, tex: 1024, bones: 50 },
};

const io = new NodeIO();
try { const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions'); io.registerExtensions(ALL_EXTENSIONS); } catch (e) { /* plain glTF only */ }
try { const { MeshoptDecoder } = await import('meshoptimizer'); await MeshoptDecoder.ready; io.registerDependencies({ 'meshopt.decoder': MeshoptDecoder }); } catch (e) { /* no meshopt */ }
const doc = await io.read(file);
const root = doc.getRoot();
const scene = root.getDefaultScene() || root.listScenes()[0];
const issues = [];
const add = (level, what, msg) => issues.push({ level, what, msg });

// ---- small math -------------------------------------------------------------------------------------------------
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const tp = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const det3 = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// ---- collect meshes in world space, grouped into "objects" (the top-level models) ----------------------------------
const meshes = []; // {name, obj, tris:Float64Array(world), local:Float64Array, normals, uvs, material, n}
let tris = 0, drawCalls = 0; const mats = new Set(); const texSizes = []; let bones = 0;
// accessor values as floats (quantized files store normalized integers)
function vals(acc) {
  const a = acc.getArray(); if (!acc.getNormalized()) return a;
  const d = a instanceof Int8Array ? 127 : a instanceof Uint8Array ? 255 : a instanceof Int16Array ? 32767 : a instanceof Uint16Array ? 65535 : 1;
  return Float64Array.from(a, (v) => Math.max(v / d, -1));
}
function nodeName(n, fallback) { return n.getName() || fallback; }
function walk(node, parentM, objName) {
  let m = mul(parentM, node.getMatrix());
  const mesh = node.getMesh();
  const skin = node.getSkin();
  // a skinned mesh ignores its node transform: bind pose = joint world matrix x inverse bind matrix (quantize stores
  // its scale there too)
  const skinM = skin && skin.listJoints().length && skin.getInverseBindMatrices()
    ? mul(skin.listJoints()[0].getWorldMatrix(), skin.getInverseBindMatrices().getElement(0, [])) : null;
  if (skin) bones = Math.max(bones, skin.listJoints().length);
  if (mesh) {
    for (const [pi, prim] of mesh.listPrimitives().entries()) {
      if (prim.getMode() !== 4) { add('WARN', nodeName(node, 'mesh'), 'primitive mode ' + prim.getMode() + ' is not triangles: skipped'); continue; }
      const P = prim.getAttribute('POSITION'); if (!P) continue;
      const N = prim.getAttribute('NORMAL'); const UV = prim.getAttribute('TEXCOORD_0');
      const idx = prim.getIndices(); const ia = idx ? idx.getArray() : null;
      const pa = vals(P); const nv = P.getCount();
      const n = ia ? ia.length : nv; const ntri = Math.floor(n / 3);
      const loc = new Float64Array(ntri * 9), wor = new Float64Array(ntri * 9);
      const nor = N ? new Float64Array(ntri * 9) : null; const uvs = UV ? new Float64Array(ntri * 6) : null;
      const na = N ? vals(N) : null, ua = UV ? vals(UV) : null;
      for (let t = 0; t < ntri; t++) for (let k = 0; k < 3; k++) {
        const vi = ia ? ia[t * 3 + k] : t * 3 + k;
        const x = pa[vi * 3], y = pa[vi * 3 + 1], z = pa[vi * 3 + 2];
        if (skinM) { const q = tp(skinM, x, y, z); loc.set(q, t * 9 + k * 3); wor.set(q, t * 9 + k * 3); } else { loc.set([x, y, z], t * 9 + k * 3); wor.set(tp(m, x, y, z), t * 9 + k * 3); }
        if (nor) nor.set([na[vi * 3], na[vi * 3 + 1], na[vi * 3 + 2]], t * 9 + k * 3);
        if (uvs) uvs.set([ua[vi * 2], ua[vi * 2 + 1]], t * 6 + k * 2);
      }
      const mat = prim.getMaterial(); if (mat) mats.add(mat);
      const tex = mat && (mat.getBaseColorTexture() || mat.getNormalTexture());
      meshes.push({ name: nodeName(node, mesh.getName() || 'mesh') + (pi ? '#' + pi : ''), obj: objName, loc, wor, nor, uvs, mat, hasTex: !!tex, ntri, flip: det3(m) < 0 });
      tris += ntri; drawCalls++;
    }
  }
  for (const c of node.listChildren()) walk(c, m, objName);
}
// objects = the children of the first node that has more than one child (a single wrapper group is skipped)
let tops = scene.listChildren(); let rootM = I;
while (tops.length === 1 && !tops[0].getMesh() && tops[0].listChildren().length > 0) { rootM = mul(rootM, tops[0].getMatrix()); tops = tops[0].listChildren(); }
tops.forEach((t, i) => walk(t, rootM, nodeName(t, 'object' + i)));
for (const tex of root.listTextures()) { const s = tex.getSize(); if (s) texSizes.push({ name: tex.getName() || tex.getURI() || 'texture', w: s[0], h: s[1] }); }
if (!meshes.length) { console.log('no triangle meshes found'); process.exit(2); }

// ---- per-object bounds ---------------------------------------------------------------------------------------------
const objs = {};
for (const M of meshes) {
  const o = objs[M.obj] || (objs[M.obj] = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9], meshes: [] });
  o.meshes.push(M);
  for (let i = 0; i < M.wor.length; i += 3) for (let k = 0; k < 3; k++) { o.min[k] = Math.min(o.min[k], M.wor[i + k]); o.max[k] = Math.max(o.max[k], M.wor[i + k]); }
}
const all = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
for (const o of Object.values(objs)) for (let k = 0; k < 3; k++) { all.min[k] = Math.min(all.min[k], o.min[k]); all.max[k] = Math.max(all.max[k], o.max[k]); }
const diag = len(sub(all.max, all.min)) || 1;

// ---- per-mesh topology and shading -------------------------------------------------------------------------------
for (const M of meshes) {
  const q = Math.max(1e-6, diag * 2e-6); const ids = new Map(); let nid = 0;
  const vid = (i) => { const k = Math.round(M.loc[i] / q) + ',' + Math.round(M.loc[i + 1] / q) + ',' + Math.round(M.loc[i + 2] / q); let v = ids.get(k); if (v === undefined) { v = nid++; ids.set(k, v); } return v; };
  const edges = new Map(); const edgeAt = new Map(); let degen = 0, nan = 0, vol = 0, flipN = 0, smoothBad = 0, corners = 0;
  const uvRatios = []; let uvZero = 0;
  for (let t = 0; t < M.ntri; t++) {
    const o = t * 9; const a = [M.loc[o], M.loc[o + 1], M.loc[o + 2]], b = [M.loc[o + 3], M.loc[o + 4], M.loc[o + 5]], c = [M.loc[o + 6], M.loc[o + 7], M.loc[o + 8]];
    if (![...a, ...b, ...c].every(Number.isFinite)) { nan++; continue; }
    const cr = cross(sub(b, a), sub(c, a)); const area2 = len(cr);
    if (area2 < diag * diag * 1e-12) { degen++; continue; }
    vol += dot(a, cross(b, c)) / 6;
    const fn = [cr[0] / area2, cr[1] / area2, cr[2] / area2];
    const v = [vid(o), vid(o + 3), vid(o + 6)];
    const offs = [o, o + 3, o + 6];
    for (let e = 0; e < 3; e++) { const i0 = v[e], i1 = v[(e + 1) % 3]; if (i0 === i1) continue; const key = i0 < i1 ? i0 + '_' + i1 : i1 + '_' + i0; edges.set(key, (edges.get(key) || 0) + 1); if (!edgeAt.has(key)) edgeAt.set(key, [offs[e], offs[(e + 1) % 3]]); }
    if (M.nor) for (let k = 0; k < 3; k++) {
      const n = [M.nor[o + k * 3], M.nor[o + k * 3 + 1], M.nor[o + k * 3 + 2]]; const nl = len(n);
      if (!Number.isFinite(nl) || nl < 0.5) { nan++; continue; }
      const d = dot(n, fn) / nl; corners++;
      if (d < 0) flipN++; else if (d < Math.cos(40 * Math.PI / 180)) smoothBad++;
    }
    if (M.uvs) {
      const u = t * 6; const ua = [M.uvs[u + 2] - M.uvs[u], M.uvs[u + 3] - M.uvs[u + 1]], ub = [M.uvs[u + 4] - M.uvs[u], M.uvs[u + 5] - M.uvs[u + 1]];
      const uvA = Math.abs(ua[0] * ub[1] - ua[1] * ub[0]) / 2; const wA = area2 / 2;
      if (uvA < 1e-12) uvZero++; else uvRatios.push(uvA / wA);
    }
  }
  let open = 0, nonman = 0; for (const c of edges.values()) { if (c === 1) open++; else if (c > 2) nonman++; }
  const tag = M.obj === M.name ? M.name : M.obj + ' / ' + M.name;
  if (nan) add('FAIL', tag, nan + ' NaN/zero positions or normals');
  if (degen > M.ntri * 0.01) add('WARN', tag, degen + ' degenerate (zero-area) triangles');
  if (open) {
    // keep the open edges in world space: a closed shell split into several meshes (one per material: paint, glass,
    // trim) has open edges in each piece that its neighbours close. Judged per object after this loop.
    const wk = (i) => Math.round(M.wor[i] / q) + ',' + Math.round(M.wor[i + 1] / q) + ',' + Math.round(M.wor[i + 2] / q);
    M.openEdges = []; for (const [key, c] of edges) if (c === 1) { const [a1, b1] = edgeAt.get(key); const ka = wk(a1), kb = wk(b1); M.openEdges.push(ka < kb ? ka + '|' + kb : kb + '|' + ka); }
    M.q = q; M.tag = tag; M.vol = vol;
  } else if (vol < 0) add('FAIL', tag, 'closed mesh is inside-out (negative volume): the outside renders as the back face');
  if (nonman) add('WARN', tag, nonman + ' non-manifold edges (3+ faces share an edge): internal faces or duplicated walls');
  if (corners && flipN / corners > 0.01) add('FAIL', tag, (100 * flipN / corners).toFixed(1) + '% of vertex normals point against their face: dark or black patches from some angles');
  if (corners && smoothBad / corners > 0.04) add('WARN', tag, (100 * smoothBad / corners).toFixed(1) + '% of corners are smooth-shaded across > 40 deg: soft "blob" shading on hard edges or too few segments for the curve. Split hard edges or add segments');
  if (M.hasTex && !M.uvs) add('FAIL', tag, 'has a texture but no UVs: the texture is one smeared colour');
  if (M.hasTex && M.uvs && uvRatios.length > 8) {
    uvRatios.sort((x, y) => x - y); const med = uvRatios[uvRatios.length >> 1];
    const bad = uvRatios.filter((r) => r > med * 4 || r < med / 4).length + uvZero;
    if (bad / M.ntri > 0.1) add('WARN', tag, (100 * bad / M.ntri).toFixed(0) + '% of triangles have UV density 4x off the median (or zero UV area): stretched or smeared texture there');
  }
}

// ---- open edges judged per object: pieces of one shell close each other --------------------------------------------
for (const [oname, o] of Object.entries(objs)) {
  const withOpen = o.meshes.filter((M) => M.openEdges && M.openEdges.length); if (!withOpen.length) continue;
  const q = withOpen[0].q; const wk = (M, i) => Math.round(M.wor[i] / q) + ',' + Math.round(M.wor[i + 1] / q) + ',' + Math.round(M.wor[i + 2] / q);
  const count = new Map();
  for (const M of o.meshes) for (let t = 0; t < M.ntri; t++) { const b = t * 9; const k = [wk(M, b), wk(M, b + 3), wk(M, b + 6)];
    for (let e = 0; e < 3; e++) { const x = k[e], y = k[(e + 1) % 3]; if (x === y) continue; const key = x < y ? x + '|' + y : y + '|' + x; count.set(key, (count.get(key) || 0) + 1); } }
  for (const M of withOpen) {
    const still = M.openEdges.filter((e) => (count.get(e) || 0) < 2).length; const closedBy = M.openEdges.length - still;
    const listed = openOk.some((s) => M.tag.includes(s));
    if (!still) add('INFO', M.tag, M.openEdges.length + ' open edges, all closed by other meshes of "' + oname + '" (one shell split by material): fine');
    else add(listed ? 'INFO' : 'FAIL', M.tag, still + ' open edges' + (closedBy ? ' (another ' + closedBy + ' are closed by neighbouring meshes of the same object)' : '') + ': the mesh has holes or is a one-sided shell (seen from behind or inside it vanishes or shows the inside). Close it, give it thickness, or list it with --open if it is a card/cloth/screen on purpose');
  }
}

// ---- z-fighting: coplanar, overlapping triangles very close together ------------------------------------------------
{
  const tol = Math.max(1e-5, diag * 1e-4); const cell = diag / 64; const grid = new Map(); const T = [];
  for (const [mi, M] of meshes.entries()) for (let t = 0; t < M.ntri; t++) {
    const o = t * 9; const a = [M.wor[o], M.wor[o + 1], M.wor[o + 2]], b = [M.wor[o + 3], M.wor[o + 4], M.wor[o + 5]], c = [M.wor[o + 6], M.wor[o + 7], M.wor[o + 8]];
    const cr = cross(sub(b, a), sub(c, a)); const l = len(cr); if (!(l > 0)) continue;
    const tri = { mi, a, b, c, n: [cr[0] / l, cr[1] / l, cr[2] / l], g: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3] };
    const id = T.push(tri) - 1;
    const lo = [0, 1, 2].map((k) => Math.floor(Math.min(a[k], b[k], c[k]) / cell)), hi = [0, 1, 2].map((k) => Math.floor(Math.max(a[k], b[k], c[k]) / cell));
    if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 512) continue;
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = x + ',' + y + ',' + z; const l2 = grid.get(k); if (l2) l2.push(id); else grid.set(k, [id]); }
    if (T.length > 400000) break;
  }
  const inside = (p, t) => { // p projected into triangle t?
    const v0 = sub(t.c, t.a), v1 = sub(t.b, t.a), v2 = sub(p, t.a);
    const d00 = dot(v0, v0), d01 = dot(v0, v1), d02 = dot(v0, v2), d11 = dot(v1, v1), d12 = dot(v1, v2);
    const den = d00 * d11 - d01 * d01; if (!den) return false; const u = (d11 * d02 - d01 * d12) / den, v = (d00 * d12 - d01 * d02) / den;
    return u > 0.02 && v > 0.02 && u + v < 0.98;
  };
  const pairs = new Map(); const seen = new Set();
  for (const ids of grid.values()) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const A = T[ids[i]], B = T[ids[j]]; const key = ids[i] < ids[j] ? ids[i] + '_' + ids[j] : ids[j] + '_' + ids[i];
    if (seen.has(key)) continue; seen.add(key);
    if (Math.abs(dot(A.n, B.n)) < 0.9995) continue;
    if (Math.abs(dot(sub(B.g, A.a), A.n)) > tol) continue;
    if (A.mi === B.mi && dot(A.n, B.n) < 0) continue; // two sides of a thin closed mesh
    if (!(inside(B.g, A) || inside(A.g, B))) continue;
    const pk = Math.min(A.mi, B.mi) + '|' + Math.max(A.mi, B.mi); const e = pairs.get(pk); if (e) e.n++; else pairs.set(pk, { n: 1, at: A.g });
  }
  for (const [pk, { n: cnt, at }] of pairs) { const [i, j] = pk.split('|').map(Number); const a = meshes[i], b = meshes[j];
    add('WARN', (a.obj === a.name ? a.name : a.obj + ' / ' + a.name) + (i === j ? '' : ' <-> ' + (b.obj === b.name ? b.name : b.obj + ' / ' + b.name)), cnt + ' coplanar overlapping triangle pairs < ' + (tol * 1000).toFixed(2) + ' mm apart (first near ' + at.map((v) => v.toFixed(3)).join(', ') + '): z-fighting (flickering stripes) as the camera moves. Offset one surface by >= 0.5 mm or use polygonOffset for decals');
  }
}

// ---- ray helpers for floating / interpenetration -------------------------------------------------------------------
function rayTri(o, d, a, b, c) { // Moller-Trumbore, returns t or -1
  const e1 = sub(b, a), e2 = sub(c, a), p = cross(d, e2), det = dot(e1, p); if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det, s = sub(o, a), u = dot(s, p) * inv; if (u < 0 || u > 1) return -1;
  const qv = cross(s, e1), v = dot(d, qv) * inv; if (v < 0 || u + v > 1) return -1; const t = dot(e2, qv) * inv; return t > 1e-7 ? t : -1;
}
const objNames = Object.keys(objs);
const closedObj = {}; for (const n of objNames) closedObj[n] = !issues.some((i) => (i.what === n || i.what.startsWith(n + ' / ')) && /open edges/.test(i.msg) && !/all closed by other meshes/.test(i.msg));
const ground = groundArg === 'none' ? null : +groundArg;
if (objNames.length > 1 || ground !== null) for (const n of objNames) {
  const o = objs[n]; const verts = [];
  for (const M of o.meshes) for (let i = 0; i < M.wor.length; i += 3) verts.push([M.wor[i], M.wor[i + 1], M.wor[i + 2]]);
  verts.sort((x, y) => x[1] - y[1]);
  // floating: cast down from the lowest points
  const band = verts[0][1] + 0.15 * (verts[verts.length - 1][1] - verts[0][1]); // the lowest 15 % of the height
  const lowAll = verts.filter((p) => p[1] <= band); const low = lowAll.filter((_, i) => i % Math.max(1, (lowAll.length / 24) | 0) === 0);
  const gaps = [];
  for (const p of low) {
    let best = ground !== null && p[1] >= ground - 1e-4 ? p[1] - ground : Infinity;
    for (const m of objNames) if (m !== n) for (const M of objs[m].meshes) for (let t = 0; t < M.ntri; t++) {
      const k = t * 9; const hit = rayTri([p[0], p[1] + 1e-4, p[2]], [0, -1, 0], [M.wor[k], M.wor[k + 1], M.wor[k + 2]], [M.wor[k + 3], M.wor[k + 4], M.wor[k + 5]], [M.wor[k + 6], M.wor[k + 7], M.wor[k + 8]]);
      if (hit >= 0 && hit - 1e-4 < best) best = hit - 1e-4;
    }
    gaps.push(best);
  }
  gaps.sort((x, y) => x - y); const g = gaps[0];
  if (Number.isFinite(g) && g > 0.003) add('WARN', n, 'floats ' + (g * 1000).toFixed(0) + ' mm above whatever is under it (ignore if it is wall-mounted or hanging): lower it onto its support');
  // interpenetration: sampled vertices of n inside a closed object m
  const sample = verts.filter((_, i) => i % Math.max(1, (verts.length / 300) | 0) === 0);
  for (const m of objNames) if (m !== n && closedObj[m]) {
    const ob = objs[m]; let inside = 0, tested = 0;
    for (const p of sample) {
      if (p[0] < ob.min[0] || p[0] > ob.max[0] || p[1] < ob.min[1] || p[1] > ob.max[1] || p[2] < ob.min[2] || p[2] > ob.max[2]) continue;
      tested++; let hits = 0;
      for (const M of ob.meshes) for (let t = 0; t < M.ntri; t++) { const k = t * 9; if (rayTri(p, [0.5773, 0.5774, 0.5773], [M.wor[k], M.wor[k + 1], M.wor[k + 2]], [M.wor[k + 3], M.wor[k + 4], M.wor[k + 5]], [M.wor[k + 6], M.wor[k + 7], M.wor[k + 8]]) >= 0) hits++; }
      if (hits % 2 === 1) inside++;
    }
    if (inside > Math.max(2, sample.length * 0.02)) add('WARN', n + ' <-> ' + m, inside + ' of ' + sample.length + ' sampled vertices of ' + n + ' are inside ' + m + ': the two models push into each other');
  }
}

// ---- scale ----------------------------------------------------------------------------------------------------------
const sizes = {};
for (const n of objNames) { const o = objs[n]; sizes[n] = sub(o.max, o.min).map((v) => +v.toFixed(3));
  const s = sizes[n]; if (Math.max(...s) > 100) add('WARN', n, 'larger than 100 m (' + s.join(' x ') + '): units wrong? glTF and three.js use metres');
  if (Math.max(...s) < 0.005) add('WARN', n, 'smaller than 5 mm (' + s.join(' x ') + '): units wrong (centimetres exported as metres)?');
  if (expect && expect[n]) { const e = expect[n]; const r = s.map((v, k) => v / e[k]); if (r.some((x) => x < 0.85 || x > 1.15)) add('FAIL', n, 'size ' + s.join(' x ') + ' m vs expected ' + e.join(' x ') + ' m (W x H x D): rescale or fix proportions'); }
}

// ---- pivot ----------------------------------------------------------------------------------------------------------
if (pivot !== 'any') {
  const mn = all.min, mx = all.max, c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
  const want = pivot === 'base' ? [c[0], mn[1], c[2]] : c; const off = len(want) / diag;
  if (off > 0.02) add('WARN', 'pivot', 'origin is ' + (off * 100).toFixed(1) + '% of the model size away from its ' + (pivot === 'base' ? 'base centre (x,z centre, lowest y)' : 'bounding-box centre') + ': it will rotate and snap oddly in the engine. Offset: ' + want.map((v) => v.toFixed(3)).join(', '));
}

// ---- budgets --------------------------------------------------------------------------------------------------------
if (budgetName) {
  const B = BUDGETS[budgetName]; if (!B) { console.log('unknown budget ' + budgetName); process.exit(2); }
  if (tris > B.tris) add('WARN', 'budget', tris + ' triangles > ' + B.tris + ' for ' + budgetName + ': bake detail into normal maps before removing shape; never lose the silhouette');
  if (B.trisPerMesh) for (const M of meshes) if (M.ntri > B.trisPerMesh) add('FAIL', 'budget', M.name + ' has ' + M.ntri + ' triangles > ' + B.trisPerMesh + ' per mesh (' + budgetName + ' rejects it): split it');
  if (drawCalls > B.drawCalls) add('WARN', 'budget', drawCalls + ' draw calls (mesh primitives) > ' + B.drawCalls + ': merge meshes that share a material');
  if (mats.size > B.materials) add('WARN', 'budget', mats.size + ' materials > ' + B.materials + ': use an atlas or vertex colours');
  for (const t of texSizes) if (Math.max(t.w, t.h) > B.tex) add('WARN', 'budget', t.name + ' is ' + t.w + 'x' + t.h + ' > ' + B.tex + ' px');
  if (bones > B.bones) add('WARN', 'budget', bones + ' bones > ' + B.bones);
}
for (const t of texSizes) if ((t.w & (t.w - 1)) || (t.h & (t.h - 1))) add('WARN', 'texture', t.name + ' is ' + t.w + 'x' + t.h + ': not a power of two (mipmaps and GPU compression prefer 512/1024/2048)');

// ---- report ---------------------------------------------------------------------------------------------------------
const order = { FAIL: 0, WARN: 1, INFO: 2 };
issues.sort((a, b) => order[a.level] - order[b.level]);
console.log(`${file}: ${objNames.length} objects, ${meshes.length} mesh primitives, ${tris} triangles, ${mats.size} materials, ${texSizes.length} textures${bones ? ', ' + bones + ' bones' : ''}${root.listAnimations().length ? ', ' + root.listAnimations().length + ' animations' : ''}`);
for (const n of objNames) console.log('  ' + n + ': ' + sizes[n].join(' x ') + ' m');
if (!issues.length) console.log('OK - no problems found. Still look at the probe.mjs views: this finds broken geometry, not wrong shapes.');
for (const i of issues) console.log(`${i.level.padEnd(4)} ${i.what}: ${i.msg}`);
if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify({ file, tris, drawCalls, materials: mats.size, textures: texSizes, bones, sizes, issues }, null, 1));
process.exit(issues.some((i) => i.level === 'FAIL') ? 1 : 0);
