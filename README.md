# muratozcan.me

This is a personal site. The world is a 3-sphere (S³). The space is finite. You
can walk around the world completely and return to the start point.

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck
npm run build
```

The site puts you on a path. Ten stations stand along the path. The stations
alternate between the left side and the right side. Each station shows one part
of the work. Because the space is closed, a long walk in a straight line returns
you to the start point.

At each station, the text of the station appears as subtitles. Press Space to go
to the next line. Press Esc to open or close the menu. The menu contains the
stations, the settings and the contact links. Press M to go directly to the
stations. The keys 1 to 0 go to the ten stations.

The world has three times of day: day, sunset and night. The default follows the
clock of the visitor. The visitor can change it in the menu.

The site starts with a descent to the path. Add `?nointro` to the address to
start on the path.

The site supports English and Turkish. The English address is `/` and the
Turkish address is `/tr/`. The language switch in the menu changes the address
but does not load the page again. You can use a keyboard and a mouse. On a
touch screen, you can use twin-stick controls.

## Engine

`src/engine/` is a TypeScript and WebGL2 port of
[HackerPoet/HyperEngine](https://github.com/HackerPoet/HyperEngine) (MIT). The
port contains only the parts that this site needs. HyperEngine is the Unity
curved-space backend of CodeParade for *Hyperbolica*. HyperEngine is not a
library. Therefore this code is a port and not a dependency.

Two ideas control the design.

**Möbius addition.** Positions are ordinary 3-vectors in the Poincaré ball. One
formula composes two positions for each curvature. The value `K ∈ {-1, 0, +1}`
selects the curvature.

```
c = K(a × b)   d = 1 − K(a · b)   t = a + b
a ⊕ b = (t·d + c × t) / (d² + |c|²)
```

At `K = 0` the formula becomes exactly `a + b`. Therefore euclidean space is a
true special case and not an approximation.

**Two-hemisphere rendering.** In spherical space, the Poincaré radius increases
to infinity at the antipode. Therefore one projection cannot cover the world.
The engine draws each object two times. The far pass inverts the object through
the unit sphere. The two passes divide the depth buffer between them and write
`gl_FragDepth` directly. This method makes strong curvature possible.

### Layout

```
src/engine/
  math/
    curvature.ts    K, unitScale, tanK/atanK
    mobius.ts       Möbius addition, gyration, distances
    coords.ts       Unit <-> Klein <-> Poincaré, up vector, translations
    gyrovector.ts   position and holonomy, the curved-space transform type
    selftest.ts     9 invariants, several ported from the HyperEngine tests
  shaders/
    hyperCore.ts    vertex/fragment core, hemisphere passes, depth split
  Finish.ts         bloom, tone curve and grade, after the world is drawn
  HyperMaterial.ts  one material for K<=0, two for spherical
  HyperObject.ts    placement by GyroVector
  HyperWorld.ts     holds worldGV, the camera stays at the origin
  Controls.ts       movement as Möbius translation
src/content/        all the text, in English and Turkish
  stations.ts       the ten stations
  ui.ts             the interface
  page.ts           the same text for search engines and programs
src/world/          what stands in the world, and where
  props/            one file for each object
  flora/            grass, flowers, trees and small animals
  sky.ts            time of day
  journey.ts        the descent, and travel between places
  soundscape.ts     which sounds play, and from where
  panel.ts          finds the place that is near the visitor
src/ui/             HTML on top of the world
  loading.ts        the loading screen (its markup is in index.html)
  subtitles.ts      divides a text into lines and times them
  voice.ts          shows subtitles, hints and travel status
  session.ts        game or menu, and which of them has the mouse
  menu.ts           the menu and its pages
  bearings.ts       distances for the list of stations
  settings.ts       the stored settings
vite.config.ts      writes the text into the two pages, and makes sitemap.xml,
                    llms.txt and robots.txt
src/quality.ts      graphics levels
src/audio.ts        sound output
src/main.ts         builds the world and runs the frame loop
```

### Important constraints

- **There is no camera.** `worldGV` is the inverse of the transform of the
  viewer. The world moves around a fixed observer at the origin.
- **Scale is not free.** At `unitScale = 1`, one unit is one radian. The full
  universe is 2π across. Set every size against `EYE_HEIGHT`.
- **Holonomy is real.** A composition of translations makes a rotation. This is
  geometry and not a float error. Correct it with `alignUpVector()`. Do not
  orthonormalize the matrix.
- **Culling must stay off.** The frustum culling in three.js is euclidean. It
  discards geometry that the user can see. In spherical space, distant objects
  are large. Therefore distance-based LOD is also incorrect.

## License

The code uses the MIT license. The site content does not use the MIT license.
This content includes the text in `src/content/` and the images in
`public/images/`. Refer to [LICENSE](LICENSE) for the conditions. The engine
derives from HyperEngine, MIT © HackerPoet. Refer to
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for the notices.
