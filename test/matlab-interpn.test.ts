import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// interpn against interp3, interp2 and interp1 (whose values other tests compare with MATLAB's own), the sizes
// MathWorks' interpn page states, and interp3 beside a NaN or Inf, in complex data and with a complex fill value.

const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-interpn-"));
  writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

function checks(setup: string[], conditions: string[]) {
  const out = run([...setup, ...conditions.map((c, i) => `fprintf('%d %d\\n', ${i}, ${c});`)]);
  const failed = conditions.filter((_, i) => !out.split("\n").includes(`${i} 1`));
  assert.deepEqual(failed, [], out);
}

const VOLUME = [
  "[X,Y,Z] = meshgrid(0:4, 0:3, 0:5); V = sin(1.7*X + 0.3) .* cos(0.9*Y - 0.2) + exp(0.31*Z) ./ (1 + X.^2);",
  "p = [2 1 3]; x = permute(X,p); y = permute(Y,p); z = permute(Z,p); v = permute(V,p);",
  "xq = mod((1:40) * 0.6180339887498949, 1) * 4; yq = mod((1:40) * 0.7548776662466927, 1) * 3; zq = mod((1:40) * 0.5698402909980532, 1) * 5;",
  "near = @(a, b) isequal(size(a), size(b)) && isequal(isnan(a), isnan(b)) && all(abs(a(:) - b(:)) < 1e-12 | isnan(a(:)));",
];

test("interpn: interp3's, interp2's and interp1's values, with the first two dimensions in ndgrid's order", () => {
  checks(VOLUME, [
    "isequal(interpn(x,y,z,v,xq,yq,zq), interp3(X,Y,Z,V,xq,yq,zq))",
    "isequal(interpn(x,y,z,v,xq,yq,zq,'nearest'), interp3(X,Y,Z,V,xq,yq,zq,'nearest'))",
    "near(interpn(x,y,z,v,xq,yq,zq,'cubic'), interp3(X,Y,Z,V,xq,yq,zq,'cubic'))",
    "near(interpn(x,y,z,v,xq,yq,zq,'spline'), interp3(X,Y,Z,V,xq,yq,zq,'spline'))",
    "isequal(interpn(4:-1:0,(0:3)',0:5,flip(v),xq,yq,zq), interpn(x,y,z,v,xq,yq,zq))",
    "isequal(interpn(v(:,:,1),xq+1,yq+1), interp2(V(:,:,1),xq+1,yq+1))",
    "near(interpn(v,2,'spline'), permute(interp3(V,2,'spline'),p)) && isequal(interpn(v), permute(interp3(V),p))",
    "near(interpn(1:5,[12 16 31 10 6],1:.1:5,'cubic'), interp1(1:5,[12 16 31 10 6],1:.1:5,'cubic'))",
    "isequal(interpn(1:5,[12 16 31 10 6],1:.1:5,'pchip'), interp1(1:5,[12 16 31 10 6],1:.1:5,'pchip')) && isnan(interpn(1:5,[12 16 31 10 6],0,'pchip'))",
    "isequal(interpn(1:5,[12 16 31 10 6],0:6,'makima'), interp1(1:5,[12 16 31 10 6],0:6,'makima', 'extrap'))",
    "strcmp(class(interpn(single(v),2,2,2)), 'single')",
  ]);
});

test("interpn: grids of query vectors, refinement, data sets, four dimensions, integers", () => {
  checks([
    ...VOLUME,
    "a = [0.3 1 2.2 5]; b = [0; 1.5; 2.9]; c = reshape([0.1 4.4], 1, 1, 2); [A,B,C] = ndgrid(a, b, c);",
    "[r,s] = ndgrid(0:10, 0:5); W = cat(3, sin(r.*s)./(r+1), r.*erf(s)); [rq,sq] = ndgrid(0:0.2:10); Q = interpn(r,s,W,rq,sq);",
    "f = @(x,y,z,t) t.*(x + 2*y - z); [x1,x2,x3,x4] = ndgrid(-1:0.5:1, -1:1, 0:2, 0:2:4); V4 = f(x1,x2,x3,x4);",
  ], [
    "near(interpn(x,y,z,v,a,b,c), interpn(x,y,z,v,A,B,C)) && isequal(size(interpn(x,y,z,v,a,b,c)), [4 3 2])",
    "near(interpn(x,y,z,v,a,b,c,'spline'), interpn(x,y,z,v,A,B,C,'spline'))",
    "near(interpn(x,y,z,v,a,b,c,'spline',7), interpn(x,y,z,v,A,B,C,'spline',7))",
    "isequal(interpn([1 2 4]), [1 1.5 2 3 4]) && isequal(interpn([1;2;4]), [1;1.5;2;3;4]) && isequal(interpn([1 2;3 4],0), [1 2;3 4])",
    "isequal(size(interpn(ones(3),2)), [9 9]) && isequal(interpn([1 2 4],[1.5 2.5]), [1.5 3])",
    "isequal(size(Q), [51 51 2]) && isequaln(Q(:,:,2), interpn(r,s,W(:,:,2),rq,sq))",
    "isequal(size(interpn(r,s,W,1.5,2.5)), [1 1 2]) && isequal(size(interpn(r,s,W,[1 2 3],[1 2 3],'spline')), [1 3 2])",
    "abs(interpn(x1,x2,x3,x4,V4,0.2,0.3,1.4,3) - f(0.2,0.3,1.4,3)) < 1e-14 && abs(interpn(x1,x2,x3,x4,V4,0.2,0.3,1.4,5,'spline') - f(0.2,0.3,1.4,5)) < 1e-13",
    "isequal(interpn(rand(5,4,3),[0 0 0],[0 0 51],[0 101 102],\"linear\",-1), [-1 -1 -1])",
    "isequal(interpn(int8([10 20;30 40]),[1 2 1.5],[1 2 1.5],'nearest'), int8([10 40 40]))",
    "isequal(interpn([1 NaN;3 4],[1 2],[1 1]), [1 3]) && interpn([1 2;3 4],5,5,'linear',2i) == 2i",
    "real(interpn(complex([1 2;3 4],[Inf 0;0 0]),1.5,1.5)) == 2.5",
  ]);
});

test("interpn: what it refuses", () => {
  const bad = [
    "interpn(1)", "interpn([1 2 3],[1 2;3 4],1)", "interpn([1 2;3 4],1:3,1:4)", "interpn([1 1 2],[1 2 3],1)",
    "interpn(int8([1 2 3]),1.5)", "interpn([1 2;3 4],-1)", "interpn([1 2;3 4],1.5)", "interpn([1 2;3 4],1i,1)", "interpn([1 2;3 4],1i)",
    "interpn([1 2;3 4],single(1),1)", "interpn([1 2;3 4],1,1,'foo')", "interpn({1},1)",
    "interpn([1 1 1;2 2 2;3 3 3]',[1 1 1;2 2 2;3 3 3],ones(3),1,1)", "interpn(ones(2,3),2,2,'linear',[1 2])",
  ];
  const out = run(bad.map((c, i) => `try, r = ${c}; fprintf('%d accepted\\n', ${i}); catch, fprintf('%d refused\\n', ${i}); end`));
  assert.deepEqual(out.trim().split("\n"), bad.map((_, i) => `${i} refused`));
});

test("interp3: a grid point beside a NaN or Inf, complex data with an Inf, a complex fill value", () => {
  checks([
    "[X,Y,Z] = meshgrid(1:3); V = X + Y + Z; N = V; N(2,2,2) = NaN; I = V; I(2,2,2) = Inf;",
  ], [
    "interp3(N,1,2,2) == 5 && interp3(N,2,2,1) == 5 && isnan(interp3(N,1.5,2,2))",
    "interp3(I,2,1,2) == 5 && interp3(I,2,2,2) == Inf",
    "real(interp3(complex(V, Inf(3,3,3)),1.5,1.5,1.5)) == 4.5",
    "interp3(V,9,9,9,'linear',2i) == 2i && interp3(V,9,9,9,'spline',2i) == 2i",
  ]);
});

test("interpn and interp3: several 1-D data sets, splines of constant and long data, samples and endpoints exact", () => {
  checks([
    "V = [1 10;2 20;3 30]; W = reshape(1:8,2,2,2); x = [0 .1 .2 .3 .4]; c = [1 2 3 4 1e16]; e = [-1e308 1e308];",
    "[p,q] = ndgrid([0 1e-9 2e-9 1], 1:5); [X,Y,Z] = meshgrid(1:5, 1:4, [0 1e-9 2e-9 1]);",
  ], [
    "isequal(reshape(interpn(V,[1;1.5;2]),3,2), [1 10;1.5 15;2 20]) && isequal(interpn(V,[1;1.5;2]), interpn(1:3,V,[1;1.5;2]))",
    "isequal(interpn([0 1e-9 2e-9 1],ones(1,4),[.5 1],'spline'), [1 1]) && interpn(1:4,ones(1,4),1e6,'spline') == 1",
    "isequal(interpn(p,q,ones(4,5),[.5 1 -3],[2.5 5 9],'spline'), [1 1 1]) && interp3(X,Y,Z,ones(4,5,4),2.5,1.5,.5,'spline') == 1",
    "isequal(interpn(x,c,x,'cubic'), c) && isequal(interpn(x,[1 2 NaN 4 5],[.1 .3],'cubic'), [2 4])",
    "interp2(x,1:3,[c;c;c],.3,2,'cubic') == 4 && interp3(x,1:3,1:3,repmat(c,3,1,3),.3,2,2,'cubic') == 4",
    "interpn(e,[2 8],1e308) == 8 && interpn(e,[2 8],1e308,'nearest') == 8 && interpn(e,[2 8],0) == 5 && interpn(-e,[2 8],1e308) == 2",
    "interp3(e,1:2,1:2,W,1e308,1,1) == 3 && interp3(e,1:2,1:2,W,1e308,1,1,'nearest') == 3 && interp2(e,1:2,W(:,:,1),1e308,1) == 3",
    "interpn(e,1:2,[1 2;3 4],1e308,1,'spline') == 3 && isequal(interpn(e,1:2,[1 2;3 4],e,[1;2],'spline'), [1 2;3 4])",
    "abs(interpn(1:448,1:448,20.5,'spline') - 20.5) < 1e-13 && abs(interpn(1:3000,(1:3000).^2,20.5,'spline') - 420.25) < 1e-9",
    "isequal(size(interpn(1:2,1:2,int8(zeros(2,2,0)),1,1,'nearest')), [1 1 0]) && isequal(size(interpn(1:2,1:2,zeros(2,2,0),1,1)), [1 1 0])",
  ]);
});

test("a complex zero as the fill value: no warning", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-interpn-"));
  writeFileSync(join(dir, "main.m"), "C = complex(ones(2,2,2),ones(2,2,2)); disp(isequal(interp3(C,[1 3],[1 1],[1 1],'linear',complex(0,0)), [1+1i 0]))\n"
    + "disp(isequal(interpn(C,[1 3],[1 1],[1 1],'spline',complex(0,0)), [1+1i 0]))\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.stdout.replace(/\s/g, ""), "11");
  assert.equal(r.stderr, "");
});

test("interp2, interp3 and interpn of many queries (engine/algo-interpolate-gridded-nd) give what a few of them do", () => {
  checks([
    "V = sin((1:40)' * (1:50)); x = cumsum(1 + mod(1:50, 3)); y = (40:-1:1) / 7; [Xq, Yq] = meshgrid(linspace(-2, 106, 200), linspace(0, 6, 200));",
    "U = reshape(V(1:1000), [10 10 10]); r = mod((1:20000) * 0.6180339887498949, 1) * 10 + 0.7; s = r(end:-1:1); t = mod((1:20000) * 0.7548776662466927, 1) * 10 + 0.7;",
    "few = 1:199:20000; same = @(a, b) isequal(isnan(a(few)), isnan(b)) && any(~isnan(b)) && max(abs(a(few) - b)) < 1e-9 * max(abs(b));",
    "a = interp2(x, y, V, Xq, Yq, 'spline'); b = interp2(V, Xq / 2, Yq * 6, 'cubic'); c = interp2(V, Xq / 2, Yq * 6, 'spline', -7);",
    "W = V; W(3, 4) = NaN; d = interp2(W, Xq / 2, Yq * 6, 'spline'); Z = V + 2i * V.^2; e = interp2(x, y, Z, Xq, Yq, 'spline');",
    "f = interp3(U, r, s, t, 'cubic'); g = interp3(U, r, s, t, 'spline'); h = interpn(U, s, r, t, 'spline');",
  ], [
    "same(a, interp2(x, y, V, Xq(few), Yq(few), 'spline'))",
    "same(b, interp2(V, Xq(few) / 2, Yq(few) * 6, 'cubic'))",
    "same(c, interp2(V, Xq(few) / 2, Yq(few) * 6, 'spline', -7)) && any(c(:) == -7)",
    "isequal(isnan(d(few)), isnan(interp2(W, Xq(few) / 2, Yq(few) * 6, 'spline'))) && any(isnan(d(:)))",
    "same(e, interp2(x, y, Z, Xq(few), Yq(few), 'spline'))",
    "same(f, interp3(U, r(few), s(few), t(few), 'cubic')) && any(isnan(f))",
    "same(g, interp3(U, r(few), s(few), t(few), 'spline'))",
    "isequal(size(a), [200 200]) && max(abs(g - h)) < 1e-9",
  ]);
});
