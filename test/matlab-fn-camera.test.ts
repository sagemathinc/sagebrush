import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The camera, lightangle and transparency (lib/_matlab_fn/graphics_camera.py and graphics_alpha.py).  Expected values are
// from the functions' rules: rotations of a unit plot box, whose automatic camera is 5 sqrt(3) = 8.6603 from its center.
const cli = join(__dirname, "..", "src", "cli.js");

/** the output and the SVG files of a program */
function program(code: string, files: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "sb-camera-"));
  try {
    writeFileSync(join(dir, "main.m"), code);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return { out: r.stdout, svg: files.map((f) => readFileSync(join(dir, f), "utf8")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** each row's output, on one line: programs run in one process, each with a figure of its own */
function rows(cases: [string, string][]) {
  const text = cases.map(([code]) => `figure('Visible','off')\ntry\n${code}\ncatch e, disp(e.message), end\ndisp('===='), close all force, clear\n`).join("");
  const got = program(text).out.split("====\n").map((t) => t.trim().replace(/\s+/g, " "));
  assert.deepEqual(cases.map(([code], k) => [code, got[k]]), cases);
}

const BOX = "plot3([0 1],[0 1],[0 1]); axis([0 1 0 1 0 1]); view(0,0); ";
const R = "r=@(v) fprintf('%.7g ',round(v*1e6)/1e6+0); ";

test("camera properties: automatic values, set ones, modes, and what resets them", () => {
  rows([
    // (0.5 + 5 sqrt(3); 2 atan(0.5 / (5 sqrt(3))) degrees)
    ["disp(campos), disp(camtarget), disp(camup), disp(camva), disp(camproj)", "0.5000 0.5000 9.1603 0.5000 0.5000 0.5000 0 1 0 6.6086 orthographic"],
    [BOX + "disp(campos), disp(camup), disp(size(campos))", "0.5000 -8.1603 0.5000 0 0 1 1 3"],
    ["surf(magic(3)); campos([1;2;30]); disp(campos), disp([campos('mode') ' ' camtarget('mode')]); campos auto; disp(campos('mode'))", "1 2 30 manual auto auto"],
    ["surf(magic(3)); a=gca; camtarget(a,int8([1 2 3])); disp(a.CameraTarget), disp(a.CameraTargetMode), camtarget(a,'auto'); disp(camtarget)", "1 2 3 manual 2 2 5"],
    ["surf(magic(3)); camva(20); surf(magic(3)); disp(camva('mode'))", "auto"],
    ["surf(magic(3)); camva(20); hold on; surf(magic(3)); disp(camva); axis normal; disp(camva('mode'))", "20 auto"],
    ["surf(magic(3)); campos([9 9 9]); camup([1 0 0]); view(10,20); disp([campos('mode') camup('mode')]); [a,e]=view; disp([a e])", "autoauto 10 20"],
    [BOX + "campos([8.5 0.5 0.5]); [a,e]=view; disp([a e])", "90 0"],
    ["surf(magic(3)); axis vis3d; v=camva; view(0,0); disp(camva==v), disp(camva('mode'))", "1 manual"],
    ["surf(magic(3)); camproj('Perspective'); disp(camproj), a=gca; disp(a.Projection)", "perspective perspective"],
    ["a=axes; b=axes; camproj(a,'perspective'); disp(camproj), disp(camproj(a))", "orthographic perspective"],
  ]);
});

test("camera properties refuse what isn't a value", () => {
  const three = "CameraPosition must be a vector of 3 finite real numbers.";
  rows([
    ["campos([1 2])", three], ["campos([1 NaN 2])", three], ["campos([1 Inf 2])", three], ["campos([1 2i 3])", three], ["campos([])", three],
    ["campos('there')", "campos: the word is 'mode', 'auto' or 'manual'."],
    ["campos(1,2)", "campos: wrong number of input arguments."],
    ["p=campos([1 2 3]);", "campos returns nothing when it changes the camera."],
    ["camup([0 0 0])", "CameraUpVector must not be [0 0 0]."],
    ["camva(0)", "CameraViewAngle must be an angle in degrees, more than 0 and less than 180."],
    ["camva(180)", "CameraViewAngle must be an angle in degrees, more than 0 and less than 180."],
    ["camva([1 2])", "CameraViewAngle must be an angle in degrees, more than 0 and less than 180."],
    ["camproj('flat')", "Projection must be 'orthographic' or 'perspective'."],
    ["surf(magic(3)); axis equal; campos", "CameraPosition: its automatic value while an aspect ratio is set (axis equal, daspect, pbaspect) is not known in Sagebrush; a value that was set can be read."],
    ["surf(magic(3)); axis equal; campos([1 2 3]); disp(campos); x=get(gca); disp(isfield(x,'CameraPosition'))", "1 2 3 1"],
    ["bar(1:3); campos([1 2 3])", "CameraPosition: Sagebrush can't move the camera of axes seen from above that hold images, bars, areas, contours or the like."],
  ]);
});

test("camorbit, campan, camroll, camdolly", () => {
  rows([
    // (right: from the front, -y, to the right side, +x)
    [R + BOX + "camorbit(90,0); r(campos), r(camup), r(camtarget)", "9.160254 0.5 0.5 0 0 1 0.5 0.5 0.5"],
    [R + BOX + "camorbit(0,90); r(campos), r(camup)", "0.5 0.5 9.160254 0 1 0"],
    [R + BOX + "camorbit(0,100); [a,e]=view; r([a e]); r(camup)", "180 80 0 0.984808 -0.173648"],
    [R + BOX + "camorbit(90,0,'data','x'); r(campos), r(camup)", "0.5 0.5 -8.160254 0 -1 0"],
    [R + BOX + "camorbit(90,0,'data',[0 5 0]); r(campos), r(camup)", "0.5 -8.160254 0.5 1 0 0"],
    // (after a pitch, 'data' goes about z and 'camera' about the camera's own up)
    [R + BOX + "camorbit(180,30); [a,e]=view; r([a e])", "180 30"],
    [R + BOX + "camorbit(180,30,'camera'); [a,e]=view; r([a e])", "180 -30"],
    [R + BOX + "camorbit(360,360); r(campos-[0.5 0.5-5*sqrt(3) 0.5])", "0 0 0"],
    // (5 sqrt(3) from the camera, now to its right, +x)
    [R + BOX + "campan(90,0); r(camtarget), r(campos)", "9.160254 -8.160254 0.5 0.5 -8.160254 0.5"],
    [R + BOX + "campan(0,90); r(camtarget), r(camup)", "0.5 -8.160254 9.160254 0 -1 0"],
    [R + BOX + "camroll(90); r(camup), disp([campos('mode') ' ' camup('mode')])", "1 0 0 auto manual"],
    [R + BOX + "camroll(-90); r(camup), camroll(90); r(camup)", "-1 0 0 0 0 1"],
    // (half of what is seen of the unit box from in front: 0.5)
    [R + BOX + "camdolly(1,0,0); r(camtarget), r(campos)", "1 0.5 0.5 1 -8.160254 0.5"],
    [R + BOX + "camdolly(0,-1,0); r(camtarget)", "0.5 0.5 0"],
    [R + BOX + "camdolly(0,0,0.5,'fixtarget'); r(camtarget), r(campos)", "0.5 0.5 0.5 0.5 -3.830127 0.5"],
    [R + "plot3([0 4],[0 2],[0 6]); axis([0 4 0 2 0 6]); p=campos; camdolly(1,2,3,'movetarget','data'); r(camtarget), r(campos-p)", "3 3 6 1 2 3"],
    ["camdolly(1,1,1,'movetarget','pixels')", "camdolly: 'pixels' is not supported in Sagebrush."],
    ["camorbit(1)", "Not enough input arguments."],
    ["camorbit(NaN,1)", "camorbit: the angles and distances must be finite real numbers."],
    ["camorbit(1,1,'data',[0 0 0])", "camorbit: the direction is 'x', 'y', 'z' or a vector of 3 finite numbers, not all 0."],
    ["camorbit(1,1,'camera','x')", "camorbit: a direction is given with 'data' only."],
    ["camorbit(1,1,'screen')", "camorbit: the coordinate system is 'data' or 'camera'."],
    ["camroll(1,2)", "camroll: wrong number of input arguments."],
    ["imagesc(magic(3)); a=gca; try, camorbit(5,5), catch, end; disp([a.CameraTargetMode a.CameraPositionMode])", "autoauto"],
  ]);
});

test("camlookat: the objects' middle, the same direction and angle, the box just in the view", () => {
  rows([
    // (a unit cube seen from in front at 90 degrees, orthographic: its half side 0.5 is seen from 0.5)
    [R + "plot3([0 4],[0 4],[0 4]); hold on; h=plot3([1 2],[1 2],[1 2]); axis([0 4 0 4 0 4]); view(0,0); camva(90); camlookat(h); r(camtarget), r(campos), r(camva)", "1.5 1.5 1.5 1.5 1 1.5 90"],
    // (in perspective its front side, 0.5 nearer, is what must fit)
    [R + "plot3([0 4],[0 4],[0 4]); hold on; h=plot3([1 2],[1 2],[1 2]); axis([0 4 0 4 0 4]); view(0,0); camproj perspective; camva(90); camlookat(h); r(campos)", "1.5 0.5 1.5"],
    [R + "h=plot3([0 1],[0 1],[0 1]); hold on; g=plot3([2 3],[2 3],[2 3]); camlookat([h g]); r(camtarget); camlookat(gca); r(camtarget)", "1.5 1.5 1.5 1.5 1.5 1.5"],
    // (an automatic angle is kept as it was, 2 atan(0.5 / (5 sqrt(3))) for the box from in front; half of 1 in 4 is seen, so 1/4 as far)
    [R + "plot3([0 4],[0 4],[0 4]); hold on; h=plot3([1 2],[1 2],[1 2]); axis([0 4 0 4 0 4]); view(0,0); camlookat(h); r(camva), r(campos)", "6.60861 1.5 -7.160254 1.5"],
    ["camlookat", "camlookat: there is no plotted object to look at."],
    ["surf(magic(3)); camlookat(3)", "camlookat: there is no plotted object to look at."],
    ["h=plot3(1,1,1); view(3); camlookat(h)", "camlookat: the objects are a single point."],
  ]);
});

test("lightangle: view's angles, back again, and a local light's distance", () => {
  rows([
    [R + BOX + "l=lightangle(90,0); r(l.Position), disp(l.Style)", "1 0 0 infinite"],
    [R + BOX + "l=lightangle(0,90); r(l.Position); lightangle(l,0,0); r(l.Position)", "0 0 1 0 -1 0"],
    [R + "surf(magic(5)); l=lightangle(-70,35); [a,e]=lightangle(l); r([a e])", "-70 35"],
    [R + BOX + "l=light('Style','local','Position',[0.5 0.5 3.5]); lightangle(l,90,0); r(l.Position)", "3.5 0.5 0.5"],
    ["a=axes; b=axes; l=lightangle(a,10,20); disp(l.Parent==a)", "1"],
    [BOX + "l=light; x=lightangle(l);", "lightangle: a light's angles are two outputs, [az, el] = lightangle(light)."],
    ["lightangle(1)", "Not enough input arguments."],
  ]);
});

test("alpha, alim and alphamap", () => {
  rows([
    ["h=bar(1:3); hold on; s=scatter(1:3,1:3,'filled'); p=plot(1:3); alpha(0.25); disp([h.FaceAlpha s.MarkerFaceAlpha s.MarkerEdgeAlpha])", "0.2500 0.2500 0.2500"],
    ["h=bar(1:3); hold on; s=scatter(1:3,1:3,'filled'); alpha(s,0.25); disp([h.FaceAlpha s.MarkerFaceAlpha])", "1.0000 0.2500"],
    ["s=surf(magic(3)); alpha clear; disp(s.FaceAlpha), alpha(gca,'opaque'); disp(s.FaceAlpha), alpha 0.5; disp(s.FaceAlpha)", "0 1 0.5000"],
    ["s=surf([4 6],[1 2 3],magic(3)(:,1:2)); alpha x; disp(s.AlphaData), alpha y; disp(s.AlphaData)", "4 6 4 6 4 6 1 1 2 2 3 3"],
    ["s=surf(magic(3)); alpha([1 2 3;4 5 6;7 8 10]); disp(alim), disp(s.FaceAlpha), alpha interp; disp(s.FaceAlpha), alpha texture; disp(s.FaceAlpha)", "1 10 flat interp texturemap"],
    ["s=surf(magic(3)); alpha rand; disp(size(s.AlphaData)), alpha none; disp(s.AlphaDataMapping)", "3 3 none"],
    ["p=patch([0 1 1],[0 0 2],'r'); alpha y; disp(p.FaceVertexAlphaData'), alpha(p,[5 6 7]'); disp(p.FaceVertexAlphaData')", "0 0 2 5 6 7"],
    ["h=imagesc(magic(3)); alpha x; disp(h.AlphaData), alpha color; disp(isequal(h.AlphaData,magic(3))), disp(h.AlphaDataMapping)", "1 1 none"],
    ["s=surf(magic(3)); try, alpha([1 2]), catch e, disp(e.message), end, disp(s.FaceAlpha)", "alpha: the alpha data must have the size of the object's color data. 1"],
    ["alpha(1.5)", "alpha: the transparency must be from 0 to 1."], ["alpha(NaN)", "alpha: the transparency must be from 0 to 1."],
    ["alpha([])", "alpha: the transparency must be a word or real numbers."], ["alpha foggy", "alpha: unknown word 'foggy'."],
    ["alpha", "Not enough input arguments."],
    ["disp(alim), disp(alim('mode')), alim([2 5]); disp(alim), disp(alim('mode')), alim auto; disp(alim)", "0 1 auto 2 5 manual 0 1"],
    ["surf(magic(3)); alpha z; alim manual; alpha([1 2 3;4 5 6;7 8 90]); disp(alim)", "1 9"],
    ["alim([3 1])", "ALim must be a vector of 2 finite increasing numbers."], ["alim(4)", "ALim must be a vector of 2 finite increasing numbers."],
    ["disp(isequal(alphamap,(0:63)/63)), alphamap([0 1 0.5]); disp(alphamap), a=gca; disp(a.Alphamap)", "1 0 1.0000 0.5000 0 1.0000 0.5000"],
    ["disp(alphamap('vup',5)), disp(alphamap('vdown',5)), disp(alphamap('rampup',5)), disp(numel(alphamap('rampdown')))", "0 0.5000 1.0000 0.5000 0 1.0000 0.5000 0 0.5000 1.0000 0 0.2500 0.5000 0.7500 1.0000 64"],
    ["alphamap([0 0.5 1]); alphamap('increase',0.25); disp(alphamap), alphamap decrease; disp(alphamap)", "0.2500 0.7500 1.0000 0.1500 0.6500 0.9000"],
    ["a=axes; alphamap(a,[0 1]); disp(numel(alphamap)), disp(numel(alphamap(a))), alphamap(gcf,[1 1 1]); disp(alphamap(a))", "64 2 1 1 1"],
    ["alphamap([0 2])", "An alphamap must be a vector of numbers from 0 to 1."], ["alphamap([0 NaN])", "An alphamap must be a vector of numbers from 0 to 1."],
    ["alphamap('vup',2.5)", "alphamap: the length must be a positive whole number."],
    ["alphamap spin", "alphamap: 'spin' is not supported in Sagebrush: which way it turns is not documented."],
  ]);
});

const opacities = (svg: string) => [...svg.matchAll(/<path[^>]*? fill-opacity="([^"]*)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);

test("pictures: each face's opacity, and the camera's part in the drawing", () => {
  const S = "surf([0 1 2 3;0 1 2 3],'FaceAlpha','flat','AlphaData',[1 2 3 9;1 2 3 9],";
  const { svg } = program([
    "figure('Visible','off')",
    S + "'AlphaDataMapping','direct'); alphamap([0.2 0.4 0.6]); print('direct.svg')",
    S + "'AlphaDataMapping','direct'); set(findobj(gca,'Type','surface'),'AlphaData',uint8([1 2 3 9;1 2 3 9])); print('direct8.svg')",
    "surf([0 1 2 3;0 1 2 3],'FaceAlpha','flat','AlphaData',[-1 0.25 0.5 9;0 0 0 0],'AlphaDataMapping','none'); print('none.svg')",
    // (limits [0 3] and three values: 0 is the first, 1 the second, 2 the third; beyond the limits the nearest)
    "surf([0 1 2 3;0 1 2 3]); alpha z; alim([0 3]); print('scaled.svg'); alim([10 11]); print('low.svg')",
    "surf(magic(3)); print('solid.svg'); alpha(0.5); print('half.svg')",
    "surf(magic(3)); a=gca; camproj perspective; print('deep.svg'); camproj orthographic; print('back.svg')",
    "surf(magic(3)); axis vis3d; print('p.svg'); campos([2 2 6]); camproj perspective; camva(100); print('inside.svg')",
  ].join("\n") + "\n", ["direct.svg", "direct8.svg", "none.svg", "scaled.svg", "low.svg", "solid.svg", "half.svg", "deep.svg", "back.svg", "inside.svg"]);
  assert.deepEqual(opacities(svg[0]), [0.2, 0.4, 0.6]);
  assert.deepEqual(opacities(svg[1]), [0.4, 0.6, 0.6]);
  assert.deepEqual(opacities(svg[2]), [0, 0.25, 0.5]);
  assert.deepEqual(opacities(svg[3]), [0.2, 0.4, 0.6]);
  assert.deepEqual(opacities(svg[4]), [0.2, 0.2, 0.2]);
  assert.deepEqual(opacities(svg[5]), []);
  assert.deepEqual(opacities(svg[6]), [0.5, 0.5, 0.5, 0.5]);
  assert.notEqual(svg[7], svg[5]);
  const plain = (t: string) => t.replace(/(id="|url\(#|href="#)[^")]*/g, "$1");
  assert.equal(plain(svg[8]), plain(svg[5]));
  for (const s of svg) assert.doesNotMatch(s, /nan|inf/i);
});

test("alpha: scatter plots on geographic and polar axes, by numbers, data and words; what has no such data is refused", () => {
  const { out, svg } = program([
    "geoscatter(1:3, 1:3, 'filled'); alpha([0 0.5 1]); saveas(gcf, 'g.svg')", "figure; h = polarscatter(1:3, 1:3, 'filled'); alpha(h, [0 0.5 1]); saveas(gcf, 'p.svg')",
    "disp(get(gca, 'ALim')), disp(h.AlphaData)", "try, alpha(h, 'x'), catch e, disp(e.message), end, disp(h.AlphaData)",
    "figure; h = plot(polyshape([0 0 1], [0 1 0])); alpha(h, 0.5), try, alpha(h, [0 1]), catch e, disp(e.message), end, disp(h.FaceAlpha)",
  ].join("\n"), ["g.svg", "p.svg"]);
  for (const s of svg) assert.deepEqual([...s.matchAll(/<circle[^>]*fill="rgba\([^"]*, ([\d.]+)\)"/g)].map((m) => Number(m[1]).toFixed(1)), ["0.0", "0.5"]);
  const l = out.split("\n").map((t) => t.trim().replace(/ +/g, " ")).filter((t) => t && !/^(Warning|Plot|Saved|Figure|\(fig)/.test(t));
  assert.deepEqual([l[0], l[1], l[3], l[5]], ["0 1", "0 0.5000 1.0000", "0 0.5000 1.0000", "0.5000"], out);
  assert.match(l[2], /^alpha: 'x' is for plots with XData/);
  assert.match(l[4], /^alpha of a polyshape's plot is supported/);
});
