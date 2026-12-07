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
  throw new Error("tikz-plot.mjs: plotHandler is to be written (clean-room)");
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
  throw new Error("tikz-plot.mjs: plotSamples is to be written (clean-room)");
}

/**
 * The curve through `points` for a smooth plot: the segments after the first point (the caller has moved or drawn a
 * line to points[0]), each { c1, c2, to } a cubic Bézier, and for a closed curve whether the path is then closed.
 * @param {[number, number][]} points  at least 1
 * @param {number} tension  plotHandler's
 * @param {boolean} closed  smooth cycle
 * @returns {{ segments: { c1: [number, number], c2: [number, number], to: [number, number] }[], close: boolean }}
 */
export function smoothCurve(points, tension, closed) {
  throw new Error("tikz-plot.mjs: smoothCurve is to be written (clean-room)");
}

/**
 * A \foreach list's items, its "..." ranges expanded (SPEC.md §2), each value as text, as \foreach writes it.
 * @param {string[]} items  the list split at its top-level commas, braces removed, spaces trimmed (tikz.mjs splits it)
 * @param {{ num(text: string): number, fail(message: string): never, limit: number, what: string }} h
 *   limit: the most items allowed (fail beyond it, before making them); what: the list's name for messages
 * @returns {string[]}
 */
export function expandForeach(items, h) {
  throw new Error("tikz-plot.mjs: expandForeach is to be written (clean-room)");
}

/**
 * A dimension's value as TeX's \the writes it, without its "pt": the value given in scaled points (sp, 2^-16 pt). Exactly
 * TeX Live's output (bench/latex/cleanroom/expected/the-dimen.json, "sp"); nothing else specifies it.
 * @param {number} sp  an integer, |sp| < 2^30
 * @returns {string}
 */
export function dimenText(sp) {
  throw new Error("tikz-plot.mjs: dimenText is to be written (clean-room)");
}

/**
 * A decimal in pt as TeX reads it into a dimension, in scaled points: so that dimenText(dimenSp(t)) is what \the writes
 * after "\dimen0=<t>" (bench/latex/cleanroom/expected/the-dimen.json, "text").
 * @param {string} text  a decimal with "pt", as a document writes it ("0.33333pt", "-2.5pt", ".5pt")
 * @returns {number}
 */
export function dimenSp(text) {
  throw new Error("tikz-plot.mjs: dimenSp is to be written (clean-room)");
}
