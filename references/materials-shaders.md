# Materials and shaders matched to the photo

Every surface in a reference tells you its material: the shape and size of its highlights, how it darkens at grazing
angles, whether it has texture, whether it glows. Pick a shader per material from what the photo shows, then tune it
in the object loop (`references/object-match-loop.md`). Defaults from three.js (`roughness 1`, flat colour) are never
the answer.

## Reading a material from the photo

Crop the surface at 3–4× and answer:

| What you see | It means | Start with |
|---|---|---|
| Sharp, small, bright highlight; clear reflection of a light | glossy, roughness 0.05–0.2, often a clearcoat | `MeshPhysicalMaterial` clearcoat 1, clearcoatRoughness 0.05–0.15 |
| Broad soft sheen that moves with the light | satin, roughness 0.3–0.5 | roughness 0.4, specularIntensity 0.6 |
| No highlight, colour only changes with light angle | matte, roughness 0.8–1 | roughness 0.9 + a faint albedo noise |
| Fine repeating structure (weave, mesh, grain) | textured: needs a pattern, not just roughness | procedural map + bump |
| Brighter at grazing angles, soft halo on the silhouette | fabric/velvet sheen | `sheen` 0.5–1, sheenRoughness 0.6–0.9 |
| Lit from inside, colour unchanged by the scene light | emissive (screen, LED, lamp) | `MeshBasicMaterial`/emissive map, glow card |
| Colour of the surroundings in it | metal | metalness 0.8–1 + env map, soft-knee glint cap (`hero-materials.md`) |

Then measure: the mean colour of the lit part and the shadowed part of the surface in the reference; after the first
render, compare the same two zones and correct albedo (lit) and ambient/bounce (shadow) separately.

## Recipes (all through `onBeforeCompile` with a unique `customProgramCacheKey`)

### Painted wall, matte (beige, white, plaster)
- `MeshStandardMaterial` roughness 0.92, metalness 0, colour from the reference's mid-lit zone divided by the light.
- Albedo noise ±3 % at two scales (20 cm and 2 cm) — a perfectly flat wall reads as CG.
- Faint roller texture in the normal: `n.xy += 0.015*(noise(p*vec3(40,12,40))-0.5)`.
- For a wall washed by a close light (an LED strip, a sconce), the falloff gradient *is* the look: get it from the
  light, not from a texture (see LED glow below).

### Plastic: glossy, satin, matte
```js
new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.25, specularIntensity: 0.7 })
```
- Glossy white console panels: roughness 0.3, clearcoat 0.6, clearcoatRoughness 0.12; a soft-knee cap on direct
  specular (cap ≈ 4) so a light grazing the curve does not blow out.
- Piano-black trim / glossy black bezel: colour 0.02, roughness 0.12, clearcoat 1, clearcoatRoughness 0.04. It is
  mostly reflection: give it an environment.
- Matte black plastic (TV back, speaker cabinet): roughness 0.7, a micro-noise in roughness (±0.08) so it is not a flat
  grey sheet.
- Rounded edges catch the light; a hard 90° edge in plastic always looks fake — chamfer or round every edge
  (≥ 1.5 mm on small objects, ≥ 4 mm on furniture).

### Speaker grille / fabric mesh (soundbar, subwoofer front)
- Base matte black plastic, plus a procedural perforation or knit pattern in the fragment shader:
  `float g = smoothstep(.35,.45,length(fract(uv*vec2(160,24))-.5));  diffuseColor.rgb *= mix(0.55, 1.0, g);`
  and the same mask into roughness (holes darker and rougher). Fade the pattern with the footprint
  (`fwidth(uv)`) to avoid moiré.

### Wood (veneer furniture, desk, TV stand)
- Procedural grain in object space: warp a coordinate along the board, stretch it, layer rings and fibres:
```glsl
vec3 q = pW*vec3(1.0, 9.0, 9.0) + vec3(0.0, 0.0, fbm(pW*vec3(0.5,3.0,3.0))*0.6);
float ring = fract(length(q.yz)*6.0 + fbm(q*2.0)*0.8);
float fib  = noise(pW*vec3(2.0, 220.0, 220.0));
vec3 wood  = mix(uDark, uLight, smoothstep(0.1, 0.9, ring)*0.7 + fib*0.3);
diffuseColor.rgb = wood;  roughnessFactor = mix(0.45, 0.7, fib);   // satin lacquer
```
- Take `uDark`/`uLight` from the darkest and lightest grain in the reference crop, then divide by the light.
- Each board/drawer front gets its own offset and grain direction — one continuous texture across separate drawers is
  a tell.
- Lacquered furniture: add clearcoat 0.3, clearcoatRoughness 0.3; raw/oiled wood: no clearcoat, roughness 0.7.

### Fabric upholstery (sofa, cushion, curtain)
- `MeshPhysicalMaterial` roughness 0.95, `sheen` 0.8, `sheenRoughness` 0.7, `sheenColor` a lighter tint of the colour.
- Weave: a bump/normal from two crossing sines at ~1–2 mm pitch, faded with distance; plus a large-scale lumpiness in
  the geometry (displace the cushion vertices with low-frequency noise ±5 mm) — fabric is never perfectly smooth.
- Seams and piping: a thin tube along the edge, slightly darker.

### LED backlight glow (TV bias light, light strips, under-cabinet lights)
The glow on the wall around a backlit TV is light, not paint. Two parts:
1. **Light the wall**: a `RectAreaLight` (or several `SpotLight`s/`PointLight`s) behind the TV edges, facing the wall,
   warm colour (≈ `(1.0, 0.72, 0.42)`), so the wall gets the right falloff and the objects in front get its tint.
2. **A glow card**: a plane on the wall, slightly bigger than the TV, with an additive shader whose brightness is a
   rounded-rectangle distance falloff from the TV outline:
```glsl
// d = signed distance to the TV rectangle (metres), >0 outside
float d = sdRoundBox(p.xy, halfSize, 0.04);
float g = exp(-max(d,0.0)/uFall) * 0.75 + exp(-max(d,0.0)/(uFall*0.25)) * 0.35;
o = vec4(uColor * g * uIntensity, 1.0);   // blending: AdditiveBlending, depthWrite false
```
   Fit `uFall` (typically 0.12–0.25 m) and the intensity by measuring the wall at 3–4 distances from the TV edge in the
   reference and in the render; the profile is the look.
3. Bloom then adds the halo on the bezel edge; don't push bloom globally to fake the glow.

### Screens and displays
Self-lit, from the photo crop: `references/object-match-loop.md` §4. Bezel glossy black, the panel itself a dark
glass (roughness 0.05, colour 0.005) under the emissive picture so reflections of the room still read on it.

### Glass, ceramic, metal
- Glazed ceramic: roughness 0.15, clearcoat 1; a lathe profile.
- Brushed aluminium: anisotropy 0.6, roughness 0.3, metalness 1, soft-knee glint cap.
- Glass: `transmission` 1, thickness, IOR 1.5 — expensive; for small items a fake (env reflection + low opacity) is fine.

## The light decides the material's colour

A beige wall under warm LED light measures orange in the photo; painting it orange gives the wrong colour everywhere the
LED does not reach. Always: estimate the light, then set the albedo so that light × albedo = the measured colour. When a
zone measures wrong, check whether the error is diffuse or specular first (render with `specularIntensity 0` once):
a glossy surface that is "too bright" is often reflecting a light, not lit too strongly.

## Checking materials

- Render a **material sheet**: each material on a sphere and a rounded cube under the scene's lights, next to its crop
  from the reference. Cheap and catches wrong roughness at a glance.
- In the object loop, compare highlight position and size, not only mean colour.
