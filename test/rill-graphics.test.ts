import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// Base graphics as drawn (lib/_rill/graphics.py): what the corpus can't see, the page the host is shown. Each
// annotation reaches the SVG (its text in the drawing, its kind in the description), a layout's plots are panels of
// one page, and curve() reserves its points before it builds them (design/rill.md §8.5).
const CLI = join(__dirname, "..", "src", "cli.js");

function run(py: string) {
  const r = spawnSync(process.execPath, [CLI, "-c", py], { encoding: "utf8", timeout: 300000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop()!);
}

const SHOW = `
import json, _rill, _graphics
shown = []
_graphics.host_display = lambda o: shown.append(o._repr_mimebundle_())
_rill.host_shows_figures()
s = _rill.session(); s.write_out = lambda t: None
def figures(src):
    shown.clear()
    assert _rill.run_cell(src) == 0, _rill.cell_error()
    return [(b["image/svg+xml"], b["text/plain"]) for b in shown]
`;

test("R graphics: every annotation reaches the page the host is shown", () => {
  const got = run(SHOW + `
svg, desc = figures('plot(1:3); text(2, 2, "UNIQTEXT"); mtext("UNIQMTEXT", adj = 0); axis(1, at = 2, labels = "UNIQAXISONE"); axis(2, at = 2, labels = "UNIQAXISTWO"); axis(3, at = 2, labels = "UNIQAXISTHREE"); title(sub = "UNIQSUB"); rect(1, 1, 2, 2); polygon(c(1, 2, 2), c(1, 1, 2), col = "red"); segments(1, 1, 3, 3); arrows(1, 3, 3, 1)')[0]
print(json.dumps({"svg": svg, "desc": desc}))
`);
  for (const word of ["UNIQTEXT", "UNIQMTEXT", "UNIQAXISONE", "UNIQAXISTWO", "UNIQAXISTHREE", "UNIQSUB"]) assert.ok(got.svg.includes(word), word);
  // (the description names the first items and counts the rest: the rectangle, then the polygon, segments and arrow)
  assert.match(got.desc, /text "UNIQSUB", 1 bars, 3 more;/, got.desc);
});

test("R graphics: par(mfrow) puts the plots on one page, a new page once it is full", () => {
  const got = run(SHOW + `
pages = figures("par(mfrow = c(1, 2)); plot(1:2); plot(2:3); plot(3:4)")
print(json.dumps([d for _, d in pages]))
`);
  assert.equal(got.length, 2, JSON.stringify(got));
  assert.match(got[0], /^Figure with 2 plots/);
  assert.match(got[1], /^Plot/);
});

test("R graphics: curve() reserves its points before building them; refused, nothing is held", () => {
  const got = run(SHOW + `
from _rill import mem
mem.SMALL_BYTES = 0
assert _rill.run_cell("f <- function(x) x") == 0
# (2 MB: room for each cell's parse and a small curve, not for 150001 points' (about 38 MB); so the refusal is
# curve's own, and the small curve shows the cell itself was admitted)
mem._allowance = lambda: (2_000_000 - mem.open_bytes(), None)
out = []
for src in ("length(curve(f, 0, 1, n = 11L)$x)", "length(curve(f, 0, 1, n = 150001L)$x)", "length(curve(f, 0, 1, n = 11L)$x)"):
    st = _rill.run_cell(src)
    err = _rill.cell_error()
    out.append([st, (err[0] if err else "")[:22], mem.open_bytes()])
print(json.dumps(out))
`);
  // (admitted, refused with R's allocation error, admitted again: nothing held after the refusal)
  assert.deepEqual(got, [[0, "", 0], [1, "cannot allocate vector", 0], [0, "", 0]]);
});
