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

1. `objects.js` defines `OBJECTS`, the list of shapes, and the functions that generate the larger ones.
2. `renderer.js` defines `createRenderer(canvas)`, which holds all WebGL code and shaders.
3. `viewer.js` holds the state, 4D maths, dragging and controls, and runs the frame loop.

Each frame:

1. `viewer.js` turns every point with a 4×4 rotation matrix, then projects it from 4D to 3D. Each projected point is `[x, y, z, k]`, where `k = EYE_W / (EYE_W - w)` is the 4D perspective scale.
2. `renderer.js` draws edges as lit tubes, points as balls, and faces as see-through sheets that add light, so they need no sorting. The shaders recover `w` from `k` to choose the colour.
3. A blur chain adds the glow, and a final pass compresses brightness while keeping colours saturated.

`main.go` embeds the page files in the exe, serves them on a random port on 127.0.0.1, and opens an Edge or Chrome app window with a temporary profile. Closing the window ends the program and deletes the profile.

## Things to know

- **Rebuild the exe after any page change.** `dist/4D Viewer.exe` is committed on purpose, so rebuild it before committing. Each committed version adds a few MB to the history.
- **Close the viewer before building.** If it is running, Go keeps the old exe as `4D Viewer.exe~`. Delete that file; do not commit it.
- **The first browser process ending does not mean the window closed.** When a new exe is first opened from Explorer, Windows sets `__COMPAT_LAYER`, and Edge restarts itself if it inherits that. `main.go` removes the variable and also waits for every process in its job object. To test the launcher, open a freshly built exe through Explorer, because later starts and starts from a terminal do not show the problem.
- **New page files must be added to the `//go:embed` line** in `main.go`, or they will be missing from the exe.
- **Edges and faces** are worked out automatically for small regular shapes. Shapes from generator functions supply their own, except the 600-cell, which uses the automatic ones.
- **`smooth: true`** is for curved shapes: thin lines, no balls, and a different face brightness.
- **Editing coordinates in the panel** cannot change the number of points to more than 600, because finding edges compares every pair.
- **The browser pane or a hidden tab can throttle the frame rate.** Time `draw()` followed by `readPixels` to measure real speed.

## Check and build

There are no automated tests. Before committing, run these from the project folder:

```
node --check objects.js
node --check renderer.js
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
- The exe on a computer other than the one it was built on

## Ideas

- More duoprisms: add a line to `OBJECTS` using `duoprism(p, q)`
- Save edited coordinates
- Sign the exe, so Windows does not warn about it
