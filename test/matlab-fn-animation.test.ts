import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// lib/_matlab_fn/graphics_animation.py: animated lines, comets and movie frames. The expected values follow the
// functions' documentation pages; what those leave open and Sagebrush chose is said in catalog/matlab/animation.json.
const CLI = join(__dirname, "..", "src", "cli.js");
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").filter((l) => l && !l.startsWith("Saved ") && !l.startsWith("(figures ")).map((l) => l.trim().replace(/ +/g, " "));
};
const fails = (code: string) => `try, ${code}; disp('NO ERROR'), catch e, disp(e.message), end`;

test("animatedline: points added, read, dropped and cleared", () => {
  assert.deepEqual(run([
    "h = animatedline('Marker', 'o', 'Visible', 'off');",
    "addpoints(h, 2, 5); addpoints(h, [3; 4], int8([6 7])); addpoints(h, [], [])",
    "[x, y, z] = getpoints(h); disp([x; y; z]); disp(class(y))",
    "disp(h.Type); disp(h.MaximumNumPoints); disp(isgraphics(h, 'animatedline'))",
    "h.MaximumNumPoints = 2; [x, y] = getpoints(h); disp([x; y])",
    "addpoints(h, single(9), NaN); [x, y] = getpoints(h); disp([x; y])",
    "clearpoints(h); disp(size(getpoints(h))); addpoints(h, 1, 2, 3); [x, y, z] = getpoints(h); disp([x y z])",
    "g = animatedline(1:4, 4:-1:1, 'MaximumNumPoints', 3); disp(getpoints(g))",
    "g.MaximumNumPoints = Inf; addpoints(g, 5:9, 5:9); disp(numel(getpoints(g)))",
    "close all",
  ]), ["2 3 4", "5 6 7", "0 0 0", "double", "animatedline", "1000000", "1", "3 4", "6 7", "4 9", "7 NaN", "1 0", "1 2 3", "2 3 4", "8"]);
});

test("animatedline: added to what the axes hold, in the next color; a refused call leaves nothing", () => {
  assert.deepEqual(run([
    "p = plot(1:3); h = animatedline([1 9], [2 Inf]); disp(numel(get(gca, 'Children')))",
    "o = get(gca, 'ColorOrder'); disp(isequal(h.Color(:), o(2, :)')); disp(get(gca, 'XLim'))",
    "r = animatedline(gca, 'Color', 'r'); disp(r.Color(:)'); q = plot(4:5); disp(isvalid(h))",
    "try, animatedline(1:2, 1:2, 'MaximumNumPoints', 0), catch e, disp(e.message), end, disp(numel(get(gca, 'Children')))",
    "close all",
  ]), ["2", "1", "0 10", "1 0 0", "0", "MaximumNumPoints must be a positive whole number or Inf.", "1"]);
});

test("animatedline and its functions: what isn't right is an error", () => {
  const out = run([
    "h = animatedline(1, 1); p = plot(1); h = animatedline(1, 1);",
    ...["animatedline(1)", "animatedline(1:2, 1:3)", "animatedline(ones(2), ones(2))", "animatedline(1i, 1)", "animatedline(1, 1, 'Color')",
      "addpoints(h, 1:2, 1)", "addpoints(h, 1, 2, 3)", "addpoints(p, 1, 1)", "addpoints(h, 1)", "getpoints(5)", "clearpoints(p)", "h.XData", "h.XData = 3",
      "animatedline(datetime(2024, 1, 2), 1)", "addpoints(h, 1, minutes(3))", "delete(h); addpoints(h, 1, 1)"].map(fails),
    "close all",
  ]);
  assert.equal(out.length, 16);
  assert.ok(!out.includes("NO ERROR"), out.join("\n"));
  assert.match(out[13], /datetime and duration coordinates are not supported in Sagebrush/);
  assert.match(out[14], /datetime and duration coordinates are not supported in Sagebrush/);
});

test("drawnow: an animation's figure is shown once, as it ends; other figures at each drawnow", () => {
  const shown = (l: string[]) => run(l).filter((t) => t.startsWith("Plot:")).length;
  assert.equal(shown(["h = animatedline;", "for k = 1:20, addpoints(h, k, k^2), drawnow, end, drawnow limitrate"]), 1);
  assert.equal(shown(["for k = 1:3, plot(1:k+1), drawnow, end"]), 3);
  // (from the first captured frame on)
  assert.equal(shown(["for k = 1:3, plot(1:k+1), F(k) = getframe; drawnow, end"]), 1);
});

test("comet and comet3: a tail through every point and a head at the last", () => {
  assert.deepEqual(run([
    "plot(1:5); comet([4 8 6]); c = get(gca, 'Children'); disp(numel(c))",
    "disp(get(c(1), 'Marker')); disp([c(1).XData c(1).YData]); [x, y] = getpoints(c(2)); disp([x; y])",
    "hold on; comet(1:2, [3; 1]); disp(numel(get(gca, 'Children'))); figure; a = subplot(1, 2, 1); subplot(1, 2, 2);",
    "comet3(a, [1 2], [3 4], [5 6], 0); c = get(a, 'Children'); [x, y, z] = getpoints(c(2)); disp([x; y; z]); disp(a.View(:)')",
    "comet3([7 9]); c = get(gca, 'Children'); [x, y, z] = getpoints(c(2)); disp([x; y; z])",
    ...["comet(1:3, 1:2)", "comet(1:3, 1:3, 1)", "comet(1:3, 1:3, -0.1)", "comet(1:3, 1:3, NaN)", "comet([])", "comet(magic(3))", "comet3(1:2, 1:2)", "comet()", "q = comet(1:3)"].map(fails),
    "close all",
  ]).map((l) => /^comet|output|argument/i.test(l) ? "error" : l),
  ["2", "o", "3 6", "1 2 3", "4 8 6", "4", "1 2", "3 4", "5 6", "-37.5000 30.0000", "1 2", "1 2", "7 9", ...Array(9).fill("error")]);
});

test("getframe: the figure, the axes' box, a rectangle", () => {
  assert.deepEqual(run([
    "f = figure('Position', [50 50 300 200], 'Color', [0 1 0], 'Visible', 'off'); axes('Units', 'pixels', 'Position', [41 31 200 120]);",
    "imagesc(ones(2)); colormap([1 0 0]); F = getframe(f); disp(size(F.cdata)); disp(class(F.cdata)); disp(size(F.colormap))",
    // (green around the axes; the box is columns 41 to 240 and, from the top, rows 200 - 30 - 120 + 1 = 51 to 170)
    "c = double(F.cdata); disp(squeeze(c(3, 3, :))'); disp(squeeze(c(100, 140, :))'); disp(squeeze(c(47, 140, :))'); disp(squeeze(c(53, 140, :))')",
    "G = getframe; disp(size(G.cdata)); disp(isequal(G.cdata, F.cdata(51:170, 41:240, :)))",
    "G = getframe(gca, [-10 5 60.2 70]); disp(isequal(G.cdata, F.cdata(96:165, 31:90, :)))",
    "G = getframe(f, [0 0 300 200]); disp(isequal(G.cdata, F.cdata))",
    "p = get(gca, 'Position'); disp(p(:)')",
    ...["getframe(f, [0 0 301 200])", "getframe(gca, [-41 0 10 10])", "getframe(f, [0 0 0 5])", "getframe(f, [0 0 NaN 5])", "getframe(3)", "getframe(get(gca, 'Children'))"].map(fails),
    "close all",
  ]).map((l) => l.startsWith("getframe: ") ? "error" : l),
  ["200 300 3", "uint8", "0 0", "0 255 0", "255 0 0", "0 255 0", "255 0 0", "120 200 3", "1", "1", "1", "41 31 200 120", ...Array(6).fill("error")]);
});

test("getframe: the axes' box where a colorbar or the aspect ratio changes it", () => {
  assert.deepEqual(run([
    "colormap([0 0 1]);",
    "for k = 1:4",
    "  subplot(2, 1, 1); plot(1:3); subplot(2, 1, 2); imagesc(ones(3, 9)); if k == 2, colorbar, elseif k == 3, axis image, elseif k == 4, axis square, end",
    "  F = getframe; c = F.cdata(3:end-2, 3:end-2, :); c = reshape(c, [], 3); disp([min(c) max(c)]), clf",
    "end",
    "close all",
  ]), Array(4).fill("0 0 255 0 0 255"));
});

test("im2frame and frame2im", () => {
  assert.deepEqual(run([
    "F = im2frame(uint8([0 1; 2 1]), [0 0 0; 1 0 0; 0 0 1]); [X, m] = frame2im(F); disp(X); disp(class(X)); disp(m)",
    "F = im2frame(cat(3, [0 1], [0.5 0.2], [1 0])); disp(class(F.cdata)); disp(squeeze(double(F.cdata))); disp(isempty(F.colormap))",
    "R = uint8(reshape(1:12, 2, 2, 3)); [Q, m] = frame2im(im2frame(R)); disp(isequal(Q, R)); disp(isempty(m)); disp(isequal(frame2im(im2frame(R)), R))",
    "colormap(jet(5)); F = im2frame(uint8([4 0])); disp(isequal(F.colormap, jet(5)))",
    ...["im2frame(uint8(3), [0 0 0; 1 1 1])", "im2frame([1 2], jet(4))", "im2frame(cat(3, 2, 0, 0))", "im2frame(cat(3, NaN, 0, 0))", "im2frame(int16(1), jet(4))", "im2frame(uint8(0), [0 0 2])",
      "im2frame([])", "frame2im(5)", "frame2im(struct('cdata', [], 'colormap', []))", "frame2im(struct('a', 1))", "x = frame2im(im2frame(uint8(1), jet(4)))"].map(fails),
    "close all",
  ]).map((l) => /^(im2frame|frame2im): /.test(l) ? "error" : l),
  ["0 1", "2 1", "uint8", "0 0 0", "1 0 0", "0 0 1", "uint8", "0 128 255", "255 51 0", "1", "1", "1", "1", "1", ...Array(11).fill("error")]);
});

test("movie: the frame it ends with is shown once, and isn't kept in the figure", () => {
  const frames = "M(3) = struct('cdata', [], 'colormap', []); for k = 1:3, M(k) = im2frame(zeros(10*k, 7, 3, 'uint8')); end";
  const shown = (call: string) => run([frames, call]).filter((l) => /^Plot|^Figure/.test(l)).map((l) => /image (\d+) by/.exec(l)?.[1]);
  assert.deepEqual(shown("f = figure; movie(f, M)"), ["30"]);
  assert.deepEqual(shown("movie(figure, M, -2)"), ["10"]);
  assert.deepEqual(shown("movie(figure, M, [4 3 1 2], 24, [5 5 0 0])"), ["20"]);
  assert.deepEqual(shown("movie(figure, M, [-1 3 1 2])"), ["30"]);
  // (a change to the figure after it: drawn without the frame)
  assert.deepEqual(shown("movie(figure, M); title('t')"), [undefined]);
  assert.deepEqual(run([frames, "a = axes; movie(M, 2, 10); disp(isequal(gca, a)); disp(numel(get(gcf, 'Children'))); close all"]), ["1", "1"]);
  const out = run([frames, ...["movie()", "movie(M, 0)", "movie(M, 1.5)", "movie(M, [1 4])", "movie(M, 1, 0)", "movie(M, 1, 12, [0 0 0 0])", "movie(5)", "M(2).cdata = []; movie(M)"].map(fails), "close all"]);
  assert.equal(out.length, 8);
  assert.ok(!out.includes("NO ERROR"), out.join("\n"));
});
