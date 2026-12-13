// The builtin module _sbplot3d: the number formatting of lib/sage_plot3d.py's
// scenes and SVGs, done here rather than through `%` and float() for each of
// a figure's hundreds of thousands of coordinates (the same values and text):
//   significant(values, p, r) -> [float("%.<p>g" % v) for v in values], 0 for a
//          value equal to 0 (sage_plot3d's _r); a value that isn't an int or a
//          float (a subclass, say) is r(v)
//   segments(points, p, r) -> the coordinates of a polyline's segments, as
//          significant(): for each two consecutive points, neither None, the
//          first's then the second's (each point rounded once); None unless
//          points is a list or tuple of tuples or lists, one kind per segment
//          (the Python's own then)
//   fixed1(v) -> "%.1f" % v, a trailing ".0" dropped, "-0" made "0" (_f1)
// The module isn't CPython's: sage_plot3d falls back to its Python.

import * as Obj from "./object";
import { newBuiltinModule } from "./modules";
import { mkfloat, toArray, pollInterrupt } from "./ops";
import { roundSignificant, formatFixed1Short, percentFormat } from "./format";

// (a plain int or float's value: the others, a subclass or a bigint, are Python's own to format)
function plain(v: any): number | undefined {
  if (typeof v === "number") return v;
  if (v instanceof Obj.FloatBox) return v.v;
  return undefined;
}

function digits(p: any): number {
  if (typeof p !== "number" || !Number.isInteger(p) || p < 1 || p > 20) Obj.raise(Obj.T.ValueError, "significant digits must be an int from 1 to 20");
  return p;
}

function rounded(v: any, p: number, r: any): any {
  const x = plain(v);
  if (x === undefined) return Obj.callObj(r, [v]);
  return x === 0 ? 0 : mkfloat(roundSignificant(x, p));
}

const items = (x: any): any[] => (Array.isArray(x) ? x : toArray(x));

newBuiltinModule("_sbplot3d", (m) => {
  m.significant = Obj.builtin((values: any, p: any, r: any) => {
    const n = digits(p);
    const a = items(values);
    const out = new Array(a.length);
    for (let i = 0; i < a.length; i++) {
      if ((i & 4095) === 4095) pollInterrupt();
      out[i] = rounded(a[i], n, r);
    }
    return out;
  }, "significant");
  m.segments = Obj.builtin((points: any, p: any, r: any) => {
    const n = digits(p);
    // (only a list or tuple exactly, of points each exactly a tuple or a list and of one kind within a segment (as
    // a + b would be): anything else, whose iteration, slicing or + may be its own, is None, for the Python to do)
    if (!Array.isArray(points) || (Obj.typeOf(points) !== Obj.T.list && Obj.typeOf(points) !== Obj.T.tuple)) return null;
    const pts = points;
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i];
      if (q === null) continue;
      const t = Obj.typeOf(q);
      if (!Array.isArray(q) || (t !== Obj.T.list && t !== Obj.T.tuple)) return null;
      const b = pts[i + 1];
      if (i + 1 < pts.length && b !== null && Obj.typeOf(b) !== t) return null;
    }
    const out: any[] = [];
    const round = (q: any) => items(q).map((v) => rounded(v, n, r));
    // (a point is rounded when a segment first needs it, as the Python rounds a segment's: a point on no segment
    // never is)
    let prev: any = null, prevRounded: any[] | null = null;
    for (let i = 0; i < pts.length; i++) {
      if ((i & 4095) === 4095) pollInterrupt();
      const q = pts[i];
      let cur: any[] | null = null;
      if (q !== null && prev !== null) {
        prevRounded ??= round(prev);
        cur = round(q);
        for (const v of prevRounded) out.push(v);
        for (const v of cur) out.push(v);
      }
      prev = q;
      prevRounded = cur;
    }
    return out;
  }, "segments");
  m.fixed1 = Obj.builtin((v: any) => {
    const x = plain(v);
    if (x !== undefined) return formatFixed1Short(x);
    // (a tuple is %'s arguments themselves, as in "%.1f" % v)
    const s = percentFormat("%.1f", Obj.isinstance(v, Obj.T.tuple) ? v : Obj.tuple([v]));
    const t = s.endsWith(".0") ? s.slice(0, -2) : s;
    return t === "-0" ? "0" : t;
  }, "fixed1");
});
