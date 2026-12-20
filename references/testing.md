# Testing: render, look, compare

## Headless rendering

Playwright + Chrome with SwiftShader (`--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`),
routing the page and the three.js CDN to local files. If Playwright cannot download its browser (the download host is
blocked in many sandboxes), install `@sparticuz/chromium` from npm (SwiftShader built in) and launch it with
`playwright-core` (`scripts/cams.mjs` does this automatically). Software rendering is slow (tens of seconds per 1920×822 frame)
but deterministic. The page exposes hooks: `__seek(t)`, `__step(dt)`, `__cam([...])`, `__shotReady`.

Tools (in `tools/` of the example):
- `cams.mjs out list.json W H "query"` — one page load, many stills: `{name, tt}` (trailer time) or
  `{name, cam:[px,py,pz,lx,ly,lz,fov,focus,blur]}`; optional `"dt": 0.041667` steps one real frame first so **motion
  blur shows in the still**. Writes PNGs + a contact sheet. Use a long screenshot timeout (heavy frames take >30 s).
- `seq.mjs` — stepped frame sequences with exact dt: motion blur, cuts, flicker.
- `flick.mjs` — flicker map (second time difference), incl. row-coherent flicker (streak blinking).
- Brightness scan: render a shot every 0.2 s at low res and print the mean RGB per frame — a sudden step in the numbers
  finds lighting jumps that stills hide.

In step/test mode (`?step=1`) hide **all** UI at once, loader included, with no fade: a check frame caught while the
loading overlay was still fading came out 30 % darker and sent a round of tuning the wrong way.

## Procedure

1. After every change render the affected shots and **look** (read the image, crop the area).
2. **A/B against the previous build**: copy the old `index.html` from `versions/` into `dist/`, render the same list,
   restore, stack crops old over new with labels.
3. Everything that moves: render with `dt` (motion blur) — halos, ghost edges and shimmer exist only there.
4. Before publishing: every shot at start/middle/end, the cut frames, the end-card transition, a free-camera look-around
   (floating objects), and a phone emulation (390×844, touch, no element fullscreen, slow network for the loader).

## Matching a reference by measurement

Side by side at the same frame first (where the hero sits, horizon height, where the clouds are), then numbers:
`tools/measure.py reference.png render.png` prints the mean RGB of the same zones (sky, horizon, clouds left/right, the
glow under the hero, the jets, the hull, the planet, the whole frame) and their ratios, plus luminance percentiles and
mean saturation. Change values by the ratios; re-measure after each change. It caught what eyes argued about: a violet
instead of teal palette, a glow too spread out (lighting the whole deck), a horizon glow that warmed the clouds 3× too
much, lifted blacks.

To place an object at a spot in the frame through a push-in (a ship by the planet, a gap in the clouds), project it with
the shot's camera (`Vector3.project`) at the start, middle and end of the shot; far objects (2 km) hold their place far
better than near ones.

## Matching a photo: camera first, then object by object

- **Camera**: fit position, orientation and vertical FOV to 6–10 known points with `scripts/fit_camera.py`; aim for
  < 4 px error. Then back-project each object's footprint onto its support plane for its position. This replaces many
  rounds of framing by eye.
- **Focus**: the DOF shader works in linear view depth. Set the focus to the subject's view depth
  (`-p.applyMatrix4(camera.matrixWorldInverse).z`), not its Euclidean distance — an off-centre subject goes soft
  otherwise.
- **Objects**: `scripts/objcmp.py ref.png render.png --objects ref/objects.json out/` writes reference | render | diff
  crops for every listed object with an edge-structure score, a luminance correlation and colour ratios. Work through
  `references/object-match-loop.md`. Calibrated on the TV-room build: the photo against itself shifted by 3 px gives
  corr 0.97 / edge 0.4–0.6 on small objects; the TV with the photo's own screen scored corr 0.94 / edge 0.70; a generic
  stand-in scored corr ≈ 0.6 / edge ≈ 0.1. Aim for corr ≥ 0.8 and edge ≥ 0.25, and always look at the crop.
- **Diffuse or specular?** When a glossy zone measures too bright, render once with `specularIntensity 0` (or
  `?nospec=1`). On the laptop desk the "too bright" front of the desk was the window's reflection in the clearcoat, not
  diffuse light; lowering specular, not the light, fixed it.

## Every model from every side (360° review)

A match through the photo's camera says nothing about the other sides. For every model, and for the whole scene before
delivery (`references/model-review.md`):

- `node tools/probe.mjs export --page dist/index.html --object sofa --out review/sofa.glb` then
  `node tools/meshcheck.mjs review/sofa.glb` — holes and facades, inside-out meshes, flipped normals, blob shading on
  hard edges, z-fighting, floating, interpenetration, scale against `--expect`, stretched textures. No FAIL allowed.
- `node tools/probe.mjs views --page dist/index.html --object sofa --out review/sofa --close --lights 4` — 24 orbit
  views, close-ups of every face and the top, and the key light turned around it, on one sheet. Look at every cell;
  identify each view blind; compare with web reference images from the same angles.
- `node tools/probe.mjs sweep --page dist/index.html --out review/sweep` — every corner of the free camera's limits.
- Calibration on a test set: a one-sided plane, a decal 0 mm off a face, a box 6 cm above the floor and a cylinder
  inside a cushion were all reported (FAIL open edges / WARN z-fighting / WARN floats 60 mm / WARN 96 of 192 vertices
  inside); a plain closed cube on a floor gave no warnings.

## When an effect "does nothing"

Paint its mask in false colour (`c = vec3(maskA, maskB, maskC)`) before tuning numbers. Check what a variable really
means (a `dist` that was not camera distance). Isotropic footprint AA kills streak patterns at grazing angles — fade on
the footprint **across** the pattern only. Bands that look obvious at full strength vanish after haze and the filmic
curve.

## URL debug parameters worth keeping

`var=`, `sunel=`, `sunaz=`, `vol=`, `vold=`, `volb=`, `voldbg=1`, `shaft=`, `shth=`, `sth=`, `punch=`, `grade=`, `fx=`,
`exp=`, `heat=`, `shim=`, `hullmetal=`, `hullrough=`, `hullspec=`, `hullenv=`, `alto=`, `altol=`, `nobikeshadow`,
`bikeT=`, `frames=`, `step=1`, `motes=1`.
