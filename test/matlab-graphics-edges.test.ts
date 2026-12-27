import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Graphics objects, validators and formats at the cases MathWorks' pages settle: figure, close, clf, axes, subplot,
// tiledlayout, nexttile, legend, colorbar, zoom, axis and the properties of each object.
const cli = join(__dirname, "..", "src", "cli.js");

/** each row's output, on one line with single spaces: programs run in one process, the figures closed between them */
function rows(cases: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-gedges-"));
  try {
    const text = cases.map(([code]) => `try\n${code}\ncatch e, disp(e.message), end\ndisp('===='), close all force, clear\n`).join("");
    writeFileSync(join(dir, "main.m"), text);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const got = r.stdout.split("====\n").map((t) => t.trim().replace(/\s+/g, " "));
    assert.deepEqual(cases.map(([code], k) => [code, got[k]]), cases);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** a program's figure as SVG text */
function svg(code: string) {
  const dir = mkdtempSync(join(tmpdir(), "sb-gedges-"));
  try {
    const r = spawnSync(process.execPath, [cli, "--matlab", "-c", `figure('Visible', 'off'); ${code}; print('p.svg')`], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return readFileSync(join(dir, "p.svg"), "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("figures: numbers, hidden ones, close and its callbacks", () => {
  rows([
    ["a=axes; r=groot; r.Parent=a;", "Parent: groot has no parent."],
    ["f=figure('CloseRequestFcn',{@(s,e,k)disp(k),3}); ok=close(f); disp([ok isgraphics(f)])", "3 0 1"],
    ["f=figure('CloseRequestFcn',[]); ok=close(f); disp([ok isgraphics(f)])", "0 1"],
    ["a=figure; a.IntegerHandle='off'; b=figure; a.IntegerHandle='on'; disp([a.Number b.Number]); close(b.Number); disp([isgraphics(a) isgraphics(b)])", "2 1 1 0"],
    ["a=figure; a.IntegerHandle='off'; x=axes; b=figure; y=axes; clf(b.Number); disp([isgraphics(x) isgraphics(y)])", "1 0"],
    ["a=figure; b=figure('HandleVisibility','off'); close force; disp([isgraphics(a) isgraphics(b)])", "0 1"],
    ["a=figure; b=figure('HandleVisibility','off'); close hidden; disp([isgraphics(a) isgraphics(b)])", "1 0"],
    ["f=figure('HandleVisibility','off'); r=groot; r.ShowHiddenHandles='on'; n=numel(r.Children); r.ShowHiddenHandles='off'; disp([n numel(r.Children)])", "1 0"],
    ["f=figure; a=subplot(2,1,1); g=figure; subplot(a); disp(isequal(gcf,g))", "1"],
    ["f=figure('Position',[10 10 560 420]); a=axes('Units','pixels','Position',[20 20 100 100]); b=axes('Position',[.5 .5 .2 .2]); f.Position=[10 10 1120 840]; disp([a.Position b.Position*10])", "20 20 100 100 5 5 2 2"],
  ]);
});

test("objects: colors, defaults, callbacks and what is deleted with them", () => {
  rows([
    ["h=surf(magic(3),'FaceColor','interp'); set(h,'EdgeColor','interp'); disp([h.FaceColor h.EdgeColor])", "interpinterp"],
    ["h=plot(1:2); a=gca; c=h.Color; a.ColorOrderIndex=1; a.ColorOrder=[1 0 0]; disp(isequal(c,h.Color)); hold on; k=plot(1:2); disp(k.Color)", "1 1 0 0"],
    ["h=plot(1:2); a=gca; a.ColorOrder=[1 0 0]; disp(h.Color)", "1 0 0"],
    ["set(groot,'DefaultLineColor','r'); h=line; disp(h.Color); set(groot,'DefaultLineColor','remove'); h=line; disp(h.Color*1000)", "1 0 0 0 447 741"],
    ["a=axes; delete(title('old')); disp(isempty(a.Title.String)); title('new'); disp(a.Title.String)", "1 new"],
    ["h=plot(1:2); h.DeleteFcn=[]; cla; disp(isgraphics(h))", "0"],
    ["set(gcf,'Visible','off'); plot(1:3,'CreateFcn',@(s,e)disp(42)); axes('CreateFcn',@(s,e)disp(strcmp(s.Tag,'ready')),'Tag','ready'); h=plot(1:2); set(h,'CreateFcn',@(s,e)disp(43))", "42 1"],
    ["set(gcf,'Visible','off'); plot(1:3); l=legend('A'); t=l.Title; delete(l); c=colorbar; u=c.Label; delete(c); disp([isgraphics(t) isgraphics(u)])", "0 0"],
    ["set(gcf,'Visible','off'); plot(1:3); l=legend('A'); hold on; plot(2:4,'DisplayName','B'); l.AutoUpdate='off'; plot(3:5); disp(numel(l.String)), disp(l.String{2})", "2 B"],
    ["a=axes; hold on; a.ColorOrder=eye(3); a.LineStyleOrder={'-','--'}; a.LineStyleCyclingMethod='withcolor'; h=plot3(1:2,1:2,1:2); k=plot3(1:2,1:2,1:2); disp([h.LineStyle ' ' k.LineStyle]), disp(k.Color)", "- -- 0 1 0"],
    ["set(gcf,'Visible','off'); h=plot3(1:2,1:2,1:2,'r',1:3,1:3,1:3); disp([numel(h) numel(h(2).ZData) h(1).Color])", "2 3 1 0 0"],
  ]);
});

test("axes: limits, zoom, ratios and hold", () => {
  rows([
    ["semilogy([1 1000]); axis padded; y=ylim; disp([y(1)>0.5 y(1)<1 y(2)>1000 y(2)<2000])", "1 1 1 1"],
    ["a=subplot(2,1,1); b=subplot(2,1,2); linkaxes([a b],'x'); xlim(a,[0 8]); zoom(gcf,2); disp([xlim(a) xlim(b)])", "2 6 2 6"],
    ["a=subplot(2,1,1); b=subplot(2,1,2); linkaxes([a b],'x'); xlim(a,[0 8]); zoom(a,2); disp([xlim(a) xlim(b)]); zoom(a,'out'); disp([xlim(a) xlim(b)])", "2 6 2 6 0 8 0 8"],
    ["set(gcf,'Visible','off'); surf(magic(3)); axis vis3d; a=gca; disp([a.DataAspectRatioMode a.PlotBoxAspectRatioMode])", "manualmanual"],
    ["hold(1); disp(ishold); hold(false); disp(ishold)", "1 0"],
  ]);
});

test("tiled layouts: their axes are in them, tiles counted by columns, spacing", () => {
  rows([
    ["t=tiledlayout(2,2); s=get(t); disp(s.GridSize')", "2 2"],
    ["t=tiledlayout(1,2); a=nexttile; disp([isequal(a.Parent,t) numel(t.Children) isequal(t.Parent,gcf)]); delete(t); disp(isgraphics(a))", "1 1 1 0"],
    ["t=tiledlayout(1,2); a=nexttile; clf; disp([isgraphics(t) isgraphics(a)]); nexttile; disp(numel(findobj(gcf,'Type','axes')))", "0 0 1"],
    ["tiledlayout(2,2,'TileIndexing','columnmajor'); a=nexttile(2); b=nexttile; c=nexttile; disp([a.Position(1)<.2 a.Position(2)<.2 b.Position(1)<.2 b.Position(2)>.5 c.Position(1)>.5 c.Position(2)>.5])", "1 1 1 1 1 1"],
    ["tiledlayout(1,2,'TileSpacing','none'); a=nexttile; b=nexttile; disp(abs(a.Position(1)+a.Position(3)-b.Position(1))<1e-9)", "1"],
    ["t=tiledlayout(1,2); xlabel(t,'x')", "A tiled layout's subtitle and axis labels are not supported yet."],
    ["t=tiledlayout(1,2); title(t,'Big'); disp(t.Title.String), isempty(t.XLabel.String)", "Big ans = logical 1"],
    ["f=figure; t=tiledlayout(1,2); a=nexttile; g=figure; b=axes; b.Parent=t; disp([isequal(b.Parent,t) numel(t.Children) numel(g.Children)])", "1 2 0"],
  ]);
  assert.notEqual(svg("tiledlayout(1,2); nexttile, plot(1:2), nexttile, plot(1:2)"),
    svg("tiledlayout(1,2,'TileSpacing','none','Padding','tight'); nexttile, plot(1:2), nexttile, plot(1:2)"));
});

test("tiled layouts: growing, moving, resizing, and what subplot does to them", () => {
  rows([
    ["tiledlayout('flow','TileIndexing','columnmajor'); a=nexttile(2,[2 1]); disp(isgraphics(a))", "1"],
    ["t=tiledlayout(1,2); a=nexttile; h=plot(1:3); try, subplot(1,1,2); catch, end; disp([isgraphics(t) isgraphics(a) isgraphics(h)])", "1 1 1"],
    ["a=nexttile; h=plot(1:3); subplot(2,1,1,a); disp([isgraphics(a) isgraphics(h)]); disp(isequal(a.Parent,gcf))", "1 1 1"],
    ["t=tiledlayout(1,2); a=nexttile; g=figure; t.Parent=g; b=nexttile; disp([isgraphics(t) isgraphics(a) isequal(b.Parent,t)])", "1 1 1"],
    ["t=tiledlayout(1,2); a=nexttile; g=figure; t.Parent=g; b=nexttile(t); disp([isgraphics(t) isgraphics(a) isequal(gcf,g)])", "1 1 1"],
    ["t=tiledlayout(1,2); t.GridSize=[2 3]; disp(t.GridSize); nexttile(6); t.GridSize=[1 1];", "2 3 GridSize can be set only while the layout is empty."],
    ["t=tiledlayout(1,2,'CreateFcn',@(s,e)nexttile(s)); disp(numel(t.Children))", "1"],
    ["t=tiledlayout('vertical'); a=nexttile; b=nexttile(2); disp(t.GridSize); t=tiledlayout('horizontal'); nexttile(3); disp(t.GridSize)", "2 1 1 3"],
    ["t=tiledlayout('horizontal','TileIndexing','columnmajor'); nexttile(3); disp(t.GridSize); t=tiledlayout('vertical','TileIndexing','columnmajor'); nexttile(2,[2 1]); disp(t.GridSize)", "1 3 3 1"],
    ["t=tiledlayout('flow'); a=nexttile(3,[1 2]); b=nexttile(9); disp([isgraphics(a) isgraphics(b)]); try, t=tiledlayout('vertical'); nexttile(2,[1 2]); catch e, disp(e.message), end, disp(t.GridSize)", "1 1 nexttile: a vertical layout has no room for 1-by-2 tiles from tile 2. 1 1"],
    ["t=tiledlayout(2,2); a=nexttile; set(gcf,'Position',[10 10 40 40]); t.Padding='compact'; p=a.Position; disp([all(p>=0) all(p<=1)])", "1 1"],
  ]);
});

test("arrays of graphics objects grow by assignment, with placeholders in the gaps", () => {
  rows([
    ["for k=1:3, a(k)=subplot(1,3,k); end; disp(size(a)); disp([a(1)==gca a(3)==gca]); subplot(a(1)); disp([a(1)==gca a(3)==gca])", "1 3 0 1 1 0"],
    ["f(1)=figure(11); f(2)=figure(17); f(3)=f(1); disp(size(f)); disp([f.Number]); close(f(1:2)); disp(isgraphics(f))", "1 3 11 17 11 0 0 0"],
    ["f=figure; f(2,1)=axes; disp(size(f)); f(3)=f(1); disp(size(f)); f(:,2)=f([3 2 1]); disp(size(f)); disp([f(1,1)==f(3,2) f(2,2)==f(2,1) f(1,1)==f(2,1)])", "2 1 3 1 3 2 1 1 0"],
    ["f=figure; g=[]; g(1)=f; disp(size(g)); g(end+1)=axes; disp(size(g)); g([4 3])=[f g(2)]; disp([g(3)==g(2) g(4)==f])", "1 1 1 2 1 1"],
    ["f=figure; h(1:3)=f; h([4 4])=axes; disp(size(h)); disp([h(3)==f h(4)==f])", "1 4 1 0"],
    ["f=figure; k(1,1,1)=f; k(1,1,2)=axes; disp(size(k)); disp([k(1)==f k(2)==f])", "1 1 2 1 0"],
    ["f=figure; g=f; g(2)=axes; disp([numel(f) numel(g)]); g(1)=[]; disp(g==gca)", "1 2 1"],
    ["f=figure; f(3)=axes; disp(size(f)); disp(isgraphics(f))", "1 3 1 0 1"],
    ["h(2)=figure; disp(size(h)); disp(isgraphics(h))", "1 2 0 1"],
    ["f=figure; f(2)=axes; try, f([3 5])=f; catch e, disp(e.message), end; try, f(2,2)=f(1); catch e, disp(e.message), end; disp(size(f)); disp(isgraphics(f))", "2 5 1 1 1 0 1 0 1 0 0 0"],
    ["m(1)=containers.Map;", "An array of containers.Map objects is not supported in Sagebrush: use a cell array."],
  ]);
});

test("axes, lines and figures: moving, padding, set color indices, plot3's columns, zoom reset, vis3d and new figures", () => {
  rows([
    ["a=axes('Position',[.1 .2 .3 .4]); g=figure; a.Parent=g; disp(a.Position*10)", "1 2 3 4"],
    ["a=axes('Units','pixels','Position',[20 20 100 100]); g=figure('Position',[1 1 800 800]); a.Parent=g; disp(a.Position)", "20 20 100 100"],
    ["semilogy([1e-200 1e200]); axis padded; y=ylim; disp([all(isfinite(y)) all(y>0) y(1)<1e-200 y(2)>1e200])", "1 1 1 1"],
    ["semilogy([1e-300 1e300]); axis padded; y=ylim; disp([all(isfinite(y)) all(y>0)])", "1 1"],
    ["a=axes; hold on; a.ColorOrderIndex=1; h=plot(1:2); c=h.Color; a.ColorOrder=[1 0 0]; disp(isequal(c,h.Color))", "1"],
    ["a=axes; a.ColorOrderIndex=2; h=plot(1:2); c=h.Color; a.ColorOrder=[1 0 0]; disp(h.Color)", "1 0 0"],
    ["h=plot3(1:3,1:3,[1 2;3 4;5 6]); disp(numel(h)); disp(h(2).ZData)", "2 2 4 6"],
    ["h=plot3([1 2 3;4 5 6],[1 2 3;4 5 6],1:3); disp(numel(h)); disp(h(1).XData); disp(h(1).ZData)", "2 1 2 3 1 2 3"],
    ["h=plot3(1:2,1:2,1:2); try, plot3(1:3,1:3,1:2); catch e, disp(e.message), end, disp(isgraphics(h))", "Vectors must be the same length. 1"],
    ["a=subplot(2,1,1); b=subplot(2,1,2); linkaxes([a b],'x'); xlim(a,[0 8]); zoom(a,2); zoom(a,'reset'); zoom(a,2); zoom(a,'out'); disp([xlim(a) xlim(b)])", "2 6 2 6"],
    ["set(groot,'DefaultFigureCreateFcn',@(s,e)disp(42)); f=gcf; set(groot,'DefaultFigureCreateFcn','remove'); disp(isgraphics(f))", "42 1"],
    ["t=tiledlayout(1,2); a=nexttile; plot(1:2); l=legend('a'); c=colorbar; disp([isequal(l.Parent,t) isequal(c.Parent,t)]); figure; plot(1:2); l=legend('a'); disp(isequal(l.Parent,gcf))", "1 1 1"],
    ["a=axes; plot(1:3); axis vis3d; disp([a.DataAspectRatioMode ' ' a.PlotBoxAspectRatioMode ' ' a.CameraViewAngleMode]); axis normal; disp(a.CameraViewAngleMode)", "manual manual manual auto"],
    ["surf(magic(3)); axis vis3d; a=gca; disp([a.DataAspectRatioMode a.CameraViewAngleMode])", "manualmanual"],
    ["for k=1:160, f=figure('Visible','off'); end; disp(f.Number)", "160"],
  ]);
  // (axis vis3d holds the ratios, so a 2-D axes is drawn as before it)
  const plain = (t: string) => t.replace(/(id="|url\(#|href="#)[^")]*/g, "$1");
  assert.equal(plain(svg("subplot(1,2,1); plot(1:3); axis vis3d")), plain(svg("subplot(1,2,1); plot(1:3)")));
});

test("tiled layouts: growing one that has plots keeps them, each in tiles of its own", () => {
  rows([
    ["tiledlayout('flow','TileIndexing','columnmajor'); nexttile; a=nexttile([1 2]); h=plot(1:3); nexttile; nexttile(5); disp([isgraphics(a) isgraphics(h)])", "1 1"],
    ["tiledlayout('flow','TileIndexing','columnmajor'); a=nexttile([1 2]); nexttile; c=nexttile; nexttile(5); disp(c.Position(2)==a.Position(2) && c.Position(1)<sum(a.Position([1 3])))", "0"],
    ["tiledlayout('flow'); nexttile; a=nexttile([2 1]); h=plot(1:3); nexttile; nexttile(7); disp([isgraphics(a) isgraphics(h) numel(findobj(gcf,'Type','axes'))])", "1 1 4"],
    ["t=tiledlayout('flow'); a=nexttile; h=plot(1:3); b=nexttile(9); disp([t.GridSize(:)' isgraphics(h) isgraphics(b)])", "3 3 1 1"],
    ["t=tiledlayout('vertical'); a=nexttile; plot(1:3); b=nexttile; plot(1:3); nexttile(5); disp([t.GridSize(:)' isgraphics([a b])])", "5 1 1 1"],
    ["t=tiledlayout('vertical'); a=nexttile(2,[2 1]); b=nexttile(4); try, nexttile(5,[1 2]); catch, disp('refused'), end, disp([t.GridSize(:)' isgraphics([a b])])", "refused 4 1 1 1"],
    ["t=tiledlayout(2,2); a=nexttile([1 2]); b=nexttile; p=[a.Position b.Position]; t.TileIndexing='columnmajor'; disp(isequal(p,[a.Position b.Position])); c=nexttile; disp([isgraphics([a b]) c.Position(1)>.5 c.Position(2)<.5])", "1 1 1 1 1"],
  ]);
});

test("a colorbar is drawn on its side of the axes, its labels repeated", () => {
  const bar = (place: string, more = "") => svg(`imagesc(magic(3)); c = colorbar('${place}'); ${more}`);
  // (each place its own geometry, inside or outside: the clip identifiers don't count)
  const places = ["north", "south", "east", "west"].flatMap((p) => [p, p + "outside"]);
  const plain = (t: string) => t.replace(/(id="|url\(#|href="#)[^")]*/g, "$1");
  assert.equal(new Set(places.map((p) => plain(bar(p)))).size, 8);
  const text = bar("southoutside", "c.Ticks = 1:2:7; c.TickLabels = {'low', 'high'};");
  assert.deepEqual([text.split(">low<").length, text.split(">high<").length], [3, 3]);
});

test("validators and formats: complex, sparse, missing and empty values", () => {
  rows([
    ["format short; a=format; format long; b=format; c=format; format short; disp([isequal(a,b) isequaln(a,b) isequal(b,c)])", "0 0 1"],
    ["z=complex(sparse(1),sparse([0 2])); disp(issparse(z)); disp(isequal(z,[1 1+2i])); z=complex(sparse([0 2]),sparse(0)); disp([nnz(z) isreal(z)])", "1 1 1 0"],
    ["z=complex(sparse(1)); disp(isreal(z)); disp(full(complex(z,sparse([0 2]))))", "0 complex: the real and imaginary parts must both be real when two are given."],
    ["mustBeReal(complex([])); mustBeReal(sparse(1e6,1e5)); disp('ok'), mustBeReal(complex(sparse(1)))", "ok Value must be real."],
    ["mustBeNonmissing(NaT)", "Value must not have missing data."],
    ["mustBeNonmissing(seconds(NaN))", "Value must not have missing data."],
    ["mustBeNonmissing(complex(1,NaN))", "Value must not have missing data."],
    ["mustBeNonmissing(sparse(1e6,1e5)); mustBeNonmissing(datetime(2024,1,1)); mustBeInteger([1i 2]); disp('ok')", "ok"],
    ["mustBeInteger(1.5i)", "Value must be integer."],
  ]);
});

test("engineering formats, and sparse matrices in them and in format +", () => {
  rows([
    ["format shortEng; disp(5.123456789); disp(51.23456789); disp([0.8147237 1000]); disp(999.99996); disp(-1e-5); disp(0)", "5.1235e+000 51.2346e+000 814.7237e-003 1.0000e+003 1.0000e+003 -10.0000e-006 0.0000e+000"],
    ["format longEng; disp(5.123456789); disp(512.3456789); disp(5e-324); disp(realmax); disp(Inf)", "5.12345678900000e+000 512.345678900000e+000 4.94065645841247e-324 179.769313486232e+306 Inf"],
    ["format short eng; f=format; disp(f.NumericFormat); disp(1-2i); disp(sparse(pi))", "shortEng 1.0000e+000 - 2.0000e+000i (1,1) 3.1416e+000"],
    ["format +; disp(sparse([2 0 -3]))", "(1,1) + (1,3) -"],
    ["format rat; f=format; disp(f.NumericFormat); disp(0.5); disp(sparse(0.5))", "rational 1/2 (1,1) 1/2"],
  ]);
});
