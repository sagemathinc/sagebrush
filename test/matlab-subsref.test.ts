import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Indexing described by values: ':' as text for a colon, as in idx = repmat({':'}, 1, n); A(idx{:}), substruct, subsref
// and subsasgn (the examples of their pages), and containers.Map's functions called as methods, m.isKey(k).

const cli = join(__dirname, "..", "src", "cli.js");

/** what a program of numbered checks prints: nothing when every one holds */
function run(lines: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "sb-subsref-"));
  writeFileSync(join(dir, "main.m"), [...lines, "function ck(c, n), if ~c, fprintf('FAIL %d\\n', n); end, end"].join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

test("':' as text is a colon in an index, an assignment and a deletion, never a map's key or a function's argument", () => {
  assert.equal(run([
    "A=reshape(1:120,10,12); ck(isequal(A(':'),A(:)),1); c={':',2}; ck(isequal(A(c{:}),A(:,2)),2); i=':'; ck(isequal(A(i),(1:120)')&&isequal(A(3,i),A(3,:)),3);",
    "B=A; B(c{:})=0; D=A; D(:,2)=0; ck(isequal(B,D),4); B(c{:})=[]; D(:,2)=[]; ck(isequal(B,D),5);",
    "T=rand(3,4,5); x=repmat({':'},1,ndims(T)); x{2}=3; ck(isequal(T(x{:}),T(:,3,:)),6); T2=T; T2(x{:})=[]; ck(isequal(size(T2),[3 3 5]),7); T(x{:})=7; ck(all(all(T(:,3,:)==7)),8);",
    "C={1,'a',3}; ck(isequal(C(i),{1;'a';3}),9); [p,q,r]=C{i}; ck(isequal({p,q,r},C),10); C{':',2}='z'; ck(isequal(C{2},'z'),11);",
    "S=sparse(magic(4)); ck(isequal(S(c{:}),S(:,2)),12); S(c{:})=0; ck(nnz(S(:,2))==0,13); s=struct('a',{1,2,3}); ck(isequal(size(s(i)),[3 1]),14); u='abc'; ck(isequal(u(i),['a';'b';'c']),15);",
    "m=containers.Map({':','b'},{5,6}); ck(m(':')==5,16); m(':')=8; ck(m(i)==8,17); f=@(varargin) varargin{1}; ck(strcmp(f(':'),':'),18); z=5; ck(isequal(z(i,i),5)&&isequal(z(i),5),19);",
    "ck(isequal(A(':b'-0),A([58 98])),20); y=[]; y(':',1)=[1;2]; ck(isequal(y,[1;2]),21); y(i)=9; ck(isequal(y,[9;9]),22); d=datetime(2020,1,1:3); ck(isequal(size(d(i)),[3 1]),23); ck(isequal(A(1,'a'-90),A(1,7)),24);",
  ]), "");
});

test("substruct, subsref, subsasgn: their pages' examples, several levels, several outputs", () => {
  assert.equal(run([
    "M=magic(5); ck(isequal(subsref(M,substruct('()',{1:2,':'})),M(1:2,:)),30); [a,b]=subsref({\"one\",2,'three'},substruct('{}',{1:2})); ck(isequal(a,\"one\")&&b==2,31);",
    "w.data=[5 10 15]; ck(subsref(w,substruct(\".\",\"data\",\"()\",{2}))==10,32); w=subsasgn(w,substruct('.','data','()',{2}),25); ck(isequal(w.data,[5 25 15]),33);",
    "N=M; K=M; K(1,:)=1:5; ck(isequal(subsasgn(N,substruct('()',{1,':'}),1:5),K)&&isequal(N,M),34); ck(isequal(subsasgn({1,2},substruct('{}',{3}),'five'),{1,2,'five'}),35);",
    "q=struct('n',{1,2,3}); [a,b,c3]=subsref(q,substruct('.','n')); ck(isequal([a b c3],1:3),36); v=subsref(q,substruct('()',{2},'.','n')); ck(v==2,37); ck(subsref(q,substruct('.','n'))==1,38);",
    "S=substruct('{}',{1},'.','x','()',{3:5}); ck(isequal(size(S),[1 3])&&strcmp(S(2).subs,'x')&&isequal(S(3).subs,{3:5})&&strcmp(S(1).type,'{}'),39);",
    "W={struct('x',11:20)}; ck(isequal(subsref(W,S),13:15),40); R=subsasgn([],S,[1 2 3]); ck(isequal(R{1}.x,[0 0 1 2 3]),41); ck(subsref(@(t) t^2,substruct('()',{3}))==9,42); ck(isequal(getfield(struct('a',M),'a',{':',1}),M(:,1)),43); g=setfield(struct('a',M),'a',{1,':'},0); ck(all(g.a(1,:)==0),44);",
    "S2=struct('type',{'()'},'subs',{{1}}); ck(subsref(7:9,S2)==7,45); ck(isequal(subsasgn(1:3,substruct('()',{5}),1),[1 2 3 0 1]),46);",
  ]), "");
});

test("containers.Map: isKey, keys, values, length and remove as methods; a map in a structure's field assigned to", () => {
  assert.equal(run([
    "m=containers.Map({'a','b'},{1,[2 3]}); ck(m.isKey('a')&&~m.isKey('q')&&isequal(m.isKey({'a','q'}),[true false]),50); ck(isequal(m.keys,{'a','b'})&&isequal(m.keys(),keys(m)),51); ck(isequal(m.values,{1,[2 3]})&&isequal(m.values({'b'}),{[2 3]}),52); ck(m.length==2&&m.length()==2&&m.Count==2,53);",
    "h=m; m.remove('a'); ck(h.Count==1,54); n=h.remove('b'); ck(h.Count==0&&n.Count==0,55); s=struct('m',containers.Map('KeyType','double','ValueType','any')); s.m(3)='x'; ck(s.m.isKey(3)&&isequal(s.m.keys(),{3}),56); s.m(4)=[]; qq.r={s}; qq.r{1}.m(5)=6; ck(s.m.Count==3&&isempty(s.m(4))&&s.m(5)==6,64);",
    "m=containers.Map({'a','b'},{1,2}); k=0; for j=m.keys(), k=k+m(j{1}); end, ck(k==3,57); if m.isKey('a')&&~m.isKey('z'), ck(true,58); end, ck(isequal(cellfun(@(x) m.isKey(x),{'a','z'}),[true false]),59); ck(isequal(subsref(m,substruct('.','isKey','()',{'a'})),true)&&subsref(m,substruct('()',{'b'}))==2,60); mm=subsasgn(m,substruct('()',{'c'}),7); ck(m('c')==7&&mm.Count==3,61); ck(numel(m.keys())==3,62); kk=m.keys; ck(iscell(kk),63);",
  ]), "");
});

test("what these refuse", () => {
  const out = run([
    "A = reshape(1:120, 10, 12); M = magic(5); m = containers.Map({'a','b'}, {1,2});",
    "E={@()A(1,2,':b'),@()substruct('()'),@()substruct('<>',{1}),@()substruct('()',1),@()substruct('.',{1}),@()subsref(M,struct('a',1)),@()subsasgn(M,substruct('()',{1}),[]),@()subsref(M,substruct('{}',{1})),@()subsref(M,substruct('()',{99})),@()m.iskey('a'),@()m.isKey(),@()m.foo(1),@()A(\":\"),@()subsref({},substruct('{}',{':'})),@()m.values({'zz'}),@()subsref(1,struct('type',{},'subs',{})),@()subsasgn(1:3,substruct('.','a'),1)};",
    "for k = 1:numel(E), try, E{k}(); fprintf('%d accepted\\n', k); catch, end, end",
    "try, m('a').x = 2; disp('accepted'); catch, end",
  ]);
  assert.equal(out, "");
});
