import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/graphics_funplots.py: plots of functions, checked against the curves and surfaces themselves.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab", "-c", lines.join("\n")], { encoding: "utf8", timeout: 300000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return {
    out: r.stdout.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "" && !/^(Plot: |Figure with|Saved |\(figures are)/.test(l.trim())),
    err: r.stderr,
  };
};
const refused = (code: string) => `try, ${code}; disp('no error'), catch e, disp(e.message), end`;

test("fcontour, fsurf, fmesh: the grid's values, properties that draw again, levels, refusals that change nothing", () => {
  const { out } = run([
    "h = fcontour(@(x,y) x + 10*y, [0 1 2 4], MeshDensity=3); disp(h.ZData); disp(h.Type)",
    "h.XRange = [0 4]; disp(h.ZData(1,:)); disp(h.XRangeMode); h.LevelStep = 20; disp(h.LevelList); h.LevelList = [30 25]; h.YRange = [0 9]; disp(h.LevelList)",
    refused("h.YRange = [3 3]"), refused("h.Function = @(x,y) error('mine')"), refused("h.ZData = 1"), "disp(h.YRange); disp(h.Function(1,1))",
    "h",
    "s = fsurf(@(u,v) u.*cos(v), @(u,v) u.*sin(v), @(u,v) v, [0 2 0 pi]); disp([max(s.XData(:)) max(s.ZData(:))]); disp(class(s))",
    "s = fsurf(@(x,y) sqrt(x), [-1 1], 'r', LineStyle='none', MeshDensity=4); disp(s.ZData(1,:)); disp(s.EdgeColor); disp(get(gca,'View'))",
    "m = fmesh(@(x,y) x.*y, [0 3], ShowContours='on'); disp(m.EdgeColor); disp(numel(get(gca,'Children')))",
    "set(groot,'ShowHiddenHandles','on'); n = numel(get(gca,'Children')); m.ShowContours = 'off'; disp([n numel(get(gca,'Children'))])",
    refused("fsurf('x+y')"), refused("fsurf(@(x,y) x, [1 2 3])"), refused("fcontour(@(x,y) x, 'o')"), refused("fmesh(@(x) x, @(x) x)"),
    refused("m.MeshDensity = 1.5"), "disp(isvalid(m))",
  ]);
  assert.deepEqual(out, [
    "   20.0000   20.5000   21.0000", "   30.0000   30.5000   31.0000", "   40.0000   40.5000   41.0000", "functioncontour",
    "    20    22    24", "manual", "    20    40", "    30    25",
    "The interval's ends must be finite, each minimum less than its maximum.", "mine", "The 'ZData' property is read-only.", "     0     9", "    11",
    "h =", "  FunctionContour with properties:", "     Function: @(x,y)x+10*y", "    LineColor: 'flat'", "    LineStyle: '-'", "    LineWidth: 0.5000",
    "         Fill: off", "    LevelList: [30 25]", "  Show all properties",
    "    2.0000    3.1416", "matlab.graphics.function.ParameterizedFunctionSurface",
    "       NaN       NaN    0.5774    1.0000", "     1     0     0", "  -37.5000   30.0000",
    "interp", "     1", "     2     1",
    "The function to plot must be a function handle, such as @(x,y) x.*y; text is not supported in Sagebrush here.",
    "The interval must be a real vector [min max] or a vector of 4 elements, a minimum and a maximum for each variable.",
    "fcontour: markers on contour lines are not supported in Sagebrush.", "Not enough input arguments: fmesh needs 1 function or 3 functions.",
    "MeshDensity must be a whole number, 2 or more.", "   1",
  ]);
});

test("fimplicit, fimplicit3, fplot3: the points are on the curve or surface, poles and jumps are gaps", () => {
  const { out } = run([
    "h = fimplicit(@(x,y) x.^2/4 + y.^2 - 1, ':r', LineWidth=3); disp(max(abs(h.XData.^2/4 + h.YData.^2 - 1)) < 1e-7); disp([h.LineStyle ' ' h.Type]); disp(isequal(size(h.XData), size(h.ZData)))",
    // (1/x changes sign at x = 0 too, where there is no zero)
    "h = fimplicit(@(x,y) 1./(x-0.01) - y); d = h.YData.*(h.XData-0.01) - 1; disp(max(abs(d)) < 1e-6)",
    "h.Function = @(x,y) x.^2 + y.^2 + 1; disp(numel(h.XData))",
    "s = fimplicit3(@(x,y,z) x.^2 + y.^2 + z.^2 - 9, [-4 4], MeshDensity=12); disp(max(abs(sqrt(sum(s.Vertices.^2, 2)) - 3)) < 1e-6)",
    // (a closed surface: each edge in two triangles, V - E + F = 2)
    "F = s.Faces; E = unique(sort([F(:,[1 2]); F(:,[2 3]); F(:,[3 1])], 2), 'rows'); disp(numel(unique(F(:))) - size(E,1) + size(F,1))",
    "s.ZRange = [0 4]; disp(min(s.Vertices(:,3)) >= 0); disp(get(gca, 'ZLim'))",
    "p = fplot3(@(t) t, @(t) floor(t), @(t) t.^2, [0.5 2.5], '--o'); disp(sum(isnan(p.YData))); disp([p.LineStyle p.Marker]); p.TRange = [0 0.5]; disp(p.ZData(end))",
    refused("fplot3(@sin, @cos)"), refused("p.TRange = [0 NaN]"),
  ]);
  assert.deepEqual(out, ["   1", ": implicitfunctionline", "   1", "   1", "     0", "   1", "     2", "   1", "     0     4", "     2", "--o", "    0.2500",
    "Not enough input arguments: fplot3 needs 3 functions.", "The interval's ends must be finite, each minimum less than its maximum."]);
});

test("a function that isn't elementwise is called point by point, or warned about", () => {
  const { out, err } = run([
    "h = fsurf(@(x,y) x^2 + y^2, [0 2], MeshDensity=3); disp(h.ZData)",
    "h = fsurf(@(x,y) norm([x y]), [3 4], MeshDensity=2); disp(h.ZData(1,2))",
    "h = fsurf(@(x,y) 4, MeshDensity=2); disp(h.ZData)",
    "h = fsurf(@step, [0 1], MeshDensity=5);",
    "function r = step(x, y), if x > 0.5, r = 1 + 0*x; else, r = 0*x; end, end",
  ]);
  assert.deepEqual(out, ["     0     1     4", "     1     2     5", "     4     5     8", "     5", "     4     4", "     4     4"]);
  assert.match(err, /must work elementwise/);
});

test("the ez functions: text and handles, their variables, titles, grids and refusals", () => {
  const { out } = run([
    "h = ezplot('t^2/2', [0 4]); disp(h.YData(end)); disp(get(get(gca,'XLabel'),'String')); disp(get(get(gca,'Title'),'String'))",
    "h = ezplot('x*y - 1', [0.5 3]); C = h.ContourMatrix; disp(max(abs(C(1,2:end).*C(2,2:end) - 1)) < 1e-7)",
    "h = ezplot(@(a) 3*cos(a), @(a) 3*sin(a)); disp(max(abs(hypot(h.XData, h.YData) - 3)) < 1e-12)",
    "h = ezplot('1/(x-1)'); disp(any(isnan(h.YData))); disp(max(abs(get(gca,'YLim'))) < 100)",
    "h = ezplot3('s', '2*s', 's^3', [0 2]); disp([h.XData(end) h.YData(end) h.ZData(end)])",
    "h = ezcontour('p - q', [0 1 5 6], 2); disp(h.ZData)",
    "h = ezsurf('s*cos(t)', 's*sin(t)', 's', [0 2 0 pi], 7); disp(max(h.ZData(:)))",
    "h = ezmeshc(@(x,y) x.*y, 10); disp(size(h)); disp(size(h(1).ZData)); disp(class(h(2)))",
    "f = figure; figure; ezplot('x', f); disp(isequal(gcf, f))",
    refused("ezsurf('x*y', 'circ')"), refused("ezplot3('t','t','t','animate')"), refused("ezplot('x = 3')"), refused("ezplot('x +')"), refused("ezplot('a+b+c')"),
    refused("ezmesh('w^2')"), refused("[a, b] = ezplot('x')"),
  ]);
  assert.deepEqual(out, ["     8", "t", "t^2/2", "   1", "   1", "   1", "   1", "     2     4     8", "    -5    -4", "    -6    -5", "     2",
    "     2     1", "    10    10", "matlab.graphics.chart.primitive.Contour", "   1",
    "ezsurf: the option 'circ' is not supported in Sagebrush.", "ezplot3: the option 'animate' is not supported in Sagebrush.",
    "The text of a function to plot must be an expression in its variables, such as 'x^2 - y'.", "'x +' is not an expression that can be plotted.",
    "The functions to plot have more than 2 variables: a, b, c.",
    "The function has the one variable w: name two, or use a function handle, so that it is known which is which.", "Too many output arguments."]);
});

test("fplot3's curve is in the interactive 3-D view, as plot3's is", () => {
  const code = [
    "import _matlab as m, _matlab_plot as P",
    "sin = m.Builtin(lambda n, t: m._B['sin'].call(1, [t]), 'sin', (1, 1))",
    "h = m._B['fplot3'].call(1, [sin, sin, sin])",
    "s = P.figure_scene(P.gcf())",
    "print([o['type'] for o in s['objects']])",
  ].join("\n");
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.stdout, "['lines']\n", r.stderr);
});

test("fimplicit, fimplicit3: a change of sign is a zero only where the function goes through 0", () => {
  const line = (f: string) => `h = fimplicit(@(x,y) ${f}, [-1 1], MeshDensity=21); x = h.XData(isfinite(h.XData)); disp([numel(x) max(abs(x - 0.31)) < 1e-4])`;
  const { out } = run([
    "h = fimplicit(@(x,y) 1./(x-0.2)); disp(sum(isfinite(h.XData)))",
    "s = fimplicit3(@(x,y,z) 1./(x-0.3), [0 1], MeshDensity=11); disp(size(s.Faces,1))",
    // (poles and jumps, at a grid point and between two)
    ...["1./(x-0.3)", "-1./(x-0.31).^3", "1./nthroot(x-0.31, 3)", "1./(x-0.31) + 1e5", "(x>0.31) - 0.5", "floor(x-0.31) + 0.5"].map(line),
    // (steep, but through 0)
    ...["tanh(1e8*(x-0.31))", "atan(1e14*(x-0.31))", "nthroot(x-0.31, 3)", "sinh(700*(x-0.31))", "1e300*(x-0.31)", "1e-300*(x-0.31)", "(x-0.31).^2./(x-0.31)"].map(line),
    "s = fimplicit3(@(x,y,z) tanh(1e8*(z-0.31)), [0 1], MeshDensity=5); disp([size(s.Faces,1) max(abs(s.Vertices(:,3) - 0.31)) < 1e-12])",
  ]);
  const none = "     0";
  assert.deepEqual(out.map((l) => l.replace(/ +/g, " ").trim()), [none.trim(), none.trim(), ...Array(6).fill("0"), ...Array(7).fill("21 1"), "32 1"]);
});

test("fimplicit, fimplicit3: zeros at grid points, the edges' too, are the same for f and -f", () => {
  const { out } = run([
    "for g = {@(x,y) x-1, @(x,y) y, @(x,y) x-0.5, @(x,y) x.^2, @(x,y) max(x-0.5,0), @(x,y) x-y, @(x,y) (x-0.5).*(y-0.5), @(x,y) x.^2+y.^2+1}",
    "f = g{1}; h = fimplicit(f, [0 1], MeshDensity=11); P = [h.XData(:) h.YData(:)]; h = fimplicit(@(x,y) -f(x,y), [0 1], MeshDensity=11);",
    "ok = isfinite(P(:,1)); fprintf('%d %d %d\\n', nnz(ok), isequaln(P, [h.XData(:) h.YData(:)]), all(f(P(ok,1), P(ok,2)) == 0)); end",
    "for g = {@(x,y,z) x-1, @(x,y,z) z, @(x,y,z) y-0.5, @(x,y,z) x.*(x-0.5), @(x,y,z) x.^2, @(x,y,z) x+y+z-1, @(x,y,z) x.^2+y.^2+z.^2-0.7}",
    "f = g{1}; h = fimplicit3(f, [0 1], MeshDensity=5); F = h.Faces; V = h.Vertices; h = fimplicit3(@(x,y,z) -f(x,y,z), [0 1], MeshDensity=5);",
    "a = cross(V(F(:,2),:) - V(F(:,1),:), V(F(:,3),:) - V(F(:,1),:)); fprintf('%d %d %.4f\\n', size(F,1), isequal(F, h.Faces) && isequal(V, h.Vertices), sum(sqrt(sum(a.^2, 2)))/2); end",
  ]);
  // (the points on each line; the surfaces' areas: a side of the box, two of them, the triangle through the unit points)
  assert.deepEqual(out.slice(0, 8), ["11 1 1", "11 1 1", "11 1 1", "11 1 1", "11 1 1", "21 1 1", "22 1 1", "0 1 1"]);
  assert.deepEqual(out.slice(8, 14), ["32 1 1.0000", "32 1 1.0000", "32 1 1.0000", "64 1 2.0000", "32 1 1.0000", "16 1 0.8660"]);
  assert.match(out[14], /^\d+ 1 1\.0/);
});

test("a function surface keeps its data when a write or a turn of them is refused", () => {
  const { out } = run([
    "h = fsurf(@(x,y) x+y, [0 1], MeshDensity=3);",
    refused("h.ZData(1) = 123"), refused("h.ZData(:) = 5"), refused("h.CData(2,2) = 9"), refused("h.XData(4,4) = 1"), "disp([h.ZData(1) h.CData(1) h.CData(2,2) numel(h.XData)])",
    refused("h.XRange(2) = -1"), "disp(h.XRange)",
    "s = surface(magic(3));", refused("rotate([s h], [0 0 1], 90, [0 0 0])"), "disp([h.XData(1,3) h.YData(1,3)]); disp(size(s.XData))",
    "p = fimplicit3(@(x,y,z) z-0.5, [0 1], MeshDensity=3);", refused("p.Vertices(1,3) = 9"), refused("rotate(p, [1 0 0], 90)"), "disp(max(p.Vertices(:,3)))",
    "c = fcontour(@(x,y) x, [0 1], MeshDensity=3);", refused("c.ZData(1) = 7"), refused("c.LevelList(1) = NaN"), "disp([c.ZData(1) isnan(c.LevelList(1))])",
  ]);
  const z = "The 'ZData' property is read-only.", turn = (t: string) => `rotate: an object of type ${t} can't be turned: its data come from its function, and are read-only.`;
  assert.deepEqual(out, [z, z, "The 'CData' property is read-only.", "The 'XData' property is read-only.", "     0     0     1     9",
    "The interval's ends must be finite, each minimum less than its maximum.", "     0     1", turn("functionsurface"), "     1     0", "     1     3",
    "The 'Vertices' property is read-only.", turn("implicitfunctionsurface"), "    0.5000", z, "LevelList must be a vector of finite real values.", "     0     0"]);
});
