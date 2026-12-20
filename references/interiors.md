# Interiors, rooms and table-top still lifes

Most of this skill's numbers are tuned for kilometre-scale exteriors. A room or a desk needs another profile. Learned on
two photo recreations: a laptop on an oak desk in window light, and a living-room TV wall with LED backlight.

## The interior profile (replace the exterior defaults)

| Thing | Exterior default | Interior / table-top |
|---|---|---|
| Units | metres, km ranges | metres, 0.01–6 m; camera near 0.03, far 30 |
| Atmosphere / haze chunk | on | **off** (or a very faint room haze for a dim evening) |
| Volumetrics, god rays, clouds | on | off, unless a visible sunbeam is the subject |
| AO radius (SAO) | 0.6–3 m | **3–6 cm** on a desk, 10–25 cm in a room; intensity 0.7–1 |
| DOF | `[30, focus, 11]` | desk at 0.5–1 m: `[14–18, focus, 16–20]`; room at 2–4 m: `[6–10, focus, 10]` |
| Focus distance | — | **linear view depth** of the subject (`-p.applyMatrix4(cam.matrixWorldInverse).z`), not Euclidean distance |
| Sun | directional, km | window light as a **wide soft SpotLight** at the window, or no sun at all |
| Grade | film grade from the skill | same grade; exposure set by measuring the reference |
| Camera move | trailer shots | a slow push-in/drift loop (20–30 s) and drag-to-look; keep within ±5° of the matched pose |

## Camera matching (do this before modelling)

Matching the framing by eye takes many rounds; a least-squares fit takes one.

1. Pick 6–10 points you can place in the world with known coordinates: the corners of a TV, a laptop, a table top,
   the top of a stand, a wall corner. Real product sizes help (a 65" 16:9 TV is 1.44 × 0.81 m; a TV stand is ~45 cm
   high; a seat back ~85 cm).
2. Write their world coordinates and pixel coordinates into a JSON file and run
   `python3 scripts/fit_camera.py points.json W H` → camera position, yaw/pitch/roll, vertical FOV, and the reprojection
   error per point (aim for < 4 px). The free parameters can include unknown sizes (e.g. the TV's height on the wall).
3. Use the same fit to **back-project** every other object's footprint onto its support plane
   (`fit_camera.py … --ground "u,v,y"` or `--plane z=…`): that gives every position without guessing.
4. Set `camera.fov` to the fitted vertical FOV and the aspect to the reference's; render; overlay the reference at 50 %
   (`scripts/objcmp.py --overlay`) to confirm.

## Procedural modelling of everyday objects

| Object | Build |
|---|---|
| Mug, pot, lamp base, bowl | `LatheGeometry` from a hand-drawn profile (10–20 points), handle as a `TubeGeometry` |
| Laptop, keyboard, remote | rounded boxes (`RoundedBoxGeometry` from three/addons) + `InstancedMesh` for keys |
| Mouse, controller, pebble-like plastic | start from a sphere or rounded box, then **shape it by vertex deformation** with a profile per axis (flatten the base, taper the front, raise the back) — compare the silhouette in the object loop |
| TV, monitor | thin rounded box for the panel, a separate glossy bezel frame, a back shell with a bulge and a stand/mount |
| Game console, router, set-top box | extruded rounded 2D profiles (`ExtrudeGeometry` with bevel) for each panel, a black core between them, vents as instanced slots |
| Soundbar, speaker | rounded box with a fabric/perforated grille shader on the front |
| Furniture (stand, cabinet, desk) | boxes per board with 3–5 mm edge rounding, drawer fronts as separate boards with a 3 mm gap, handles as small extruded profiles |
| Sofa, armchair | **never one rounded box.** Frame (base rail + back + arms as padded boards, 3–6 cm fabric-covered radius), 2–3 seat cushions and 2–3 back cushions as separate rounded boxes with 5–10 mm gaps, a piping/seam line along each cushion edge (thin tube or normal map), cushions slightly domed and sagging in the middle (vertex deformation), arms with a front panel, 4–6 legs (wood/metal, 10–15 cm). Back of the sofa: fabric panel with the frame line, the back cushions' tops showing above it. Sizes from a real product (≈ 2.0–2.4 × 0.80–0.90 × 0.90–1.0 m) |
| Cushion, throw pillow | a pillow, not a box: a flattened rounded box whose middle is inflated and edges pinched into a seam ring (`y *= 1 − 0.35·r²`, seam at the rim), 2–4 creases from a low-frequency noise; sheen fabric |
| Bed, mattress, curtains | mattress with a rounded welt seam; duvet as a deformed plane with thickness and folds where it drapes; curtains as a closed thin shell with sinusoidal pleats and gravity drape |
| Plants | instanced leaves with a curved, deformed plane; succulents from deformed cones |
| Cables | `TubeGeometry` along a `CatmullRomCurve3` that sags under gravity |

Rules: model the **whole object** with its unseen sides even when the photo shows only part of it, and check it with
the 360° review (`model-review.md`); real units; every edge rounded; separate parts for separate materials; nothing perfectly flat or perfectly
aligned (rotate objects by 1–3°, offset drawers by a millimetre); objects touch their support (contact shadows from AO
and a shadow map).

## Interior lighting recipes

- **Window light (day)**: a wide soft SpotLight placed in the window, angle 0.5–0.7, penumbra 1, decay 1.3, shadow
  radius 5; a hemisphere light for bounce; a weak fill from behind the camera. A DirectionalLight lights the whole set
  evenly and loses the falloff from the window.
- **Evening room (warm, dim)**: no sun. Key = the brightest practical in the frame (a lamp, a TV, an LED strip) as
  area/spot lights; ambient = a dim warm `HemisphereLight` (≈ 0.15–0.3) for the light bouncing off walls; the falloff
  across the wall is what sells it — measure the wall at several points from the light.
- **Backlit TV**: LED glow on the wall (`references/materials-shaders.md` → LED glow) + a soft area light from the
  screen itself toward the room with the screen's mean colour.
- **Metal and gloss without glare** applies to small objects too: cap direct specular with the soft knee from
  `hero-materials.md` on anything glossy under a close bright light.

## Delivery as one file

For a still that has to open offline, bundle three.js into the page (`node tools/build.mjs --self`, about 600 KB
minified) instead of the CDN import map; images from the reference (screen crops) go in as data URIs.
