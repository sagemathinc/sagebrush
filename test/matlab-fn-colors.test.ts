import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/graphics_colors.py, and what goes with it in lib/_matlab_plot.py: named colormaps, palettes, Theme.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").filter((l) => l.trim() !== "" && !/^(Plot: |Saved |\(figures are )/.test(l)).join("\n");
};
// each line of code is true, or an error whose message matches
const holds = (...code: string[]) => assert.equal(run(code.map((c) => `disp(all(${c}))`)), code.map(() => "   1").join("\n"));
const refuses = (cases: [string, RegExp][]) => {
  const out = run(cases.map(([c]) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`)).split("\n");
  assert.equal(out.length, cases.length, out.join("\n"));
  cases.forEach(([c, re], i) => assert.match(out[i], re, c));
};

test("hex2rgb and rgb2hex: codes of both lengths and cases, the shapes and classes, and there and back", () => {
  holds(
    `isequal(hex2rgb('#3c6'), [51 204 102]/255)`,
    `isequal(hex2rgb({'#0000fF', '#330000'}), [0 0 1; 0.2 0 0])`,
    `isequal(size(hex2rgb(["#111" "#222" "#333"; "#444" "#555" "#666"])), [2 3 3])`,
    `isequal(hex2rgb(["#111" "#222"; "#444" "#555"], OutputType="uint8"), uint8(cat(3, [17 34; 68 85], [17 34; 68 85], [17 34; 68 85])))`,
    `isequal(hex2rgb("#01FF10", OutputType="uint16"), uint16([257 65535 4112]))`,
    `strcmp(class(hex2rgb("#012", OutputType="uint16")), 'uint16') && strcmp(class(hex2rgb("#012", OutputType="single")), 'single')`,
    `isequal(size(hex2rgb(strings(0, 1))), [0 3])`,
    // (0.1*255 = 25.5 and 0.7*255 = 178.5: a half goes up)
    `rgb2hex([0.1 0.7 0]) == "#1AB300"`,
    `rgb2hex([0.1 0.7 0], Shorthand=true) == "#2B0"`,
    `rgb2hex(uint16([0 32896 65535])) == "#0080FF"`,
    `isequal(rgb2hex(cat(3, [1 0; 0 1; 1 1], [0 0; 1 1; 0 1], zeros(3, 2))), ["#FF0000" "#000000"; "#00FF00" "#FFFF00"; "#FF0000" "#FFFF00"])`,
    `isequal(rgb2hex(hex2rgb(["#0A1B2C"; "#FEDCBA"])), ["#0A1B2C"; "#FEDCBA"])`,
    `isequal(size(rgb2hex(zeros(0, 3))), [0 1])`,
  );
  refuses([
    [`hex2rgb("blue")`, /'blue' is not a hexadecimal/], [`hex2rgb("#12345")`, /not a hexadecimal/], [`hex2rgb(12)`, /must be a string array/],
    [`hex2rgb("#123", OutputType="int8")`, /OutputType must be/], [`hex2rgb("#123", Other=1)`, /only option is OutputType/],
    [`hex2rgb(string(missing))`, /missing string/], [`rgb2hex([0 0 1.5])`, /between 0 and 1/], [`rgb2hex([0 NaN 0])`, /between 0 and 1/],
    [`rgb2hex([0 1])`, /m-by-3/], [`rgb2hex(int16([0 1 0]))`, /of class double/], [`rgb2hex([1i 0 0])`, /real/],
  ]);
});

test("validatecolor: one color or several, by triplet, name or code, and what isn't one", () => {
  holds(
    `isequal(validatecolor('M'), [1 0 1])`,
    `isequal(validatecolor(["k" "#F00" "Yellow"], 'multiple'), [0 0 0; 1 0 0; 1 1 0])`,
    `isequal(validatecolor(uint8([51 0 102])), [0.2 0 0.4])`,
    `isequal(size(validatecolor({}, 'multiple')), [0 3]) && isequal(size(validatecolor(zeros(0, 3), 'multiple')), [0 3])`,
  );
  refuses([
    [`validatecolor([0 0 1; 0 1 0])`, /one color/], [`validatecolor({'r', 'g'})`, /one color/], [`validatecolor("mauve")`, /'mauve' is not a color/],
    [`validatecolor([0; 1; 0])`, /three columns/], [`validatecolor([0 -1 0])`, /between 0 and 1/], [`validatecolor([0 NaN 0])`, /between 0 and 1/],
    [`validatecolor(int32([0 1 0]))`, /int32 are not supported/], [`validatecolor("r", 'some')`, /'one' or 'multiple'/],
  ]);
});

test("palettes and maps: the published values, a map's length, and refusals by name", () => {
  holds(
    `isequal(orderedcolors("gem"), lines(7))`,
    `isequal(size(orderedcolors("reef")), [6 3])`,
    `isequal(size(orderedcolors("gem12")), [12 3]) && isequal(size(orderedcolors("dye")), [7 3])`,
    `isequal(flag(6), [1 0 0; 1 1 1; 0 0 1; 0 0 0; 1 0 0; 1 1 1])`,
    `isequal(prism(7), [1 0 0; 1 0.5 0; 1 1 0; 0 1 0; 0 0 1; 2/3 0 1; 1 0 0])`,
    `isequal(size(sky), [256 3]) && isequal(size(abyss(uint8(9))), [9 3]) && isequal(size(nebula(0)), [0 3])`,
    `min(min([sky(50); abyss(50); nebula(50)])) >= 0 && max(max([sky(50); abyss(50); nebula(50)])) <= 1`,
    `isequal(size(colormaplist), [21 1])`,
  );
  // (a map without a size, or by name, has as many colors as the current one)
  assert.equal(run([
    "colormap(gray(9)); disp([size(prism, 1) size(jet, 1)])", "colormap sky; disp(isequal(colormap, sky(9)))",
    "colormap default; disp(isequal(colormap, viridis(256)))", "figure; ax = axes; colormap(ax, hot(5)); colormap(ax, 'flag'); disp(isequal(colormap(ax), flag(5)))",
    "colororder(\"reef\"); p = plot([1 2; 3 4]); disp(isequal(p(2).Color(:)', [0.329 0.713 1]))",
    "colororder(\"default\"); disp(isequal(p(1).Color(:)', [0 0.447 0.741]))",
    "C = colororder(ax, \"reef\"); disp(isequal(C, orderedcolors(\"reef\")))", "colororder earth; disp(isequal(colororder, orderedcolors('earth')))",
  ]), "     9     9\n   1\n   1\n   1\n   1\n   1\n   1\n   1");
  refuses([
    [`orderedcolors("moss")`, /must be/],
    [`colorcube(4)`, /not supported in Sagebrush/], [`colormap('colorcube')`, /not supported in Sagebrush/], [`fliplightness([0 0 1])`, /not supported in Sagebrush/],
    [`spinmap(2)`, /not supported in Sagebrush/], [`flag(-2)`, /nonnegative integer/], [`sky(2.5)`, /nonnegative integer/], [`abyss(NaN)`, /nonnegative integer/],
    [`prism([1 2])`, /nonnegative integer/],
  ]);
});

test("brighten: the documented powers, a figure's map only without an output; rgbplot's lines", () => {
  holds(
    `abs(brighten([0.25 0.64 1], 0.5) - [0.5 0.8 1]) < 1e-12`, `abs(brighten([0.5 0.2 1], -0.5) - [0.25 0.04 1]) < 1e-12`,
    `isequal(brighten([0.3 0 1], 0), [0.3 0 1])`, `isequal(brighten([0.3 0 1], -1), [0 0 1])`,
    `strcmp(class(brighten(single([0.3 0 1]), 0.2)), 'single')`,
  );
  assert.equal(run([
    "surf(magic(4)); colormap(copper(10)); n = brighten(0.4); disp(isequal(colormap, copper(10))); disp(max(max(abs(n - copper(10).^0.6))) < 1e-12)",
    "brighten(0.4); disp(isequal(colormap, n))",
    "rgbplot([0 0.5 1; 0.2 0.4 0.6]); h = get(gca, 'Children'); disp(numel(h))",
    "for k = 1:3, r = h(k); disp([r.Color(:)' r.XData(:)' r.YData(:)']), end",
  ]).replace(/ +/g, " "), " 1\n 1\n 1\n 3\n 0 0 1.0000 1.0000 2.0000 1.0000 0.6000\n 0 1.0000 0 1.0000 2.0000 0.5000 0.4000\n 1.0000 0 0 1.0000 2.0000 0 0.2000");
  refuses([
    ["brighten(1.5)", /-1 to 1/], ["brighten(NaN)", /-1 to 1/], ["brighten([0 0 2], 0.5)", /between 0 and 1/], ["f = figure; brighten(f, 0.5)", /not supported in Sagebrush/],
    ["rgbplot([1 2])", /three columns/],
  ]);
});

test("cmunique: the same picture from the smallest map, counting from 0 in uint8 and from 1 in double", () => {
  assert.equal(run([
    "X = [1 3; 4 2; 3 3]; M = [0 0 1; 0.5 0 0; 0.5 0 0; 0 0 1; 1 1 1]; [Y, N] = cmunique(X, M);",
    "disp(class(Y)); disp(size(N)); disp(isequal(N(double(Y(:)) + 1, :), M(X(:), :)))",
    "[Y, N] = cmunique(uint8([0 2; 1 0]), M); disp(isequal(N(double(Y(:)) + 1, :), M([1 2 3 1], :)))",
    "I = reshape(0:399, 20, 20) / 399; [Y, N] = cmunique(I); disp(class(Y)); disp(size(N)); disp(isequal(N(Y(:), 2), I(:)))",
    "R = uint8(cat(3, [255 0 255], [0 51 0], [0 0 0])); [Y, N] = cmunique(R); disp(isequal(N(double(Y) + 1, :), [1 0 0; 0 0.2 0; 1 0 0])); disp(size(N))",
    "[Y, N] = cmunique(zeros(0, 4)); disp(size(Y)); disp(size(N))",
  ]), "uint8\n     2     3\n   1\n   1\ndouble\n   400     3\n   1\n   1\n     2     3\n     0     4\n     0     3");
  refuses([
    ["cmunique([1 4], gray(3))", /not the index/], ["cmunique([0 1], gray(3))", /not the index/], ["cmunique([0 1.5])", /between 0 and 1/], ["cmunique([0 NaN])", /between 0 and 1/],
    ["cmunique(single(1))", /class double/],
  ]);
});

test("linestyleorder and theme: an axes', the figure's for later axes, and the light theme's object", () => {
  assert.equal(run([
    "p = plot(magic(3)); s = linestyleorder({'-', ':x'}); disp(s); disp({p.LineStyle}); disp({p.Marker})",
    "p = plot(magic(3)); disp({p.LineStyle})",
    "colororder(['r'; 'g']); ".replace("['r'; 'g']", "{'r', 'g'}") + "linestyleorder([\"-\" \"--\"], \"beforecolor\"); disp(p(2).Color(:)')",
    "linestyleorder(gca, \"mixedmarkers\"); disp({p.Marker}); disp(numel(linestyleorder(gca)))",
    "clf; p = plot(magic(3)); disp({p.LineStyle})",
    "f = figure(Theme=\"light\"); disp(f.Theme.Name); disp(f.ThemeMode); theme(f, \"auto\"); disp(f.ThemeMode); g = theme; theme(f, g); disp([f.ThemeMode ' ' g.BaseColorStyle])",
  ]).replace(/ +/g, " "), " {'-'} {':x'}\n {'-'} {':'} {'-'}\n {'none'} {'x'} {'none'}\n {'-'} {':'} {'-'}\n 1 0 0\n {'o'} {'*'} {'^'}\n 7\n {'-'} {'-'} {'-'}\nLight Theme\nmanual\nauto\nmanual light");
  refuses([
    ["theme(\"dark\")", /dark theme is not supported in Sagebrush/], ["figure(Theme=\"dark\")", /dark theme is not supported/], ["theme(\"sepia\")", /theme must be/],
    ["g = theme; g.Name = 'x'", /read-only/], ["linestyleorder(\"-\", \"never\")", /cycling method/], ["linestyleorder(3)", /string array/],
  ]);
});
