# Page, UI and delivery

## Page

- Start overlay: "Watch with sound" / "without sound" (browsers need a gesture for audio).
- **Loader**: spinner + "Loading the scene…" until the **first frames are actually on screen** (count 3 rendered frames
  — shader compiles take seconds on phones), then show the start button. After the click: "Loading NN%" from the
  streamed music download.
- Bottom bar (auto-hide): play/pause, sound on/off, seek bar with **ticks at the cuts** and a tooltip
  "m:ss · N. Shot name", free camera / trailer, fullscreen. Keys: Space, M, C, F, ←/→.
- **Fullscreen**: `requestFullscreen || webkitRequestFullscreen`; Android: lock landscape after entering. **iPhone Safari
  has no element fullscreen** → pseudo-fullscreen (stage covers the window, "Turn your phone sideways" in portrait).
- **Free camera limits = the reviewed range** (`references/model-review.md` §3): clamp angles, distance and position
  (inside the room, outside models), near plane 1–5 cm indoors; pass the same limits to `installReviewHooks` and check
  every corner with `probe.mjs sweep`. A user must never reach a view nobody looked at.
- Free camera: WASD/arrows fly, drag to look, Q/E down/up, Shift faster, wheel; touch: one finger looks, two move. Sky
  refreshes every ~5 s with a crossfade.
- Performance: cap the render at ~1.45 MP, DPR ≤ 2, auto-scale changes only at cuts. Expensive things that do not
  change per frame (sky buffer, baked terrain light) are computed once per shot or once per load.
- Head: `<title>`, meta description, Open Graph + Twitter card with a 1200×630 still.

## Delivery

- One HTML file (bundle inlined) + audio files. Any static host works (GitHub Pages, Netlify, own site).
- A still that must open offline as one file: bundle three.js in (`scripts/build.mjs --self`, ≈600 KB minified) and
  embed images (screen crops, decals) as data URIs. Keep the user's own photo crops inside the file; don't upload them
  elsewhere.
- Snapshot `src` + build into `versions/vN/` before risky changes; keep the approved build as the *base* at its own URL.
  Put each round of experiments at a separate URL/artifact; publish to the public address only when asked.
- A version in a subfolder reusing the parent's audio needs `<base href="/<path>/">` and `noindex`.
- Publish the build log (which round changed what) — it is the best documentation for the next person.

## Light on the viewer's GPU (laptops get hot)

A still or slow scene left open on a laptop should not run the GPU at 100 %. A user's laptop got hot from a desk scene
that re-rendered the full post chain at 60 fps on a 2× display. Defaults for every page:

- **Quality toggle** in the bar, **Low by default**, remembered in `localStorage`: Low = DPR 1, ≤ 0.9 MP, 30 fps cap,
  shadow map 1024, AO and DOF at half resolution or off, bloom 4 mips; High = DPR ≤ 1.5, ≤ 1.45 MP, 60 fps, shadow 2048,
  full chain.
- **Frame cap**: skip `requestAnimationFrame` callbacks until 1/30 s has passed (`if (now - last < 1000/fps - 2) return`).
- **Render only when something changes**: a still with a slow drift can render at 30 fps while it drifts and **stop the
  loop** when paused or when the camera has come to rest; restart on input. Shadow maps that never move:
  `renderer.shadowMap.autoUpdate = false` and `needsUpdate = true` once (and after a change).
- **Pause when hidden**: `document.visibilitychange` and an `IntersectionObserver` on the canvas stop the loop when the tab
  is hidden or the canvas is off screen.
- **Don't draw what the camera can't see** (as games do): keep `frustumCulled` on (never switch it off to hide a
  bug), give merged/instanced meshes correct bounding volumes (`computeBoundingSphere()` after changing positions,
  `InstancedMesh.computeBoundingSphere()`), split one huge merged mesh into parts per area so the parts behind the
  camera are skipped, and don't update animations, particles or shadow casters that are off screen.
- **Never trade the likeness for speed**: no LOD swaps, decimation or simplified stand-ins for objects the user wants
  matched to the photo. Save GPU time with the frame cap, pixel ratio, pausing and culling instead.
- Static parts of the post chain (AO of a static set seen from a nearly static camera) can be computed once and reused
  while the camera does not move.
- Measure: Chrome DevTools → Performance, or log the average frame time; on Low a still should stay well under 8 ms of
  GPU time per frame on an integrated GPU.
