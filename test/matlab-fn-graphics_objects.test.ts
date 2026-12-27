import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// lib/_matlab_fn/graphics_objects.py, and the groups, hidden label handles, tile options and automatic surface colors of
// lib/_matlab_plot.py that it needs. The expected values are the documentation's rules worked out by hand.
const cli = join(__dirname, "..", "src", "cli.js");

/** a program run in a directory of its own: its output, and its figures' SVG */
function run(code: string, figures = false): { out: string; svg: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "sb-gobjs-"));
  try {
    writeFileSync(join(dir, "main.m"), code);
    const r = spawnSync(process.execPath, [cli, ...(figures ? ["--figures", dir] : []), "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 240000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return { out: r.stdout, svg: readdirSync(dir).filter((f) => f.endsWith(".svg")).sort().map((f) => readFileSync(join(dir, f), "utf8")) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** each row's output, on one line with single spaces: programs run in one process, the figures closed between them */
function rows(cases: [string, string][]) {
  const got = run(cases.map(([code]) => `try\n${code}\ncatch e, disp(e.message), end\ndisp('===='), close all force, clear\n`).join(""))
    .out.split("====\n").map((t) => t.split("\n").filter((l) => !/^(Plot: |Figure with|Saved |\(figures )/.test(l)).join(" ").trim().replace(/\s+/g, " "));
  assert.deepEqual(cases.map(([code], k) => [code, got[k]]), cases);
}

test("gobjects, application data, guidata, findall and hidden handles", () => rows([
  ["disp(size(gobjects(3))); disp(size(gobjects(2,5))); disp(size(gobjects([2 1 4]))); disp(size(gobjects(0))); disp(size(gobjects(-2,3))); disp(size(gobjects))", "3 3 2 5 2 1 4 0 0 0 3 1 1"],
  ["gobjects(1.5)", "gobjects: the sizes must be integers, or one row vector of them."],
  ["gobjects(NaN)", "gobjects: each size must be a finite number."],
  ["H = gobjects(2,1)", "H = 2×1 GraphicsPlaceholder array: GraphicsPlaceholder GraphicsPlaceholder"],
  ["H = gobjects(0)", "H = 0×0 empty GraphicsPlaceholder array."],
  ["H = gobjects(1,3); H(2) = figure; disp(isgraphics(H)); H(3).Tag = 'a';", "0 1 0 Invalid or deleted object."],
  // (arrays grow, placeholders in the gaps)
  ["h(1) = figure; h(2) = figure; x = gobjects(0); x(end+1) = h(2); x(2,3) = h(1); disp(size(h)); disp(isgraphics(x)); disp(x(1) == h(2)); c = {h}", "1 2 1 0 0 0 0 1 1 c = 1×1 cell array {1×2 Figure}"],
  ["f = figure; setappdata(f,'Ab',{1,'x'}); disp([isappdata(f,'Ab') isappdata(f,'ab')]); v = getappdata(f,'Ab'); disp(v{2}); s = getappdata(f); disp(fieldnames(s))", "1 0 x {'Ab'}"],
  ["setappdata(figure,'2x',1)", "The name of application data must start with a letter, and have only letters, digits and underscores, 63 at most: '2x'."],
  ["f = figure; p = plot(1:2); disp(isempty(guidata(p))); guidata(p,[4 5]); disp(guidata(f)); guidata(f,6); disp(guidata(p))", "1 4 5 6"],
  // (three texts and two lines, one of each hidden)
  ["f = figure('HandleVisibility','off'); g = figure; disp([numel(findall(groot,'Type','figure')) numel(findobj('Type','figure'))]); disp(numel(findall(groot)))", "2 1 3"],
  ["figure; plot(1:3); t = ylabel('v'); disp(t.HandleVisibility); disp(numel(findall(gcf,'Type','text'))); cla reset; t = title('w'); disp(t.HandleVisibility)", "off 1 off"],
  ["findall([figure figure],'Type','figure')", "ans = 2×1 Figure array: Figure (1) Figure (2)"],
  ["figure; text([1 2],[1 2],{'aa','bb'}); findall(gca,'Type','text')", "ans = 2×1 Text array: Text (bb) Text (aa)"],
  ["figure; a = plot(1:2,'r'); hold on; b = plot(2:3,'b'); b.Tag = 'k9'; f = gcf; disp([numel(findall(f,'Type','line','-not','Color','r')) numel(findall(f,'Tag','k9','-or','Color','r')) numel(findall(f,'-regexp','Tag','\\d$')) numel(findall(f,'-property','LineStyle')) numel(findall(f,'flat')) numel(findall(f,'-depth',1)) numel(findall(f,{'Type','line','-or','Type','axes'},'-not','Tag','k9'))])", "1 2 1 2 1 2 2"],
  ["findall(figure,'Tag','none here')", "ans = 0×0 empty GraphicsPlaceholder array."],
  ["findall(figure,'Tag','a','-xor','Tag','b','-or','Tag','c')", "findall: '-xor' beside '-and' or '-or' is not supported: put the conditions that belong together in cell arrays."],
]));

test("copyobj", () => rows([
  ["figure; p = plot([1 4 2],'g--'); figure; a = axes; q = copyobj(p,a); q.YData(1) = 7; disp(p.YData(1)); disp(q.LineStyle); disp(q.Color); disp([q == p, q.Parent == a])", "1 -- 0 1 0 0 1"],
  ["figure; p = plot(1:3); a = subplot(1,2,1); p = plot(1:3); b = subplot(1,2,2); disp(size(copyobj(p,[a b]))); disp([numel(a.Children) numel(b.Children)])", "1 2 2 1"],
  ["figure; p = plot([1 2;3 4]); a = axes(figure); disp(size(copyobj(p,a))); disp(size(copyobj(p,[a a])))", "2 1 2 1"],
  ["figure; p = plot(1:3); copyobj([p p],gca)", "copyobj: an object can't be copied to the same parent more than once in a call."],
  ["figure; p = plot(1:3); copyobj(p,gcf)", "copyobj: the kind of parent is wrong: line object, figure parent."],
  ["figure; p = plot([1 2;3 4]); copyobj(p,[gca gca gca])", "copyobj: there must be as many parents as objects, or one of either."],
  ["figure; p = plot(1:3); p.ButtonDownFcn = @disp; p.UserData = 5; setappdata(p,'n',1); q = copyobj(p,gca); r = copyobj(p,gca,'legacy'); disp([isempty(q.ButtonDownFcn) isempty(r.ButtonDownFcn) isappdata(q,'n') isappdata(r,'n') q.UserData])", "1 0 0 1 5"],
  ["figure; a = subplot(2,2,3); plot(1:3); title('T'); b = copyobj(a,figure); b.Title.String = 'U'; disp(a.Title.String); disp(isequal(a.Position,b.Position)); disp(numel(b.Children)); disp(isempty(b.Legend))", "T 1 1 1"],
  ["figure; plot([1 2;3 4]); l = legend('p','q'); c = copyobj([gca l],figure); disp(size(c)); c(2).String = {'z','q'}; disp(l.String); disp(c(1).Legend.String)", "1 2 {'p'} {'q'} {'z'} {'q'}"],
  ["figure; plot(1:3); l = legend('p'); copyobj(l,figure)", "copyobj: a legend is copied together with its axes: copyobj([ax, h], parent)."],
  ["f = figure('Name','n'); plot(1:3); colorbar; g = copyobj(f,groot); disp([g.Number numel(findall(g,'Type','line')) numel(findall(g,'Type','colorbar'))]); close(f); disp(isgraphics(g))", "2 1 1 1"],
  ["a = axes(figure); plot(a,1:3); t = tiledlayout(figure,2,2); b = copyobj(a,t); disp(b.Layout.Tile); b.Layout.Tile = 3; c = nexttile(t,3); disp([b == c, b.Position(2) < 0.5]); b.Layout.TileSpan = [1 2]; b.Layout.Tile = 4;", "1 1 1 Layout.Tile: that is outside the layout."],
  ["t = tiledlayout(figure,1,2); nexttile(t); b = nexttile(t); c = copyobj(b,figure); disp(c.Position(1) > 0.5); set(c,'OuterPosition','default'); disp(c.Position)", "1 0.1300 0.1100 0.7750 0.8150"],
]));

test("newplot and reset", () => rows([
  ["newplot; disp(numel(findobj(gcf,'Type','axes')))", "1"],
  ["p = plot(1:2); a = gca; a.YGrid = 'on'; hold on; newplot; disp(isgraphics(p)); a.NextPlot = 'replacechildren'; newplot; disp([isgraphics(p) strcmp(a.YGrid,'on')]); hold off; b = newplot(a); disp([a == b strcmp(a.YGrid,'on')])", "1 0 1 1 0"],
  ["f = figure; plot(1:2); a = gca; f.NextPlot = 'replacechildren'; b = newplot; disp([isgraphics(a) isgraphics(b)]); disp(f.NextPlot); f.NextPlot = 'new'; newplot; disp(gcf == f)", "0 1 add 0"],
  ["p = plot(1:2); title('s'); a = gca; a.XLim = [0 9]; a.Position = [.1 .2 .3 .4]; reset(a); disp(a.XLim); disp(a.Position); disp([isgraphics(p) a.Title.String])", "1 2 0.1000 0.2000 0.3000 0.4000 " + String.fromCharCode(1)],
  ["f = figure('Name','q','Position',[5 6 300 200]); reset(f); disp(isempty(f.Name)); disp(f.Position); reset(plot(1:2))", "1 5 6 300 200 reset: only figures and axes are supported in Sagebrush, not a line object."],
]));

test("makehgtform, hggroup, hgtransform", () => rows([
  ["disp(isequal(makehgtform,eye(4))); disp(makehgtform('translate',[1 2 3],'scale',[4 5 6])); disp(isequal(makehgtform('translate',1,2,3),makehgtform('translate',[1 2 3])))", "1 4 0 0 1 0 5 0 2 0 0 6 3 0 0 0 1 1"],
  ["t = 0.3; c = cos(t); s = sin(t); e = @(A,B) max(max(abs(A(1:3,1:3)-B))) < 1e-15; disp([e(makehgtform('xrotate',t),[1 0 0;0 c -s;0 s c]) e(makehgtform('yrotate',t),[c 0 s;0 1 0;-s 0 c]) e(makehgtform('zrotate',t),[c -s 0;s c 0;0 0 1]) e(makehgtform('axisrotate',[0 5 0],t),[c 0 s;0 1 0;-s 0 c])])", "1 1 1 1"],
  ["makehgtform('scale',0)", "makehgtform: the scale factors must be positive."],
  ["makehgtform('axisrotate',[0 0 0],1)", "makehgtform: the axis must not be [0 0 0]."],
  ["makehgtform('zrotate',1i)", "makehgtform: the angle must be a finite number."],
  ["g = hggroup; a = line([0 5],[0 5],'Parent',g); disp([a.Parent == g, a.Parent.Parent == gca]); disp(xlim); g.Visible = 'off'; disp(xlim); disp(a.Visible); delete(g); disp(isgraphics(a))", "1 1 0 5 0 1 on 0"],
  ["h = hgtransform; p = plot([0 1],[0 0],'Parent',h); disp(isgraphics(h)); h.Matrix = makehgtform('translate',[10 0 0]); disp(xlim); disp(p.XData); k = hgtransform(h); q = line([0 0],[1 2],'Parent',k); k.Matrix = makehgtform('scale',2); disp(ylim); plot(1:2); disp(isgraphics(h))", "1 10 11 0 1 0 4 0"],
  ["h = hgtransform; h.Matrix = [1 0 0 0;0 1 0 0;0 0 1 0;0 0 1 1];", "Matrix: a perspective transform is not possible: the last row must be [0 0 0 1]."],
  ["h = hgtransform; hold on; b = bar(1:3); b.Parent = h;", "hgtransform: bar objects in it are not supported in Sagebrush: only lines, scatter plots, surfaces, patches, text and lights."],
  ["g = hggroup; h = hggroup(g); g.Parent = h;", "Parent: an object can't be put in itself."],
]));

test("rotate", () => rows([
  ["p = plot([1 2],[0 0]); rotate(p,[0 0 1],90,[0 0 0]); disp(p.XData); disp(p.YData); disp(isempty(p.ZData))", "0 0 1 2 1"],
  // (y goes to z about x; theta 90, phi 0 is the y axis, about which z goes to x)
  ["p = plot3([0 0],[1 2],[0 0]); rotate(p,[1 0 0],90,[0 0 0]); disp(p.YData); disp(p.ZData); rotate(p,[90 0],90,[0 0 0]); disp(p.XData); disp(p.ZData)", "0 0 1 2 1 2 0 0"],
  // (the center of the plot box [0 4] x [0 2])
  ["p = plot([0 4],[0 0]); axis([0 4 0 2]); rotate(p,[0 0 1],180); disp(p.XData); disp(p.YData)", "4 0 2 2"],
  ["s = surf([1 2 3;4 5 6]); rotate(s,[0 0 1],90,[0 0 0]); disp(s.XData); disp(s.YData); rotate(s,[1 0 0],180,[0 0 0]); disp(isequal(s.CData,s.ZData)); disp(s.ZData(2,3))", "-1 -1 -1 -2 -2 -2 1 2 3 1 2 3 1 -6"],
  ["C = [1 2;3 4]; s = surf([5 6;7 8],C); disp(s.CDataMode); s.ZData = zeros(2); disp(isequal(s.CData,C)); s = surf(eye(2)); s.ZData = 2*eye(2); disp(s.CData(1))", "manual 1 2"],
  ["p = patch([0 1 1],[0 0 1],'r'); rotate(p,[0 0 1],90,[0 0 0]); disp(p.Vertices)", "0 0 0 1 -1 1"],
  ["rotate(plot(1:2),[0 0 0],10)", "rotate: the direction must not be [0 0 0]."],
  ["rotate(bar(1:2),[0 0 1],10)", "rotate: turning bar objects is not supported in Sagebrush: only lines, surfaces and patches."],
  ["a = subplot(1,2,1); p = plot(1:2); b = subplot(1,2,2); q = plot(1:2); rotate([p q],[0 0 1],10)", "rotate: the objects must be in the same axes."],
]));

test("linkprop", () => rows([
  ["a = subplot(1,2,1); a.XGrid = 'on'; b = subplot(1,2,2); k = linkprop([a b],{'XGrid','View'}); disp(b.XGrid); view(b,20,40); disp(a.View); set(a,'XGrid','off'); disp(b.XGrid); c = axes; k.addtarget(c); disp(c.View); k.removetarget(b); a.XGrid = 'on'; disp([c.XGrid ' ' b.XGrid]); k.addprop('YDir'); c.YDir = 'reverse'; disp(a.YDir); removeprop(k,'YDir'); c.YDir = 'normal'; disp(a.YDir); delete(c); a.XGrid = 'off';", "on 20 40 off 20 40 on off reverse reverse"],
  ["a = plot(1:2); hold on; b = plot(2:3); k = linkprop([a b],'LineWidth'); k = linkprop([a b],'Marker'); a.LineWidth = 3; a.Marker = 'o'; disp(b.LineWidth); disp(b.Marker)", "0.5000 o"],
  ["k = linkprop([axes figure],'XLim');", "Unrecognized property 'XLim' for class 'matlab.ui.Figure'."],
  ["k = linkprop(axes,'CameraPosition');", "linkprop: the camera properties are not supported in Sagebrush: link 'View', which its axes keep."],
]));

test("refreshdata and linkdata", () => {
  const { out } = run([
    "u = [1 2 3]; v = [4 5 6]; p = plot(u,v); p.XDataSource = 'u'; p.YDataSource = 'v';",
    "v = v*2; disp(p.YData); refreshdata; disp(p.YData); v = 1:2; refreshdata(p); disp(lastwarn); disp(p.YData);",
    "try, refreshdata(p,'caller'), catch e, disp(e.message), end",
    "p.YDataSource = 'nov'; try, refreshdata(gcf), catch e, disp(e.message), end",
    "p.YDataSource = 'v(1)'; try, refreshdata(gca), catch e, disp(e.message), end",
    "close all; f = figure; a = [3 1 4 1]; h = bar(a); linkdata on; l = linkdata(f); disp(l.Enable); a(2) = 9; drawnow; disp(h.YData);",
    "linkdata off; a(2) = 2; drawnow; disp(h.YData); disp(l.Enable);",
    "b = a; figure; plot(a); linkdata on", "disp(lastwarn)",
  ].join("\n"));
  const lines = out.split("\n").filter((l) => !/^(Plot: |Saved |\(figures )/.test(l)).map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean);
  assert.deepEqual(lines, ["4 5 6", "8 10 12",
    "refreshdata: the sizes of the variables of a line's data sources don't go together: its data are not changed.", "8 10 12",
    "refreshdata: the workspace 'caller' is not supported in Sagebrush: only 'base'.",
    "refreshdata: there is no variable 'nov' in the base workspace (YDataSource).",
    "refreshdata: the data source 'v(1)' is not supported in Sagebrush: only the name of a variable.",
    "on", "3 9 4 1", "3 9 4 1", "off",
    "linkdata: more than one variable of the base workspace has the values of a line's YData, which is not linked: set its YDataSource."]);
});

test("pictures: a group's objects are drawn, moved by a transform, and not while it is invisible", () => {
  const { svg } = run([
    "figure; axis([0 4 0 4]); hold on; plot([1 2],[1 1],'r');",
    "figure; axis([0 4 0 4]); hold on; h = hgtransform; plot([0 1],[0 0],'r','Parent',h); h.Matrix = makehgtform('translate',[1 1 0]);",
    "figure; axis([0 4 0 4]); hold on; h = hgtransform; plot([0 1],[0 0],'r','Parent',h); h.Visible = 'off';",
    "figure; axes('XLim',[0 1],'YLim',[0 1],'ZLim',[0 1]); view(3); hold on; surf([0 0;1 1]);",
    "figure; axes('XLim',[0 1],'YLim',[0 1],'ZLim',[0 1]); view(3); hold on; h = hgtransform; h.Matrix = makehgtform('translate',[2 0 0]); surf([-1 0],1:2,[0 0;1 1],'Parent',h);",
  ].join("\n"), true);
  assert.equal(svg.length, 5);
  const red = (s: string) => (s.match(/<[^>]*#ff0000[^>]*>/g) ?? []).join("\n");
  assert.ok(red(svg[0]));
  assert.equal(red(svg[1]), red(svg[0]));
  assert.equal(red(svg[2]), "");
  const plain = (s: string) => s.replace(/sbclip\d+/g, "sbclip");
  assert.equal(plain(svg[4]), plain(svg[3]));
});

// (what an object keeps beside its properties, and the objects it refers to, are the copy's own)
test("copyobj: the copy shares nothing with the original", () => rows([
  ["a = animatedline([1 2],[3 4]); b = copyobj(a,gca); clearpoints(b); [x,y] = getpoints(a); disp(numel(x)); addpoints(a,5,5); disp(numel(getpoints(b))); addpoints(b,7,8); disp(numel(getpoints(a)))", "2 0 3"],
  ["a = animatedline([1 2],[3 4]); f = copyobj(gcf,groot); b = findall(f,'Type','animatedline'); b.MaximumNumPoints = 1; disp([numel(getpoints(a)) numel(getpoints(b))])", "2 1"],
  ["f = figure; t = annotation(f,'arrow'); g = copyobj(f,groot); u = findall(g,'Type','arrowshape'); u.X = [0 1]; disp(t.X); close(g); disp([isgraphics(t) isgraphics(u)])", "0.3000 0.4000 1 0"],
  ["f = figure; t = annotation(f,'arrow'); copyobj(t,axes)", "copyobj: the kind of parent is wrong: arrowshape object, axes parent."],
  ["[c,a] = pareto([3 2 1]); b = copyobj(a(1),figure); delete(b); disp(isgraphics(a(2)))", "1"],
  ["[c,a] = pareto([3 2 1]); b = copyobj(a,figure); b(2).YLim = [0 9]; disp(a(2).YLim); delete(findall(b(1),'Type','line')); disp([isgraphics(a(2)) isgraphics(b(2))])", "0 6 1 0"],
  ["[c,a] = pareto([3 2 1]); q = copyobj(c(2),a(1)); delete(q); disp(isgraphics(a(2))); copyobj(a(2),figure)", "1 copyobj: a second axes is copied together with its axes: copyobj([ax, h], parent)."],
  ["a = polaraxes; a.RLim = [0 3]; r = a.RAxis; b = copyobj(a,figure); b.RAxis.Limits = [0 9]; rtickformat(b,'%.2f'); disp([a.RLim b.RLim]); disp(rtickformat(a))", "0 3 0 9 %g"],
  ["plot(1:3); a = gca; b = copyobj(a,figure); xtickformat(b,'%.1f'); disp(xtickformat(a)); disp(b.XTickLabel(1)); disp(a.XTickLabel(1))", "%g {'1.0'} {'1'}"],
  ["p = plot(1:3); p.DataTipTemplate.DataTipRows(1).Label = 'A'; p.DataTipTemplate.FontSize = 20; q = copyobj(p,gca); disp(q.DataTipTemplate.FontSize); q.DataTipTemplate.DataTipRows(1).Label = 'B'; disp(p.DataTipTemplate.DataTipRows(1).Label)", "10 A"],
  ["p = plot(1:3); d = datatip(p,'DataIndex',3); copyobj(d,line(1:2,1:2))", "DataIndex must be a whole number from 1 to the number of data points, 2."],
  ["a = axes; tb = axtoolbar(a,{'pan'}); a.Interactions = panInteraction; b = copyobj(a,figure); disp(b.Toolbar == tb); delete(a); disp([isvalid(b.Toolbar) isvalid(tb)]); b.Interactions", "0 1 0 Interactions: the default set can't be read; it is known once the program sets it."],
  ["polar([0 1],[1 2]); a = gca; n = numel(findall(a)); b = copyobj(a,figure); hold on; polar([0 1],[1 50]); disp(numel(findall(a)) == n)", "1"],
  ["s = fsurf(@(x,y) x+y,[0 1],MeshDensity=3,ShowContours='on'); a = axes(figure); t = copyobj(s,a); n = @(o) numel(findall(o,'Type','contour')); disp(n(a)); delete(t); disp([n(a) n(s.Parent)])", "1 0 1"],
  ["f = figure; brush(f,'on'); g = copyobj(f,groot); b = brush(g); b.Color = 'g'; c = brush(f); disp(c.Color); disp(b.FigureHandle == g)", "1 0 0 1"],
  ["p = plot(1:3); a = polaraxes(figure); copyobj(p,a)", "A line object can't be put in polar axes."],
]));

test("copyobj: the copies are drawn", () => {
  const { svg } = run([
    "f = figure; annotation(f,'textbox',[.1 .1 .3 .3],'String','note'); a = axes; animatedline([1 2],[3 4],'Color','#123456'); copyobj(f,groot);",
    "figure; [c,a] = pareto([3 2 1],{'q','r','s'}); b = copyobj(a(1),figure);",
    "figure; polarplot([1 2 6]); p = gca; p.RLim = [0 7]; rtickformat(p,'%.3f'); q = copyobj(p,figure);",
  ].join("\n"), true);
  assert.equal(svg.length, 6);
  // (a color that was chosen, and texts that nothing else has: once in the original's picture, once in the copy's)
  for (const s of ["note", "#123456", ">100%<", "2.000"]) assert.equal(svg.filter((t) => t.includes(s)).length, 2, s);
});

test("findall: annotations, though no figure lists them among its Children", () => rows([
  ["f = figure; t = annotation(f,'arrow','Tag','mark'); disp(numel(findall(f,'Tag','mark'))); disp(numel(findall(groot,'Tag','mark'))); disp(numel(findobj(f,'Tag','mark'))); delete(t); disp(numel(findall(f,'Tag','mark')))", "1 1 0 0"],
  ["[c,a] = pareto([3 2 1]); disp(numel(findall(gcf,'Type','axes')))", "2"],
]));

test("linkprop: a property set by its function is linked too", () => rows([
  ["a = axes; b = axes; L = linkprop([a b],'XScale'); xscale(a,'log'); disp(b.XScale); xscale(b,'linear'); disp(a.XScale)", "log linear"],
  ["a = axes; b = axes; L = linkprop([a b],{'YScale','ZScale'}); yscale(b,'log'); zscale(a,'log'); disp(a.YScale); disp(b.ZScale)", "log log"],
  ["a = polaraxes; b = polaraxes; L = linkprop([a b],'RLim'); rlim(a,[0 7]); disp(b.RLim)", "0 7"],
]));

test("an indexed write that is refused leaves the property as it was", () => rows([
  ["h = hgtransform; try, h.Matrix(4,1) = 1; catch, end; disp(h.Matrix(4,1)); try, h.Matrix(:,1) = 0; catch, end; disp(h.Matrix(1,1)); h.Matrix(1,4) = 2; disp(h.Matrix(1,4))", "0 1 2"],
  ["a = axes; a.CLim = [0 1]; a.XLim = [0 2]; try, a.CLim(1) = 5; catch, end; try, a.XLim(1) = 9; catch, end; try, a.ColorOrder(1,1) = 7; catch, end; disp([a.CLim a.XLim a.ColorOrder(1,1) <= 1])", "0 1 0 2 1"],
  ["r = rectangle('Position', [0 0 2 3], 'Curvature', [0 1]); try, r.Position(3) = -1; catch, end; try, r.Curvature(2) = 4; catch, end; disp([r.Position r.Curvature])", "0 0 2 3 0 1"],
  ["f = figure; p = f.Position; try, f.Position(3) = -5; catch, end; disp(isequal(p, f.Position))", "1"],
  ["p = polaraxes; p.ThetaTick = [0 90 180]; try, p.ThetaTick(1) = 100; catch, end; disp(p.ThetaTick)", "0 90 180"],
  ["p = plot(1:3); try, p.EdgeColor = 'nocolor'; catch e, disp(e.message), end; p.EdgeColor", "Invalid color name 'nocolor'. Unrecognized property 'EdgeColor' for class 'matlab.graphics.chart.primitive.Line'."],
  // (what is accepted is still set: elements, growth, deletion, an array of objects, cells, a structure in UserData)
  ["p = plot(1:3); p.YData(2) = 9; p.YData(5) = 4; disp(p.YData); p.YData([1 2]) = []; disp(p.YData); h = plot([1 2; 3 4]); h(2).YData(1) = 8; disp(h(2).YData)", "1 9 3 0 4 3 0 4 8 4"],
  ["plot(1:3); a = gca; a.XTick = 1:3; a.XTickLabel{2} = 'two'; disp(a.XTickLabel{2}); a.UserData.b{2} = 4; a.UserData.c = 1; disp(a.UserData.b{2}); a.Children(1).Tag = 't'; disp(a.Children(1).Tag)", "two 4 t"],
]));

test("grouped data on a logarithmic z axis, and a handle's transpose", () => rows([
  ["h = plot3(1:3, 1:3, [-1 1 100]); h.Parent = hggroup; hold on; plot3(1:2, 1:2, [10 100]); zscale log; disp(zlim)", "1 100"],
  ["h = plot3(1:3, 1:3, [-1 1 100]); h.Parent = hggroup('Parent', hggroup); zscale log; disp(zlim)", "1 100"],
  ["h = plot3(1:3, 1:3, [-1 1 100]); hold on; plot3(1:2, 1:2, [10 100]); zscale log; disp(zlim)", "1 100"],
  ["p = plot(1:3); disp(isgraphics(p')); disp(isequal(p', p)); disp(isequal(p.', p)); disp(isequal(gca', gca)); h = plot([1 2; 3 4]); disp(size(h'))", "1 1 1 1 1 2"],
]));

test("copyobj: axes with two y-axes, whose parts are the copy's own", () => rows([
  ["yyaxis left; h = plot(1:3); ylabel('L'); ytickformat('%.2f'); yyaxis right; plot(4:6); ylabel('R'); b = copyobj(gca, figure); delete(h); yyaxis(b, 'left'); disp(numel(b.Children)); disp(b.YLabel.String); disp(ytickformat); b.YLabel.String = 'Q'; yyaxis(b, 'right'); disp(b.YLabel.String)", "1 L %.2f R"],
]));

test("copyobj: a binned chart takes its tiles along; the copied legend of two y-axes lists each line once", () => rows([
  ["h = binscatter(0:3, 0:3, 2); b = copyobj(h, axes(figure)); b.NumBins = [3 3]; disp(b.Values); disp(h.NumBins)", "1 0 0 0 1 0 0 0 2 2 2"],
  ["h = binscatter(0:3, 0:3, 2); d = tempname; mkdir(d); f = figure; b = copyobj(h, axes(f)); colormap(f, 'gray'); saveas(f, fullfile(d, 'a.svg')); disp(numel(strfind(fileread(fullfile(d, 'a.svg')), '<path')) > 1); delete(b); disp(numel(findall(gca, 'Type', 'patch'))); disp(isvalid(h)); rmdir(d, 's')", "1 0 1"],
  ["yyaxis left; plot(1:3); yyaxis right; plot(2:4); legend('a', 'b'); f = copyobj(gcf, groot); disp(strjoin(f.CurrentAxes.Legend.String, ',')); hold on; plot(3:5); disp(strjoin(f.CurrentAxes.Legend.String, ','))", "a,b a,b,data3"],
]));

test("findall: the objects of both y-axes and their labels (findall's page: all descendants)", () => rows([
  ["yyaxis left; plot(1:3); ylabel('LL'); yyaxis right; plot([1 2; 3 4]); ylabel('RR'); disp(numel(findall(gcf, 'Type', 'line'))); disp(numel(findall(gcf, 'String', 'LL'))); disp(numel(findall(gcf, 'String', 'RR'))); disp(numel(findobj(gcf, 'Type', 'line')))", "3 1 1 3"],
]));

test("findobj and findall by '-property' find what isprop says exists; a refused legend text changes nothing", () => rows([
  ["a = axes; disp([isprop(a, 'Color') numel(findobj(a, 'flat', '-property', 'Color')) numel(findobj(a, 'flat', '-property', 'color')) numel(findobj(a, 'flat', '-property', 'LineJoin'))])", "1 1 1 0"],
  ["f = figure; a = axes; h = surf(magic(3)); disp(numel(findobj(f, '-property', 'Color'))), disp(numel(findobj(f, '-property', 'FaceAlpha')))", "2 1"],
  ["f = figure; plot(1:3); disp(numel(findall(f, 'flat', '-property', 'PaperSize'))), disp(numel(findall(f, '-property', 'LineJoin')))", "1 1"],
  ["plot([1 2; 3 4]); L = legend('a', 'b'); try, L.String = {'new', '\\bogus'}; catch, disp('refused'), end, disp(strjoin(L.String)); L.String = {'c', 'd'}; disp(strjoin(L.String))", "refused a b c d"],
]));
