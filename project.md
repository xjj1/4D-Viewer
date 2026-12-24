# Project notes

Working notes for continuing development on another computer. For what the viewer does and how to use it, see [README.md](README.md).

## Set up a new computer

1. Add an SSH key to GitHub, then clone:

   ```
   git clone git@github.com:xjj1/4D-Viewer.git
   ```

2. Set the commit identity inside the clone. This is stored per clone, so it does not come with the repository:

   ```
   git config user.name xjj1
   git config user.email 61047+xjj1@users.noreply.github.com
   ```

3. Open `index.html` in a browser to run the viewer. There are no packages to install.
4. Install [Go](https://go.dev/) 1.27 or later if you want to build the exe. [Node.js](https://nodejs.org/) is optional, for the syntax check below.

## How it works

The scripts load in this order and share global names. They are plain scripts, not modules, so that `index.html` works when opened directly from disk.

1. `human-data.js` holds the packed MakeHuman body, made by `tools/pack-human.mjs`. `human.js` gives it a 4D body: the largest ball that touches the skin from inside at each point becomes a 4D ball with the same radius (`around`). The picture shows three layers of the 4D skin; slices use a coarser but complete one (`humanSolid`).
2. `objects.js` defines `OBJECTS`, the list of shapes, and the functions that generate the larger ones.
3. `slicer.js` defines `createSlicer(shape)`, which returns a function `cut(orientation, w)`, and `findCells`, which finds the 3D cells of a convex shape. Cells are cut into polygons, faces into lines, edges into dots. The slice is made on the processor again for every frame and sent with `setSlice`. Curved solids have a separate `solid` mesh of their 3D boundary in `objects.js`.
4. `bubbles.js` defines `makeBubbles(shape, smooth)`, which cuts edges and faces into pieces small enough to bend. The projection itself (stereographic, from the 4D sphere) is in the shaders, behind `uBubble`. It returns null for objects that go through their centre.
5. `renderer.js` defines `createRenderer(canvas)`, which holds all WebGL code and shaders.
6. `viewer.js` holds the state, 4D maths, dragging and controls, and runs the frame loop.

`nets.js` unfolds any convex flat-sided shape (`makeNet`). It takes the cells from `findCells`, starts with the one facing w, and attaches the others outwards from there, each where it does not run into those already placed. A child cell turns about the face it shares with its parent. `setUnfolded` in `viewer.js` replaces the usual shape with `net.place(amount)`. Shapes that are `smooth` or list their own `cells` cannot unfold (`canUnfold`).

The human has a `fall` function instead, and is only skin while it falls, so its slices are lines then. `setFallen` in `viewer.js` has it move the points of the current shape in place, and sends only those to the graphics card (`movePoints`). Each shard stays rigid, and its position depends only on the amount, so it also works backwards.

`walk.js` moves the visitor inside a shape. `makeRooms` prepares the cells, enlarged so that the closest face is 1 away from the middle of its cell. At a face, the part of a direction that leads out of the old cell (`out`) becomes the part that leads into the new one (`into`), and the rest stays the same. Moves stop exactly at every face, because small steps can cut the corner at an edge and end up elsewhere. `ROOMS_FRAGMENT` in `renderer.js` follows every line of sight by the same rule and reads the cells from a texture made by `packRooms`. If you change the rule, change both. The only light is at the eyes, so its way is the line of sight itself, and no light has to be guessed. The hypersphere has its own `createFloat` and `SPHERE_FRAGMENT`, where straight lines are great circles and all lengths are angles.

The quality levels are in `QUALITY` in `renderer.js`. The menu offers only Auto, Medium and Low; Auto uses all four. In Auto, `watchSpeed` in `viewer.js` lowers the level after two slow spells in a row, and may try a higher one again after the object or view changes. To test without a graphics card, start Edge with `--disable-gpu`. Do not add `--enable-unsafe-swiftshader`: the processor drawing it switches to was about three times slower.

When an object is selected, `viewer.js` centres and scales its points and sends them to the graphics card once (`setShape`). For each frame it only sends a 4×4 rotation matrix. The rest happens in the shaders in `renderer.js`:

1. Every point is turned, then projected from 4D to 3D. A projected point is `[x, y, z, k]`, where `k = EYE_W / (EYE_W - w)` is the 4D perspective scale. The shaders recover `w` from `k` to choose the colour.
2. Edges are drawn as lit tubes and points as balls.
3. Faces are drawn in any order into two separate images: a weighted sum of their colours, in which nearer faces count far more, and how much light gets through. This is weighted blended order-independent transparency. It avoids sorting, but is an approximation: faces very close together blend a little even when nearly solid.
4. The two are combined, a blur chain adds the glow, and a final pass compresses brightness while keeping colours saturated.

Curved surfaces carry `slopes`: two 4D directions along the surface at every point. The shader projects them to get smooth shading. If you edit a curved shape's coordinates in the panel, its slopes no longer apply, so it is shaded flat.

The full screen button makes only `<main>` full screen: the picture, its two corner icons, the spin button and the colour legend. The panel is hidden there. The quality icon is a normal `<select>`, made invisible and laid over the picture of a dial.

`main.go` embeds the page files in the exe, serves them on a random port on 127.0.0.1, and opens an Edge or Chrome app window with a temporary profile. Closing the window ends the program and deletes the profile.

## Things to know

- **Rebuild the exe after any page change.** `dist/4D Viewer.exe` is committed on purpose, so rebuild it before committing. Each committed version adds a few MB to the history.
- **Close the viewer before building.** If it is running, Go keeps the old exe as `4D Viewer.exe~`. Delete that file; do not commit it.
- **The first browser process ending does not mean the window closed.** When a new exe is first opened from Explorer, Windows sets `__COMPAT_LAYER`, and Edge restarts itself if it inherits that. `main.go` removes the variable and also waits for every process in its job object. To test the launcher, open a freshly built exe through Explorer, because later starts and starts from a terminal do not show the problem.
- **New page files must be added to the `//go:embed` line** in `main.go`, or they will be missing from the exe.
- **Edges and faces** are worked out automatically for small regular shapes. Shapes from generator functions supply their own, except the 600-cell and the snub 24-cell, which use the automatic ones.
- **Light and shadows** are in `LIGHT` and `SHADING` in `renderer.js`. The light has a fixed place. The lines and the faces each have their own shadow picture, because the shadow of a face is only as dark as the face is solid. Shadows are off at the two lowest quality levels. The floor is hidden in the bubble view.
- **To add a curved object,** write a function that returns `surface(...)`, or `combine([...])` for several, and add a line with `shape` and `smooth: true` to `OBJECTS`. If it is the boundary of a solid, also give it a `solid` function (see `boxes`), or its slices will be curves instead of closed bodies. Place it so that the default XW spin changes its slice.
- **For the bubble view,** no side of a curved mesh should be longer than about 0.3, seen as an angle from the centre. Longer ones do not bend, and break up near infinity.
- **Lines at 0 disappear, but the picture must never be empty.** Thin lines stay until the faces are clear, and slices of curved solids always keep faint faces. Both rules are in `draw` in `renderer.js`.
- **Unfolding changes the spin** to XZ, because turning in W makes the flat pieces look squashed. The earlier planes come back when it is folded up.
- **`smooth: true`** is for curved shapes: thin lines, no balls, and no fading of faces by their number.
- **The coordinate editor is only filled while it is open.** Laying out tens of thousands of lines takes the browser over half a second.
- **Editing coordinates in the panel** cannot change the number of points to more than 600, because finding edges compares every pair.
- **The browser pane or a hidden tab can throttle the frame rate.** Measure in a normal, visible window. All shapes ran at 60 fps on a GTX 1070 Ti.

## Check and build

There are no automated tests. Before committing, run these from the project folder:

```
node --check human-data.js
node --check human.js
node --check objects.js
node --check slicer.js
node --check bubbles.js
node --check nets.js
node --check renderer.js
node --check walk.js
node --check viewer.js
gofmt -l .
go vet .
go build -trimpath -ldflags "-H windowsgui -s -w" -o "dist/4D Viewer.exe" .
```

`gofmt -l .` should print nothing. Then open the exe and look at any shape you changed.

## Change the icon

Replace `icon.ico`, create a file `icon.rc` containing `1 ICON "icon.ico"`, and run `windres` (part of MinGW or TDM-GCC). Then rebuild the exe:

```
windres -i icon.rc -O coff -F pe-x86-64 -o icon_windows_amd64.syso
```

## Not tested yet

- Pinch zoom on a touch screen
- Turning in 4D with Shift + drag or the right button, and the arrow keys. The "Turn in 4D" button is tested
- The exe on a computer other than the one it was built on, or with a real weak graphics card. Drawing with the processor only is tested
- Moving the window between two screens with different scaling
- Firefox

## Ideas

- More duoprisms: add a line to `OBJECTS` using `duoprism(p, q)`
- Save edited coordinates
- Sign the exe, so Windows does not warn about it
