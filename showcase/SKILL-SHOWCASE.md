# TreeJSCinematicScenesacreator: what it can do (proven on the Guitar Room game)

Model: Claude Sonnet 5.5 · Effort: High · three.js 0.187 · everything in one HTML file

## The test project
A reference photo of a cozy night music room became a playable first-person game
(walk around, sit down, play an acoustic guitar with the keyboard). The skill drove the
room, the lighting and the post-processing. All the screenshots and the video in this
folder were rendered at the Max graphics tier.

## What the skill delivered in this game
| Skill capability | How it showed up in the game |
|---|---|
| Photo recreation, object by object | Room shell, herringbone floor, slatted wall, bookshelf with books, arc lamp, armchair, coffee table, rug, neon note sign, vinyl record picture, guitar with stand and glowing floor ring |
| Interior profile (AO, DOF, interior light) | Warm point lights, shader-lit LED strips, ambient occlusion and soft depth of field per quality tier |
| Film-lens post chain | MSAA, AO, bloom, tone grade; draw calls kept at about 78 / 81 / 93 for Low / Medium / Max |
| Window to a real city | A real aerial night photo (4096 px) on a dome at infinity with haze, twinkle, traffic streaks, aircraft lights, glass reflection |
| Complete models from every side | Guitar, stool, plants and furniture checked from many angles, no hollow backs |
| Quality tiers and Auto mode | Low / Medium / Max plus Auto, which steps down fast and up slowly by frame rate |
| One-file delivery | JS bundle and photos inlined as data URLs, about 6.2 MB |

## Files in this folder
- 02-window.jpg ... 09-playing.jpg: Max-tier stills from different angles (menu, window, wide room, shelf, ceiling lamp, armchair, seated play).
- guitar-room-showcase.mp4: 10 second flight through the room.

## Honest limits seen in this project
- Rendering in a software GL sandbox is slow (about 35 s per Max frame), so the video was rendered as 60 keyframes and smoothed to 24 fps.
- The area directly below the window is a little soft, because the photo covers a limited angle below the horizon.
- Real-GPU frame rates were not measured here.

## Credits
City photo: Haoyi Qiu on Unsplash. Skill: Michael Heina (MIT), re-licensed MIT with Claude as co-author.
