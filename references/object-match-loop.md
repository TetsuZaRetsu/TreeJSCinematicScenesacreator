# Matching a photo object by object

A whole-frame comparison hides wrong objects: the palette and exposure can match while the mouse is a generic pebble,
the screen shows another picture and the console is the wrong shape. When the job is "recreate this photo", every
visible object gets its own build → render → compare → fix loop, and you move to the next object only when the current
one passes. This file is that loop, plus the four things it most often fails on: the real form, hidden sides, text and
pictures, and screens.

## 0. Before modelling: the object list and the camera

1. **List every object** you can see, front to back, with its pixel box in the reference (x0, y0, x1, y1). Include small
   things: cables, a box inside a shelf, a logo, a light strip — and objects the frame cuts off or that show only one
   side (the back of a sofa in the foreground): they are modelled whole (`model-review.md` §1). Save it as
   `ref/objects.json`:
   `[{ "name": "console", "box": [228, 576, 468, 662], "notes": "white side panels, black core, lies horizontally" }, …]`.
2. **Fit the camera first** (`references/interiors.md` → Camera matching, `scripts/fit_camera.py`). Without the real
   camera every object comparison is a comparison of two different views.
3. **Back-project** each object's footprint onto its support plane (floor, desk top, wall) to get its world position
   and size. Measured sizes beat guesses; check them against the real product's size if it is a known product.

## 1. The per-object loop

For each object, in order of how much of the frame it covers:

1. **Describe it** in 4–8 lines before coding: overall silhouette, proportions (width : height : depth), the parts it is
   made of, edge radii (sharp, 2 mm, soft pillow), materials per part, text/logos, what is hidden. Look at a 3–4× crop
   of the reference, not the full frame. Write down the *distinctive* features — what makes this mouse this mouse
   (a flat wide back? a slanted thumb rest? a scroll wheel visible? a split between the buttons?).
2. **Build it** as its own module (`buildConsole()`), in real units, origin at its footprint centre.
3. **Render an isolation crop**: the full scene through the matched camera, cropped to the object's box (plus 20 %),
   *and* a solo render (`?solo=console`, everything else hidden, neutral grey backdrop) from the same camera.
4. **Compare** with `scripts/objcmp.py ref.png render.png x0 y0 x1 y1 out.jpg`: it stacks reference crop | render crop |
   difference, and prints the silhouette IoU (edge/mask overlap), mean colour per crop and a luminance-structure score.
   Look at the stacked image — the numbers only tell you whether to look harder.
5. **List the differences** in words (as in the AI-reference loop): "back edge too round", "top panel should overhang
   the black core by ~1 cm", "seen from the camera the wheel is visible as a dark slot", "needs a thin glossy black
   band at the front". Fix them, re-render the same crop, compare again.
6. **Pass criteria** — move on only when all hold:
   - silhouette: outline matches within ~2 % of the crop width; `objcmp.py` corr ≥ 0.8 and edge ≥ 0.25 (see testing.md);
   - proportions and every distinctive feature you listed in step 1 are present;
   - materials read the same (gloss vs matte, where the highlights sit, colour within ~10 % per channel);
   - text, logos and pictures are in the same place (see §3);
   - **and the 360° review passes** (`model-review.md` §2): meshcheck without FAIL, every side and close-up reads as
     the real object, compared with web references from the same angles. The photo crop alone only proves one view.
   If after 4 rounds it still fails, say what is still off in the version notes and move on; come back after the rest.
7. **Record** each object's rounds in `versions/notes.md` (one line per round: what changed, what is still off). Keep the
   last comparison image per object; they go in the delivery as proof.

Generic shapes are the most common failure: a mouse is not a scaled ellipsoid, a game console is not a box. If the crop
shows it, build it — a lathe or an extruded rounded profile plus a vertex deformation usually gets there
(`references/interiors.md` → Procedural modelling).

## 2. Hidden sides: infer them, don't invent them

The photo shows one side. The free camera, the camera move and reflections show the others. For every object whose
back, underside or far side will be seen:

1. **Identify the object**: product type, and the make/model if it is recognisable from its shape (not only from a logo).
2. **Search for reference images** of the same or a very similar product from other angles: a web image search for
   "`<product> back view`", "`<product> side profile`", "`<product> dimensions`"; manufacturer spec sheets often give
   exact width × height × depth. Open the pages and look at the pictures; note the source in `versions/notes.md`.
3. **Model the hidden side from those references**: ports and vents on a console's back, the stand on the back of a TV,
   the back of a sofa cushion, the underside of a mouse. Keep it plausible and simple — it is seen at an angle and in
   shadow — but never leave an open shell or a flat untextured face.
4. If nothing recognisable can be found, infer from symmetry and from how such objects are made (a TV back is a matte
   plastic shell with a central bulge and a VESA mount; a speaker back has a port and a terminal plate).
5. Use what you see only as a reference for shape. Do not copy another manufacturer's logos or artwork onto the model
   unless the logo is visible and legible in the user's photo (§3).

## 3. Text, logos, signs and pictures

Anything legible in the photo is part of the likeness. For every piece of text or picture:

1. Note its place (pixel box), its surface (which object, which face), font look (weight, serif/sans, caps), colour, and
   whether it is printed, embossed, glowing or a sticker.
2. Make it a **canvas texture** at that place: draw the text with a matching system font
   (`ctx.font = '600 48px "Segoe UI", Helvetica, Arial, sans-serif'`), letter-spacing and colour, on a transparent
   canvas mapped as a decal (`DecalGeometry`) or on its own thin plane slightly off the surface. Embossed text: draw it
   into a normal/bump map as well. Glowing signs: emissive map plus a bloom-friendly intensity.
3. **Pictures** (a poster, a photo frame, a book cover, a screen): crop the region from the reference, rectify it
   (`scripts/rectify.py`, §4) and use it as the map. Draw the picture only if the rectified crop is too small or too
   blurred — then paint a simplified version at the same composition.
4. Render the crop again and compare the text position and size like any other object (§1).
5. Brand logos: reproduce one only when it is visible and legible in the photo. Otherwise leave the surface plain —
   a generic device is better than an invented or guessed logo.

## 4. Screens and displays: copy the screen from the photo

A TV, monitor, laptop or phone screen in the reference shows a specific picture. Re-modelling that picture in 3D (game
characters, a desktop UI) never matches; copying it does.

1. Mark the screen's four corners in the reference (inner edge of the bezel), in pixel coordinates, clockwise from
   top-left.
2. `python3 scripts/rectify.py ref.png "x0,y0 x1,y1 x2,y2 x3,y3" W H screen.png` — a perspective warp of that quad to a
   flat W × H image (use the panel's aspect, e.g. 1920 × 1080 for 16:9). It also writes `screen_lin.png` with the
   photo's glare and vignetting partly removed (a large-radius blur ratio), use it if the photo's reflections would be
   doubled by your own.
3. Use it as the screen's texture on a **self-lit material**: `MeshBasicMaterial({ map, toneMapped: false })` times an
   intensity, or an emissive map on a dark glossy panel so your scene's reflections still sit on top. Set
   `map.colorSpace = SRGBColorSpace`, `anisotropy = 8`, mipmaps on. Pick the intensity by measuring the screen zone
   (reference vs render mean) — the screen is usually the brightest large thing in the frame.
4. Check it: the screen crop of render vs reference should be almost identical after the post chain. If grading or the
   film pass shifts it, compensate in the screen intensity/tint, not the grade.
5. **If it does not look good** (crop too low-res, heavy glare, strong moiré, a person or object in front of the
   screen): try in this order — upscale the crop with a sharpening filter (Lanczos + unsharp mask); inpaint the occluded
   part from the surrounding pixels; rebuild the picture as a flat painted 2D canvas from the crop's main shapes and
   colours. Only as the last resort build the content in 3D, and say so.
6. The screen also lights the room: add a weak `RectAreaLight` (or a soft spot) the size of the panel with the
   screen's mean colour, so the console and the stand pick up its tint.
7. Embedded images in the user's photo are the user's material: keep them inside the delivered file (a data URI), never
   upload them elsewhere.

## 4b. Working tips from the TV-room build

- Check one object with a gridded pair crop (reference over render, the same pixel grid): reading exact pixel positions
  of edges ("the core starts at x 232, the panel tip ends at 465") makes each fix concrete.
- Position errors of 10–20 px usually mean the object sits at the wrong depth or height, not that it has the wrong size:
  back-project its contact points again before scaling it.
- Objects inside a cabinet or under a shelf: hemisphere and area lights have no shadows, so up-facing parts there get
  far too much light. Darken them in the material (`diffuse *= mix(1, 0.12, smoothstep(0.4, 0.9, n.y))`) and give the
  cabinet a dark back panel.
- A material that measures too bright under an area light is often its specular: lower `specularIntensity`/clearcoat
  before touching the light.

## 5. The final pass

Before it: every model has its 360° sheet and a clean `meshcheck.mjs`. Export the whole scene once
(`probe.mjs export --page dist/index.html --out review/scene.glb`) and run `meshcheck.mjs` on it: floating,
interpenetration and z-fighting between neighbours only show there. Then `probe.mjs sweep` over the free camera's limits.

After every object passes on its own, render the whole frame and run `scripts/objcmp.py` once per object from
`objects.json` (a loop), plus `tools/measure.py` for the zones. Fix what changed because of neighbours (shadows, bounce
light, occlusion). Deliver the side-by-side comparison with the object list and their final scores.
