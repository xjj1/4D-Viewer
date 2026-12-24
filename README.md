# 4D object viewer

Drag to rotate four-dimensional objects, in 3D and through the fourth dimension. It is drawn with WebGL 2 and plain JavaScript, with no libraries.

![The viewer showing a tesseract, with its control panel](docs/screenshots/viewer.png)

| | | |
|:---:|:---:|:---:|
| ![24-cell](docs/screenshots/24-cell.png) | ![Hypersphere](docs/screenshots/hypersphere.png) | ![Hopf circles](docs/screenshots/hopf-circles.png) |
| 24-cell | Hypersphere | Hopf circles |
| ![Flat torus](docs/screenshots/flat-torus.png) | ![Klein bottle](docs/screenshots/klein-bottle.png) | ![Projective plane](docs/screenshots/projective-plane.png) |
| Flat torus | Klein bottle | Projective plane |
| ![600-cell](docs/screenshots/600-cell.png) | ![120-cell](docs/screenshots/120-cell.png) | ![Calabi–Yau surface](docs/screenshots/calabi-yau.png) |
| 600-cell | 120-cell | Calabi–Yau surface |
| ![Spherinder](docs/screenshots/spherinder.png) | ![Duocylinder](docs/screenshots/duocylinder.png) | ![5–5 duoprism](docs/screenshots/5-5-duoprism.png) |
| Spherinder | Duocylinder | 5–5 duoprism |
| ![Knotted sphere](docs/screenshots/knotted-sphere.png) | ![Fractal 5-cell](docs/screenshots/fractal-5-cell.png) | ![Hyperchaotic attractor](docs/screenshots/hyperchaos.png) |
| Knotted sphere | Fractal 5-cell | Hyperchaos |
| ![Star 120-cell](docs/screenshots/star-120-cell.png) | ![Tiger](docs/screenshots/tiger.png) | ![Slice of the tiger](docs/screenshots/tiger-slice.png) |
| Star 120-cell | Tiger | The same tiger, sliced |
| ![Möbius band](docs/screenshots/mobius-band.png) | ![Spheritorus](docs/screenshots/spheritorus.png) | ![Hopf flower as bubbles](docs/screenshots/hopf-flower.png) |
| Möbius band | Spheritorus | Hopf flower, as bubbles |

There are 30 objects: the 22 pictured on this page, plus the 5-cell, the 16-cell, the snub 24-cell, the 3–3 and 3–8 duoprisms, the light cone, and the graphs of complex z² and the complex exponential. They include all six regular 4D shapes.

## Run it

- **Windows:** download [`dist/4D Viewer.exe`](dist/4D%20Viewer.exe) and run it. It is a single file that opens in its own window, using the installed Edge or Chrome. The exe is not signed, so Windows may ask you to confirm.
- **Any system:** download the repository and open `index.html` in a browser that supports WebGL 2.

## Controls

| Action | Effect |
|---|---|
| Drag | Turn in 3D |
| Shift + drag, or right-button drag | Turn in 4D |
| Scroll or pinch | Zoom |
| Arrow keys (Shift for 4D) | Turn in steps, after clicking the picture |

The panel can switch plain dragging to 4D turning or moving. It also has six colour palettes, sliders for the glow, the faces (from invisible to nearly solid) and the thickness of the lines (from none, unless the faces are invisible too), a floor that catches the shadow, and an automatic spin for each of the six rotation planes. The button in the corner of the picture starts and stops the spinning. The one in the top corner fills the screen with the picture; press Esc or the button again to leave.

### Slices

![A slice of the 24-cell](docs/screenshots/slice.png)

Tick **Show only a 3D slice** to see just the part of an object that touches our 3D space. A ball passing through a flat world would look like a circle that appears, grows, shrinks and vanishes. 4D objects do the same to us, but as solid bodies. The object moves through by itself, or you can set the place with a slider. Turning it in 4D changes the slice.

Solid objects give closed bodies. Surfaces such as the Klein bottle have no inside, so their slices are curves, and the Hopf circles and Hyperchaos give single points.

### Bubbles

| ![Tesseract as bubbles](docs/screenshots/bubbles-tesseract.png) | ![120-cell as bubbles](docs/screenshots/bubbles-120-cell.png) | ![Flat torus as bubbles](docs/screenshots/bubbles-torus.png) |
|:---:|:---:|:---:|
| Tesseract | 120-cell | Flat torus |

Tick **Show as bubbles** to blow the object up like a balloon onto a 4D sphere and see that sphere in 3D. Every straight edge becomes part of a circle. Turning in 4D makes bubbles swell out to infinity and come back inside out. The graph of complex z², Hyperchaos and the light cone go through their own centre, so they can't be shown this way.

### Unfolding

![The tesseract unfolded into a cross](docs/screenshots/unfolded.png)

A cardboard cube can be cut open and laid flat as six squares. In the same way, the **Unfold** slider opens the tesseract into eight ordinary cubes, the cross in Salvador Dalí's *Crucifixion (Corpus Hypercubus)*. While something is open, it only turns in 3D unless you choose other planes.

It works for every object with flat sides that does not cave in: the six regular shapes, the snub 24-cell and the duoprisms. The pieces keep their shape all the way and never overlap when flat.

| ![120-cell opening](docs/screenshots/unfold-120-opening.png) | ![120-cell unfolded](docs/screenshots/unfold-120-flat.png) | ![600-cell unfolded](docs/screenshots/unfold-600-flat.png) |
|:---:|:---:|:---:|
| 120-cell, opening | 120 dodecahedra | 600 tetrahedra |

### Go inside

![Inside the 120-cell](docs/screenshots/inside-120-cell.png)

Press **Go inside** to float through the cells of any flat-sided object. They are empty, and only the edges of the shape are there, as thin beams, with a few painted balls to look at. There is no trick in the picture: light goes straight on from cell to cell, as you do.

| ![Inside the tesseract](docs/screenshots/inside-tesseract.png) | ![Inside the 24-cell](docs/screenshots/inside-24-cell.png) | ![Inside the hypersphere](docs/screenshots/inside-hypersphere.png) |
|:---:|:---:|:---:|
| Tesseract | 24-cell | Hypersphere |

- **The light** is a lamp you carry. It gets weaker with the square of the distance, there and back along your line of sight.
- **Yourself:** after 4 cells straight on in the tesseract, 6 in the 24-cell or 10 in the 120-cell, you are back where you started. Light does the same, so you can see yourself from behind.
- **Double pictures:** along every edge, a part of ordinary space is missing. Light that passes on both sides of an edge shows the same thing twice.
- **The hypersphere** has no edges and is curved evenly. Things look smaller up to a quarter of the way round, and then larger again.

Drag to look around. Move with W A S D or the arrow keys, or by scrolling. Look up or down to go that way. The button in the corner makes it float by itself.

### The 4D human

| ![4D human](docs/screenshots/human.png) | ![Slice through the middle](docs/screenshots/human-slice.png) | ![Slice near the edge](docs/screenshots/human-edge.png) | ![Crumbling](docs/screenshots/human-crumbling.png) |
|:---:|:---:|:---:|:---:|
| Whole | Slice through the middle | Slice nearer the edge | Crumbling |

**Human** has a real 4D body: every part is about as thick in the fourth direction as it is in ours. A slice through the middle is a normal human. Further out, the thin parts such as the hands and feet disappear first. Turned in 4D, the slice becomes a rounded body without arms or legs.

Turning never breaks it. Just for fun, the **Crumble** slider does: the skin breaks into 220 shards, which tumble through the fourth dimension into a heap.

The figure is made from the [MakeHuman](https://github.com/makehumancommunity/makehuman) base mesh, which is in the public domain (CC0).

### Slow graphics cards

The small dial at the top of the picture sets the quality. On Auto it starts high and steps down until the picture runs at about 30 frames per second or more. Lower levels use fewer pixels, less edge smoothing and simpler lines, and the lowest ones have no shadows. You can also choose Medium or Low yourself. If there is no usable graphics card, Edge draws with the processor, and Auto then starts at the lowest level.

Colour shows the fourth coordinate, w. In the default palette, blue is far and red is near.

## Add your own object

Objects are arrays of `[x, y, z, w]` coordinates in [`objects.js`](objects.js). Add an entry and it gets a button:

```js
{ name: "My shape", vertices: [[0,0,0,0], [1,0,0,0], [0,1,0,0], [0,0,0,1]] }
```

| Field | Meaning |
|---|---|
| `name` | Button label |
| `vertices` | The coordinates. Any size works: objects are centred and scaled to fit |
| `note` | Optional description |
| `edges` | Optional pairs of vertex indices. By default the closest points are joined |
| `faces` | Optional loops of vertex indices. By default triangles of edges are filled, or flat four-sided loops if there are none |
| `smooth` | Optional. `true` draws thin lines and no dots, for curved shapes |
| `shape` | Instead of `vertices`, `edges` and `faces`: a function that returns them, called when the object is first selected |

For curved shapes, `surface()` and `loop()` in the same file generate the coordinates from a formula. `duoprism(p, q)` makes a duoprism from any two polygons.

You can also open "Edit coordinates" in the panel and change them while the viewer is running. Those changes are not saved.

## Build the exe

You need [Go](https://go.dev/) 1.27 or later. The page is embedded in the exe, so rebuild after changing any file:

```powershell
go build -trimpath -ldflags "-H windowsgui -s -w" -o "dist/4D Viewer.exe" .
```

## Files

| File | Contents |
|---|---|
| `objects.js` | The objects and the formulas for the curved ones |
| `viewer.js` | 4D rotation, projection, dragging and controls |
| `bubbles.js` | Prepares objects for the bubble view |
| `walk.js` | Moving around inside a shape |
| `nets.js` | Unfolds flat-sided objects |
| `human.js`, `human-data.js` | The human figure |
| `slicer.js` | Cuts objects for the slice view |
| `renderer.js` | WebGL drawing and shaders |
| `index.html` | Page layout and styles |
| `main.go` | Windows launcher |
| `icon.ico`, `icon_windows_amd64.syso` | The icon, and the same icon in the form Go links into the exe |

To continue development, see [project.md](project.md).

## License

[MIT](LICENSE)
