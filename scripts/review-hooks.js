// review-hooks.js - the page side of probe.mjs: lets a headless browser solo one model, move the camera anywhere,
// turn the key light and export models to GLB. Import it in main.js and call it once the scene is built:
//
//   import { installReviewHooks } from './review-hooks.js';
//   installReviewHooks({ scene, camera, render: () => renderOnce(), objects: { sofa, tv, stand }, limits, keyLight });
//
//   objects  - name -> Object3D of every model you built (top-level groups). Default: named children of the scene.
//   render   - draws one frame with the full look (post chain included). Default: renderer.render(scene, camera).
//   limits   - the free camera's range, for probe.mjs sweep:
//              { type: 'look', pos:[x,y,z], yaw, pitch, fov, yawRange:[min,max], pitchRange:[min,max], fovRange?:[a,b] }
//              or { type: 'orbit', target:[x,y,z], azRange:[a,b] (rad), polarRange:[a,b] (rad from +Y), distRange:[a,b], fov }
//   keyLight - a DirectionalLight/SpotLight that probe.mjs may swing around the model (lighting from every side).
// Keep the hooks in the shipped page: they cost nothing until called, and the next agent can review the scene.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

export function installReviewHooks({ scene, camera, renderer, render, objects, limits, keyLight }) {
  const draw = render || (() => renderer.render(scene, camera));
  const names = () => (objects ? Object.keys(objects) : scene.children.filter((o) => o.name && !o.isLight && !o.isCamera).map((o) => o.name));
  const get = (n) => (objects ? objects[n] : scene.getObjectByName(n));
  const box = (o) => { const b = new THREE.Box3().setFromObject(o, true); const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); return [c.x, c.y, c.z, s.x, s.y, s.z]; };
  const keyHome = keyLight ? keyLight.position.clone() : null;
  window.__objects = names;
  // Show only `name` (null = everything). Returns its world bounding box [cx,cy,cz, sx,sy,sz].
  window.__solo = (name) => {
    for (const n of names()) { const o = get(n); if (o) o.visible = !name || n === name; }
    const o = name ? get(name) : scene; if (!o) throw new Error('no object ' + name);
    return box(o);
  };
  window.__bbox = (name) => box(name ? get(name) : scene);
  // Camera from anywhere: [px,py,pz, lx,ly,lz, fov, focus, blur] (the cams.mjs format; focus/blur are for pages
  // with DOF and are ignored here). Pages with their own __cam keep theirs.
  if (!window.__cam) window.__cam = (a) => {
    camera.position.set(a[0], a[1], a[2]); camera.lookAt(a[3], a[4], a[5]);
    if (a[6]) camera.fov = a[6]; camera.updateProjectionMatrix(); draw();
  };
  window.__near = (v) => { camera.near = v; camera.updateProjectionMatrix(); };
  window.__draw = () => draw();
  window.__camLimits = () => limits || null;
  // Swing the key light around `center` by `deg` (azimuth, about +Y). null puts it back.
  window.__keyAz = (deg, center) => {
    if (!keyLight) return false;
    if (deg === null) { keyLight.position.copy(keyHome); return true; }
    const c = new THREE.Vector3(...(center || [0, 0, 0])); const r = keyHome.clone().sub(c);
    keyLight.position.copy(c.clone().add(r.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(deg))));
    if (keyLight.target) { keyLight.target.position.copy(c); keyLight.target.updateMatrixWorld(); }
    return true;
  };
  // GLB of one model (or the whole scene) as base64, for meshcheck.mjs.
  window.__exportGLB = async (name) => {
    const o = name ? get(name) : scene;
    const animations = name ? (o.animations || []) : scene.children.flatMap((c) => c.animations || []); // clips stored on the model
    const ab = await new GLTFExporter().parseAsync(o, { binary: true, onlyVisible: false, maxTextureSize: 2048, animations });
    let s = ''; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  };
}
