// A file's room: what one Python or Sage file holds, from a real parse (pyparse, CPython's own grammar; with
// Sage's syntax for .sage), as a space of its own.  Its objects: each top-level function, each class (entered in
// turn: its methods), each run of other top-level code, and each imported module (a portal on the wall).  Its links
// are the file's own references, read from the parse: a function that calls another, or uses a constant defined in a
// block, or a class's base.  Laid out by roomlayout.js: what calls stands above what it calls.
//   pythonRoom(text, { path, sage, scope })  -> a sagebrush-space (scope: a class's name, for that class's room)
import { argumentNames, rawParse, symbolicDefinitions } from "../../../src/sage-tree.ts";
import { layered } from "./roomlayout.ts";
import { checkSpace, utf8Bytes, ROOM_TEXT } from "./read.ts";

const isDef = (s) => s?._type === "FunctionDef" || s?._type === "AsyncFunctionDef";
const docOf = (body) => {
  const s = body?.[0];
  return s?._type === "Expr" && s.value?._type === "Constant" && typeof s.value.value === "string" ? s.value.value : null;
};
// (a docstring's first paragraph, as the object's summary until someone writes a better one)
const firstPara = (doc) => {
  if (!doc) return null;
  const p = doc.trim().split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
  return p ? (p.length > 400 ? p.slice(0, 397) + "…" : p) : null;
};

function signature(name, a) {
  if (!a) return name + "()";
  const ps = [];
  for (const x of a.posonlyargs ?? []) ps.push(x.arg);
  if ((a.posonlyargs ?? []).length) ps.push("/");
  for (const x of a.args ?? []) ps.push(x.arg);
  if (a.vararg) ps.push("*" + a.vararg.arg);
  else if ((a.kwonlyargs ?? []).length) ps.push("*");
  for (const x of a.kwonlyargs ?? []) ps.push(x.arg);
  if (a.kwarg) ps.push("**" + a.kwarg.arg);
  const s = `${name}(${ps.join(", ")})`;
  return s.length > 64 ? s.slice(0, 61) + "…)" : s;
}

// every AST node under `n` (its fields, arrays included), depth first
function walk(n, visit) {
  if (Array.isArray(n)) { for (const x of n) walk(x, visit); return; }
  if (!n || typeof n !== "object" || !n._type) return;
  if (visit(n) === false) return;
  for (const k in n) {
    const v = n[k];
    if (v && typeof v === "object" && k !== "ctx") walk(v, visit);
  }
}

// (each assignment that Sage's f(x) = x^2 stands for, with its x: its own there, and nowhere else)
const OWN = new WeakMap<object, Set<string>>();

// what a stretch of code refers to: names it reads, `X.attr` pairs, which of them it calls, and the names it binds
// itself (a function's parameters and locals shadow the file's names).  `top`: the file's own statements, where
// f(x) = x^2 binds x as well; in a function it binds no local, and x elsewhere in it is still the file's
function refsOf(nodes, top = false) {
  const loads = new Set<string>(), attrs = new Set<string>(), calls = new Set<string>(), binds = new Set<string>();
  // (without `own`, which is another name there)
  const add = (r, own) => {
    for (const [to, from] of [[loads, r.loads], [attrs, r.attrs], [calls, r.calls]]) for (const x of from) if (!own.has(x.split(".")[0])) to.add(x);
  };
  walk(nodes, (n) => {
    const own = OWN.get(n);
    if (own) {
      const r = refsOf(n.value);
      add(r, own);
      for (const x of [...refsOf(n.targets).binds, ...r.binds]) binds.add(x);
      return false;
    }
    if (top && (isDef(n) || n._type === "ClassDef")) {
      const { _type, name, ...parts } = n, r = refsOf(Object.values(parts).filter((x) => x && typeof x === "object"));
      add(r, new Set());
      for (const x of [name, ...r.binds]) binds.add(x);
      return false;
    }
    if (n._type === "Name") {
      if (n.ctx?._type === "Store" || n.ctx?._type === "Del") binds.add(n.id); else loads.add(n.id);
    } else if (n._type === "Attribute" && n.value?._type === "Name") attrs.add(n.value.id + "." + n.attr);
    else if (n._type === "Call") {
      const f = n.func;
      if (f?._type === "Name") calls.add(f.id);
      else if (f?._type === "Attribute" && f.value?._type === "Name") calls.add(f.value.id + "." + f.attr);
    } else if (n._type === "arg") binds.add(n.arg);
    else if (n.silent) { if (top) for (const x of argumentNames(n)) binds.add(x); }
    else if (isDef(n) || n._type === "ClassDef") binds.add(n.name);
  });
  return { loads, attrs, calls, binds };
}

const paramsOf = (a) => [a?.posonlyargs, a?.args, a?.vararg, a?.kwonlyargs, a?.kwarg].flat().filter(Boolean);

// The names that a function's decorators, defaults and annotations read (the function's header, which is read where the
// `def` stands): of each, whether it's called, and whether a class body around the `def` is asked for it first (`direct`:
// not in a lambda's body or past a comprehension's first iterable) and when (`later`: an annotation, read when it is
// asked for or at once, by the version).  `set`: names it binds itself, by :=.
function headerReads(f) {
  const a = f.args ?? {}, args = paramsOf(a);
  const reads = new Map<string, { called: boolean, direct: boolean, later: boolean, inner: boolean }>(), set = new Set<string>();
  const go = (n, hidden, where) => {
    if (Array.isArray(n)) { for (const x of n) go(x, hidden, where); return; }
    if (!n || typeof n !== "object") return;
    if (n._type === "Name") {
      if (n.ctx?._type === "Store") set.add(n.id);
      else if (!hidden.has(n.id)) {
        const r = reads.get(n.id) ?? { called: false, direct: false, later: false, inner: false };
        r[where] = true;
        reads.set(n.id, r);
      }
      return;
    }
    if (n._type === "Lambda") {
      const l = n.args;
      go([l.defaults, l.kw_defaults], hidden, where);
      go(n.body, new Set([...hidden, ...paramsOf(l).map((x) => x.arg)]), "inner");
      return;
    }
    if (["ListComp", "SetComp", "DictComp", "GeneratorExp"].includes(n._type)) {
      go(n.generators[0].iter, hidden, where);
      const own = new Set([...hidden, ...refsOf(n.generators.map((g) => g.target)).binds]);
      n.generators.forEach((g, i) => go(i ? [g.iter, g.ifs] : g.ifs, own, "inner"));
      go([n.elt, n.key, n.value], own, "inner");
      return;
    }
    if (n._type === "Call") {
      go(n.func, hidden, where);
      const to = n.func._type === "Attribute" ? n.func.value : n.func;
      if (to._type === "Name" && !hidden.has(to.id)) reads.get(to.id).called = true;
      go([n.args, n.keywords], hidden, where);
      return;
    }
    for (const k in n) if (k !== "ctx") go(n[k], hidden, where);
  };
  go([f.decorator_list, a.defaults, a.kw_defaults], new Set(), "direct");
  go(args.map((x) => x.annotation), new Set(), "later");
  return { reads, set };
}

// what a function refers to: what its header and body read, without its parameters and locals.  Two things more are known
// of its header.  `loads` leaves out a name that only the header reads and that the class body around it (`cls`, a
// classNames) has surely bound by then.  `outer` has a name that a parameter or local hides (def f(x=x)) and that the
// header surely reads outside: the file's, if the file has bound it by then; with whether it's called.
function functionRefs(f, cls = null) {
  const r = refsOf([...(f.decorator_list ?? []), f.args, ...f.body]), outer = new Map<string, boolean>();
  for (const k of ["loads", "attrs", "calls"]) for (const x of r[k]) if (r.binds.has(x.split(".")[0])) r[k].delete(x);
  const { reads, set } = headerReads(f);
  let body = null;
  for (const [x, { called, direct, later, inner }] of reads) {
    const at = cls === null ? "outside" : cls.where(x);
    if (r.loads.has(x)) {
      if (at !== "class" || inner) continue;
      body ??= refsOf(f.body); // (x is no parameter or local: those are out of r)
      if (body.loads.has(x)) continue;
      for (const k of ["loads", "attrs", "calls"]) for (const y of r[k]) if (y.split(".")[0] === x) r[k].delete(y);
    } else if (!set.has(x) && (inner || (direct && (at === "outside" || at === "after")) || (later && at === "outside"))) outer.set(x, called);
  }
  return { ...r, outer };
}

// The names of a class body, statement by statement (`next`), for the headers of its methods: whether a name is the
// class's at that place ("class"), is bound in it only below ("after"), nowhere in it ("outside"), or can't be told
// ("unsure": bound under an `if`, in a loop, deleted, declared global, or the class has a keyword such as a metaclass).
function classNames(c) {
  const sure = new Set<string>(), maybe = new Set<string>(), all = new Set<string>();
  // (those a statement binds for sure as it runs, and all that it may bind or unbind)
  const targets = (t) => (t._type === "Name" ? [t.id] : t._type === "Starred" ? targets(t.value) : t._type === "Tuple" || t._type === "List" ? t.elts.flatMap(targets) : []);
  const surely = (s) => s._type === "Assign" ? s.targets.flatMap(targets) : (s._type === "AnnAssign" && s.value) || s._type === "AugAssign" ? targets(s.target)
    : isDef(s) || s._type === "ClassDef" ? [s.name] : s._type === "Import" || s._type === "ImportFrom" ? s.names.map((a) => a.asname ?? a.name.split(".")[0]) : [];
  const any = (s) => {
    const out = new Set<string>();
    walk(s, (n) => {
      if (n.silent) for (const x of argumentNames(n)) out.add(x);
      if (n._type === "Name" && n.ctx?._type !== "Load") out.add(n.id);
      if (n._type === "alias") out.add(n.asname ?? n.name.split(".")[0]);
      if (n._type === "Global") for (const x of n.names) out.add(x);
      for (const x of [n.name, n.rest]) if (typeof x === "string" && n._type !== "alias") out.add(x);
      if (isDef(n)) { for (const x of headerReads(n).set) out.add(x); return false; }
      if (n._type === "ClassDef") return false;
    });
    return out;
  };
  const names = new Map<object, Set<string>>(c.body.map((s) => [s, any(s)]));
  for (const x of names.values()) for (const y of x) all.add(y);
  const globals = new Set<string>();
  walk(c.body, (n) => { if (n._type === "Global") for (const x of n.names) globals.add(x); if (isDef(n) || n._type === "ClassDef" || n._type === "Lambda") return false; });
  return {
    /** s, a statement of the body, begins (what stands in an `if` may be bound before what stands there too) */
    begin(s) { if (!isDef(s)) for (const x of names.get(s)) maybe.add(x); },
    end(s) {
      const known = new Set(surely(s));
      for (const x of names.get(s)) if (known.has(x)) sure.add(x); else { sure.delete(x); maybe.add(x); }
    },
    where: (x) => (globals.has(x) || c.keywords?.length ? "unsure" : sure.has(x) ? "class" : maybe.has(x) ? "unsure" : all.has(x) ? "after" : "outside"),
  };
}

// the statements of a body, with those inside a top-level `if`, `try` or `with` (a def under `try:` is still one of
// the file's) flattened in
function flat(body) {
  const out = [];
  for (const s of body ?? []) {
    if (["If", "Try", "TryStar", "With", "AsyncWith"].includes(s._type) && containsDef(s)) {
      out.push({ _type: "_Head", stmt: s });
      for (const k of ["body", "orelse", "finalbody"]) out.push(...flat(s[k]));
      for (const h of s.handlers ?? []) out.push(...flat(h.body));
    } else out.push(s);
  }
  return out;
}
const containsDef = (s) => [s.body, s.orelse, s.finalbody, ...(s.handlers ?? []).map((h) => h.body)].some((b) => (b ?? []).some((x) => isDef(x) || x._type === "ClassDef" || x._type === "Import" || x._type === "ImportFrom"));

// (the parse; what a file holds is read from the text as typed, its lines and columns too.  `file`: a file's numbers are
//  made at its top, so V.<a,b> = QQ^2 is right in a .sage file and not in a cell)
export function parsePython(text, { sage = false, file = false } = {}) {
  if (utf8Bytes(text) > ROOM_TEXT) throw new Error("it's too long to enter here");
  try {
    const tree = rawParse(text, "exec", { sage, file });
    if (sage) for (const [n, own] of symbolicDefinitions(tree)) OWN.set(n, own);
    return tree;
  } catch (e) {
    const i = e?.info;
    throw new Error(i ? `${i.type}: ${i.msg} (line ${i.lineno})` : String(e?.message ?? e));
  }
}

export function pythonRoom(text, { path = "", sage = /\.sage$/.test(path), scope = null } = {}) {
  const tree = parsePython(text, { sage, file: true });
  const src = text.split("\n");
  const lang = sage ? "sage" : "python";
  // (an object's own lines, its decorators included, without the indentation it shares)
  const startOf = (s) => Math.min(s.lineno, ...(s.decorator_list ?? []).map((d) => d.lineno));
  const sliceOf = (a, b) => {
    const ls = src.slice(a - 1, b);
    const ind = Math.min(...ls.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
    return ls.map((l) => l.slice(Number.isFinite(ind) ? ind : 0)).join("\n");
  };
  if (scope) return classRoom(tree, scope, { path, lang, startOf, sliceOf });

  const nodes = [], edges = [];
  const named = new Map(); // (a name the file binds at the top -> the id of the object binding it)
  const portals = new Map(); // (module -> its portal)
  // (name: what the file calls it; orig: what `from mod import orig as name` takes from the module)
  const bindPortal = (name, mod, line, orig = null) => {
    if (!portals.has(mod)) {
      const p = { id: "m:" + mod, kind: "import", title: mod, group: "imports", lang, names: [], imported: [], text: "", start: line, end: line, lines: 1 };
      portals.set(mod, p);
      nodes.push(p);
    }
    const p = portals.get(mod);
    if (name && !p.names.includes(name)) p.names.push(name);
    if (orig && !p.imported.includes(orig)) p.imported.push(orig);
    if (name && name !== "*") named.set(name, p.id);
  };
  const body = flat(tree.body);
  const moduleDoc = docOf(tree.body);
  let run = null; // (the block of other top-level code being gathered)
  const blocks = [];
  const endRun = () => { if (run) { blocks.push(run); run = null; } };
  for (const s of body) {
    if (s === tree.body[0] && moduleDoc !== null) continue;
    if (s._type === "_Head") { endRun(); continue; }
    if (isDef(s)) {
      endRun();
      const a = startOf(s), id = "f:" + s.name;
      const nd = { id, kind: "fn", title: signature(s.name, s.args), name: s.name, group: "functions", lang, start: a, end: s.end_lineno,
        lines: s.end_lineno - a + 1, text: sliceOf(a, s.end_lineno), summary: firstPara(docOf(s.body)), _ast: s };
      dropId(nodes, id);
      nodes.push(nd); named.set(s.name, id);
    } else if (s._type === "ClassDef") {
      endRun();
      const a = startOf(s), id = "c:" + s.name;
      const methods = flat(s.body).filter(isDef);
      // (its header: to the line before its first statement (or that statement's decorators), the class line at least)
      const head = sliceOf(a, Math.max(s.lineno, s.body[0] ? startOf(s.body[0]) - 1 : s.lineno)).split("\n");
      const doc = docOf(s.body);
      const outline = methods.map((m) => `    def ${signature(m.name, m.args)}: …  # ${m.end_lineno - startOf(m) + 1} lines`);
      const nd = { id, kind: "class", title: "class " + s.name, name: s.name, group: "classes", lang, start: a, end: s.end_lineno,
        lines: s.end_lineno - a + 1, methods: methods.length,
        text: [...head, ...(doc ? ['    """' + firstPara(doc) + '"""'] : []), ...outline].join("\n"),
        summary: firstPara(doc), enter: { kind: "class", name: s.name }, _ast: s };
      dropId(nodes, id);
      nodes.push(nd); named.set(s.name, id);
    } else if (s._type === "Import") {
      for (const al of s.names) bindPortal(al.asname ?? al.name.split(".")[0], al.name, s.lineno);
      addImportLine(portals, s, src);
    } else if (s._type === "ImportFrom") {
      const mod = ".".repeat(s.level ?? 0) + (s.module ?? "");
      for (const al of s.names) bindPortal(al.asname ?? al.name, mod, s.lineno, al.name);
      addImportLine(portals, s, src);
    } else {
      if (!run) run = { stmts: [] };
      run.stmts.push(s);
    }
  }
  endRun();
  for (const b of blocks) {
    const a = Math.min(...b.stmts.map((s) => startOf(s))), e = Math.max(...b.stmts.map((s) => s.end_lineno));
    const id = "b:" + a;
    const r = refsOf(b.stmts, true);
    const nd = { id, kind: "block", title: blockTitle(b.stmts, src), names: targetNames(b.stmts), group: "top-level code", lang, start: a, end: e, lines: e - a + 1, text: sliceOf(a, e), _stmts: b.stmts };
    nodes.push(nd);
    // (a block binds names: a function that reads one depends on the block)
    for (const n of r.binds) if (!named.has(n)) named.set(n, id);
  }
  const starts = new Map(nodes.map((n) => [n.id, n.start]));
  // the links: who refers to whom, a call or a use
  const seen = new Map();
  const link = (from, to, kind) => {
    if (!to || from === to) return;
    const k = from + ">" + to, was = seen.get(k);
    if (was) { if (kind === "calls" && was.kind !== "calls") was.kind = "calls"; return; }
    const e = { from, to, kind };
    seen.set(k, e); edges.push(e);
  };
  for (const nd of nodes) {
    if (nd.kind === "import") continue;
    const part = nd._ast ?? nd._stmts;
    let r;
    if (nd.kind === "class") {
      // (a class: its bases, decorators, and everything its methods and body refer to)
      const s = nd._ast;
      for (const b of s.bases ?? []) if (b._type === "Name") link(nd.id, named.get(b.id), "inherits");
      // (each method on its own, without its own parameters and locals; and the class's other statements)
      const body = flat(s.body);
      const own = classNames(s);
      for (const x of s.body) {
        own.begin(x);
        for (const m of flat([x]).filter(isDef)) refer(nd.id, functionRefs(m, own), startOf(s));
        own.end(x);
      }
      refer(nd.id, refsOf([...(s.decorator_list ?? []), ...body.filter((x) => !isDef(x) && x._type !== "_Head")]));
    } else if (nd.kind === "fn") refer(nd.id, functionRefs(part), nd.start);
    else refer(nd.id, refsOf(part));
  }
  // (what a stretch refers to, as links; a function's own parameters and locals aren't the file's names, while a
  //  block's own bindings are the file's)
  function refer(id, r, start = 0) {
    for (const n of r.loads) link(id, named.get(n), r.calls.has(n) ? "calls" : "uses");
    for (const at of r.calls) if (at.includes(".")) link(id, named.get(at.split(".")[0]), "calls");
    // (a header runs with its `def`: only what the file has bound above it)
    for (const [n, called] of r.outer ?? []) if (starts.get(named.get(n)) < start) link(id, named.get(n), called ? "calls" : "uses");
  }
  for (const nd of nodes) { delete nd._ast; delete nd._stmts; }
  const room = { kind: "file", path, lang, labels: ["imports", "not linked here"] };
  return finish({ title: path || "a file", summary: firstPara(moduleDoc), room, nodes, edges });
}

function classRoom(tree, name, { path, lang, startOf, sliceOf }) {
  const cls = flat(tree.body).find((s) => s._type === "ClassDef" && s.name === name);
  if (!cls) throw new Error(`no class ${name} in ${path}`);
  const methods = flat(cls.body).filter(isDef);
  const nodes = [], edges = [], ids = new Map();
  for (const m of methods) {
    const a = startOf(m), id = "f:" + m.name;
    dropId(nodes, id);
    nodes.push({ id, kind: "fn", title: signature(m.name, m.args), name: m.name, group: "methods", lang, start: a, end: m.end_lineno,
      lines: m.end_lineno - a + 1, text: sliceOf(a, m.end_lineno), summary: firstPara(docOf(m.body)), _ast: m });
    ids.set(m.name, id);
  }
  const rest = flat(cls.body).filter((s) => !isDef(s) && s._type !== "ClassDef" && s._type !== "_Head" && !(s === cls.body[0] && docOf(cls.body) !== null));
  if (rest.length) {
    const a = Math.min(...rest.map((s) => s.lineno)), e = Math.max(...rest.map((s) => s.end_lineno));
    nodes.push({ id: "b:" + a, kind: "block", title: "class attributes", group: "class body", lang, start: a, end: e, lines: e - a + 1, text: sliceOf(a, e) });
  }
  // (a method calls another through self, cls, or the class's own name)
  const seen = new Set();
  for (const nd of nodes) {
    if (!nd._ast) continue;
    const r = refsOf([...nd._ast.body]);
    for (const at of [...r.attrs]) {
      const [recv, attr] = at.split(".");
      if ((recv === "self" || recv === "cls" || recv === name) && ids.has(attr) && ids.get(attr) !== nd.id) {
        const k = nd.id + ">" + ids.get(attr);
        if (!seen.has(k)) { seen.add(k); edges.push({ from: nd.id, to: ids.get(attr), kind: r.calls.has(at) ? "calls" : "uses" }); }
      }
    }
  }
  for (const nd of nodes) delete nd._ast;
  return finish({ title: `class ${name} · ${path}`, summary: firstPara(docOf(cls.body)), room: { kind: "class", path, lang, name, labels: ["not linked here"] }, nodes, edges });
}

function addImportLine(portals, s, src) {
  const mod = s._type === "Import" ? null : ".".repeat(s.level ?? 0) + (s.module ?? "");
  const line = src.slice(s.lineno - 1, s.end_lineno).map((l) => l.trim()).join(" ");
  for (const m of mod === null ? s.names.map((a) => a.name) : [mod]) {
    const p = portals.get(m);
    if (p && !p.text.split("\n").includes(line)) p.text = p.text ? p.text + "\n" + line : line;
  }
}
// (the names a block's assignments bind, in order)
function targetNames(stmts) {
  const names = [];
  for (const t of stmts) {
    for (const tg of t.targets ?? (t.target ? [t.target] : [])) walk(tg, (n) => { if (n._type === "Name" && !names.includes(n.id)) names.push(n.id); });
  }
  return names;
}
function blockTitle(stmts, src) {
  const s = stmts[0];
  if (stmts.length === 1 && s._type === "If" && /__name__/.test(src[s.lineno - 1])) return "if __name__ == \"__main__\"";
  const names = targetNames(stmts);
  if (names.length) return names.slice(0, 3).join(", ") + (names.length > 3 ? ", …" : "") + " =";
  const first = src[s.lineno - 1].trim();
  return first.length > 48 ? first.slice(0, 45) + "…" : first;
}
const dropId = (nodes, id) => { const k = nodes.findIndex((n) => n.id === id); if (k >= 0) nodes.splice(k, 1); };

// (the room laid out, and each object's links listed for the summary line)
function finish({ title, summary, room, nodes, edges }) {
  for (const nd of nodes) {
    // (what isn't linked to anything here, imports aside, waits on a shelf of its own below)
    if (nd.kind !== "import" && !edges.some((e) => e.from === nd.id || e.to === nd.id)) nd.shelf = true;
    if (nd.kind === "import") nd.lines = Math.max(1, nd.text.split("\n").length);
  }
  // (checked whole before it is laid out, so a room over the limits never is, and again after: positions add bytes)
  const space = { format: "sagebrush-space", version: 1, title, summary, room, directed: true, nodes, edges };
  checkSpace(space);
  layered(nodes, edges);
  for (const nd of nodes) if (nd.shelf) nd.group = "not linked here";
  return checkSpace(space);
}

// A notebook cell's names (nbroom.js): what it defines at its top level (assignments, loops' and with's targets,
// imports, functions and classes; not what is local to a function in it), and what it reads (anywhere in it, its
// functions' bodies too: a function reading a name needs it when it runs).  null if the cell doesn't parse.
export function cellNames(code, { sage = false } = {}) {
  let tree;
  try { tree = parsePython(code, { sage }); } catch { return null; }
  const INNER = new Set(["Lambda", "ListComp", "SetComp", "DictComp", "GeneratorExp"]);
  // (one statement's reads and bindings at the cell's level; a function's, lambda's or comprehension's own names
  //  (its parameters, locals, loop variables) are its own, and what else it reads is the cell's)
  const scan = (st, loads, binds) => walk(st, (n) => {
    const own = OWN.get(n);
    if (own) {
      const reads = new Set<string>();
      scan(n.value, reads, binds);
      for (const x of reads) if (!own.has(x)) loads.add(x);
      scan(n.targets, loads, binds);
      return false;
    }
    if (isDef(n) || n._type === "ClassDef" || INNER.has(n._type)) {
      if (n.name) binds.add(n.name);
      if (isDef(n)) { const f = functionRefs(n); for (const x of [...f.loads, ...f.outer.keys()]) loads.add(x); return false; }
      const r = refsOf(n._type === "ClassDef" ? [...(n.decorator_list ?? []), ...(n.bases ?? []), ...n.body] : [n]);
      for (const x of r.loads) if (!r.binds.has(x)) loads.add(x);
      return false;
    }
    if (n._type === "Name") (n.ctx?._type === "Store" || n.ctx?._type === "Del" ? binds : loads).add(n.id);
    if (n._type === "Import" || n._type === "ImportFrom") for (const al of n.names) if (al.name !== "*") binds.add(al.asname ?? al.name.split(".")[0]);
    if (n._type === "ExceptHandler" && n.name) binds.add(n.name);
    if (n.silent) for (const x of argumentNames(n)) binds.add(x); // (Sage's f(x) = x^2 binds x)
    if (n._type === "AugAssign" && n.target?._type === "Name") loads.add(n.target.id); // (x += 1 reads x)
  });
  // (statement by statement: a read is the cell's use unless an earlier statement of the cell bound it, so
  //  `df = df.dropna()` uses the df from before)
  const defs = new Set(), uses = new Set();
  for (const st of tree.body) {
    const loads = new Set(), binds = new Set();
    scan(st, loads, binds);
    for (const x of loads) if (!defs.has(x)) uses.add(x);
    for (const b of binds) defs.add(b);
  }
  return { defs: [...defs], uses: [...uses] };
}
