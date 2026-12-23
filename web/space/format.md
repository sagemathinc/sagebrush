# The space format (`*.space.json`), for agents

A space is a board in 3D: notes, code with its output, files and 3D plots, placed by their links and groups. A `.space.json` file of the site opens in the 3D view, at `/space/?space=NAME`, as a space the person can walk or fly through, search, and click. You write the structure, not the geometry: the viewer lays it out.

```json
{
  "format": "sagebrush-space",
  "version": 1,
  "title": "Modular forms in Sagebrush",
  "nodes": [
    { "id": "overview", "kind": "note", "title": "Start here", "group": "notes", "text": "# Markdown\n\nWith $\\LaTeX$." },
    { "id": "modsym/lib.rs", "kind": "file", "title": "modsym/src/lib.rs", "group": "modsym", "lang": "rust", "text": "the file's text (or its first 200 lines)", "lines": 812 },
    { "id": "hecke", "kind": "code", "title": "Hecke polynomial", "group": "samples", "lang": "sage", "near": "modsym/lib.rs",
      "text": "M = ModularSymbols(43)\nprint(M.hecke_polynomial(2).factor())", "output": "(x - 3) * (x + 2)^2 * (x^2 - 2)^2" },
    { "id": "dims", "kind": "plot3d", "title": "dim S_k(Γ0(N))", "group": "samples", "lang": "sage",
      "text": "x, y = var('x y')\nplot3d(sin(x)*cos(y), (x,-3,3), (y,-3,3))",
      "surface": { "x": [0, 1, 2], "y": [0, 1], "z": [[0, 1, 0], [1, 2, 1]] } }
  ],
  "edges": [ { "from": "hecke", "to": "modsym/lib.rs" }, { "from": "overview", "to": "hecke" } ],
  "selected": null
}
```

## Objects (`nodes`)

- `id` (required, unique), `kind`, `title`, `text`.
- `kind`:
  - `note`: a thick board; `text` is Markdown, with math.
  - `file`: a source file; `text` is its code, highlighted by `lang` (`rust`, `python`, `typescript`, `javascript`, `json`, `matlab`); `lines` is its length.
  - `code`: code the person can edit and run in the browser; `lang` is the language it runs in: `python`, `sage`, `matlab` or `magma`. Give `output` (text) if you know it; otherwise the person presses Run.
  - `math` displays a progressively refined surface. See [Math objects](#math-objects).
  - `plot3d`: a 3D plot shown as a real object. Give `text` (Sage code making a 3D plot, which runs and replaces the object) and, so something shows before it runs, an optional `surface`: `x` and `y` are the grid's values, and `z[j][i]` is the height over `x[i]`, `y[j]`.
- `src`: for a `file`, where its whole text is: a path on the same site, such as `/files/lib.rs` (files of other sites aren't read). Then `text` can be just its first lines: the whole file is read when it is opened. A file can be entered when its language has a parser here (Python and Sage, `.py` and `.sage`; JavaScript and TypeScript), or when its name ends in `.space.json`: it opens as a room of its own, and Back leaves it. A Python or JavaScript file's room holds its functions, classes (entered in turn: their methods) and imports; an import of a file in the same tree leads there (Go there). At most 1 MiB of a file (in UTF-8) is parsed, and a room has at most as many parts and links as a space may have objects and links.
- `group`: objects of a group cluster together, in one color, with the group's name above them from afar. Use groups for directories, crates, modules or topics.
- `near`: another object's id; this one is placed beside it (a sample beside the code it illustrates).
- By default the layout is computed and is the same each time for the same file. To pin an object on the ground, give it `"groundPosition": [12, -3.5]`. These are finite numbers in world units, x to the right and z toward the front. This overrides the computed plan (including any `position2d` or `position`) after spacing, at standing height on the floor or terrace. Float still uses the 3D layout. Remove the pair to use the plan again.
- The space stands on the ground: each object on a post at eye height, where a person walks among them. A space whose objects should float in the air, seen from all sides (3D plots, say), can say so at the top level: `"layout": "floating"`.

The optional top-level `"agent": "demo"` brings in the scripted figure when the space opens.
The Agent button also opens it in other spaces. Asking for a plot runs Sage locally. The result
is an ordinary undoable edit, a `code` object with `figure: true` for a 2D picture or a
`plot3d` object with its scene. Use Edit to undo or save. Opening a saved plot does not run it.

Sage 3D graphics that run in the space (checked Nov 20 2026; each becomes the object): `plot3d`, `parametric_plot3d`, `implicit_plot3d`, `spherical_plot3d`, `cylindrical_plot3d`, `revolution_plot3d`, `sphere`, `cube`, `tetrahedron`, `octahedron`, `icosahedron`, `dodecahedron`, `point3d`, `line3d`, `arrow3d`, `polygon3d`, `text3d`, sums of these (`P + Q`), and the options `color=` (names such as 'seagreen', or 'rainbow' as a colormap), `opacity=`, `mesh=`, `frame=`. Not yet: `list_plot3d`, and `polytopes.X().plot()`.

Notes are Markdown with math (`$...$`, `$$...$$`) typeset by KaTeX; raw HTML is limited to formatting, and pictures from other sites aren't shown.

## Math objects

Choose **Edit → Add → Math object** to place a Cayley cubic. Drag it or use the arrow keys.
Choose **Done**, open the object, edit its code and press **Run** or Shift+Enter.
Use **Save** to keep the program and position in the file. Here is a sphere for the `nodes` array.

```json
{
  "id": "sphere", "kind": "math", "title": "Unit sphere",
  "code": "x,y,z = var('x y z')\nimplicit_plot3d(x^2+y^2+z^2 == 1, (x,-2,2), (y,-2,2), (z,-2,2))",
  "mode": "sage", "resolution": 40, "budget": 20, "position": [3,0,2]
}
```

- `code` must finish with a surface such as `implicit_plot3d`, `plot3d` or a two-parameter
  `parametric_plot3d`. The viewer centres it at the object's position with mathematical z up.
  `mode` defaults to `sage`. In `python` mode use Python syntax and import any additional names you need.
- `resolution` is the final grid size, an integer of at least 3, default 40. Each Run gets its own worker.
  The program runs again in that worker at 10, 20, 40 and so on, ending exactly at the target.
  Each pass supplies `plot_points` and overrides that argument on the three plotting functions.
  Avoid side effects. A finer surface fades in over the previous one.
- `budget` is positive wall-clock seconds for the entire Run including startup and all passes.
  The default is 20 and the site maximum is 60. At the deadline the worker stops and the best
  surface stays visible. **Stop**, editing the program or leaving the space cancels the job.
- Opening restores the finest cached grid. Only the exact starter runs automatically, resuming
  refinement under the budget if the grid is below the target. Its first grid ships with the site.
  Custom code always needs **Run** or **Run all** to compute a new grid.
  Cache keys include the engine build, code, mode and target resolution. Browser storage shares
  the edit limits (200 entries and 4 MiB total), evicting least recently used entries first.
  Oversized meshes or unavailable storage can prevent reuse. Scenes in a space share an 8 MiB budget.

## Editing

Press **I** or choose **Edit** to work on the ground. This releases mouse look and parks the drone. **M** focuses the map while exploring. Add (N) a note, code or a math object at the sight, drag a board by its face or nudge it with the arrow keys. Choose an object in the list or tap it. Use **Text** to edit, **Link** then another object to join them, and **Delete** to remove a selected object or link. Undo with Ctrl or Cmd + Z, redo with Shift added. **Done** returns to exploring and keeps the changes in memory.

**Save a copy** puts an example in your files. Open a `.space.json` from the file browser with **Open in 3D**. **Save** updates that file, or the file shown in a chat. Generated rooms inside a space are for exploring. In a tree space, `nodes` and `edges` hold your additions alongside the generated top directory. The generated files, folders and import links stay out of the saved document.

A run stores `ranAt` with the object's output, in milliseconds since the Unix epoch (a finite number from 0 through 8,640,000,000,000,000). For the same code and language, the viewer shows the browser's result if it is newer than the saved one. A missing `ranAt` counts as zero. A tie shows the saved result and keeps the local copy.

Changing code or its language clears the previous output and `ranAt`. Your own Run and Run all last until they finish or you press Stop. A program that ignores Stop for two seconds is ended by restarting the interpreter, which loses its variables. Code that runs by itself (patterns, previews), an agent's runs and runs started in a headset, whose panel has no Stop, have a 30-second wall-clock limit including setup and preview, and the interpreter restarts at that limit too. Leaving the space interrupts a running program.

## What each object is for: `summary`

Give every object a `summary`: one to three sentences on what it is *for* (a file's purpose and its key functions, named as in the code), not a restatement of its text. It is drawn on the object's face, readable from a distance, and at the top of the drawer, so a person learns the shape of the whole before reading any code. Math in `$...$`. For a file, also give `lines` (its length): its slab grows with it.

## Patterns and textures

`textures` is optional in version 1. It maps each surface to the id of a runnable code object. Use `sky`, `ground`,
`sides` (the sides and backs of all the objects), or `face:` followed by the exact id of one object. A face
keeps its pattern at every zoom level. Its text is still in its drawer. Unknown targets and missing sources are ignored.

```json
{
  "format": "sagebrush-space",
  "version": 1,
  "nodes": [
    { "id": "clouds", "kind": "code", "title": "Nebula", "pattern": "julia" },
    { "id": "tiles", "kind": "code", "title": "Resonance", "pattern": "waves" },
    { "id": "weave", "kind": "code", "title": "Rule 110", "pattern": "cells" }
  ],
  "textures": { "sky": "clouds", "ground": "tiles", "sides": "weave", "face:tiles": "weave" }
}
```

The optional `pattern` supplies a starting program and language when omitted. The built-ins are `julia`,
`cells`, `motifs` (Python with NumPy) and `waves` (MATLAB). Only these exact bundled programs can start on open.
They run after the first frame, first at preview resolution and then at the editor's resolution.
On an explicit Run of a pattern, the `# preview` or `% preview` marker on its `n` assignment requests both
passes. Remove the marker before adding code with side effects.

Spaces without `textures` get a Julia sky, a wave floor and a shared NumPy sheet for the sides and posts.
The sheet has four square tiles in a row. The group selects Rule 30, a sine wave, Truchet tiles or a
Lissajous curve. These defaults add no objects to the layout. Editing a default program or changing
a binding is an undoable document edit. **Save** and **Save a copy** then include the bindings and
their default programs as code objects. A customized program is kept even if unbound. Its latest
rendered image follows the program into the copy until the program changes.
**Save .space.json** in Patterns includes the bound default programs as code objects.
Use `"textures": {}` for a space with no initial bindings.

Open **Patterns** from the main panel or **Settings**, or use **About this pattern** in Help.
Low quality keeps flat colours and skips automatic runs. Switch to Auto or High to see the textures.
Pick a layer to edit its source. **Run** (Shift+Enter) updates every bound surface.
For an ordinary program, select the destination and choose **Use as texture**. This uses the last image or
runs the program if necessary. A PNG or SVG works, as does a numeric array as the final expression.

- A scalar field has shape (height, width). Finite values span the colormap, complex values use magnitude,
  and nonfinite values are transparent. The default is viridis. Set e.g. `cmap = "plasma"` in Python or Sage.
- RGB and RGBA have three or four channels last. Use floats in [0, 1] or integers in [0, 255].
  Row zero is the top. In MATLAB leave the final array expression without a semicolon.

**×** removes a binding. **Reset layers** restores the file's bindings for sources and targets that still exist.
Edits, bindings and cached images share the browser keep limits. The cache key includes the build, language and full program with its parameters.
An explicit Run always recomputes. A cache miss for custom code needs saved output or a Run.
The usual worker limits apply. Decoded textures together must fit the space byte budget and each image must
fit the device's texture dimensions. **Save .space.json** downloads the current space, including edits and
bindings, subject to the usual file limits. It leaves the original file unchanged.

## Guided tours: `tours`

```json
"tours": [ { "id": "click", "title": "How a click becomes a flight",
  "steps": [ { "node": "picking", "text": "It starts with the mouse: …" }, { "node": "flying", "text": "…" } ] } ]
```

A tour is a path through objects in an order that teaches, each stop with a few sentences of narration: what to notice there, and how it leads to the next. Picking a tour starts a quest. Walk or fly near each numbered beacon, tap it, or use Next / Back. The browser remembers progress for this space and route. Pick the same tour to resume, or Replay to start over. Three or four tours of four to seven stops are a good start for a codebase. Use real function names.

## Folders as rooms: `tree`

Instead of objects, a space can carry a whole tree of files: `"tree": { "name": "project", "base": "/files/", "files": [["src/main.py", 120], ["README.md", 40]], "imports": [[0, 1]] }`. Each file is a path and its length in lines; `imports` are pairs of indexes into `files`. Each folder is then a room of its own: its subfolders and files, laid out as stands on the ground; a folder is entered with Enter, and Back leaves it. A file's text is read from `base` followed by its path, on the same site.

## Links (`edges`)

`{ "from": id, "to": id }`: imports, calls, "illustrates", "explains". Linked objects are pulled together, and an object's links are listed and clickable when the person reads it.

## What the person selected: `selected`

`"selected"`: the `id` of the object shown selected when the space opens, or null. A link can also select one: `/space/?space=NAME#sel=ID`.

## Tips

- Write the whole space as one file (a few hundred objects are fine; at most 4,000, and 8 MiB in all, as JSON).
- For a codebase: one `file` object per file (its text, or its first 200 lines) with its `summary` and `lines`, `group` = its directory or crate, an edge per import or `use`, a `note` per directory or crate explaining it, a few runnable `code` samples `near` what they illustrate, and a few `tours`. A long file can be several objects, one per part.
