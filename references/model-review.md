# Every model from every side, and close up

The bug this file exists for: a TV-room scene matched its photo well from the photo's camera, but when the user turned
the camera, the sofa (only its back shows in the photo) was a long rounded box and the arm cushion a rounded slab:
crude blobs that only "worked" from one angle and at one distance. The per-object photo loop
(`object-match-loop.md`) had passed them, because it only looks through the photo's camera.

A frame match is not a model. Any object a user, a camera move or a reflection can see has to be a complete, believable
object from all sides and from the closest distance the camera can reach. This file is the rule set, the review loop
that enforces it, the camera limits that keep users inside what was reviewed, and a catalogue of bugs that only show
from another angle.

## 1. What "complete" means

Before you call any model done, each of these holds:

1. **Built the way the real thing is made.** List its real parts and build each one: a sofa is a frame, seat cushions,
   back cushions, arms, legs, with seams, piping and gaps between cushions; a console is two shells around a core with
   vents; a chair has a seat, back, legs and rails. A single rounded box (or a deformed sphere) stands for a real object
   only when the real object *is* one block (a brick, a plain speaker box). If you catch yourself writing
   `RoundedBox(...)` + noise for something with parts, stop and list the parts.
2. **The whole object, not the visible part.** An object cut off by the frame or hidden behind another one is still
   modelled whole: the sofa whose back alone shows gets its seat, arms, legs and front. The unseen sides come from
   reference images of that kind of object (`object-match-loop.md` §2), never from a guess.
3. **Closed and solid.** No holes, no one-sided planes standing in for solid parts, real thickness on every panel
   (a cushion cover, a lid, a shelf). Planes are allowed only for things that are thin in reality (paper, a screen
   surface, cloth, leaf cards) — and then they have a back (double-sided material or a backing mesh) that looks right.
4. **Holds up at the closest camera distance.** Curves have enough segments that the silhouette is round when the camera
   is as close as the controls allow (segment angle ≤ 6–8° for curves seen from within a metre; more for the hero).
   Every edge has a bevel (1–5 mm on furniture, 0.3–1 mm on devices). Surface detail that reads up close — seams,
   stitching, fabric weave, wood grain, scratches — is in geometry or in normal/roughness maps, not missing.
5. **Shading that is not a blob.** Hard edges are hard (split normals or bevelled geometry); soft forms get their
   softness from shape, not from smoothing normals across a 90° corner. `meshcheck.mjs` flags smooth shading across
   sharp corners.
6. **Materials that work from every angle.** No light or shadow painted into a colour map; reflections come from an
   environment (the room around it), not from a texture; a glossy object reflects what is really around it. Turn the
   key light around the object (`probe.mjs views --lights 4`) — lighting that only looks right from one side shows
   immediately.
7. **Real size, on its support, not inside its neighbours.** Metres; known products at their spec-sheet size; resting
   on what holds it (no floating, no sinking); no two models passing through each other.
8. **The set continues beyond the frame.** Walls, floor and ceiling close the room; the space behind the photo's camera
   exists (a user turns around; glossy surfaces reflect it). Furniture partly outside the frame continues plausibly.

## 2. The per-model review (do it for every model, before the next one)

The photo pass (`objcmp.py` through the photo's camera) proves the model matches the photo from one view. This review
proves it is a real object from all the others. Do both; a model is done only when both pass.

1. **Export** the model: `node tools/probe.mjs export --page dist/index.html --object sofa --out review/sofa.glb`
   (or build models as modules and use `--module`). The page must call `installReviewHooks(...)`
   (`scripts/review-hooks.js`) — add it on day one.
2. **Geometry check**: `node tools/meshcheck.mjs review/sofa.glb [--expect ref/sizes.json]`. No FAIL is allowed. Every
   WARN is either fixed or written down with the reason (e.g. "wall-mounted, floating is intended").
3. **Look at it from everywhere**:
   `node tools/probe.mjs views --page dist/index.html --object sofa --out review/sofa --az 8 --el 15,45,-20 --close --lights 4`
   gives one sheet: 8 sides × 3 heights, close-ups of every face and the top, and the key light turned around it.
   Open the sheet and look at every cell.
4. **Blind identification**: describe each view as if you had never seen the photo — "what is this object, what is it
   made of?". If the back view does not read as "the back of a fabric sofa", it is not done. (Optional: send the sheet
   to an image model and ask the same question, as in `ai-reference-loop.md`.)
5. **Compare with real references** of that kind of object from the same angles: search the web for
   "`<object> back view`", "`<object> side view`", "`<object> 3/4 view`", "`<product> dimensions`"; open the pictures
   and put them next to your views. List the differences in words ("the back is a flat panel, real sofas show the back
   cushions' tops and a fabric back panel with a frame line", "arms have no front panel", "no legs"). Fix them.
6. **Repeat 1–5** until: meshcheck is clean, every view reads as the right object, close-ups show no blobs, holes,
   stretched textures or visible insides, and the lighting turn shows nothing painted in. Then go back to the photo
   view and run `objcmp.py` again — fixing the other sides must not break the match.
7. **Record** the rounds in `versions/notes.md` and keep the last sheet per model; it goes in the delivery next to the
   photo comparison.

Cheap and quick: SwiftShader renders a 24-view sheet of one object in seconds in the studio (`--glb`/`--module`), and in
a minute or two through a full post chain. Review at 480×360; that is enough to see shape and shading.

## 3. The free camera may only reach what was reviewed

Users turn and zoom. Whatever they can reach must have been looked at.

- **Give every free camera hard limits** and pass them to `installReviewHooks` as `limits`:
  - drag-to-look from a fixed spot: `{ type: 'look', pos, yaw, pitch, fov, yawRange, pitchRange, fovRange? }`;
  - orbit: `{ type: 'orbit', target, azRange, polarRange, distRange, fov }` and the same numbers on the controls
    (`OrbitControls.minDistance/maxDistance`, `minPolarAngle/maxPolarAngle`, `minAzimuthAngle/maxAzimuthAngle`,
    `enablePan = false` or the target clamped to a box, zoom limits).
- **Sweep the limits**: `node tools/probe.mjs sweep --page dist/index.html --out review/sweep` renders every corner of
  the range on one sheet. Anything ugly in it (a blob, the void behind a wall, an object's inside, a missing room
  side) is either fixed or the range is narrowed. Widening the range later means reviewing again.
- **Keep the camera out of things**: clamp its position inside the room minus 10–20 cm and outside every model's
  bounding volume (or a raycast towards the target that pulls the camera in front of a hit); otherwise users see the
  inside of a wall or a cushion.
- **Near plane**: small enough that a close look does not cut models open (1–5 cm indoors), not so small that depth
  precision breaks (z-fighting far away). Huge scenes: `logarithmicDepthBuffer`.
- **Close-up distance = review distance**: `probe.mjs views --close` looks from about 12 % of the framing distance.
  If the controls let users get closer than that, review closer too.

## 4. Bugs that only show from another angle (detect → fix)

| Symptom | Cause | Detect | Fix |
|---|---|---|---|
| A piece of furniture is a crude rounded block when the camera turns | modelled only as the silhouette the photo shows | probe views + blind identification | build it from its real parts (§1.1), hidden sides from references |
| An object vanishes or shows its inside from behind | one-sided plane or open shell (a facade) | meshcheck: open edges (FAIL) | close it, give it thickness, double-sided + back only for truly thin things |
| Black or dark patches that move with the camera | normals pointing inward, inside-out mesh, negative scale on one axis | meshcheck: flipped normals / negative volume | `computeVertexNormals()` after deforming; fix winding; avoid negative scale (or mirror the geometry instead) |
| Soft, "melted" look on hard edges up close | smooth normals across 90° corners; too few segments | meshcheck: smooth shading across > 40°; close-ups | split hard edges / bevel; more segments on curves |
| Flickering stripes where two surfaces meet | coplanar overlapping faces (z-fighting): decal on a face, two boards at the same plane | meshcheck: coplanar pairs; `flick.mjs` in motion | offset by ≥ 0.5 mm, `polygonOffset` for decals, remove hidden duplicate faces |
| Object hovers a few mm–cm above the table, or sinks into it | position from a guess; base not at y = 0 of the model | meshcheck: floats N mm; side views at el 0–15° | origin at the footprint, put it on the measured support height |
| Two objects pass through each other | sizes and positions fitted separately | meshcheck: vertices inside another model | fix positions or sizes against the photo and the spec sheet |
| An object is clearly too big or small when seen next to others from the side | size from the photo's foreshortening | meshcheck sizes vs `ref/sizes.json` (spec sheets) | real dimensions; refit position |
| Texture stretched into streaks on the sides of a box | planar/box UVs projected from the front only | meshcheck: UV density spread; side close-ups | proper UVs per face (box/cylindrical mapping), triplanar for wood/stone |
| Visible seam lines on round objects | UV seam with a non-tiling texture, or normals split along the seam | close-ups at the seam | tileable texture across the seam; weld normals |
| Lighting only looks right from the photo's side | shadow/AO painted into the colour; emissive faking a light | probe `--lights 4` | real lights and shadows, AO from the post chain or a baked AO map that is light-independent |
| Light leaks under an object; it looks pasted on | no contact shadow from the side | side views at low elevation | shadow-casting key + AO, a small contact-shadow blob only as a last resort |
| Shadow acne (moiré) or shadows detached from feet | shadow bias wrong for the new view distance | close-ups | `normalBias` 0.02–0.05 in metres scale; tight shadow camera |
| Screen image or decal visible from behind, mirrored | plane faces both ways, or sits in front of the bezel's back | back views | single-sided screen plane inside a closed TV body |
| An object pops away when the camera gets close | wrong bounding sphere → frustum culling; near plane | close-ups; sweep | `computeBoundingSphere()` after deforming; near 1–5 cm |
| Turning the camera shows black void | the room stops at the photo's frame | sweep at the limits | close the room; model what is behind the camera; or narrow the limits |
| Transparent parts flicker in front/behind | sorting of overlapping transparent meshes | views at several azimuths | `depthWrite:false` on thin glass, `renderOrder`, alpha-to-coverage for cut-outs |
| Fabric looks like plastic when seen at a glancing angle | no sheen; specular too high | lighting turn | `sheen`, `sheenRoughness`, low specular (`materials-shaders.md`) |
| Text on a box reads mirrored on the far side | one decal projected through the object | back views | decals per face, only where the real object has print |

## 5. When the user finds a bug

Fix the instance, then make the class impossible: add a row to `references/lessons.md` (symptom → cause → fix) and,
when it can be detected automatically, a check to `meshcheck.mjs` or a view to `probe.mjs`. The user should never have
to report the same kind of bug twice.
