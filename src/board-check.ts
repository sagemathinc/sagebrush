// sagebrush board check FILE [--json] [--no-run] [--timeout S]: everything
// that can be said of a board before anyone opens it, in one report, so an
// agent writing a board can fix it first.  The exit status is 1 if there is
// any error (warnings don't count), 2 for a wrong command line.
//
// In order: the file (JSON, within the size a board opens); its header and
// the format's version; the format, against its JSON Schema
// (web/board-format.schema.json, from doc.ts: unknown fields with the one
// meant, values the board would drop); what a schema can't say (an id once
// on its page, edges and tour steps naming items of their page, a page made
// from a template naming one, pictures named in `images` and within the
// pixels the board shows, a sticker's one emoji, previews the board would
// drop, a question's options, bounds and answer); and then every code
// item, run as `board run` runs it (the board's language, its reactive
// order, its seeds), unless --no-run.
//
// Loaded only for `board check` (src/board-cli.ts).

import { closeSync, openSync, readSync } from "fs";
import { basename } from "path";
import { cleanDoc, formatError, isBoard } from "../web/board/doc";
import type { MathRenderer } from "../web/board/svg";
import { checkText as checkBoardText, isObj, show, type Problem } from "../web/board/check-text";
import { step } from "./json-schema";
import { CLI_READER } from "./board-cli";
import { oneLine, textLines } from "./terminal-text";

const USAGE = `usage: sagebrush board check FILE [--json] [--no-run] [--timeout S] [--figures DIR]
  check a board (a .board.json file) before anyone opens it, and report
  every problem at once: its JSON, its header and version, every field
  against the format (web/board-format.schema.json; an unknown field with
  the one meant), ids once on each page, edges and tour steps naming items
  of their page, templates, pictures, stickers, questions and previews;
  then run its code items as \`sagebrush board run\` does
  --json      the report as JSON
  --no-run    don't run the code items
  --timeout S the seconds a code item may run (default 60)
  --figures DIR  save the code items' figures in DIR (as board run does)
  The exit status is 1 if there is any error (warnings don't count).
  The code runs here, as you, as \`sagebrush -c\` runs it: check boards you trust.
`;

/** The largest file the board opens (web/board/mount.ts FILE_MAX; the test compares them). */
export const FILE_MAX = 128 * 2 ** 20;
export type { Problem } from "../web/board/check-text";
/** The problems of a board's text without running it (web/board/check-text.ts), this command its reader. */
export const checkText = (text: string, o: { math?: MathRenderer } = {}) => checkBoardText(text, { ...o, ...CLI_READER });

const say = (msg: string) => process.stderr.write(`sagebrush board check: ${oneLine(msg)}\n`);

/** The `board check` command; returns the exit code. */
export async function boardCheck(argv: string[]): Promise<number> {
  if (argv.includes("-h") || argv.includes("--help")) { process.stdout.write(USAGE); return 0; }
  let file: string | null = null, json = false, run = true, timeout = 60, figures: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") json = true;
    else if (a === "--no-run") run = false;
    else if (a === "--timeout") timeout = Number(argv[++i]);
    else if (a === "--figures") { figures = argv[++i] ?? null; if (figures === null) { say("--figures takes a directory"); return 2; } }
    else if (a.startsWith("-") && a !== "-") { say(`unknown option ${a}`); process.stderr.write(USAGE); return 2; }
    else if (file === null) file = a;
    else { process.stderr.write(USAGE); return 2; }
  }
  if (file === null) { process.stderr.write(USAGE); return 2; }
  if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 2147483) { say("--timeout takes a number of seconds, more than 0 and at most 2147483"); return 2; }
  let text: string;
  try {
    // (no larger than the board opens: read in pieces, a file, a pipe or
    // standard input alike, and never past it, HARD-5DF-2)
    const bytes = readBounded(file, FILE_MAX);
    if (bytes === null) { say(`${file}: too large for the board to open (at most ${FILE_MAX / 2 ** 20} MB)`); return 1; }
    text = bytes.toString("utf8");
  } catch (e: any) {
    say(`${file}: ${e?.code === "ENOENT" ? "no such file" : e?.message ?? e}`);
    return 1;
  }
  // (math typeset as `board render` typesets it, for the sizes of notes with formulas: decided, as render decides,
  //  on the board's decoded strings, so a "$" written \u0024 counts too)
  let decoded = "";
  try { decoded = JSON.stringify(JSON.parse(text)); } catch { /* not JSON: checkText says so */ }
  const math = decoded.includes("$") ? (await import("./board-math")).texSvg : undefined;
  const { problems, doc } = checkText(text, { math });
  // the code items, as the board runs them
  let code: { mode: string; items: any[] } | null = null, notRun: string | null = null;
  // (only a board the board would show: else the problems above say why)
  if (run && doc && (formatError(doc, CLI_READER) || !isBoard(doc))) notRun = "the board can't be shown (see the errors above), so its code items were not run";
  else if (run && doc) {
    const { runBoard, saveFigures } = await import("./board-run");
    let r;
    try {
      r = await runBoard(cleanDoc(doc), timeout);
    } catch (e: any) {
      problems.push({ level: "error", path: "", message: `its code items could not be run: ${e?.message ?? e}` });
      r = null;
    }
    if (r) code = { mode: r.mode, items: r.list };
    // (its figures, if asked)
    if (r && figures !== null) { const why = saveFigures(r, figures); if (why) problems.push({ level: "error", path: "", message: why }); }
  }
  if (code) {
    const r = { list: code.items };
    // (each item that didn't run well: an error, where its item is)
    const where = itemPaths(doc);
    for (const it of r.list) {
      if (it.status === "ok") continue;
      const at = where.get(`${it.page ?? 1}\0${it.id}`) ?? "";
      problems.push({ level: "error", path: at, message: `code item ${show(it.id)}${it.title ? ` (${show(it.title)})` : ""} ${it.status === "timeout" ? "ran out of time" : it.status === "not run" ? "was not run" : it.status === "error" ? "has an error" : "failed"}: ${textLines(String(it.error ?? "")).trim().split("\n").slice(-6).join("\n")}` });
    }
  }
  const errors = problems.filter((p) => p.level === "error").length, warnings = problems.length - errors;
  if (json) {
    process.stdout.write(JSON.stringify({ file, ok: errors === 0, errors, warnings, problems, code: code ? { mode: code.mode, items: code.items } : null, ...(notRun ? { notRun } : {}) }, null, 2) + "\n");
  } else {
    const w = process.stdout, name = oneLine(file === "-" ? "(standard input)" : basename(file));
    const nfig = code ? code.items.reduce((n, i) => n + i.outputs.filter((o: any) => o.figure).length, 0) : 0;
    const figs = nfig ? `, ${nfig} figure${nfig === 1 ? "" : "s"}${figures !== null ? ` saved in ${oneLine(figures)}` : ""}` : "";
    const ran = code ? `; ${code.items.length} code item${code.items.length === 1 ? "" : "s"} run (${code.mode}): ${code.items.filter((i) => i.status === "ok").length} ok${figs}` : notRun ? `; ${notRun}` : run ? "" : "; code items not run (--no-run)";
    w.write(errors || warnings ? `${name}: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}${ran}\n` : `${name}: no problems${ran}\n`);
    for (const p of problems) {
      const lines = textLines(p.message).split("\n");
      w.write(`${p.level === "error" ? "error  " : "warning"}  ${oneLine(p.path || "(the board)")}: ${lines[0]}\n${lines.slice(1).map((l) => "           " + l + "\n").join("")}`);
    }
  }
  return errors ? 1 : 0;
}

/** A file's bytes (or standard input's, "-"), read to its end in pieces;
 * null as soon as there are more than `max`, the rest unread.  A pipe that
 * isn't ready yet (EAGAIN) is waited for. */
export function readBounded(file: string, max: number): Buffer | null {
  const fd = file === "-" ? 0 : openSync(file, "r");
  const chunks: Buffer[] = [], piece = Buffer.alloc(1 << 20);
  let total = 0;
  try {
    for (;;) {
      let n: number;
      try {
        // (at most one byte past max: enough to know there are more)
        n = readSync(fd, piece, 0, Math.min(piece.length, max - total + 1), null);
      } catch (e: any) {
        if (e?.code === "EAGAIN") { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2); continue; }
        if (e?.code === "EOF") break;
        throw e;
      }
      if (n === 0) break;
      total += n;
      if (total > max) return null;
      chunks.push(Buffer.from(piece.subarray(0, n)));
    }
  } finally {
    if (fd !== 0) closeSync(fd);
  }
  return Buffer.concat(chunks, total);
}

/** Where each item is, by page (from 1) and id: its path in the file. */
function itemPaths(d: any): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (ns: unknown, at: string, page: number) => {
    if (!Array.isArray(ns)) return;
    ns.forEach((n, i) => { if (isObj(n)) { if (n.id != null && !out.has(`${page}\0${n.id}`)) out.set(`${page}\0${n.id}`, step(at, i)); if (n.kind === "group") walk(n.children, step(step(at, i), "children"), page); } });
  };
  if (Array.isArray(d.pages)) d.pages.forEach((p: any, i: number) => walk(p?.nodes, `pages[${i}].nodes`, i + 1));
  else walk(d.nodes, "nodes", 1);
  return out;
}
