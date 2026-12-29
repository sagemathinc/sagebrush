# Boards: a reactive whiteboard for agents and people

**Status:** proposal (October 11, 2026). Nothing is implemented yet.
William's decisions so far are under "Decisions" at the end.

A **board** is an infinite canvas holding notes (Markdown and math), live
code, ink, shapes, images and the connections between them. Frames on the
canvas double as slides. Code on a board runs reactively, with the
notebook's engine (design/reactive-notebook.md). Agents read and edit boards
through an API as easily as notebooks.

Boards should eventually replace CoCalc's whiteboard and slides, in both
sagebrush.space and cocalc-ai.

## What it is for, in order

1. **Brainstorming and research with agents.** People and agents share one
   canvas while working on a problem: a conjecture in one corner, a
   computation testing it next to it, a sketch of the argument, links to
   papers. An agent adds a computation; a person moves it next to the claim
   it supports; both see the result update when an input changes. This is
   the direction William most wants to go.
2. **Agents explaining things to people.** An agent asked "how does this
   system work?" should be able to answer with a board rather than a Mermaid
   diagram: real layout, math, live code, links into the source, and detail
   that appears as you zoom in. The person can then rearrange it, annotate
   it in ink, or ask follow-up questions about a specific box.
3. **Teaching and presentations** (the business case for CoCalc): frames as
   slides, presenter mode, ink over slides, and code on slides that reruns
   when a slider moves.

Not goals, at least at first: a general vector illustration tool, PDF
annotation, video.

## Why build it again

CoCalc's whiteboard and slides get little use. Three reasons stand out:

- **Speed.** A canvas that stutters when panning, or takes seconds to open,
  is not used for thinking. Making it fast takes many specific techniques
  (below), which are hard to retrofit.
- **Code without dependency tracking.** CoCalc's boards ran code along
  explicit edges, with no analysis and no automatic rerun, so a board's
  outputs drifted from its code. The reactive engine fixes exactly this.
- **Agents could not author them well.** Placing things by pixel
  coordinates is hard for an agent and produces ugly results. Boards need
  layout an agent can express as structure.

## Principles

1. **One package, two hosts.** The board is a framework-free TypeScript
   package with a small host interface for storage and sync, the
   interpreter, files and identity. sagebrush.space is one host and
   cocalc-ai another. Nothing in the package knows which one it runs in.
2. **Speed is a requirement with numbers.** Performance budgets (below) are
   checked by a benchmark in CI from the first commit, in Chromium and in
   WebKit (the Tauri app's web view on macOS and Linux).
3. **Structure first, coordinates second.** An agent says "these five boxes,
   connected like this, grouped like that"; the board lays them out. When a
   person drags an item, its position becomes explicit and stays where they
   put it.
4. **Same semantics as the notebook.** A code item is a notebook cell: same
   analysis, same scheduler, same stale marking, same per-cell seeds, same
   page-order scoping (with a board's reading order as the page order).
5. **Everything is an edit.** People, agents, sync and undo all produce the
   same item-level edits, so they merge the same way.

## The document

A board is a list of items plus document metadata (title, language mode,
seed, the autorun budget). Every item has an `id`, a `kind`, a position and
size in world coordinates, a stacking order, an optional parent (a frame or
group), a style, and optionally `detail` (content shown only when zoomed in).

| Kind | Holds |
|---|---|
| `note` | Markdown with math (KaTeX, as in the notebook) |
| `code` | a notebook cell: code, outputs, last run time |
| `ink` | a freehand stroke: points, pressure, color, width |
| `shape` | rectangle, ellipse, line, arrow, with optional text |
| `edge` | a connection between two items (or ports on them), with a label; stays attached when they move |
| `image` | a stored image (a blob, as notebook attachments) |
| `frame` | a region with a title, inside a page |
| `group` | items moved and laid out together |
| `ref` | a link to a file and line, a paper, or a notebook cell |

**Pages.** A board can have pages, each its own canvas with its own items,
edges and tour, as in CoCalc, where every slide is a page of a whiteboard.
A board without pages is one page.

Edges are items, not drawings, so they survive moves and can be queried
("what depends on this?"). **Dataflow arrows are not stored.** They are
derived from the reactive graph and can be shown or hidden: from the code
item defining `x` to each code item reading it.

**Layout hints.** A group can carry a layout (`row`, `column`, `grid`, or
`graph` for layered graph layout of the edges among its items). Items in a
laid-out group have computed positions until a person moves one; then it
gets explicit coordinates and the rest of the layout adjusts around it. The
graph layout is a layered (Sugiyama-style) layout written for this, not a
dependency on ELK, which is about a megabyte.

**Semantic zoom.** Far out, an item shows its title. Closer, its summary.
Closest, its `detail`: the code, the full text, the links. An architecture
board can be a readable overview and a reference at once.

**Files.** The format is JSON: items keyed by id, plus metadata, saved like
a notebook (local storage, files, TimeTravel). Every document says what it
is, first: `{ "format": "sagebrush-board", "version": 1, ... }` (doc.ts
`cleanDoc` writes it). A document without it is version 1 (boards written
before October 13, 2026). Another format, or a later version than the page
reads, is refused with a message saying so, and the board shown stays. The notebook's three-way
merge carries over unchanged in spirit, at the granularity of an item's
field rather than a cell's.

## Running code

A board is one namespace, with one interpreter, as a notebook is. The
reactive engine needs a page order for page-order scoping and for deciding
which definition a read sees. On a board:

- pages in their order come first, then frames in their order;
- within a frame, and for items outside any frame, reading order: by rows
  from top to bottom, then left to right.

Moving a code item can change the order, exactly as moving a notebook cell
can, and the cells that now see a different definition rerun. The order can
be shown as small numbers on the code items, so it is never a mystery. The
time budget, Run stale, the stale marks and their time estimates, `verify()`
and per-cell seeds all apply unchanged. Widgets on a board are two-way, as
planned for the notebook: one model, any number of views.

A board has one language, `mode` in the document: Python (the default, not
written), Sage, Magma or MATLAB, chosen in the ⋯ menu ("Code: Python | Sage
| Magma | MATLAB"), as an edit. Changing it runs every code item again, in
the new language. Magma and MATLAB are translated to Python, as in the
notebook (src/magma.ts, src/matlab.ts). In a JSON Canvas a code block's
fence names the language (```matlab), and a CoCalc whiteboard's code cells
their kernel.

## Fast

The budgets, measured in CI with synthetic boards in headless Chromium and
WebKit:

- Pan and zoom at 60 frames per second with 2,000 items and 20,000 ink
  strokes, on a mid-range laptop.
- First paint of a 2,000-item board in under 300 ms; fully interactive
  under 1 s.
- Dragging a selection of 100 items at 60 frames per second.
- Memory proportional to what is on screen, not to the board.

How:

- **One transform for the camera.** All DOM items live in one container
  whose CSS transform is the camera. Panning and zooming change one
  property and cause no layout. While the camera moves, nothing else does;
  text is re-rasterized for sharpness only after it stops.
- **Virtualization.** A spatial index (an R-tree) finds the items near the
  viewport. Only those are mounted in the DOM; others are unmounted, keeping
  their rendered content cached.
- **Levels of detail.** Far out, items are drawn on a canvas as colored
  rectangles with titles, with no DOM at all. In the middle, rendered cards
  can be cached as bitmaps. Close in, the full live DOM.
- **Canvas for ink and edges.** Strokes are smoothed when drawn, simplified
  (Ramer–Douglas–Peucker) when stored, cached as `Path2D` objects, and drawn
  into tiles cached per zoom level.
- **Input.** Coalesced pointer events, one update per animation frame;
  hit-testing through the spatial index; drags move transforms and commit to
  the document only when released.
- **Content.** KaTeX and Markdown render once per content change and are
  cached. Outputs (SVG plots, widgets) reuse the notebook's renderers.

**Step 0, measured (October 12).** web/board/board.ts, about 300 lines and
6.6 kB minified, implements the camera, the grid, mounting near the
viewport, rectangles on the canvas when far out (one path per color), and
the ink canvas with cached `Path2D`s. web/board/bench.mjs measures it in
CI, in headless Chromium with software rendering. The render's own work per
frame (p95) and the frame interval (p95):

| | 2,000 notes, 20,000 strokes | 10,000 notes, 100,000 strokes |
|---|---|---|
| pan at 100% | 0.16 ms, 16.8 ms | 0.19 ms, 16.8 ms |
| pan at 200% | 0.09 ms, 16.8 ms | 0.09 ms, 16.8 ms |
| zoom from 100% to 4% and back | 3.0 ms, 17.1 ms | 3.4 ms, 17.3 ms |
| pan at 10% | 0.43 ms, 16.8 ms | 0.46 ms, 16.8 ms |
| first paint | 151 ms | 520 ms |

Not yet measured: WebKit (the Tauri app on macOS/Linux; to do on a Mac),
real GPUs, DOM items heavier than plain text (KaTeX, plots), and ink being
drawn (not only displayed).

## Agents

The board has the notebook's kind of API (`window.sagebrush.board` on
sagebrush.space, a CLI command in cocalc-ai):

- `snapshot()` and `applyEdits({ insert, set, remove })`, including layout
  hints, so an agent can write a whole board in one call;
- `render({ region | frame | item, scale }) -> PNG`, so a multimodal agent
  can look at what it made, and at what the person drew;
- `graph()`, `runAll()`, `verify()`, as for notebooks;
- `find({ text, near, kind })` to locate items.

An agent editing a live board has a visible cursor and a name, and its edits
animate into place. A person can "follow" an agent's view. Edits by agents
are ordinary edits: undoable, merged, recorded in TimeTravel.

An agent should be able to explain a codebase on a board in a few minutes:
groups for components with a `graph` layout, edges for calls and data,
`ref` items into the source, and `detail` holding the explanation for each
box.

## Teaching

- **Presenter mode:** full screen on the current frame; speaker notes and
  the next frame on a second screen; a laser pointer; ink over the slide.
- **Live slides:** code and widgets on a slide run reactively during the
  talk.
- **Export** to PDF (a sheet per page, or per step of the tour; done, see
  "Pages and paper" below) and **import** of CoCalc boards and
  slides through CoCalc's existing export (`cocalc export board` gives
  `document.json` and `pages/*/page.json`). CoCalc's code cells become
  reactive code items; their explicit edges become ordinary edges.

## Plan

0. **Spike and measure** (a few days). The renderer core: camera,
   virtualization, levels of detail, ink layer, and the CI benchmark with
   synthetic boards. Proves the budgets in Chromium and WebKit before
   anything else is built on it.
1. **Agents explain.** Notes, shapes, edges, groups with layouts, frames,
   semantic zoom, `ref` items; viewing, moving and simple editing; the agent
   API. First real test: an agent explaining Sagebrush's architecture to
   William on a board.
2. **Brainstorming.** Live code items on the reactive engine, ink, images,
   collaboration through sync, agents' presence.
3. **Teaching and cocalc-ai.** Presenter mode, PDF export, import of CoCalc
   boards and slides, the cocalc-ai host, replacing the old whiteboard and
   slides.

Before step 0, the notebook work in progress finishes: differential fuzzing
of the reactive notebook, then two-way widgets.

### Step 1 so far: an agent's board, viewed

`/board/?doc=URL` shows a board document (web/board/doc.ts). An agent
writes structure, not coordinates:
- notes: Markdown with math, plus a `detail` shown only when zoomed in, plus a `ref`;
- groups, laid out as a row, a column, a grid, or a graph;
- edges, labeled, or `hidden` (used only to place boxes);
- a tour of steps, each with the items to focus and a caption.

The layout measures each note as rendered (so the text fits), then places
groups bottom up. Graph layouts are layered in the Sugiyama style:
- depth-first search breaks cycles;
- layers come from the longest path;
- barycenter sweeps order each layer.

Edges between members of different groups lay out the groups that hold
them. Groups and edges are drawn on a canvas behind the notes. Far out,
group titles are drawn as map labels.

The tour (←/→, `#N` in the address) flies the camera to each step's items,
clear of the caption. Double-click flies to a box. Pinch zooms on touch screens.

`window.sagebrush.board` is the agent's handle in a browser it drives:
- `load(doc)`;
- `focus(ids)`;
- `step(n)`;
- `snapshot()`, which returns the document, the step, the camera and every placed box.

The first document is examples/sagebrush.board.json, Sagebrush's own architecture,
which `/board/` shows. web/test-board.mjs checks a document in CI:
- no boxes overlap except a group and its members;
- every note's text fits;
- math is typeset;
- every step moves the camera.

`SHOT=dir` saves screenshots of the overview and each step. The step 0 benchmark is unchanged
(pan p95 0.2 ms, zoom 3.6 ms, first paint 182 ms).

**Editing** (web/board/edit.ts, the Edit button):
- drag notes and groups;
- double-click to write a note (or a group's title), with Markdown, a detail and a link;
- double-click the background to add a note;
- shift-drag from note to note to connect them;
- Delete, and undo/redo.

Every edit changes the document, which is then laid out again. The moved
item gets a position (x, y), and so do the other members of its group and
of every enclosing group, so nothing else moves. Positioned boxes are left
out of automatic layout; Tidy forgets all the positions. Edits are kept in
this browser, per source, until Revert.

The menu downloads or opens JSON (a file can also be dropped on the page),
and starts a new board. Agents have `edit(f)` and `editing(on)`.
test-board.mjs drives all of it with the mouse, at desktop and phone sizes.

**Examples** (the menu's Examples…: the gallery's panel, boards first; the corpus's boards are also copied into dist/board/examples/ by web/build.ts, web/examples/boards.ts, and these two are generated there by scripts/board-examples.mjs):
- the architecture tour;
- *Sagebrush's source, file by file*: 301 files, 26 directories, 586 edges;
- *The integers to 10,000*: 10,000 notes, each with LaTeX.

The last two are generated at build time by scripts/board-examples.mjs.
Large boards taught the renderer three things:
- **Zoom threshold:** below zoom 0.5, text is under 7 px, so notes are drawn on the canvas there (it was 0.35).
- **Mounting budget:** new elements are built at most 4 ms and 30 elements a frame, nearest the center first, with placeholders until then.
- **Math:** KaTeX typesets a few milliseconds a frame.

Measured in headless Chromium on the integers (10,000 notes with math), frame
intervals:
- panning at zoom 0.4: p95 16.9 ms, max 21;
- panning far out: p95 17 ms;
- panning close up onto new math: p50 16.7, p95 28 ms;
- zooming all the way out and back: max about 100 ms.

The document loads in about 0.2 s. CI checks all three examples.

**Edge routing** (web/board/route.ts). Edges are orthogonal routes that
go around boxes. The method is after Excalidraw's elbow arrows
(elbowArrow.ts, MIT):
- A* over a sparse grid whose lines are the boxes' edges;
- a bend costs more than a step;
- no reversing;
- a stub out of each box.

Theirs avoid only the arrow's own two ends. Ours avoid:
- every note (and sticker);
- every group an edge doesn't belong to;
- the titles of the groups it enters.

Not pen strokes (Oct 14, 2026): an edge crosses them, as in Excalidraw and
tldraw. Strokes are annotations, often drawn over or around connections,
and going around each made detours. On a large board it also made the
search impossible: 1,000 notes, 500 edges and 5,000 strokes routed 49 of
the 500 edges in 20 s; without the strokes, all 500 in 1.8 s.
test-layout-speed.mjs checks it. A route whose search grid would pass
500,000 points is not searched (the edge stays straight), so a page cannot
run out of memory routing one.

They also keep 16 px clear, and prefer the middles of the gaps (channels).
Running along an earlier route costs 2.5 times its length. The ends that
share a side of a box are spread along it in the order their routes go,
then routed again. Each label goes on a segment where it covers no note,
no header and no other label. In a graph layout, the gaps between layers
widen to fit the labels crossing them.

The layered layout now places each node as near the middle of its
neighbors in the layer before as order and gaps allow (sweeps down and up,
an isotonic fit), so edges run straighter.

A* is guided by distance plus the bends still needed. Search buffers are
reused, and obstacles are rasterized onto the grid. The 587 edges of the
source map route in 0.65 s, in slices between frames, so the board shows
at once (0.33 s) with straight edges, routed by 1 s.

test-board.mjs checks that every routed edge is orthogonal, ends on its
boxes' borders, and goes through no other note.

**Pages and paper** (October 12). A document can have `pages`, each with its
own nodes, edges, tour and intro; without them it is one page, as before.
The page picker in the top bar (and PageUp/PageDown) moves between them;
`#p2` in the address is page 2 and `#p2-3` its step 3 (`#3` is still step 3
of page 1). The menu adds, renames and deletes pages: adding one to a board
without pages makes the board page 1. Editing, Tidy and undo work on the
page shown. examples/primes.board.json, three proofs that there are infinitely many
primes, is a page each.

**Print or save as PDF** (web/board/print.ts, the menu or Ctrl+P) lays out
sheets and opens the browser's print dialog, whose Save as PDF is the PDF
export: CoCalc users' most requested whiteboard feature.
- Every page whole on a sheet, or the tour: a sheet per step, framed as the
  camera frames it, with the caption under it (and each page's intro with
  the whole page).
- Letter or A4, landscape or portrait.
- Notes are the board's own elements, so text stays text (selectable,
  searchable) and math is KaTeX's; groups, edges, arrowheads, labels and ink
  are SVG. Nothing is a bitmap, so it is sharp at any zoom.
- Where text would be under 4 px on paper (a whole board of 10,000 notes),
  a sheet draws what the screen does far out: boxes, legible titles, and
  group titles by the map rule.

Two things Chrome's printing needed: each sheet's picture has
`contain: strict` (otherwise content positioned far outside it made extra
pages and shrank others), and very large shapes are clipped to the sheet by
hand. Agents call `print({ mode, paper, orientation, dialog: false })` to lay
out the sheets without the dialog. test-board.mjs prints every example to a
PDF in CI (CDP's Page.printToPDF) and checks its page count, its paper size,
and that each sheet's notes fit their text, with math typeset.

**Mermaid** (web/board/mermaid.ts, October 12). A Mermaid flowchart becomes
a board, which lays it out and routes its edges itself, so labels never
overlap. Excalidraw's users ask for this, and Mermaid's own layout is what
they complain about. What carries over:
- nodes with their labels and shapes, also from the `A@{ shape: ... }` syntax;
- edges, chained (`a --> b --> c`) and fanned (`a & b --> c`), with labels,
  arrowheads at either end, both ends or none, dotted and thick lines;
  `~~~` places without drawing;
- nested subgraphs as groups, with their own `direction`;
- colors from `classDef`, `class`, `:::` and `style` (dark fills lightened
  so that text stays readable);
- links from `click`, titles from the front matter, Markdown strings,
  `<br>`, `<b>`, images and math.

Notes got `shape` (drawn with CSS: rounded, stadium, cylinder, subroutine,
and polygons via clip-path) and `fit`, which makes a note as wide as its
text. Edges got `arrow` and `line`. Far out, a note without a title shows
the first line of its text, shrunk to fit.

You open a `.mmd` file, or Markdown, where each ```` ```mermaid ```` block
becomes a page titled by the heading above it. You can also paste a
diagram into *Import Mermaid…*, put it in the address (`?mermaid=`), or,
as an agent, call `fromMermaid(text)`. Undo (now also outside Edit) brings
back the board it replaced. examples/mermaid.board.json has two pages: a cell
running, with every shape and kind of line, and Mermaid's own code-flow
diagram (about 100 nodes).

web/board/test-mermaid.mjs is a differential test against Mermaid itself.
It parses every flowchart in Mermaid's end-to-end tests and docs (490 at
12.1.0) with both parsers, Mermaid's in headless Chromium, and compares:
- the nodes, by id and label;
- the edges, by ends, label and line;
- the subgraphs, by title and members.

482 agree exactly. The 6 that differ are deliberate: images are kept as
images, entities are decoded, and a `%%` comment is not a node; the other 2
are not valid Mermaid. CI runs it (at least 97% must agree).

**Editing edges, and groups' members** (October 12):
- **Edges.** In Edit, a click selects an edge, on its line or its label,
  before the group it crosses; it is drawn darker. Delete removes it.
  Double-click (or Enter) opens a panel with:
  - its label;
  - its arrowheads (at the end, both, or none);
  - its line (solid, dotted, thick);
  - ⇄ to reverse it, and Delete.
- **Groups.** A note or group let go over another group joins it; that
  group is outlined while dragging. Let go outside every group, it goes to
  the top level. Everything else stays where it is. The group it left
  closes up, and the group it joined grows around it.
- **Undo and redo** work outside Edit too.

test-board.mjs does all of this with the mouse on an imported flowchart,
at desktop and phone sizes.

**One HTML file** (web/board/export.ts, *Download as HTML*, October 12).
The whole board in one file that opens anywhere, offline: from disk, as an
email attachment, or put on any web server. It holds:
- the board page, its script, and the document (as JSON);
- with math, KaTeX: its module as text, imported from a Blob, and its
  stylesheet with the woff2 fonts as data: URLs.

The examples come to 170 KB without math and 780 KB with it. Everything
works in the file: pages, the tour, printing, editing (kept in that
browser), even exporting again, from the copies the file carries. Agents
call `exportHtml()`.

The file states its page policy in a `<meta>` (web/csp-policy.mts
`boardFilePolicy`): its own scripts by their hashes, its engine's sites, and
pictures it carries or from the https sites its pictures are at (`pictureUrls`
in export.ts: read from its texts as rendered, on every page; shown.ts says
which those are). A picture from
another site, added in the file, shows once the file is exported again. One
the policy refuses (one at an http address, say) is a line with its address in
its place, its note as tall as that needs (web/board/refused.ts). At a site a policy can't name, a board
with code (a question's check too) is downloaded with its engine in it, if the
engine can be had.
web/board/test-export-policy.mjs opens such files and checks it.

web/board/test-export.mjs exports each example, opens the file from
file:// with the network off, and checks:
- the items, the pages, and math typeset in KaTeX's own fonts;
- the PDF;
- that no request reached the network;
- that exporting again from the file gives the same bytes.

It also passed in Chrome on a Mac. Safari is not yet checked: it cannot be
automated there without enabling remote automation.

Still to do in step 1:
- shapes and frames;
- a better top-level arrangement than one column of layers.

### Step 2 begun: live code items (October 12)

A note with `code` is Python, run as a notebook's cells
are (web/board/code.ts). The engine *is* the notebook component, loaded the
first time a board has code. A notebook kept out of sight holds a cell for
each code item, in reading order. Each cell's live output element is shown
inside its item, so everything a notebook's output does works on the board:
plots, math, interacts, widgets, 3D, tracebacks. The board brings the same
semantics with it:
- the reactive scheduler and the time budget (here "always");
- page-order scoping;
- stale and error marks, and per-cell seeds.

Reading order, which is also the order code runs in, goes:
- page by page;
- within a page, by rows from top to bottom, then left to right;
- a group's items together, where the group is.

This is computed from a layout with estimated sizes, so a growing output never
reorders anything. The order is the small number on each item. A row is
the boxes whose tops lie above the middle of the row's shortest box.

- **Running.** A changed item runs when the board is laid out again, and
  then what reads it does. ▶ on an item runs it again. Deleting an item
  removes its definitions, and moving one reruns what now sees a different
  definition.
- **Editing.** In Edit, double-clicking a code item makes its code editable
  where it is. Shift+Enter (or ▶ on its toolbar) keeps the change and runs
  it. The toolbar's Code adds one at the center of the view.
- **Layout.** An item grows to hold its output: its height is measured with
  a copy of the output, again as the output changes, at most once a frame.
  The board keeps every element whose item shows the same, now mounted as
  well, so laying out again neither rebuilds nor blinks.
- **States.** An item's border shows its state: running or waiting, failed
  (an exception), error (cannot run), stale, cancelled.
- **Printing and exporting.** Printed sheets show the outputs. An exported HTML file shows code
  without running it: it carries no interpreter.
- **Agents.** `run(ids?)` and `outputs()` give each item's state and output
  as text, after what was asked for has run.

Outputs are not saved in the document. A board's code runs when it is
opened. Example: examples/live.board.json (the Collatz map).

web/board/test-code.mjs (31 checks) covers:
- the run on load and the reading order;
- outputs inside their items, and items growing to hold them;
- a change rerunning only its readers;
- failures marked;
- the editor and Shift+Enter, and ▶;
- deleting a definition;
- *Add Python code*, `run()`, and printing.

### Step 2 continued: the toolbar, and signals (October 12)

William's decisions:
- one kind of item;
- a toolbar only in Edit;
- signals for the UI.

**The toolbar** (web/board/toolbar.ts) appears only in Edit. Edit is when
you get the tools out, so View mode is as bare as before. Its tools are:
- **Note** and **Code**, added in the middle of the view, their editor open;
- **Group**, an empty one to drag notes into;
- **Connect**, a mode: tap a note, then another. This is how you connect on
  touch screens; Esc leaves the mode.
- **Page**, if chosen.

Each board keeps its own tools (`tools` in the document), as a workshop lays
out the tools of the job at hand. "⋯" chooses them, as an edit (undoable).
"Use these for new boards" makes them the person's default.

**Signals** (@preact/signals-core, MIT, about 1.6 KB) hold the UI's state:
- Edit mode;
- Connect;
- the toolbar's tools.

The Edit button, the hint, the toolbar and the board's classes follow them,
instead of each change having to remember every element that shows it. The
renderer stays imperative.

**Phones** (October 12). On a small or touch screen:
- **An item's toolbar is docked** along the bottom of the visual viewport,
  just above the keyboard (the iPhone's keyboard does not resize the page),
  and the field being written is panned into view above it (see "Editing
  in place").
- **A double tap is a double-click:** the board detects it itself, since not
  every browser makes one.
- **Undo is in the default toolbar.**
- **The top bar keeps to one line.**

Finishing a new note is one undo step with adding it, and a new note left
empty leaves no step. web/board/test-mobile.mjs (15 checks) runs an iPhone
viewport with touch events and a keyboard simulated by shrinking the
viewport, and is in CI.

**Selecting several, and alignment** (October 12), in Edit:
- shift-click adds an item to the selection, or takes it out;
- shift-drag on the background draws a rectangle selecting what it holds,
  while a plain drag still pans and a click on the background selects
  nothing;
- Ctrl+A selects everything at the top level.

Dragging one of several selected items moves them all. These all apply to
the selection:
- Delete;
- the arrow keys (Shift: 10);
- Ctrl+D, duplicating;
- copy, cut and paste: the page's own clipboard events, so no permission is
  asked. The edges among the items go along. Pasted items get new ids and
  go beside the originals, or in the middle of the view on another board.
  Pasting plain text makes a note of it.

While dragging, the moving box snaps to the edges and middles of the items in
view within 6 pixels, and guide lines show what it lines up with. Alt
turns snapping off. test-board.mjs drives all of this with the mouse.

**The toolbar's menu, and Select** (October 12, William's design). "⋯" at
the toolbar's end is a menu of every tool, each with:
- its icon and name: click it to use the tool;
- a checkbox: whether the tool is also on the toolbar.

A mode that is on but not on the toolbar shows its icon on "⋯" (↖ ⋯). Later
tools may need submenus. Which tools a board shows is a setting, not an
edit: undo neither records nor reverts it.

**Select** (↖): a drag on the background draws a rectangle selecting what it
holds, with no Shift needed. Space-drag still pans, as do the wheel and two
fingers. Select and Connect exclude each other, and Esc leaves either.

In Edit, a press on an item never starts a text selection (an old one,
which the browser would start dragging, is cleared). The board's ⋯ menu
groups its items:
- opening;
- pages and Tidy;
- printing and saving.

**One kind of item** (October 13, William's design). Every note has the
same optional parts, shown in this order and edited in it:
- title;
- text (Markdown);
- code, with its output under it;
- detail (shown when zoomed in);
- link.

A note with `code` is a code item, whatever else it has. `kind: "code"`
is gone; documents that say it still open, as notes with code. Editing
shows the parts a note has, and its toolbar offers the others ("+ code",
"+ detail", "+ link"), so a plain note stays plain. Code left empty makes
it a plain note again. The code is highlighted under a clear textarea, in
the board's language once the notebook is loaded.

**Hiding code.** `hideCode: true` shows a code item's output without its
code. `{ }` in the item's head (and on its toolbar while it is edited)
toggles it:
- in Edit it changes the board, and is undoable;
- outside Edit it shows or hides the code for this reader only, without
  changing the document.

Printing leaves out ▶ and `{ }`. test-code.mjs checks all of this (50 checks).

**Images** (October 13). A picture is another optional part of a note,
shown after its title: `image` names it, and the document's `images` gives
its size. A note that is only a picture is shown as the picture alone, and
far out the canvas draws the picture itself.
- **Storage.** The bytes are kept apart from the document, in this
  browser's IndexedDB (web/board/images.ts), named by the SHA-256 of their
  content. Undo snapshots, the saved document and layout never copy them.
  A board that leaves the browser (Download, Copy JSON, an exported HTML
  file, `portable()` for agents) carries them in `images` as data: URLs.
  Opening one takes them back in, under the names of their own content, so
  a document cannot replace another picture.
- **Sources** (cleanDoc). A PNG, JPEG, GIF or WebP `data:` URL, or an
  https: address. Nothing else, so no SVG, and a picture is only ever an
  `<img>`.
- **In.** Paste (a screenshot), drop files on the board (where they land),
  the toolbar's Image (files, or a phone's camera), or "+ Image" in a
  note's editor. A picture over 2400 pixels on a side or about 2 MB is
  scaled down and saved again as WebP (JPEG where the browser cannot write
  WebP). An animated GIF stays as it is.
- **Resizing.** In Edit, the one selected note has a handle at its bottom
  right corner. Dragging it sets the note's width: a picture keeps its
  shape, and any other note's height follows its text. It is one undo step.

web/board/test-images.mjs (27 checks, in CI) covers all of this.

**Editing in place** (October 13, William's design: the panel over an item
was "jarring"). In Edit, a double-click (a double tap, Enter, or a new
note) edits an item where it is (web/board/inplace.ts):
- **It stays.** It keeps its place, its width and its look; its parts
  become fields in its own element: the title as a title, the text as its
  Markdown (highlighted as a notebook's Markdown cells are), the code in the
  same box, highlighted, and the detail and the link when it has them. The
  field double-clicked gets the caret, where it was clicked. Far out, the
  camera first comes close enough to write in.
- **Its toolbar** floats above it (below it when there is no room; on a
  phone, docked above the keyboard): ▶ run, `{ }`, + image, + code,
  + detail, + link, color, delete. A + is shown only for a part it lacks;
  run and `{ }` only for code. Color is eight light tints and none, in the
  `color` field. A picture being edited has ✕ to take it off.
- **No Cancel.** A click outside, or Esc, leaves, keeping what was
  written; undo takes it back. A whole visit is one undo step: its runs
  (Shift+Enter keeps the change, runs it, and stays), its toolbar's changes
  and what is kept on leaving. A part left empty is taken off; a new note
  left empty is not kept, and leaves no undo step.
- **What is typed is kept meanwhile** (web/board/typing.ts), as in a
  notebook: half a second after the last key, at most two seconds after the
  first one when the typing doesn't stop, and at once as the page goes or is
  out of sight. The same for an arrow's label and the board's title, whose
  Esc puts back what they were. It goes to the document and the store, in the
  visit's one undo step; nothing is drawn, the fields and the caret are left
  alone, and what an input method is composing waits for it to end. Code
  goes to the board only when its item is left or run, or the page goes, as
  every tab that shows a board runs what it says: until then it is kept
  beside it in this browser (web/board/typed-code.ts), and is in the board at
  the next opening if the page ended before that: at once, or as soon as the
  browser has let go of that page's lock (an open page's code is left alone). It
  stays beside the board until a save that has it is written: one that is
  refused, or late as the page ends, leaves it there for the next opening.
- **While others write the same text** (web/board/shared-text.ts), what is
  typed in one visit is one change, however often it was kept: at its end,
  both texts are there. Where what is typed is in the board's text is known
  piece by piece, never looked for: where the others only added to its
  lines, theirs stay around it; else both are there whole, one after the
  other (whole lines both have, once; so is all of it where one is corrected
  to what the other says), and what they make of what is typed next
  replaces what they made of it before. What someone typed stays
  theirs, whoever wrote it back: corrected, no earlier wording of it is
  left. Once it is kept and nothing was typed in that text for three
  seconds, it is a text as any: a change made elsewhere stands, in the open
  field too, its caret at the same words, and so does its deletion; asked
  again if something is typed while its pictures or KaTeX load. Before
  that an arrow, item or page taken away meanwhile, or up to a second
  after it was left, stays if something was typed in it, and only then.
  A page that ends keeps what that takes beside the board in this browser,
  and the next opening goes on from there (web/board/open.ts), once: which
  page's save has it is known by the board's record, under the journal too
  (a save's intent has its tag).
- **The board keeps the element** while it is edited: laid out again (its
  code run, say), it is placed but not rebuilt, so its fields and output
  stay; it stays mounted wherever the camera goes. Its height follows its
  fields. Undo, or the item removed by an agent, ends editing.
- Keys and pastes in a field are the field's: no shortcut of the board's
  or the tour's sees them.

web/board/test-inplace.mjs (58 checks) does all of this with the mouse and
keyboard; test-mobile.mjs with touch, the keyboard up.

**The text as blocks** (October 13, web/board/blocks.ts). An item's text,
being edited, is a list of blocks, as in Notion, without contenteditable:
paragraphs, headings, list items, quotes, display math and fenced code.
Each is shown rendered (the board's safe Markdown renderer, and KaTeX)
until it is clicked; then it is its own Markdown, in a clear textarea over
its highlighted copy, where it was. Blocks are laid out exactly as the
whole text is shown, so nothing moves when editing starts, and a
double-click lands in the block, at the place, it was on.
- **Enter** at the end of a block starts another (after a list item, the
  next item; Enter on an empty item ends the list); Shift+Enter, or Enter
  elsewhere, is a new line. In fenced code or display math, Enter is a new
  line until it is closed.
- **Backspace** at the start joins a block to the one before (its marker
  dropped); in the first block it takes the marker off (a heading, an item
  or a quote becomes a paragraph). **Delete** at the end joins the next.
- **The arrows** cross from block to block, keeping the caret's column
  (found from the highlighted copy's line boxes).
- **What a block is follows its Markdown:** "# " at its start makes it a
  heading as it is typed (its field grows to the heading's size).
- **A paste is text**, never HTML; text with blank lines becomes several
  blocks once the block is left.
- **The Markdown stays the document:** blocks are cut from it with the space
  between them and joined back exactly (a text left unchanged comes back
  byte for byte).

It takes the Markdown renderer and the typesetter from its host and knows
nothing of the board; the notebook's Markdown cells use it too (October 13:
a rendered cell double-clicked shows its blocks where its text was, and the
cell's textarea stays the document, written to and followed by the blocks;
the notebook's own keys, Shift+Enter, Esc, and ↑ and ↓ out of the cell, come
first: `onKey`, `onEdge`). Its stylesheet, web/board/blocks.css, goes in the
page once; each host sets its own spacing and headings' sizes.
web/test-notebook-blocks.mjs (26 checks).
web/board/test-blocks.mjs (38 checks) drives it with the keyboard;
test-mobile.mjs taps from block to block.

**TimeTravel** (October 13, web/board/history.ts). Every change kept is a
version: an edit, a drag when it ends (never while it moves), an undo, an
agent's edit. They are patchflow patches, as the notebook's history is (its
generic part is web/notebook/patch-history.js, shared by both), kept in
this browser's IndexedDB in a database of the board's own
(`sagebrush-board-history`), so a notebook's history is never touched. A
board is records keyed by (type, page, id): the document, each page, each
item (note or group: its parent, its place among its siblings, its fields)
and each edge. Text fields are string columns, patched character by
character, and a changed record is patched in place, so moving an item is a
patch of its x and y (a few hundred bytes), and typing a letter is one too.
Not recorded: the format's name and version, and the toolbar's tools (a
setting, as for undo). patchflow (170 kB) is loaded with the
sagebrush-history.js bundle the first time it is needed: the first edit, or
TimeTravel.

The ⋯ menu's **TimeTravel…** shows a bar at the bottom: a slider over the
versions (the newest at the right), when the one shown was kept, **Revert**,
and **✕** (or Esc). Moving the slider shows that version, read only: Edit is
off, its code is shown and not run (no ▶, no outputs: they are the board's
as it is now), and its pages can be turned. Revert makes the board that
version again, as an edit: undoable, and a version itself. Agents call
`versions()` and `version(i)`. An exported HTML file has no TimeTravel.
web/board/test-history.mjs (34 checks).

A version is recorded once its edit is drawn (in order; at once when the
history is read, and when the page goes out of sight or away), and made at
once from the board's records (patchflow's `withRecords`), not one record at
a time, which remade the document's indexes for each (October 14,
test-history-speed.mjs and test-history-order.mjs). **A known cost for very
large boards:** patchflow's own commit still applies a patch record by
record (its graph's `applyPatchBatch`, under immer). On a board of 4,000
items, a version where every item's record changed (an item removed near
the start, so every later item's place changed) takes about 1.9 s, after
the edit is drawn; an ordinary edit's takes about 0.25 s, and the first
version (the whole board) 0.6 s. Making that faster is patchflow's to do.

**CoCalc whiteboards** (October 13, web/board/cocalc.ts). Sagebrush
boards replace CoCalc's whiteboard, so a CoCalc `.board` (or `.slides`)
file opens as a board: one way, with no shared schema and nothing going
back. Open…, a dropped file or `?doc=` take it; it is a syncdb file, one
JSON element a line.
- Pages (`type: "page"`, by `data.pos`; in the oldest files, `page`
  numbers) become pages, unless there is one.
- Notes, texts and code cells become notes at their places and widths
  (their heights follow their text): a note keeps its color (CoCalc's
  yellow if it had none), a code cell its code and hidden input; a Sage
  kernel makes the board Sage. Outputs are not kept.
- Frames become groups holding what is inside them, frames within frames
  groups within groups. A group fits what it holds, so the notes stay where
  they were and a frame's own size is not kept.
- Edges between two of these become edges.
- Before CoCalc's schema version 1, Markdown escaped `\(`, `\)`, `\[` and
  `\]`, which were not math: they are unescaped, as CoCalc's migration does.
- What a board has nothing like yet (pen strokes, icons, timers,
  stopwatches, chats, terminals, speaker notes, slides' backgrounds, hidden
  elements, and edges to them) is left out, and the caption says what was,
  until the next edit.

web/board/test-cocalc.mjs (19 checks) opens a current board and an old one.

**One package, two hosts** (October 13, web/board/mount.ts). A board is
mounted in an element by its host: `mountBoard(element, host)`. Everything
that depends on where the board lives is the host's:
- the store: where the document comes from, where its edits go, and Revert;
- pictures' bytes;
- the code items' engine (and so the kernel: the runner, or another);
- KaTeX;
- TimeTravel's history;
- the address, the title, the home link, the examples, and Download as HTML.

What a host does not give is not offered. With no engine, code shows as
text; with no history, there is no TimeTravel. The board's parts (the top
bar, its menu, the tour's caption, TimeTravel's bar, the dialogs) are
built in the element and positioned within it, and its stylesheet
(board.css) is put in the page once. sagebrush.space's page (page.ts) is
one host: localStorage and IndexedDB, the runner, sagebrush-math.js,
sagebrush-history.js. `destroy()` unmounts a board, and its listeners.
packages/sagebrush-board builds it as `@sagemathinc/sagebrush-board` (one ES
module and its types; not published yet). Its test mounts two boards side
by side with a host of its own. CoCalc is to be the next host.

**Math in titles.** A title's `$...$` and `\(...\)` are typeset with
KaTeX, as in Markdown; the title is built as text and math elements, never
from markup. Far out, on the canvas and on printed group labels, a title's
math is its TeX.

## Open questions

- Completion in the board's code editor, as the notebook's.
- Whether outputs should be saved in the document (as .ipynb does), so a
  board opens with them and an exported file shows them.
- Sync in cocalc-ai: through its own collaborative documents or through the
  board's merge.
- The file extension (`.board`?).

## Decisions

- **Code items** (William, October 12: "yes - proceed"): reading order by
  position only, with no manual numbering; Python only in the first slice.

- **Pages** (William, October 12): boards have pages, as CoCalc's do, where
  each slide is a whiteboard page. PDF export first, since it was the most
  common complaint about CoCalc's whiteboard.
- **Both hosts** (William, October 11): boards ultimately ship in both
  sagebrush.space and cocalc-ai, replacing CoCalc's whiteboard and slides.
- **First use case** (William, October 11): brainstorming, meaning research
  and collaboration with agents, together with agents explaining things to
  people. Teaching and presentations are the business case and come next.
