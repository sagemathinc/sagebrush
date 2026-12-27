// A long document: its edits, drawn from the place before them to where the page is as it was, and its drawing in steps
// (starter, at the end). A chunk of its own
// (dist/sagebrush-latex-redraw.js), fetched for a long document; without it an edit draws the whole page again.
//
// The renderer walks the document's main line, the body and the author's own environments that only hold text, in steps
// (Main, below). At quiet places on it, between paragraphs at the page's top level, its state is kept: a copy of what it
// changes, and of what only grows (LOGS) the length. After an edit the walk goes on from the last such place before it,
// and at each place after it asks whether the state is the one kept there; then the rest is the last page's: its blocks,
// and what the logs got, places in the source moved by the edit's length. The end of a render (references, the
// contents, the title) is done anew each time, over the whole page, by the renderer itself.
//
// What this can't be sure of is drawn whole, as without it: pictures whose address the host makes from their place in the
// source (opts.imageUrl), a document with code items, beamer, an environment that
// never ends, a state that holds a function. The page is the one a render from the start gives, problems and places
// included (test-latex-redraw.mjs).

const LOGS = ["refs", "toc", "problems", "pre", "labelKeys", "mathRefs", "fromPrior", "mathAhead"], MAPS = ["labels", "bib"];
const ADDED = ["nMathCmd"], SKIP = new Set([...LOGS, ...MAPS, ...ADDED, "I", "opts", "nodes", "sageItems", "sageStates", "prior", "rec", "main", "lastPos", "stats", "unknown", "srcCode", "srcMade", "natDoc", "stale"]);
// (the events between two kept places at least, and the most places kept)
const STEP = 1500, PLACES = 400;
// (a place is resumed or met only this many events away from the edit, so nothing read ahead crosses it)
const APART = 48;

class No extends Error {}
// (a drawing stopped at a quiet place; what the environments around it put back)
const PAUSE = { pause: true }, HELD = ["target", "listSt", "tikzStyles", "tikzBytes", "floatKind", "contd", "inLong", "inSub"];
const node = (x) => typeof x.t === "string";
const proto = Object.getPrototypeOf;
// (a copy; the tree's nodes, which don't change, shared; what is one object twice stays one)
function copy(x, seen) {
  if (x === null || typeof x !== "object") { if (typeof x === "function") throw new No("a function"); return x; }
  if (seen.has(x)) return seen.get(x);
  let y;
  if (Array.isArray(x)) { y = new Array(x.length); seen.set(x, y); for (let i = 0; i < x.length; i++) if (i in x) y[i] = copy(x[i], seen); return y; }
  if (x instanceof Map) { y = new Map(); seen.set(x, y); for (const [k, v] of x) y.set(copy(k, seen), copy(v, seen)); return y; }
  if (x instanceof Set) { y = new Set(); seen.set(x, y); for (const v of x) y.add(copy(v, seen)); return y; }
  if (node(x)) return x;
  if (x instanceof RegExp) return x;
  const p = proto(x); if (p !== Object.prototype && p !== null) throw new No("an object of a class");
  y = Object.create(p); seen.set(x, y); for (const k of Object.keys(x)) y[k] = copy(x[k], seen);
  return y;
}
// (the same content; a node's place in the source and its event aside)
const PLACE = new Set(["p", "ei", "fp"]);
function same(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) { if (!Array.isArray(b) || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false; return true; }
  if (a instanceof Map) { if (!(b instanceof Map) || a.size !== b.size) return false; const j = b.entries(); for (const [k, v] of a) { const [l, w] = j.next().value; if (!same(k, l) || !same(v, w)) return false; } return true; }
  if (a instanceof Set) { if (!(b instanceof Set) || a.size !== b.size) return false; const j = b.values(); for (const v of a) if (!same(v, j.next().value)) return false; return true; }
  if (proto(a) !== proto(b)) return false;
  const skip = node(a), ka = Object.keys(a), n = (o, ks) => (skip ? ks.filter((k) => !PLACE.has(k)) : ks).filter((k) => o[k] !== undefined), A = n(a, ka), B = n(b, Object.keys(b));
  return A.length === B.length && A.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}
const numbers = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => typeof v === "number"));
const others = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => typeof v !== "number"));
// (the first five formulas KaTeX refused: here, those before the place and all of the last page; null: which isn't known)
const samples = (here, o, x) => {
  const { katexErrorSamples: a = [], ...r } = here, { katexErrorSamples: b = [], ...q } = o, { katexErrorSamples: c = [], ...w } = x;
  return same(r, q) && (a.length >= b.length || c.length < 5) ? { ...w, katexErrorSamples: a.concat(c.slice(b.length)).slice(0, 5) } : null;
};
const plus = (a, b, c) => { const o = { ...a }; for (const k of new Set([...Object.keys(b), ...Object.keys(c)])) o[k] = (a[k] ?? 0) + (b[k] ?? 0) - (c[k] ?? 0); return o; };
const count = (R, k) => (MAPS.includes(k) ? R[k].size : R[k]?.length ?? 0);

/** (Renderer; quiet(): nothing is in force that isn't the renderer's own) => redraw(R, events, nodes, di) */
export function install({ quiet }) {
  // what is kept at a place: ei the next node's event, path the open environments' ones
  const keep = (R, frames, flow, ei) => {
    const seen = new Map(), state = {}, added = {};
    for (const k of Object.keys(R)) if (!SKIP.has(k)) state[k] = copy(R[k], seen);
    for (const k of ADDED) added[k] = R[k] ?? 0;
    const f = {}; for (const k of Object.keys(flow)) { const v = flow[k]; if (v === null || typeof v !== "object" && typeof v !== "function") f[k] = v; }
    return {
      ei, path: frames.slice(1).map((x) => x.ei), state, stats: numbers(R.stats), samples: copy(others(R.stats), seen), unknown: new Map(R.unknown), added,
      frames: frames.map((x) => ({ ctx: copy(x.ctx, seen), save: copy(x.save, seen) })), flow: f, items: flow.root.items.length,
      len: Object.fromEntries([...LOGS, ...MAPS].map((k) => [k, count(R, k)])), at: R.lastPos,
    };
  };
  // (between paragraphs at the top of the page, and not after a space or a page break, which one more joins)
  const JOINED = /^<div class="(?:vsp|newpage)/;
  const rest = (flow) => flow.stack.length === 1 && flow.runs === null && !flow.pgAfter && !flow.hang && !JOINED.test(flow.root.items.at(-1));

  return function redraw(R, events, nodes, di) {
    const old = R.opts.last ?? null, { shift } = R.opts;
    R.mathRefs = [];
    if (di < 0 || !quiet() || typeof R.opts.imageUrl === "function" || R.sageItems.length || R.exam || events.some((e) => typeof e === "object" && e.k === "err" && (e.code === "expr" || e.code === "envend"))) return null;
    const rec = { events, open: nodes.open, places: [], given: [R.opts.algorithmExcluded, R.opts.images, R.opts.run], how: "whole" };
    // the edit: P events the same before it, S after it
    let from = null, P = 0, S = 0;
    if (old && shift && old.I === R.I && same(old.given, rec.given) && old.open.length === nodes.open.length && old.open.every((e, i) => e === nodes.open[i])) {
      const a = old.events, b = events, m = Math.min(a.length, b.length);
      while (P < m && a[P] === b[P]) P++;
      while (S < m - P && a[a.length - 1 - S] === b[b.length - 1 - S]) S++;
      for (const x of old.places) { if (x.ei > P - APART) break; from = x; }
    }
    const dE = old ? events.length - old.events.length : 0, move = (p) => (typeof p === "number" && p >= shift.end ? p + shift.d : p);
    if (from) {
      // the renderer as it was there
      const seen = new Map();
      for (const [k, v] of Object.entries(from.state)) R[k] = copy(v, seen);
      for (const k of LOGS) if (from.len[k] || old.logs[k]) R[k] = old.logs[k].slice(0, from.len[k]);
      for (const k of MAPS) R[k] = new Map(old.logs[k].slice(0, from.len[k]));
      for (const k of ADDED) if (from.added[k]) R[k] = from.added[k];
      R.stats = { ...copy(from.samples, seen), ...from.stats }; R.unknown = new Map(from.unknown); R.lastPos = from.at;
      rec.frames = from.frames.map((f) => ({ ctx: copy(f.ctx, seen), save: copy(f.save, seen) }));
      // (what was read of the whole text or the whole tree, read again: another answer, and the page is drawn whole)
      if (R.setOnce) { const was = R.setOnce; R.setOnce = new Map(); for (const [k, v] of was) { R.onlySet(k); if (!same([...(R.setOnce.get(k) ?? [null])], [...(v ?? [null])])) R.stale = true; } }
      if (old.natDoc) { R.natDoc = null; if (!same(R.natScan(), old.natDoc)) R.stale = true; }
      if (R.stale) return null;
    }
    rec.I = R.I;

    // the places met again after the edit, by their distance from the end; and the walk
    const met = new Map(); let ended = null;
    if (from) for (const x of old.places) if (old.events.length - x.ei <= S - APART) met.set(events.length - (old.events.length - x.ei), x);
    const step = R.opts.step ?? Math.max(STEP, events.length / PLACES);
    const frames = []; let held = null, flow = null, last = from ? from.ei : -Infinity;
    const place = (ei) => {
      if (rec.off || !rest(flow)) return false;
      const o = met.get(ei);
      if (o && meet(o)) { ended = o; return true; }
      if ((o || ei - last >= step) && ei > last) { last = ei; try { rec.places.push(keep(R, frames, flow, ei)); } catch (e) { if (!(e instanceof No)) throw e; rec.off = true; } }
      return false;
    };
    if (from) rec.how = "on";
    // (the state here the one kept at o: then the walk has nothing new to say)
    const region = (k, o) => [(R[k] ?? []).slice(from.len[k]), old.logs[k].slice(from.len[k], o.len[k])];
    const joins = (o) => {
      if (!o.items !== !flow.root.items.length) return false;
      if (frames.length !== o.path.length + 1 || !o.path.every((ei, i) => (ei >= old.events.length - S ? ei + dE : ei) === frames[i + 1].ei)) return false;
      if (R.lastPos !== move(o.at) || Math.max(R.problems.length, old.end.len.problems) > 480 || R.pre.length !== o.len.pre || !samples(others(R.stats), o.samples, old.end.samples)) return false;
      for (const [k, v] of Object.entries(o.flow)) if (!Object.is(flow[k], k === "pos" || k === "parPos" ? move(v) : v)) return false;
      // (a label, an entry or a citation more or less changes what comes after it; another number doesn't, but in math)
      if (count(R, "refs") !== o.len.refs || count(R, "labelKeys") !== o.len.labelKeys || R.bib.size !== o.len.bib) return false;
      const [k1, k0] = region("labelKeys", o); if (!same(k1, k0)) return false;
      if (R.bib.size !== from.len.bib && !same([...R.bib].slice(from.len.bib), old.logs.bib.slice(from.len.bib, o.len.bib))) return false;
      const [r1, r0] = region("refs", o); if (!r1.every((n, i) => n.cmd === r0[i].cmd && (/^(?:cref|Cref|ref|eqref|pageref)$/.test(n.cmd) || n.key === r0[i].key))) return false;
      for (const k of o.unknown.keys()) if (!R.unknown.has(k)) return false;
      for (const k of Object.keys(R)) if (!SKIP.has(k) && R[k] !== undefined && !Object.hasOwn(o.state, k)) return false;
      for (const [k, v] of Object.entries(o.state)) if (!same(R[k], v)) return false;
      return frames.every((f, i) => same(f.ctx, o.frames[i].ctx) && same(f.save, o.frames[i].save));
    };
    // (a node's index from its event)
    const find = (list, ei) => { let a = 0, b = list.length; while (a < b) { const c = (a + b) >> 1; if (list[c].ei < ei) a = c + 1; else b = c; } if (list[a]?.ei !== ei) throw new No("the place"); return a; };
    const own = (n) => n.t === "e" && n.user && !n.box;
    const line = (f) => {
      frames.push(f);
      const { nodes: list, ctx } = f;
      let on = true;
      while (!ended && f.i < list.length) {
        const ei = list[f.i].ei;
        // (time to stop, and at a quiet place: walk, below, goes on from the frames; at least one step each time)
        if (!on && rest(flow) && R.opts.pause?.()) { held = HELD.map((k) => R[k]); throw PAUSE; }
        on = false;
        if (ei !== undefined && place(ei)) break;
        // (up to the next place asked for, or an environment of the author's; one node at a time while a place is wanted)
        let k = f.i;
        if (own(list[k]) || ei - last >= step || met.size && ei >= events.length - S) k++;
        else while (k < list.length && k - f.i < 256 && !own(list[k]) && list[k].ei - last < step) k++;
        f.i = R.walk1(list, ctx, flow, f.i, Math.max(k, f.i + 1));
      }
      frames.pop();
    };
    // (engine/render.mjs env1, at one of the author's environments: on the main line only if it is a node of it and the
    //  page is still at its top level)
    R.main = (n, ctx, fl) => {
      const top = frames[frames.length - 1];
      if (fl !== flow || !top || top.nodes[top.i] !== n || flow.stack.length !== 1 || /fig|tab|float/i.test(n.env)) return false;
      const t = R.target;
      line({ nodes: n.kids, i: 0, ctx, ei: n.ei, save: { t, e: R.listSt, ts: R.tikzStyles, tb: R.tikzBytes, own: [R.floatKind, R.contd, R.inLong, R.inSub] } });
      R.groupTarget(t); return true;
    };
    // (what R.env and the walk do after such an environment, for one resumed inside)
    const leave = ({ save }) => {
      R.groupTarget(save.t); [R.floatKind, R.contd, R.inLong, R.inSub] = save.own;
      R.groupTarget(save.t); R.tikzStyles = save.ts; R.tikzBytes = save.tb; R.listSt = save.e;
    };

    const walk = function* (body, c0, fl) {
      flow = fl;
      const t0 = R.target;
      try {
        let way = [{ nodes: body, i: 0, ctx: c0, ei: -1, save: { t: t0 } }];
        if (from) {
          rec.places = old.places.slice(0, old.places.indexOf(from) + 1);
          Object.assign(flow, from.flow); flow.root.items = old.items.slice(0, from.items); flow.rootPos = old.rootPos.slice(0, from.items);
          // the way in, then the rest of each environment on it
          way = []; let list = body;
          rec.frames.forEach((f, i) => {
            const ei = from.path[i] ?? from.ei, x = { ...f, nodes: list, i: find(list, ei), ei: i ? from.path[i - 1] : -1 };
            way.push(x); if (i < from.path.length) list = list[x.i].kids;
          });
        }
        for (let i = way.length - 1; i >= 0; i--) {
          const f = way[i]; if (i < way.length - 1) f.i++;
          frames.length = 0; frames.push(...way.slice(0, i));
          try { line(f); } catch (e) {
            if (e !== PAUSE) throw e;
            // (what the environments around it put back as the throw passed them: as it was here)
            way = frames.slice(); i = way.length;
            yield R; HELD.forEach((k, j) => { R[k] = held[j]; }); continue;
          }
          if (ended) break;
          if (i) leave(f);
        }
        if (ended) join(ended);
        R.groupTarget(way[0].save.t);
      } catch (e) {
        if (!(e instanceof No)) throw e;
        R.stale = true;
      }
      R.main = null; R.mathRefs ??= [];
      if (!R.stale && !rec.off) end();
    };
    // (the page's end as it is before the references: what the next edit needs)
    const end = () => {
      if (flow.stack.length !== 1 || flow.hang) return;
      // (a paragraph the document's end leaves open too)
      try { rec.end = keep(R, [], flow, Infinity); rec.end.flow.runs = copy(flow.runs, new Map()); } catch (e) { if (!(e instanceof No)) throw e; return; }
      rec.items = flow.root.items.slice(); rec.rootPos = flow.rootPos.slice(); rec.natDoc = R.natDoc;
      rec.logs = {}; for (const k of LOGS) rec.logs[k] = (R[k] ?? []).slice(); for (const k of MAPS) rec.logs[k] = [...R[k]];
      R.rec = rec;
    };
    // the rest from the last page, which was drawn from this same state on
    const join = (o) => {
      rec.how = "part";
      const e = old.end, here = keepHere, d = {}, seen = new Map();
      for (const k of [...LOGS, ...MAPS]) d[k] = here.len[k] - o.len[k];
      const tail = (k, fix) => { const l = old.logs[k].slice(o.len[k]); return fix ? l.map(fix) : l; };
      for (const [k, v] of Object.entries(e.state)) R[k] = copy(v, seen);
      for (const k of Object.keys(R)) if (!SKIP.has(k) && !Object.hasOwn(e.state, k)) delete R[k];
      const moved = (p) => (move(p.at) === p.at && move(p.bl) === p.bl ? p : { ...p, at: move(p.at), ...(p.bl === undefined ? {} : { bl: move(p.bl) }) });
      for (const k of LOGS) { const t = tail(k, k === "problems" || k === "pre" ? moved : null); if (t.length || here.logs[k]) R[k] = (here.logs[k] ?? []).concat(t); }
      for (const k of MAPS) R[k] = new Map([...here.logs[k], ...tail(k)]);
      for (const k of ADDED) { const n = here.added[k] + e.added[k] - o.added[k]; if (n) R[k] = n; }
      R.stats = { ...copy(samples(here.samples, o.samples, e.samples), seen), ...plus(here.stats, e.stats, o.stats) };
      const more = (u) => { const m = new Map(u); for (const [k, n] of e.unknown) { const x = (m.get(k) ?? 0) + n - (o.unknown.get(k) ?? 0); if (x) m.set(k, x); } return m; };
      R.unknown = more(here.unknown); R.lastPos = move(e.at);
      Object.assign(flow, e.flow, { pos: move(e.flow.pos), parPos: move(e.flow.parPos), runs: copy(e.flow.runs, seen) });
      flow.root.items = here.items.concat(old.items.slice(o.items)); flow.rootPos = here.rootPos;
      const dI = here.items.length - o.items; flow.rootPos.length = here.items.length;
      for (let i = o.items; i < old.rootPos.length; i++) if (i in old.rootPos) flow.rootPos[i + dI] = move(old.rootPos[i]);
      // (a reference in the rest's math, whose number is another now: drawn whole)
      if (R.mathRefs.length > here.len.mathRefs) {
        const was = R.nat;
        for (const [n, nat, s] of R.mathRefs.slice(here.len.mathRefs)) { R.nat = nat; if (R.resolveRef(n, "tex") !== s) { R.stale = true; break; } }
        R.nat = was;
      }
      // the places after, moved
      const E = (ei) => (ei >= old.events.length - S ? ei + dE : ei);
      for (const x of old.places) if (x.ei >= o.ei) {
        rec.places.push({
          ...x, ei: x.ei + dE, path: x.path.map(E), at: move(x.at), items: x.items + dI, flow: { ...x.flow, pos: move(x.flow.pos), parPos: move(x.flow.parPos) },
          len: Object.fromEntries(Object.entries(x.len).map(([k, n]) => [k, n + d[k]])), added: plus(here.added, x.added, o.added), stats: plus(here.stats, x.stats, o.stats), samples: samples(here.samples, o.samples, x.samples),
          unknown: (() => { const m = new Map(here.unknown); for (const [k, n] of x.unknown) { const v = (m.get(k) ?? 0) + n - (o.unknown.get(k) ?? 0); if (v) m.set(k, v); } return m; })(),
        });
      }
    };
    // (what the walk had when it met the old one, before the environments around it are left)
    let keepHere = null;
    const meet = (o) => {
      if (!joins(o)) return false;
      const len = {}, logs = {}; for (const k of LOGS) { len[k] = count(R, k); if (R[k]) logs[k] = R[k].slice(); } for (const k of MAPS) { len[k] = R[k].size; logs[k] = [...R[k]]; }
      keepHere = { len, logs, added: Object.fromEntries(ADDED.map((k) => [k, R[k] ?? 0])), stats: numbers(R.stats), samples: copy(others(R.stats), new Map()), unknown: new Map(R.unknown), items: flow.root.items.slice(), rootPos: flow.rootPos.slice() };
      return true;
    };
    return { from: !!from, walk, meet };
  };
}

const now = () => performance.now();
// (the events of a first look at a document being read, about ten pages)
const FIRST = 20000;
/** (render) => starter(engine, text, opts) => {step(ms), drop()}: engine/pipeline.mjs Engine.start */
export const starter = (render) => (E, text, opts) => {
  const was = { ...E }, g = E.steps(text, opts);
  // (world: what a run sets outside its engine, put back at each step: another engine may have run between two)
  let over = null, first = true, broken = null, world = null;
  // the first pages of what is read so far: a drawing of their own, with "?" where the rest would tell. Not of an edit,
  // whose page is there, and none that asks for a chunk or says more than the whole will
  const look = (m) => {
    if (!m.units || was.prev || !first) return null;
    const ev = []; for (const u of m.units) for (const e of u.ev) ev.push(e);
    if (ev.length < FIRST) return null;
    first = false;
    const s = render(ev, m.intern, E.opts);
    return Object.entries({ ...s, ...E.asks(ev, m.intern, s, [text]) }).some(([k, v]) => v === true && k.startsWith("need")) ? null : { chunks: s.chunks, chunkPos: s.chunkPos };
  };
  const drop = () => {
    if (E.running !== self) return;
    // (the places in the last result, moved for the new text, moved back)
    const { epoch } = E;
    if (E.moved !== was.moved) {
      const { shift, undo, epoch } = E.moved;
      for (const [o, x] of undo ?? []) Object.assign(o, x);
      for (const u of was.prev.units) for (const e of u.mk ?? []) if (e.ep === epoch) { const f = e.k === "pos" || e.k === "bpos" ? "at" : "h"; if (e[f] >= shift.end + shift.d) e[f] -= shift.d; }
    }
    for (const k of Object.keys(E)) delete E[k];
    Object.assign(E, was, { epoch });
  };
  const self = {
    step(ms) {
      if (over) return over;
      if (broken || E.running !== self) throw broken ?? new Error("dropped");
      E.until = now() + ms;
      try {
        if (world) E.world(world);
        const r = g.next(); world = E.world();
        if (r.done) { delete E.until; delete E.running; return (over = { done: true, result: r.value }); }
        return { done: false, at: Math.max(0, r.value.lastPos ?? r.value.mainPos?.() ?? 0), ...look(r.value) };
      } catch (e) { broken = e; drop(); throw e; }
    },
    drop,
  };
  E.running = self;
  return self;
};
