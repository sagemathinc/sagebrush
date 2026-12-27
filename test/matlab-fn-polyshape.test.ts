import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/geometry_polyshape.py, _polyclip.py and _polyplot.py.  The numbers expected are worked out by hand from the
// figures' coordinates, or from the formulas named.
const CLI = __dirname + "/../src/cli.js";
const matlab = (code: string, args: string[] = []) => {
  const r = spawnSync(process.execPath, [CLI, ...args, "--matlab"], { input: code + "\n", encoding: "utf8", timeout: 300000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return { out: r.stdout, err: r.stderr };
};
// (each line of code and the lines it prints, all in one run)
const check = (cases: [string, string][]) => {
  const { out } = matlab(cases.map(([c], i) => `disp('#${i}')\n${c}`).join("\n"));
  const got = out.split(/^#\d+\n/m).slice(1);
  cases.forEach(([c, want], i) => assert.equal(got[i], want, c));
};
const T = "function t(f)\ntry, f(); disp('no error'), catch e, disp(e.message), end\nend\n";
const HOLED = "h = polyshape({[0 0 6 6], [1 1 3 3]}, {[0 5 5 0], [1 2 2 1]});";

test("polyshape: vertices clockwise from the first, holes counterclockwise, nesting, collinear and repeated points", () => {
  check([
    ["p = polyshape([1 5 5 1], [0 0 3 3]); disp(p.Vertices)", "     1     0\n     1     3\n     5     3\n     5     0\n"],
    [HOLED + " disp(h.Vertices(6:end, :)); disp([h.NumRegions h.NumHoles])", "     1     1\n     3     1\n     3     2\n     1     2\n     1     1\n"],
    ["p = polyshape([0 0 9 9 NaN 1 1 8 8 NaN 2 2 7 7], [0 9 9 0 NaN 1 8 8 1 NaN 2 7 7 2]); disp([p.NumRegions p.NumHoles area(p)])", "     2     1    57\n"],
    ["p = polyshape([0 2 4 4 0 0], [0 0 0 2 2 0]); disp(p.Vertices)", "     0     0\n     0     2\n     4     2\n     4     0\n"],
    ["p = polyshape([0 2 4 4 0], [0 0 0 2 2], KeepCollinearPoints=true); disp(numsides(p)); disp(numsides(simplify(p))); disp(numsides(simplify(p, KeepCollinearPoints=false)))", "     5\n     5\n     4\n"],
    ["p = polyshape(int8([0 0 100 100]), int8([0 100 100 0])); disp(class(p.Vertices)); disp(area(p))", "double\n       10000\n"],
    ["t = linspace(0, 2*pi, 13); p = polyshape(cos(t), sin(t)); disp(numsides(p))", "    12\n"],
    ["p = polyshape(); disp(size(p.Vertices)); disp([p.NumRegions area(p) perimeter(p) numsides(p) isempty(p)])", "     0     2\n     0     0     0     0     0\n"],
    ["p = polyshape([0 3 6], [0 0 0]); disp(size(p.Vertices))", "     0     2\n"],
    ["p = polyshape([0 0 4 4 NaN 1 3 3 1], [0 4 4 0 NaN 1 1 3 3], SolidBoundaryOrientation=\"cw\"); disp([p.NumHoles area(p)])", "     1    12\n"],
    ["p = polyshape([0 0 4 4], [0 4 4 0], SolidBoundaryOrientation=\"ccw\", Simplify=false); disp(ishole(p))", "   1\n"],
  ]);
});

test("polyshape: boundaries that cross, with the warning; Simplify=false and issimplified", () => {
  const r = matlab("p = polyshape([0 4 4 0], [0 4 0 4]); disp([p.NumRegions area(p)]); disp(p.Vertices)");
  assert.equal(r.out, "     2     8\n     0     0\n     0     4\n     2     2\n   NaN   NaN\n     4     4\n     4     0\n     2     2\n");
  assert.match(r.err, /^Warning: Polyshape has nearly duplicate vertices/);
  assert.equal(matlab("p = polyshape([0 0 4 4], [0 4 4 0]);").err, "");
  // (the pentagram's middle is gone around twice)
  check([
    ["k = [1 3 5 2 4]; w = warning('off', 'all'); p = polyshape(cosd(90 + 72*k), sind(90 + 72*k)); warning(w); disp(p.NumRegions); disp(isinterior(p, 0, 0))", "     5\n   0\n"],
    ["p = polyshape([0 4 4 0], [0 4 0 4], Simplify=false); disp([area(p) numsides(p) p.NumRegions issimplified(p) issimplified(simplify(p))])", "     0     4     1     0     1\n"],
    ["p = polyshape([0 0 2 2 NaN 1 1 3 3], [0 2 2 0 NaN 1 3 3 1], Simplify=false); disp(numboundaries(p)); try, area(p), catch e, disp(e.message(1:20)), end", "     2\npolyshape: which bou\n"],
  ]);
});

test("polyshape: the display, arrays of them, equality, dots", () => {
  check([
    ["p = polyshape([0 0 4], [0 3 0])", "\np = \n\n  polyshape with properties:\n\n      Vertices: [3×2 double]\n    NumRegions: 1\n      NumHoles: 0\n\n"],
    ["p = polyshape()", "\np = \n\n  polyshape with properties:\n\n      Vertices: [0×2 double]\n    NumRegions: 0\n      NumHoles: 0\n\n"],
    ["p = polyshape([0 0 4], [0 3 0]); v = [p; p]", "\nv = \n\n  2×1 polyshape array with properties:\n\n    Vertices\n    NumRegions\n    NumHoles\n\n"],
    ["disp(size([v; v]')); disp(size(repmat(v, 1, 3))); disp(size(reshape([v; v], 2, 2))); disp(v(2).NumRegions)", "     1     4\n     2     3\n     2     2\n     1\n"],
    ["v(4) = scale(p, 2); disp(size(v)); disp(area(v)'); v(1) = []; disp(numel(v)); disp(arrayfun(@(q) area(q), v)')", "     4     1\n     6     6     0    24\n     3\n     6     0    24\n"],
    ["disp([isequal(p, p) isequal(p, scale(p, 2)) isequal(p, 1)]); c = {p}; disp(c{1}.area); s.q = p; disp(s.q.Vertices(2, :))", "   1   0   0\n     6\n     0     3\n"],
  ]);
});

test("polyshape: area, perimeter, centroid, bounding box, sides and holes, of boundaries and of arrays", () => {
  check([
    [HOLED + " disp([area(h) perimeter(h) numsides(h) numboundaries(h)]); disp(area(h, [2; 1])'); disp(perimeter(h, 2)); disp(ishole(h)')", "    28    28     8     2\n    -2    30\n     6\n   0   1\n"],
    // (30 at (3, 2.5) less 2 at (2, 1.5))
    ["[x, y] = centroid(h); fprintf('%.15g %.15g\\n', x - 86/28, y - 72/28); [x, y] = centroid(h, [1 2]); disp([x y])", "0 0\n    3.0000    2.5000\n    2.0000    1.5000\n"],
    ["[x, y] = boundingbox([h translate(h, 3, -1)]); disp([x y]); [x, y] = boundingbox(h, 2); disp([x y])", "     0     9    -1     5\n     1     3     1     2\n"],
    ["p = polyshape([.1 .1 .3 .3], [.1 .4 .4 .1]); disp(size(area([p p; p p]))); x = centroid([p; p]); disp(size(x))", "     2     2\n     2     1\n"],
    ["[x, y] = boundary(h, 2); disp([x y]); disp(numel(boundary(h)))", "     1     1\n     3     1\n     3     2\n     1     2\n     1     1\n    11\n"],
  ]);
});

test("polyshape: union, intersect, subtract and xor, with each vertex's source", () => {
  const two = "a = polyshape([0 0 4 4], [4 0 0 4]); b = translate(a, 1, 2);";
  check([
    [two + " [p, s, k] = union(a, b); disp([p.Vertices s k])", "     0     4     1     1\n     1     4     0     0\n     1     6     2     1\n     5     6     2     2\n     5     2     2     3\n     4     2     0     0\n     4     0     1     3\n     0     0     1     4\n"],
    ["[p, s, k] = intersect(a, b); disp([p.Vertices s k])", "     4     4     1     2\n     4     2     0     0\n     1     2     2     4\n     1     4     0     0\n"],
    ["[p, s, k] = subtract(a, b); disp([p.Vertices s k])", "     0     4     1     1\n     1     4     0     0\n     1     2     2     4\n     4     2     0     0\n     4     0     1     3\n     0     0     1     4\n"],
    ["p = xor(a, b); disp([p.NumRegions p.NumHoles area(p) numsides(p)])", "     2     0    20    12\n"],
    ["disp([area(union([a b])) area(intersect([a b translate(a, 2, 3)]))]); disp(size(subtract([a b a], [a; b]))); disp(area(subtract([a b], a)))", "    26     2\n     2     3\n     0    10\n"],
    // (side by side: one region; a hole filled; a corner in common: two regions)
    ["disp(union(a, translate(a, 4, 0)).Vertices)", "     0     4\n     8     4\n     8     0\n     0     0\n"],
    ["p = union(a, translate(a, 4, 4)); disp([p.NumRegions p.NumHoles]); c = scale(a, .5, [2 2]); p = subtract(a, c); disp([p.NumHoles area(p) union(p, c).NumHoles])", "     2     0\n     1    12     0\n"],
    // (steps of 0.1 that doubles don't hold: still no slivers)
    ["p = polyshape([0 0 .1 .1], [0 1 1 0]); q = p; for k = 1:9, q = union(q, translate(p, k*.1, 0)); end, disp([q.NumRegions numsides(q)])", "     1     4\n"],
    ["disp([area(union(a, polyshape())) area(intersect(a, polyshape())) area(subtract(a, a))])", "    16     0     0\n"],
  ]);
});

test("polyshape: intersect with a line, overlaps, isinterior and nearestvertex", () => {
  check([
    [HOLED + " [i, o] = intersect(h, [-1 1.5; 7 1.5]); disp(i); disp(o)", "         0    1.5000\n    1.0000    1.5000\n       NaN       NaN\n    3.0000    1.5000\n    6.0000    1.5000\n   -1.0000    1.5000\n         0    1.5000\n       NaN       NaN\n    1.0000    1.5000\n    3.0000    1.5000\n       NaN       NaN\n    6.0000    1.5000\n    7.0000    1.5000\n"],
    ["a = polyshape([0 0 2 2], [0 2 2 0]); disp(overlaps([a translate(a, 1, 1) translate(a, 2, 2)])); disp(overlaps(a, scale(a, .5, [1 1])))", "   1   1   0\n   1   1   1\n   0   1   1\n   1\n"],
    ["[i, o] = isinterior(h, [0 1 2 4 9 NaN Inf], [0 1.5 1.5 4 0 1 1]); disp([i o]')", "   1   1   0   1   0   0   0\n   1   1   0   0   0   0   0\n"],
    // (0.1*3 is above 0.3: just outside)
    ["p = polyshape([0 0 1 1], [0 .3 .3 0]); disp(isinterior(p, [.5 .3; .5 .1*3])')", "   1   0\n"],
    ["[v, b, k] = nearestvertex(h, [2.8 5.9; 1.9 4.9]'); disp([v b k])", "     8     2     3\n     3     1     3\n"],
    ["i = isinterior(h, 5, 4); disp(class(i)); disp(i)", "logical\n   1\n"],
  ]);
});

test("polyshape: regions, holes, rmholes, rmboundary, addboundary, sorting, moving", () => {
  check([
    ["p = polyshape([0 0 9 9 NaN 1 1 8 8 NaN 2 2 7 7], [0 9 9 0 NaN 1 8 8 1 NaN 2 7 7 2]); r = regions(p); disp(size(r)); disp(area(r)'); disp([r(1).NumHoles r(2).NumHoles])", "     2     1\n    32    25\n     1     0\n"],
    ["q = holes(p); disp(area(q)); try, rmholes(p), catch e, disp(e.message(1:8)), end; q = rmboundary(p, 1); disp([q.NumHoles area(q)])", "    49\nrmholes:\n     1    24\n"],
    ["disp(area(regions(sortregions(p, 'area', 'ascend')))'); q = sortboundaries(p, 'perimeter', 'ascend'); disp(perimeter(q, 1:3)'); disp(ishole(q)')", "    25    32\n    20    28    36\n   0   1   0\n"],
    ["p = polyshape([0 0 1 NaN 5 5 7], [0 1 0 NaN 0 2 0]); q = sortboundaries(p, 'centroid', 'ascend', ReferencePoint=[9 0]); disp(area(q, 1))", "     2\n"],
    ["p = polyshape([0 0 1 1], [0 2 2 0]); disp(rotate(p, 90).Vertices); disp(rotate(p, -90, [1 0]).Vertices); disp(scale(p, [3 .5]).Vertices)", "     0     0\n    -2     0\n    -2     1\n     0     1\n     1     1\n     3     1\n     3     0\n     1     0\n     0     0\n     0     1\n     3     1\n     3     0\n"],
    ["disp(convhull(polyshape([0 0 1 4 4], [0 4 1 4 0])).Vertices); q = addboundary(p, {[4 4 5], [6 6 7]}, {[0 1 0], [0 1 0]}); disp([q.NumRegions area(q)])", "     0     0\n     0     4\n     4     4\n     4     0\n     3     3\n"],
    // (six triangles and such that touch at points which doubles hold only nearly: none is inside another)
    ["w = warning('off', 'all'); p = polyshape({[1 0 1 4 6], [4 1 2], [3 6 3 5 2]}, {[6 5 1 1 2], [5 4 5], [6 5 5 1 5]}); warning(w); q = polyshape(p.Vertices, Simplify=false); disp([p.NumHoles, q.NumHoles, abs(area(q) - area(p)) < 1e-12])", "     0     0     1\n"],
  ]);
});

test("nsidedpoly and turningdist: for a square and a regular n-gon sqrt((pi/2)^2 - (2*pi/n)^2)/sqrt(12) when 4 divides n", () => {
  check([
    ["disp(nsidedpoly(4, SideLength=2, Center=[3 0]).Vertices); p = nsidedpoly(6); disp(p.Vertices(2, :)); disp(numsides(nsidedpoly(7)))", "     2    -1\n     2     1\n     4     1\n     4    -1\n    -1     0\n     7\n"],
    ["for n = [3 5 8], p = nsidedpoly(n, Radius=2); fprintf('%d', abs(area(p) - 2*n*sind(360/n)) < 1e-14, abs(perimeter(nsidedpoly(n, SideLength=3)) - 3*n) < 1e-13); end, fprintf('\\n')", "111111\n"],
    ["a = nsidedpoly(4); d = turningdist(a, nsidedpoly(12)); disp(abs(d - sqrt((pi/2)^2 - (pi/6)^2)/sqrt(12)) < 1e-14); disp(turningdist([a rotate(scale(a, 3), 17)]))", "   1\n     0     0\n     0     0\n"],
  ]);
});

test("polybuffer: circles, lines and polyshapes, round, square and miter", () => {
  check([
    ["p = polybuffer([0 0; 5 0; 5.5 0], 'points', 1); disp(p.NumRegions); disp(isinterior(p, [6.5 .999 1.001; 0 0 0]')')", "     2\n   1   1   0\n"],
    // (4 by 2 and a circle; the area of a 180-gon in the unit circle is 90*sind(2))
    ["p = polybuffer([0 0; 4 0], 'lines', 1); disp(abs(area(p) - 8 - 90*sind(2)) < 1e-12)", "   1\n"],
    ["p = polybuffer([0 0; 4 0; 4 4; 0 4; 0 0], 'lines', 1, JointType='miter'); disp([area(p) p.NumHoles numsides(p)])", "    32     1     8\n"],
    [HOLED + " p = polybuffer(h, .25, JointType='miter'); disp([area(p) - 6.5*5.5 + 1.5*.5, p.NumHoles]); p = polybuffer(h, -.25); disp(p.NumHoles)", "     0     1\n     1\n"],
    ["a = polyshape([0 0 4 4], [0 4 4 0]); disp(area(polybuffer(a, -1))); disp(polybuffer(a, -2).NumRegions); disp(abs(area(polybuffer(a, 1)) - 32 - 90*sind(2)) < 1e-12); disp(isequal(polybuffer(a, 0), a))", "     4\n     0\n   1\n   1\n"],
    // (square: at a right angle each corner of the grown square loses a triangle with legs 2 - sqrt(2))
    ["p = polybuffer(a, 1, JointType='square'); disp(numsides(p)); disp(abs(area(p) - 36 + 2*(2 - sqrt(2))^2) < 1e-13)", "     8\n   1\n"],
  ]);
});

test("polyshape: what is refused, in words", () => {
  const { out } = matlab(T + [
    "polyshape([1 2], [3 4])", "polyshape([1 2 3], [1 2])", "polyshape([1 2 Inf], [1 2 3])", "polyshape([1 2i 3], [1 2 3])", "polyshape(ones(3))", "polyshape([1 NaN 3], [1 2 3])",
    "polyshape([1 2 3], [1 2 4], Foo=1)", "nsidedpoly(2)", "nsidedpoly(5, Radius=1, SideLength=1)", "area(nsidedpoly(3), 2)", "area([nsidedpoly(3) nsidedpoly(3)], 1)", "scale(nsidedpoly(3), -1)",
    "union(nsidedpoly(3), nsidedpoly(3), Simplify=false)", "rmslivers(nsidedpoly(3), .1)", "centroid(polyshape())", "nsidedpoly(3) + 1", "polybuffer([0 0; 1 1], 'points', -1)", "turningdist(polyshape(), nsidedpoly(3))",
    "overlaps([nsidedpoly(3) nsidedpoly(3)], [nsidedpoly(3) nsidedpoly(3) nsidedpoly(3)])", "translate(nsidedpoly(3))",
  ].map((c) => `t(@() ${c})`).join("\n") + "\ntry, convhull([1 2]), catch e, disp(e.message), end\n");
  assert.deepEqual(out.trimEnd().split("\n").map((l) => l.slice(0, 60)), [
    "polyshape: a boundary needs at least three points.", "polyshape: x and y must have the same length.", "polyshape: the coordinates must be finite.", "polyshape: x must be real.",
    "polyshape: the points must be a matrix with two columns.", "polyshape: NaN must be in both coordinates of a point.", "polyshape: there is no option Foo.",
    "nsidedpoly: the number of sides must be a whole number greate", "nsidedpoly: Radius and SideLength can't be given together.", "area: the boundary numbers must be whole numbers from 1 to th",
    "area: the polyshape must be a scalar.", "scale: the factors must be positive.", "union: Simplify=false is not supported in Sagebrush.", "rmslivers is not supported in Sagebrush: its documentation d",
    "centroid: the centroid of a polyshape without area is not su", "Operator '+' is not supported for operands of type 'polyshap", "polybuffer: the distance must be a positive finite scalar.",
    "turningdist: a polyshape with several boundaries, with none,", "overlaps: the polyshape arrays have incompatible sizes.", "translate: after the polyshape come a row of two distances, ",
    "Unrecognized function or variable 'convhull'.",
  ].map((l) => l.slice(0, 60)));
});

test("polyshape: plot makes a Polygon for each element, drawn with its holes open", () => {
  const dir = mkdtempSync(join(tmpdir(), "polyshape-"));
  try {
    const { out } = matlab(HOLED + "\nk = plot([h translate(h, 7, 0)]);\ndisp(size(k)); disp(k(2).FaceAlpha); disp(xlim); k(1).LineStyle = '--'; k(1).FaceColor = 'none'; disp(class(k(1).Shape))\ntry, k(1).FaceAlpha = 2; catch e, disp(e.message), end", ["--figures", dir]);
    assert.match(out, /^ {5}1 {5}2\n {4}0\.3500\n {5}0 {4}14\npolyshape\nFaceAlpha must be a number from 0 to 1\.\n/);
    const paths = readFileSync(join(dir, "figure-1.svg"), "utf8").match(/<path [^>]*fill-rule="evenodd"[^>]*>/g) ?? [];
    assert.equal(paths.length, 2);
    for (const p of paths) assert.equal(p.match(/Z/g)?.length, 2);
    assert.match(paths[0], /fill="none".*stroke-dasharray/);
    assert.match(paths[1], /fill-opacity="0\.35"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("polyshape: every empty polyshape equals polyshape(), and a boundary can be added to it", () => {
  check([
    ["e = polyshape(); q = polyshape([0 0 2], [0 2 0]); disp(area(addboundary(e, [0 0 2], [0 2 0]))); disp(area(union(e, q)))", "     2\n     2\n"],
    ["disp([isequal(e, translate(e, 0, 0)) isequal(subtract(q, q), e) isequal(xor(q, q), e) isequal(intersect(q, translate(q, 9, 9)), e) isequal(rmboundary(q, 1), e) isequal(simplify(e), e) isequal(q, e)])",
      "   1   1   1   1   1   1   0\n"],
  ]);
});

test("polyshape: a vertex given twice is no side that everything lies on, and points at infinity are outside", () => {
  check([
    ["p = polyshape([0 0 0 2 2], [0 0 2 2 0], Simplify=false); [i, o] = intersect(p, [3 0; 3 2]); disp(size(i)); disp(o)", "     0     2\n     3     0\n     3     2\n"],
    ["[i, o] = intersect(p, [1 1; 3 1]); disp(i); disp(o)", "     1     1\n     2     1\n     2     1\n     3     1\n"],
    ["q = polyshape([0 0 2], [0 2 0]); [i, b] = isinterior(q, [-Inf Inf 1 1 -Inf NaN 0.5], [1 1 -Inf Inf -Inf 1 0.5]); disp([i b]')", "   0   0   0   0   0   0   1\n   0   0   0   0   0   0   0\n"],
  ]);
});
