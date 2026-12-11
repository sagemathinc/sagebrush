// TikZ's plots and \foreach ranges for the preview (renderTikz in tikz.mjs calls these). A clean-room module: written
// from the public manuals (bench/latex/cleanroom/SPEC.md, which cites them) and TeX Live's output
// (bench/latex/cleanroom/expected/), never from TeX Live's sources.
//
// Points are [x, y] in pt, y up, as tikz.mjs's paths are. A failure is `h.fail(message)`, which throws: the preview
// then shows the picture's source with that message, so say what the preview can't draw, in plain words.

/**
 * The plot handler and tension in effect, from the plot options given (outermost first, then the plot's own), each
 * [key, value]: "smooth", "sharp plot", "smooth cycle" (value null), "tension" (its value as written).
 * @param {[string, string | null][]} keys
 * @param {{ num(text: string): number, fail(message: string): never }} h  num: a pgfmath value (tikz.mjs's evalMath)
 * @returns {{ kind: "lines" | "smooth" | "smooth cycle", tension: number }}
 */
export function plotHandler(keys, h) {
  let kind = "lines";
  // SPEC.md §1.3–1.5. The default controls in coords-three-tdefault are halfway to those in coords-three-t1.
  let tension = 0.5;
  for (const [key, value] of keys) {
    if (key === "tension") {
      tension = h.num(value);
      if (!Number.isFinite(tension)) h.fail("a plot with an invalid tension");
    } else if (key === "sharp plot") kind = "lines";
    else if (key === "smooth" || key === "smooth cycle") kind = key;
  }
  return { kind, tension };
}

/**
 * The values a function plot's variable takes, in order, each as text to write in for the variable (as \foreach writes
 * its values), from the options given in order, each [key, value]: "domain" ("a:b"), "samples" (a number),
 * "samples at" (a \foreach list). Their defaults and which wins when several are given: SPEC.md §1.2 and the corpus.
 * @param {[string, string][]} keys
 * @param {{ num(text: string): number, fail(message: string): never, expand(list: string): string[] }} h
 *   expand: a \foreach list expanded (expandForeach below, with the preview's bounds)
 * @returns {string[]}
 */
export function plotSamples(keys, h) {
  let domain = "-5:5", samples = "25", at = null, explicitDomainSampling = false;
  // SPEC.md §1.2. A later domain or count returns to sampling a domain.
  for (const [key, value] of keys) {
    if (key === "samples at") at = value;
    else if (key === "domain" || key === "samples") {
      if (key === "domain") domain = value;
      else samples = value;
      at = null;
      explicitDomainSampling = true;
    }
  }
  if (at !== null) return h.expand(at);

  const bounds = domain.split(":");
  if (bounds.length !== 2 || bounds.some((text) => !text.trim())) h.fail("a plot domain without two endpoints");
  const [start, end] = bounds.map(h.num);
  const count = h.num(samples);
  if (![start, end, count].every(Number.isFinite)) h.fail("a plot with an invalid domain or sample count");
  // A computed end (0.0001+0.0001) is written in as pgfmath writes its result, in sp (0.00021); a number as before.
  const [startText, endText] = bounds.map((text, k) => {
    const v = k ? end : start, sp = toSp(v);
    return NUMBER.test(text.trim()) || !(Math.abs(sp) < 2 ** 30) ? String(v) : pointText(sp);
  });
  if (count <= 2) return [startText, endText];
  const startSp = toSp(start), endSp = toSp(end), spanSp = endSp - startSp;
  const fixed = explicitDomainSampling && Number.isInteger(count)
    && [startSp, endSp, spanSp].every(Number.isSafeInteger);
  // SPEC.md §1.2, fn-nd-* and fn-lines-default. An explicit domain or count truncates the stride in scaled
  // points for integer counts. The default uses a rounded second sample. Both proceed to the bound as a dots
  // range, so the last sample can differ from the endpoint by the accumulated rounding.
  const step = fixed ? Math.trunc(spanSp / (count - 1)) / SP_PER_PT : (end - start) / (count - 1);
  // For very small steps, draw the ends (plot-bounded).
  if (Math.abs(step) < 0.0001) return [startText, endText];
  const second = fixed ? Number(pointText(startSp + step * SP_PER_PT)) : Number((start + step).toFixed(5));
  if (!Number.isFinite(second)) h.fail("a plot with a domain too wide to sample");
  if (second === start) return [startText, endText];
  return h.expand(`${startText},${second},...,${endText}`);
}

/**
 * The curve through `points` for a smooth plot: each { c1, c2, to } is a cubic Bézier. The caller starts an open
 * curve at points[0], or a cycle with at least three points at points[1], and closes the path when close is true.
 * As in cycle-rel-last-then-rel, the last plot coordinate supplies the reference for a subsequent relative
 * path coordinate even when the curve ends at its second point.
 * @param {[number, number][]} points  at least 1
 * @param {number} tension  plotHandler's
 * @param {boolean} closed  smooth cycle
 * @returns {{ segments: { c1: [number, number], c2: [number, number], to: [number, number] }[], close: boolean }}
 */
export function smoothCurve(points, tension, closed) {
  const n = points.length, segments = [];
  // SPEC.md §1.5–1.6. A smooth cycle needs three points and starts at the second (coords-*-cycle).
  if (closed && n < 3) return { segments, close: false };
  const scale = 0.2775 * tension;
  const controls = points.map((p, i) => {
    if (!closed && (i === 0 || i === n - 1)) return { in: p, out: p };
    const prev = points[(i + n - 1) % n], next = points[(i + 1) % n];
    const dx = (next[0] - prev[0]) * scale, dy = (next[1] - prev[1]) * scale;
    return { in: [p[0] - dx, p[1] - dy], out: [p[0] + dx, p[1] + dy] };
  });
  const start = closed ? 1 : 0;
  const count = closed ? n : n - 1;
  for (let i = start; i < start + count; i++) {
    const from = i % n, to = (i + 1) % n;
    segments.push({ c1: controls[from].out, c2: controls[to].in, to: points[to] });
  }
  return { segments, close: closed };
}

const SP_PER_PT = 65536;
const DIMENSION = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*([a-z]{2})$/;
const POINT_DECIMAL = /^((?:[+-]\s*)*)(\d+(?:[.,]\d*)?|[.,]\d+)\s*pt$/i;
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const STARTS_WITH_LETTER = /^[A-Za-z]/;
const toSp = (n) => Math.sign(n) * Math.round(Math.abs(n) * SP_PER_PT);

// SPEC.md §4.3: foreach drops the .0 on integers (int-up), and writes the rounded fraction otherwise (dec-step).
function pointText(sp) {
  return sp % SP_PER_PT === 0 ? String(sp / SP_PER_PT) : dimenText(sp);
}

/**
 * A \foreach list's items, its "..." ranges expanded (SPEC.md §2), each value as text, as \foreach writes it.
 * @param {string[]} items  the list split at its top-level commas, braces removed, spaces trimmed (tikz.mjs splits it)
 * @param {{ num(text: string): number, fail(message: string): never, limit: number, what: string }} h
 *   limit: the most items allowed (fail beyond it, before making them); what: the list's name for messages
 * @returns {string[]}
 */
export function expandForeach(items, h) {
  const out = [];
  let previousItem = null, lastItem = null;
  const rangeName = h.what.replace(/ list$/, "") + " range";
  const checkLength = (n) => {
    if (n > h.limit) h.fail(rangeName + " of more than " + h.limit + " items");
  };
  for (let i = 0; i < items.length; i++) {
    const item = items[i].trim(), dots = item.indexOf("...");
    // SPEC.md §2.6–2.8. Keep literal items, including pairs already split by the caller.
    if (dots < 0) {
      checkLength(out.length + 1);
      out.push(item);
      previousItem = lastItem;
      lastItem = item;
      continue;
    }
    const prefix = item.slice(0, dots), suffix = item.slice(dots + 3);
    const stripContext = (text) => {
      if (text == null) h.fail("a range in " + h.what + " without an endpoint");
      text = text.trim();
      if (!text.startsWith(prefix) || !text.endsWith(suffix) || text.length <= prefix.length + suffix.length)
        h.fail("a range in " + h.what + " with mismatched items");
      return text.slice(prefix.length, text.length - suffix.length);
    };
    const read = (value) => {
      // word-then-range and word-then-range-2: use the first letter's code when a word supplies a stride.
      if (STARTS_WITH_LETTER.test(value)) return { raw: value.charCodeAt(0), letter: true };
      const dim = DIMENSION.exec(value);
      if (dim) {
        // unit-like: use TeX's dimension precision before taking the step, leaving explicit items as written.
        const unit = h.num("1" + dim[2]);
        const sp = Math.trunc(toSp(Number(dim[1])) * unit);
        if (Number.isSafeInteger(sp)) return { raw: sp / SP_PER_PT, letter: false };
      }
      const raw = NUMBER.test(value) ? Number(value) : h.num(value);
      if (!Number.isFinite(raw)) h.fail("a range in " + h.what + " with an invalid value");
      return { raw, letter: false };
    };

    // SPEC.md §2.2–2.6, two-ranges-b and two-ranges-c. The last two literal items supply the stride.
    // A range consumes its bound and retains the literal values with any context removed for the next range.
    lastItem = stripContext(lastItem);
    if (previousItem !== null) previousItem = stripContext(previousItem);
    const last = read(lastItem), end = read(stripContext(items[i + 1]));
    const prev = previousItem === null ? null : read(previousItem);
    const letters = last.letter || end.letter || prev?.letter;
    const fixed = [last, end, ...(prev ? [prev] : [])].every(({ raw }) => Number.isSafeInteger(toSp(raw)));
    const valueOf = (v) => fixed ? toSp(v.raw) : v.raw;
    const from = valueOf(last), stop = valueOf(end);
    const step = prev ? from - valueOf(prev) : (stop > from ? 1 : -1) * (fixed ? SP_PER_PT : 1);
    if (step === 0) h.fail(rangeName + " that never ends");
    const count = Math.max(0, Math.floor((stop - from) / step));
    if (!Number.isFinite(count)) h.fail("a range in " + h.what + " with values too far apart");
    checkLength(out.length + count);
    for (let j = 1; j <= count; j++) {
      const value = from + j * step;
      let text;
      if (letters) {
        const code = Math.trunc(fixed ? value / SP_PER_PT : value);
        const letter = code >= 65 && code <= 122 ? String.fromCharCode(code) : "";
        text = STARTS_WITH_LETTER.test(letter) ? letter : "?";
      } else text = fixed ? pointText(value) : String(value);
      out.push(prefix + text + suffix);
    }
    i++; // the upper or lower bound is only emitted when the stride reaches it
  }
  return out;
}

/**
 * A dimension's value as TeX's \the writes it, without its "pt": the value given in scaled points (sp, 2^-16 pt). Exactly
 * TeX Live's output (bench/latex/cleanroom/expected/the-dimen.json, "sp"); nothing else specifies it.
 * @param {number} sp  an integer, |sp| < 2^30
 * @returns {string}
 */
export function dimenText(sp) {
  // SPEC.md §4.1: keep at least one decimal place (0sp, 65536sp). Use the nearest decimal at the
  // first precision that recovers the scaled point (6554sp, 6555sp). Five places always suffice.
  // toFixed rounds decimal ties away from zero (1024sp and -1024sp in the black-box probes).
  const pt = sp / SP_PER_PT;
  for (let digits = 1; digits < 5; digits++) {
    const text = pt.toFixed(digits);
    if (toSp(Number(text)) === sp) return text;
  }
  return pt.toFixed(5);
}

/**
 * A decimal in pt as TeX reads it into a dimension, in scaled points: so that dimenText(dimenSp(t)) is what \the writes
 * after "\dimen0=<t>" (bench/latex/cleanroom/expected/the-dimen.json, "text").
 * @param {string} text  a decimal with "pt", as a document writes it ("0.33333pt", "-2.5pt", ".5pt")
 * @returns {number}
 * @throws {SyntaxError} for a malformed point dimension
 * @throws {RangeError} for a rounded magnitude of 2^30 sp or more
 */
export function dimenSp(text) {
  // SPEC.md §4.2: plus signs and a missing whole or fractional part are allowed (+3pt, .5pt, 3.pt).
  // TeX also accepts a decimal comma, whitespace around signs and units, and repeated signs.
  const match = POINT_DECIMAL.exec(text.trim());
  if (!match) throw new SyntaxError("a dimension needs a decimal and the pt unit");
  const [, signs, decimal] = match;
  const [whole, fraction = ""] = decimal.split(/[.,]/);

  // Round the magnitude to the nearest sp (0.000007pt, 0.000008pt). The midpoints have denominator
  // 2^17, so 17 decimal places suffice to distinguish a tie from a value just below it.
  const digits = fraction.slice(0, 17);
  const scale = 10n ** BigInt(digits.length);
  const fractionSp = (BigInt(digits || "0") * BigInt(2 * SP_PER_PT) + scale) / (2n * scale);
  const sp = Number(whole) * SP_PER_PT + Number(fractionSp);
  if (sp >= 2 ** 30) throw new RangeError("dimension too large");

  // Apply the sign after rounding so halfway values round away from zero. Negative zero is zero.
  let negative = false;
  for (const sign of signs) {
    if (sign === "-") negative = !negative;
  }
  return negative && sp !== 0 ? -sp : sp;
}
