import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

const cli = __dirname + "/../src/cli.js";

function sage(input: string): string {
  const result = spawnSync(process.execPath, [cli, "--sage", "-c", input], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

// Expected output from Sage 10.10.
test("tour_advanced:045 resolves the new curve before reading its rank", () => {
  assert.equal(sage(`
E = EllipticCurve("389a")
print(E.rank())
E = EllipticCurve("5077a")
print(E.rank())
print(E.cremona_label(), E.a_invariants(), E.torsion_order())
print(E == EllipticCurve("5077a1") == EllipticCurve([0, 0, 1, -7, 6]))
`), "2\n3\n5077a1 (0, 0, 1, -7, 6) 1\nTrue\n");
});

test("tour_plotting:027 keeps all contour bands and lines in one primitive", () => {
  assert.equal(sage(`
print(contour_plot(lambda x, y: cos(x*y), (-4, 4), (-4, 4)))
for fill in (True, False):
    G = contour_plot(lambda x, y: x*y, (-2, 2), (-3, 3), plot_points=(5, 8),
                     contours=[-1, 0, 1], fill=fill)
    box = G.get_minmax_data()
    print(len(G), G[0], tuple(box[k] for k in ('xmin', 'xmax', 'ymin', 'ymax')))
    print(len(G + point((0, 0))))
`), "Graphics object consisting of 1 graphics primitive\n" +
    "1 ContourPlot defined by a 8 x 5 data grid (-2.0, 2.0, -3.0, 3.0)\n2\n".repeat(2));
});

test("tour_groups:002 shows canonical permutation generators", () => {
  assert.equal(sage(`
gens = ['(1,2,3)(4,5)', '(3,4)']
print(PermutationGroup(gens))
gens += ['()', '(3,4)']
print(tuple(PermutationGroup(gens).gens()))
print(tuple(PermutationGroup(gens, canonicalize=False).gens()))
`), "Permutation Group with generators [(3,4), (1,2,3)(4,5)]\n" +
    "((), (3,4), (1,2,3)(4,5))\n((1,2,3)(4,5), (3,4), (), (3,4))\n");
});

test("tour_groups:008 writes the canonical generators in LaTeX", () => {
  assert.equal(sage("print(latex(PermutationGroup(['(1,2,3)(4,5)', '(3,4)'])))"),
    "\\langle (3,4), (1,2,3)(4,5) \\rangle\n");
});

test("programming:084 writes set elements as LaTeX mathematics", () => {
  assert.equal(sage("print(latex(Set([1, 1, 1, 2/3]))); print(latex(Set([])))"),
    "\\left\\{1, \\frac{2}{3}\\right\\}\n\\left\\{\\right\\}\n");
});

test("tour_algebra:050 orders cosine terms with scaled arguments first", () => {
  assert.equal(sage(`
s, t = var('s t')
print(inverse_laplace((3*s^3 + 9*s)/(s^4 + 5*s^2 + 4), s, t))
print(cos(t) + cos(t/2) + cos(3*t) + cos(2*t))
`), "cos(2*t) + 2*cos(t)\ncos(3*t) + cos(2*t) + cos(1/2*t) + cos(t)\n");
});

test("tour_algebra:051 keeps the scaled cosine first with a negative coefficient", () => {
  assert.equal(sage(`
s, t = var('s t')
print(inverse_laplace((3*s^3 + 15*s)/(s^4 + 5*s^2 + 4), s, t))
`), "-cos(2*t) + 4*cos(t)\n");
});

for (const [id, alias] of [
  ["interactive_shell:002", "quit"],
  ["interactive_shell:092", "quit"],
  ["interactive_shell:111", "quit"],
  ["exit alias", "exit"],
]) {
  test(`${id} exits the quiet Sage prompt`, () => {
    const result = spawnSync(process.execPath, [cli, "--sage", "-q", "-i"], {
      encoding: "utf8",
      input: `print(17)\n${alias}\nprint("after exit")\n`,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /sage: 17\r?\nsage: $/);
  });
}

for (const alias of ["quit", "exit"]) {
  test(`a rebound Sage ${alias} displays its value and the session continues`, () => {
    const result = spawnSync(process.execPath, [cli, "--sage", "-q", "-i"], {
      encoding: "utf8",
      input: `globals().update(${alias}=42)\n${alias}\n1+1\ndel ${alias}\n${alias}\nprint("after exit")\n`,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "sage: sage: 42\nsage: 2\nsage: sage: ");
  });
}

test("filled contours leave the four frame edges visible above the fill", () => {
  // Sage 10.10 reports four visible spines at zorder 2.5 above its contour fill at 1.
  const [filled, lines] = sage(`
for fill in (True, False):
    G = contour_plot(lambda x,y: x*y, (-2,2), (-3,3), plot_points=5,
                     contours=[-1,0,1], fill=fill, frame=True, axes=True)
    print(G._svg())
`).trim().split("\n");
  const box = /data-box="([^"]+)"/.exec(filled)?.[1].split(" ");
  assert.equal(box?.length, 4);
  const [x, y, w, h] = box!;
  const frame = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="currentColor"`;
  const fill = filled.lastIndexOf('fill-rule="evenodd"');
  assert.ok(fill >= 0, "the filled bands must be drawn");
  assert.ok(filled.lastIndexOf(frame) > fill, "the frame must follow the filled bands");
  assert.ok(lines.includes(frame), "line-only contours keep the frame");
  assert.equal(lines.indexOf(frame), lines.lastIndexOf(frame), "line-only contours draw a single frame");
});
