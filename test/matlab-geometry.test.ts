import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// MATLAB's computational geometry (lib/_matlab_geometry.py, _matlab_geometry_classes.py): cases worked by hand.
// Identities on many random sets: test/packs/triangles_matlab.py.
const CLI = join(__dirname, "..", "src", "cli.js");

/** each expression's value as class and mat2str, or its error, in one process; a line may use what the lines before it made */
function values(cases: [string, string][]): void {
  const code = cases.map(([c]) => {
    const [pre, ex] = c.includes(" :: ") ? c.split(" :: ") : c.endsWith(";") ? [c, "0"] : ["", c];
    return `try, ${pre} x__ = ${ex}; if iscell(x__), x__ = [x__{:}]; end, fprintf('@%s %s\\n', class(x__), mat2str(x__, 5)); catch e, fprintf('@! %s\\n', e.message); end`;
  });
  const got = execFileSync(process.execPath, [CLI, "--matlab", "-c", code.join("\n")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    .split("\n").filter((s) => s.startsWith("@")).map((s) => s.slice(1).trim());
  assert.deepEqual(got.map((g, i) => [cases[i][0], g]), cases);
}

test("triangulation: three triangles, by hand", () => values([
  ["TR = triangulation([1 2 3; 2 4 3; 2 5 4], [0 0; 4 0; 0 4; 4 4; 8 2]); :: size(TR)", "double [3 3]"],
  ["[ID, B] = pointLocation(TR, [1 1; 3 3; 5 2; 0 0; 0 2; 9 9]); :: ID'", "double [1 2 3 1 1 NaN]"],
  ["B", "double [0.5 0.25 0.25;0.25 0.5 0.25;0.375 0.25 0.375;1 0 0;0.5 0 0.5;NaN NaN NaN]"],
  ["[ID, d] = nearestNeighbor(TR, [3 -1; 7 2]); :: [ID d]", "double [2 1.4142;5 1]"],
  ["barycentricToCartesian(TR, 3, [0.5 0.25 0.25])", "double [5 1.5]"],
  ["cartesianToBarycentric(TR, 2, [4 0])", "double [1 0 0]"],
  ["edges(TR)", "double [1 2;1 3;2 3;2 4;2 5;3 4;4 5]"],
  ["TR.ConnectivityList(1, :)", "double [1 2 3]"],
  ["TR(2, :)", "double [2 4 3]"],
  ["[TR.isConnected(1, 2) isConnected(TR, [1 4; 3 2])']", "logical [true false true]"],
]));

test("delaunayTriangulation: Euler's count for random points, a box's volume, an octahedron with its middle", () => values([
  // (n points in general position, h of them on the hull: 2 n - 2 - h triangles)
  ["rng default; DT = delaunayTriangulation(rand([30 2])); h = numel(convexHull(DT)) - 1; :: size(DT) - [58 - h 3]", "double [0 0]"],
  ["[x, y, z] = meshgrid([0 2], [0 3], [0 5]); DT = delaunayTriangulation([x(:) y(:) z(:); 2 * rand(20, 3)]); [C, v] = convexHull(DT); :: v", "double 30"],
  // (each of the eight tetrahedra is a corner of a unit cube, with half the cube's diagonal as its radius)
  ["DT = delaunayTriangulation([eye(3); -eye(3); 0 0 0]); [C, r] = circumcenter(DT); :: [size(DT) all(abs(r - sqrt(3) / 2) < 1e-12) all(all(abs(abs(C) - 0.5) < 1e-12))]", "double [8 4 1 1]"],
  ["isConnected(DT, [1 4; 1 5; 4 7])'", "logical [false true true]"],
]));

test("voronoin, voronoiDiagram and convhull: a rectangular cell, boxes and polygons, by hand", () => values([
  // (the sides between the first point and the others are x = 2, y = 1, x = -1 and y = -3)
  ["P = [0 0; 4 0; 0 2; -2 0; 0 -6]; [v, c] = voronoin(P); :: v(1, :)", "double [Inf Inf]"],
  ["sortrows(v(2:end, :))", "double [-1 -3;-1 1;2 -3;2 1]"],
  ["cellfun(@(k) any(k == 1), c)'", "logical [false true true true true]"],
  ["q = v(c{1}, :); :: [size(q) polyarea(q(:, 1), q(:, 2))]", "double [4 2 12]"],
  ["[V, r] = voronoiDiagram(delaunayTriangulation(P)); :: isequal(V, v) && isequal(r, c)", "logical true"],
  // (the rectangle's sides; the four without an end aren't in vx and vy)
  ["[vx, vy] = voronoi(P(:, 1), P(:, 2)); :: [size(vx) size(vy) sort(hypot(diff(vx), diff(vy)))]", "double [2 4 2 4 3 3 4 4]"],
  ["[wx, wy] = voronoi(delaunayTriangulation(P)); :: isequal(wx, vx) && isequal(wy, vy)", "logical true"],
  ["[wx, wy] = voronoi(P(:, 1), P(:, 2), delaunay(P)); :: isequal(sort(abs(wx(1, :) - wx(2, :)) + abs(wy(1, :) - wy(2, :))) > 1, sort(abs(vx(1, :) - vx(2, :)) + abs(vy(1, :) - vy(2, :))) > 1)", "logical true"],
  ["convhull([0 3 3 1 0 1], [0 0 2 3 2 1])'", "double [1 2 3 4 5 1]"],
  ["convhull([0 0; 1 0; 2 0; 2 2; 0 2; 1 1])'", "double [1 2 3 4 5 1]"],
  ["[k, a] = convhull([0 0; 1 0; 2 0; 2 2; 0 2; 1 1], 'Simplify', true); :: [k' a]", "double [1 3 4 5 1 4]"],
  ["[X, Y, Z] = meshgrid([0 2], [0 3], [0 5]); [k, v] = convhull(X(:), Y(:), Z(:)); :: [size(k) v]", "double [12 3 30]"],
  ["[k, v] = convhulln([0 0; 3 0; 0 4; 1 1]); :: [sort(k(:))' v]", "double [1 1 2 2 3 3 6]"],
  ["[k, v] = convhulln([X(:) Y(:) Z(:)], {'Qt'}); :: [size(k) v]", "double [12 3 30]"],
  ["[k, v] = convhulln([zeros(1, 4); eye(4)]); :: [size(k) v * 24]", "double [5 4 1]"],
]));

test("neighbours, the hull and the boundary", () => values([
  ["DT = delaunayTriangulation([0 0; 4 0; 5 3; 1 4]); :: delaunay([0 4 5 1], [0 0 3 4])", "double [1 2 4;2 3 4]"],
  ["neighbors(DT)", "double [2 NaN NaN;NaN 1 NaN]"],
  ["neighbors(DT, 2)", "double [NaN 1 NaN]"],
  ["neighbors(DT, 3)", "! neighbors: ID must be whole numbers from 1 to 2."],
  ["[C, v] = convexHull(DT); :: [C' v]", "double [1 2 3 4 1 14.5]"],
  ["freeBoundary(DT)", "double [1 2;2 3;3 4;4 1]"],
  ["D = delaunayTriangulation([1 1; 0 0; 3 0; 0 3]); [F, P] = freeBoundary(D); :: [F P]", "double [1 2 0 0;2 3 3 0;3 1 0 3]"],
  ["edgeAttachments(D, [1; 2], [3; 3])", "double [1 2 1]"],
  ["edgeAttachments(DT, 1, 3)", "! edgeAttachments: 1 and 3 are not joined by an edge."],
  ["V = vertexAttachments(D, [1; 2]); :: V{1}", "double [1 2 3]"],
  ["size(vertexAttachments(D))", "double [4 1]"],
  ["S = triangulation([1 2 3 4], [0 0 0; 1 0 0; 0 1 0; 0 0 1]); :: freeBoundary(S)", "double [1 2 4;1 3 2;1 4 3;2 3 4]"],
  ["faceNormal(triangulation(freeBoundary(S), S.Points))", "double [0 -1 0;0 0 -1;-1 0 0;0.57735 0.57735 0.57735]"],
]));

test("two triangles that touch in a point, a ring, a surface", () => values([
  ["B = triangulation([1 2 3; 3 4 5], [0 0; 2 0; 1 1; 2 2; 0 2]); :: freeBoundary(B)", "double [1 2;2 3;3 1;3 4;4 5;5 3]"],
  // (a side of three triangles isn't free; each side goes as in its triangle, also where the triangles turn differently)
  ["freeBoundary(triangulation([1 2 3; 2 1 4; 1 2 5], [0 0 0; 1 0 0; 0 1 0; 0 0 1; 0 -1 0]))", "double [1 4;4 2;2 3;3 1;5 1;2 5]"],
  ["freeBoundary(triangulation([1 2 3; 1 2 4], [0 0 0; 1 0 0; 0 1 0; 0 0 1]))", "double [2 3;3 1;4 1;2 4]"],
  ["freeBoundary(triangulation([1 2 3; 2 3 4], [0 0; 1 0; 0 1; 1 1]))", "double [1 2;4 2;3 4;3 1]"],
  ["R = triangulation([1 2 5; 2 6 5; 2 3 6; 3 7 6; 3 4 7; 4 8 7; 4 1 8; 1 5 8], [0 0; 3 0; 3 3; 0 3; 1 1; 2 1; 2 2; 1 2]); :: freeBoundary(R)", "double [1 2;2 3;3 4;4 1;5 8;8 7;7 6;6 5]"],
  ["K = delaunayTriangulation([0 0 0; 1 0 0; 0 1 0; 1 1 0; 0 0 1; 1 0 1; 0 1 1; 1 1 1]); [F, P] = freeBoundary(K); :: [size(F) size(featureEdges(triangulation(F, P), pi/6)) size(featureEdges(triangulation(F, P), pi/2))]", "double [12 3 12 2 0 2]"],
  ["G = triangulation([1 2 3; 2 1 4], [0 0 0; 1 0 0; 0 1 0; 0 -1 1]); :: featureEdges(G, pi/4 - 1e-9)", "double [1 2;1 3;1 4;2 3;2 4]"],
  ["featureEdges(G, pi/4 + 1e-9)", "double [1 3;1 4;2 3;2 4]"],
  ["[c, r] = incenter(triangulation([1 2 3], [0 0; 3 0; 0 4])); :: [c r]", "double [1 1 1]"],
  ["[c, r] = circumcenter(triangulation([1 2 3], [0 0 1; 3 0 1; 0 4 1])); :: [c r]", "double [1.5 2 1 2.5]"],
  ["S = triangulation([1 2 3 4], [0 0 0; 1 0 0; 0 1 0; 0 0 1]); [c, r] = incenter(S); :: [c r] * (3 + sqrt(3))", "double [1 1 1 1]"],
  ["cartesianToBarycentric(G, [1; 2], [.25 .5 0; 0 -.5 .5])", "double [0.25 0.25 0.5;0 0.5 0.5]"],
  ["cartesianToBarycentric(G, 1, [0 0 1])", "! cartesianToBarycentric: a point is not in the plane of its triangle, a case that MathWorks' page doesn't describe."],
  ["vertexNormal(G)", "! vertexNormal is not supported in Sagebrush: MathWorks' page doesn't say how the normals of the triangles at a vertex are weighted. faceNormal and vertexAttachments give what an average of your own needs."],
  ["pointLocation(G, 0, 0, 0)", "! pointLocation is for triangles in the plane and tetrahedra in space, not for a surface in space."],
  ["[ID, B] = pointLocation(S, .25, .25, .25); :: [ID B]", "double [1 0.25 0.25 0.25 0.25]"],
  ["[ID, B] = pointLocation(S, [0 .5 .5; 1 1 1]); :: [ID B]", "double [1 0 0 0.5 0.5;NaN NaN NaN NaN NaN]"],
]));

test("constraints: assigned, a value's copy, repeated points, crossings, open chains", () => values([
  ["P = [0 0; 11 0; 11 2; 5 2; 5 7; 3 7; 3 8; 0 8]; C = [1 2; 2 3; 3 4; 4 5; 5 6; 6 7; 7 8; 8 1]; DT = delaunayTriangulation(P, C); T = DT(isInterior(DT), :); x = P(:, 1); y = P(:, 2); :: [sum(polyarea(x(T'), y(T'))) polyarea(x, y)]", "double [50 50]"],
  ["E = DT; E.Constraints = []; :: [size(E.Constraints) size(DT.Constraints)]", "double [0 0 8 2]"],
  ["D = delaunayTriangulation([0 0; 1 0; 0 0; 1 1; 0 1], [3 4]); :: [D.Constraints size(D.Points)]", "double [1 3 4 2]"],
  ["D.Constraints = [4 2]; :: D.ConnectivityList", "double [1 2 4;2 3 4]"],
  ["isInterior(D)", "! isInterior: the constraints don't form closed curves."],
  ["isInterior(delaunayTriangulation([0 0; 1 0; 0 1]))", "! isInterior: the triangulation has no constraints that could bound an interior."],
  ["D = delaunayTriangulation([0 0; 4 0; 4 4; 0 4], [1 3; 2 4]); :: D.Points(5, :)", "double [2 2]"],
  ["D.Constraints", "double [1 5;5 3;2 5;5 4]"],
  ["isConnected(D, [1 5; 5 3; 1 3])'", "logical [true true false]"],
  ["D.Points(6, :) = [9 9]; :: [size(D.Points) size(D.Constraints)]", "double [6 2 4 2]"],
  ["D.Points(1, :) = []; :: D.Constraints", "double [4 2;1 4;4 3]"],
  ["D.Points = [D.Points; 1 2 3];", "! Dimensions of arrays being concatenated are not consistent."],
  ["D.ConnectivityList = [1 2 3];", "! The ConnectivityList of a delaunayTriangulation can't be set: it follows from the points and constraints."],
  ["delaunayTriangulation([0 0; 1 0; 1 1], [1 4])", "! delaunayTriangulation: the constraints must be whole numbers from 1 to 3."],
  ["delaunayTriangulation([0 0 0; 1 0 0; 0 1 0; 0 0 1], [1 2])", "! delaunayTriangulation: constraints are for points in the plane only."],
  ["isequal(delaunayTriangulation([0 0; 1 0; 0 1]), delaunayTriangulation([0 0; 1 0; 0 1]))", "logical true"],
  ["isequal(delaunayTriangulation([0 0; 1 0; 0 1]), delaunayTriangulation([0 0; 1 0; 0 2]))", "logical false"],
]));

test("scatteredInterpolant", () => values([
  ["x = [0 4 0 4 2]'; y = [0 0 4 4 2]'; F = scatteredInterpolant(x, y, x + 2 * y); :: F(1, 1.5)", "double 4"],
  ["F([1 2 3], [1 1 1])", "double [3 4 5]"],
  ["F([1 1; 2 1; 3 1])", "double [3;4;5]"],
  ["F({1:3, 1:2})", "double [3 5;4 6;5 7]"],
  ["F([1 NaN], [1 1])", "double [3 NaN]"],
  ["F(5, 5)", "! scatteredInterpolant: a query point is outside the convex hull of the points, and 'linear' extrapolation is not supported in Sagebrush: MathWorks' pages don't give its rule. Set F.ExtrapolationMethod to 'nearest', or to 'none' for NaN there."],
  ["F.ExtrapolationMethod = 'none'; :: F([5 1], [5 1])", "double [NaN 3]"],
  ["F.ExtrapolationMethod = 'nearest'; :: F(5, 5)", "double 12"],
  ["F.Method = 'nearest'; :: F(1.2, 1.1)", "double 6"],
  ["F.Method = 'natural'; :: F(1, 1)", "! scatteredInterpolant: natural neighbor interpolation is not supported in Sagebrush yet. Use 'linear' or 'nearest'."],
  ["F.Method = 'spline';", "! scatteredInterpolant: the Method must be 'linear', 'nearest' or 'natural'."],
  ["G = scatteredInterpolant(x, y, x + 2 * y); G.Values = [x + 1i * y, y]; :: [size(G([1 2 3]', [1 1 2]')) G(1, 1)]", "double [3 2 1+1i 1]"],
  ["G = scatteredInterpolant([0 0 0; 1 0 0; 0 1 0; 0 0 1; 1 1 1], [1; 2; 3; 4; 8]); :: G(.25, .25, .25)", "double 2.5"],
  ["G = scatteredInterpolant([0; 0; 4; 0], [0; 0; 0; 4], [1; 3; 0; 0]); :: G(0, 0)", "double 2"],
  ["G = scatteredInterpolant(); G.Points = [0 0; 1 0; 0 1]; G.Values = [1; 2; 3]; :: G(.5, .5)", "double 2.5"],
  ["G = scatteredInterpolant(); G.Method = 'nearest'; G.Values = [1 2 3]; G.Points = [0 0; 1 0; 0 1]; :: G([1 0; 0 1])'", "double [2 3]"],
  // (points can come to be the same later, and then the mean of their values counts too; each value has its point)
  ["G = scatteredInterpolant([0 0; 1 0; 0 1; 1 1], [1; 3; 0; 0], 'nearest'); G.Points = [0 0; 0 0; 0 1; 1 1]; :: G(0, 0)", "double 2"],
  ["G.Values = [5; 7; 1; 1]; :: G(0, 0)", "double 6"],
  ["G = scatteredInterpolant([0 0; 1 0; 0 1], [1 10; 2 20; 3 30], 'linear', 'none'); G.Points = [0 0; 1 0; 0 1; 1 1; 2 0; 0 2]; :: G(G.Points)", "! scatteredInterpolant: there are 6 points and 3 values."],
  // (three rows of two values aren't six values, however they come; matrices of coordinates and values of one size are read alike)
  ["P = [0 0; 1 0; 0 1; 1 1; 2 0; 0 2]; V = [1 10; 2 20; 3 30]; :: scatteredInterpolant(P, V)", "! scatteredInterpolant: there must be a value for each of the 6 points."],
  ["G.Values = V;", "! scatteredInterpolant: there must be a value for each of the 6 points."],
  ["scatteredInterpolant(P(:, 1), P(:, 2), V)", "! scatteredInterpolant: there must be a value for each of the 6 points."],
  ["G.Values = [1:6; 2:7]'; :: G(1, 1)", "double [4 5]"],
  ["G.Values = 1:6; :: G(1, 1)", "double 4"],
  ["X = [0 1 2; 0 1 2]; Y = [0 0 0; 1 1 1]; Z = [0 1 2; 10 11 12]; G = scatteredInterpolant(X, Y, Z); :: G([0 1 2 .5], [1 1 0 .5])", "double [10 11 2 5.5]"],
  ["class(F)", "char 'scatteredInterpolant'"],
  ["scatteredInterpolant([0; 1; 2], [0; 1; 2], [1; 2; 3], 'linear', 'none'); f = ans; :: f(1, 1)", "! scatteredInterpolant: the points lie on one line."],
]));

test("griddata", () => values([
  ["x = [0 4 0 4 2]'; y = [0 0 4 4 2]'; :: griddata(x, y, x - y, [1 2], [1 1])", "double [0 1]"],
  ["griddata(x, y, x - y, 1:3, (1:2)')", "double [0 1 2;-1 0 1]"],
  ["[Xq, Yq, vq] = griddata(x, y, x - y, 1:3, (1:2)'); :: [Xq; Yq; vq]", "double [1 2 3;1 2 3;1 1 1;2 2 2;0 1 2;-1 0 1]"],
  ["griddata(x, y, x - y, 9, 9)", "double NaN"],
  ["X = [0 1 2; 0 1 2]; Y = [0 0 0; 1 1 1]; :: griddata(X, Y, [0 1 2; 10 11 12], [0 1 2 .5], [1 1 0 .5])", "double [10 11 2 5.5]"],
  ["griddata(X(:), Y(:), [0 1 2; 10 11 12], 1, 1)", "! griddata: there must be a value for each of the 6 points."],
  ["griddata(x, y, x - y, 9, 9, 'nearest')", "double 0"],
  ["max(abs(griddata(x, y, x.^2, x, y, 'v4') - x.^2)) < 1e-9", "logical true"],
  ["isnan(griddata(x, y, x.^2, 9, 9, 'v4'))", "logical false"],
  ["griddata([0 1 0 0], [0 0 1 0], [0 0 0 1], [1 2 3 4], .25, .25, .25)", "double 2.5"],
  ["griddata(x, y, x, 1, 1, 'cubic')", "! griddata: the method 'cubic' is not supported in Sagebrush: use 'linear', 'nearest' or 'v4'."],
  ["griddata(x, y, x, 1, 1, 'natural')", "! griddata: the method 'natural' is not supported in Sagebrush: use 'linear', 'nearest' or 'v4'."],
  ["griddata([0; 0; 1; 0], [0; 0; 0; 1], [1; 3; 0; 0], 0, 0)", "double 2"],
  ["griddata([0 1 2], [0 1 2], [1 2 3], 1, 1)", "! griddata: the points lie on one line, so there is nothing to compute."],
  ["none = zeros(0, 1); :: griddata(none, none, none, 1, 1, 'nearest')", "! griddata: there are no points to interpolate between."],
  ["griddata(none, none, none, 1, 1, 'v4')", "! griddata: there are no points to interpolate between."],
]));

test("boundary", () => values([
  ["b = boundary([0 4 4 2 0], [0 0 4 1 4], 0); :: b'", "double [1 2 3 5 1]"],
  ["[b, a] = boundary([0 4 4 2 0]', [0 0 4 1 4]', 1); :: [b' a]", "double [1 4 2 3 5 1 14]"],
  ["b = boundary([0 4 4 2 0]', [0 0 4 1 4]', 2);", "! boundary: the shrink factor must be from 0 to 1."],
  ["[b, v] = boundary([0 0 0; 1 0 0; 0 1 0; 0 0 1]); :: [size(b) v * 6]", "double [4 3 1]"],
  ["boundary([0 1 2], [0 1 2])", "! boundary: the points lie on one line, so there is nothing to compute."],
]));

test("voronoi draws the edges that have no end away from the points, with and without the triangles given", () => {
  const code = ["x = [0 2 0 2 1]'; y = [0 0 2 2 1.5]'; ",
    "for i = 1:2, if i == 1, h = voronoi(x, y); else, h = voronoi(x, y, delaunay(x, y)); end; X = [get(h(2), 'XData')' get(h(2), 'YData')']; a = X(1:3:end, :); b = X(2:3:end, :);",
    "far = max(abs(b), [], 2) > 3; fprintf('@%d %s\\n', numel(far), mat2str(sortrows([a(far, :) sign(b(far, :) - a(far, :))], 1:4))); end"].join("\n");
  const got = execFileSync(process.execPath, [CLI, "--matlab", "-c", code], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\n").filter((s) => s[0] === "@");
  // (worked by hand: the middles of the sides of the square, but moved by the point off its middle)
  assert.deepEqual(got, Array(2).fill("@8 [0.125 1 -1 0;1 0.416666666666667 0 -1;1 2.75 0 1;1.875 1 1 0]"));
});

test("what is refused, and empty triangulations", () => values([
  ["delaunay([0 0; 1 1; 2 2])", "! delaunay: the points lie on one line, so there is nothing to compute."],
  ["delaunay([0 0 0; 1 0 0; 0 1 0; 1 1 0])", "! delaunay: the points lie in one plane, so there is nothing to compute."],
  ["sort(delaunay([0 0 0; 1 0 0; 0 1 0; 0 0 1]))", "double [1 2 3 4]"],
  ["delaunay([0 1 NaN], [0 0 1])", "! delaunay: the coordinates must be finite."],
  ["delaunay([0 1 1], [0 1])", "! delaunay: x, y and z must have the same number of elements."],
  ["delaunay([0 1i; 1 0; 0 0])", "! delaunay: the coordinates must be real, full numeric arrays."],
  ["delaunay()", "! Not enough input arguments."],
  ["edges(3)", "! Undefined function 'edges' for input arguments of type 'double'."],
  ["D = delaunayTriangulation(); :: size(D)", "double [0 3]"],
  ["[size(edges(D)) size(convexHull(D)) size(freeBoundary(D)) pointLocation(D, [1 1])]", "double [0 2 0 0 0 2 NaN]"],
  ["size(edgeAttachments(triangulation(zeros(0, 3), zeros(0, 2)), zeros(0, 2)))", "double [0 1]"],
  ["convhull([0 0; 1 1; 2 2])", "! convhull: the points lie on one line, so there is nothing to compute."],
  ["voronoin([0 0; 1 1; 2 2])", "! voronoin: the points lie on one line, or within rounding of one."],
  ["voronoin([0 0 0; 1 0 0; 0 1 0; 1 1 0])", "! voronoin: the points lie in one plane, or within rounding of one."],
  ["voronoin((1:4)')", "! voronoin: the points must have two or more coordinates."],
  ["triangulation([1 2 9], [0 0; 1 0; 0 1])", "! triangulation: the vertices in T must be whole numbers from 1 to 3."],
  ["triangulation([1 2 3 1], [0 0; 1 0; 0 1])", "! triangulation: T must have three columns, or four with points in space."],
  ["triangulation([1 2 3; 1 2 4; 1 2 5], [0 0; 1 0; 0 1; 0 2; 0 3]).neighbors(1)", "! neighbors: a side belongs to more than two triangles, so there is no one neighbor. Use edgeAttachments."],
  ["pointLocation(triangulation([1 2 3; 1 2 4], [0 0; 1 0; 0 1; 0 2]), 0, 0)", "! pointLocation: the simplices overlap: two of them lie on the same side of a common edge or face."],
  ["[delaunayTriangulation([0 0; 1 0; 0 1]) 1]", "! Arrays of delaunayTriangulation objects are not supported in Sagebrush."],
  ["delaunay([0 1e-300 0] * 1e-8 + 1, [0 0 1])", "! delaunay: the points lie on one line, so there is nothing to compute."],
  ["delaunay([0 1e300 0], [0 0 1e-300])", "double [1 2 3]"],
]));

test("points in any dimension: delaunayn, tsearchn, dsearchn, griddatan, convhulln, voronoin", () => values([
  // (an octahedron with its middle: 8 tetrahedra, all with the middle)
  ["T = delaunayn([eye(3); -eye(3); 0 0 0]); :: [size(T) sum(any(T == 7, 2))]", "double [8 4 8]"],
  ["P = [0 0; 1 0; 0 1; 1 1; 3 3]; PQ = [0.2 0.1; 0.9 0.8; 2.5 2.5]; [k, dist] = dsearchn(P, PQ); :: [k'; round(dist, 4)']", "double [1 4 5;0.2236 0.2236 0.7071]"],
  ["dsearchn(P, delaunayn(P), [PQ; 5 5], Inf)'", "double [1 4 5 Inf]"],
  ["dsearchn(P, delaunayn(P), [PQ; 5 5], [])'", "double [1 4 5 5]"],
  ["dsearchn([1; 5; 9], [4; 7; NaN])'", "double [2 2 NaN]"],
  ["[t, W] = tsearchn([0 0; 1 0; 0 1; 1 1], [1 2 3; 2 4 3], [0.25 0.25; 0.5 0.5; 2 2; 1 1]); :: t'", "double [1 2 NaN 2]"],
  ["W", "double [0.5 0.25 0.25;0.5 0 0.5;NaN NaN NaN;0 1 0]"],
  ["X = [zeros(1, 4); eye(4); 0.2 * ones(1, 4)]; T = delaunayn(X); :: size(T)", "double [5 5]"],
  // (points given again: the numbers are those of the rows of X)
  ["unique(delaunayn([0 0; 0 0; 1 0; 1 0; 0 1]))", "double [1 3 5]"],
  ["unique(delaunayn([zeros(2, 4); eye(4)]))", "double [1 3 4 5 6]"],
  ["T(1, :)", "double [1 2 3 4 6]"],
  ["[t, W] = tsearchn(X, T, [0.2 0.2 0.2 0.2; 1 0 0 0; 1 1 1 1]); :: [t W]", "double [5 0 0 0 0 1;5 1 0 0 0 0;NaN NaN NaN NaN NaN NaN]"],
  ["vq = griddatan(X, X * [1; 2; 3; 4] + 1i, [0.1 0.1 0.1 0.1; 2 2 2 2]); :: [real(vq) imag(vq)]", "double [1 1;NaN 0]"],
  ["griddatan(X, (1:6)', [0.3 0.1 0.1 0.1; 2 0 0 0], 'nearest')'", "double [6 2]"],
  ["griddatan(X, (1:6)', [0 0 0 0], [], {'Qt'})", "double 1"],
  ["griddatan(zeros(0, 4), zeros(0, 1), [0 0 0 0], 'nearest')", "! griddatan: there are no points to interpolate between."],
  // (both at the distance sqrt(18), which rounding must not decide: the first; divided by 3 and rounded the second is nearer by 2e-16)
  ["P = [0 0 3 3; 0 1 1 4]; :: [dsearchn(P, [0 0 0 0]) dsearchn(P([2 1], :), [0 0 0 0]) griddatan(P, [1; 2], [0 0 0 0], 'nearest')]", "double [1 1 1]"],
  ["dsearchn([0 0 0 0; 2^-600 0 0 0], [2^600 0 0 0])", "double 2"],
  ["[dsearchn(P / 3, [0 0 0 0; 0 0 1 1])' dsearchn(P([2 1], :) * 1e200, [0 0 0 0])]", "double [2 1 1]"],
  ["[k, v] = convhulln(X); :: [size(k) v * 24]", "double [5 4 1]"],
  ["[V, C] = voronoin([-1 0 0; 1 0 0; 0 1 0; 0 -1 0; 0 0 1; 0 0 -1; 0 0 0]); :: [size(V) numel(C{7}) sum(abs(V(2:end, 1))) isinf(V(1, 1))]", "double [9 3 8 4 1]"],
  ["C{1}", "double [1 2 3 4 5]"],
  ["DT = delaunayTriangulation([-1 0 0; 1 0 0; 0 1 0; 0 -1 0; 0 0 1; 0 0 -1; 0 0 0]); [V2, r] = voronoiDiagram(DT); :: isequal(V, V2) && isequal(C, r)", "logical true"],
  ["delaunayn(X, 'QJ')", "! delaunayn: the option QJ is not supported in Sagebrush."],
  ["delaunayn([1; 2; 3])", "! delaunayn: the points must have two or more coordinates."],
  ["delaunayn([0 0 0 0; 1 1 1 1])", "! delaunayn: the points lie in one hyperplane, so there is nothing to compute."],
  ["delaunayn([0 0 NaN; 1 1 1; 0 1 0; 1 0 0])", "! delaunayn: the coordinates must be finite."],
  ["tsearchn(X, T(:, 1:4), X)", "! tsearchn: T must have a column more than the points have."],
  ["tsearchn(X, T + 3, X)", "! tsearchn: the vertices in T must be whole numbers from 1 to 6."],
  ["tsearchn(X, T)", "! Not enough input arguments."],
  ["dsearchn(X, [1 2 3])", "! dsearchn: the query points must have as many columns as the points, 4."],
  ["griddatan(X, 1:5, X)", "! griddatan: there must be a value for each of the 6 points."],
  ["griddatan(X, 1:6, X, 'cubic')", "! griddatan: the method must be 'linear' or 'nearest'."],
]));

test("alphaShape beside them", () => values([
  ["s = alphaShape([0 0; 1 0; 1 1; 0 1; 5 0; 6 0; 5 1], 1); :: [s.area area(s) numRegions(s) s.perimeter]", "double [1.5 1.5 2 7.4142]"],
  ["[I, D] = nearestNeighbor(s, [3; 0], [4; 5]); :: [I D]", "double [3 3.6056;4 4]"],
  ["s.nearestNeighbor([3 4])", "double 3"],
  ["nearestNeighbor(3, 4)", "! Undefined function 'nearestNeighbor' for input arguments of type 'double'."],
]));

test("the geometry functions are loaded by their first call, and the stubs are exactly what the modules register", () => {
  const py = (code: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  assert.equal(py([
    "import sys, _matlab, _matlab_examples as ex",
    "M = ['_matlab_geometry', '_matlab_geometry_classes', '_packs.shapes_alpha_shape']",
    "print([m for m in M if m in sys.modules])",
    "code = 'disp(size(convhull([0 0; 1 0; 1 1; 0 1; .5 .5])))'",
    "first = ex.run(code)",
    "print('_matlab_geometry' in sys.modules, first == ex.run(code), first.split())",
  ].join("\n")), "[]\nTrue True ['5', '1']");
  for (const m of ["_matlab_geometry_classes", "_matlab_geometry", "_matlab_geometry_nd", "_packs.shapes_alpha_shape"])
    assert.equal(py([
      "import importlib, _matlab as m",
      `fam = set(m._LAZY_FAMILIES['${m}'])`,
      `live = {k for k, v in m._B.items() if getattr(v.f, '_lazy_module', None) == '${m}'}`,
      m === "_matlab_geometry_classes" ? "" : "import _matlab_geometry_classes", // (the others import it first)
      m === "_matlab_geometry_nd" ? "import _matlab_geometry" : "",
      "before = {k: v.f for k, v in m._B.items()}",
      `importlib.import_module('${m}')`,
      "real = {k for k, v in m._B.items() if before.get(k) is not v.f}",
      "print(sorted(fam ^ live), sorted(fam ^ real))",
    ].join("\n")), "[] []", m);
});
