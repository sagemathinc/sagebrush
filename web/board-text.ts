// A board's text checked against everything that can be said of it without running it: its JSON, its header and version,
// each field against the format's JSON Schema, and what a schema can't say (ids once on their page, edges and tour steps
// naming items of their page, templates, pictures, stickers, questions, previews). For `sagebrush board check`
// (src/board-check.ts), which runs its code items too, and for the agents' file tools in the page (a file of its own
// there), which tell an agent what's wrong with the board it wrote. No Node here. (Beside web/board/, not in it: that
// folder reads nothing from src/, test/modes.test.ts.)
import { cleanDoc, formatError, isBoard, isRound, oneEmoji, pageView, VERSION, type BoardDoc, type DocAsk, type DocNode } from "./board/doc";
import { cutNotes, type MathRenderer } from "./board/svg";
import { cleanPreview } from "./board/preview";
import { askProblems } from "./board/ask";
import { BOARD_SCHEMA } from "./board/format-schema";
import { b64Bytes, pictureSize, pictureUrl, PixelBudget, SVG_MAX_BYTES, svgDataUrl } from "./image-size";
import { SchemaValidator, didYouMean, step } from "../src/json-schema";

/** Who reads the board, for a later version's message (doc.ts formatError): the page's words when not given. */
export type Reader = { reader?: string; remedy?: string };

/** How deep objects and lists may nest in a board checked: no board needs
 * more (a group in a group is two levels), and every check below walks the
 * document recursively (HARD-5DF-1). */
export const MAX_DEPTH = 200;

export interface Problem {
  level: "error" | "warning";
  /** where: `pages[1].nodes[3].color`, "" for the whole document */
  path: string;
  message: string;
}

// (a value in a message: a long string cut before it is quoted, never copied whole, HARD-5DF-2)
export const show = (v: unknown) => { const s = JSON.stringify(typeof v === "string" && v.length > 60 ? v.slice(0, 57) : v); return s === undefined ? String(v) : s.length > 60 ? s.slice(0, 57) + "..." : s; };
export const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** The items of a page, those in groups too, without the groups. */
const itemsOf = (ns: readonly DocNode[] | undefined): DocNode[] => (ns ?? []).flatMap((n) => (n.kind === "group" ? itemsOf(n.children) : [n]));

/** Whether objects and lists nest in v more than `max` deep (counted
 * without recursion). */
export function tooDeep(v: unknown, max: number): boolean {
  const stack: [unknown, number][] = [[v, 1]];
  while (stack.length) {
    const [x, d] = stack.pop()!;
    if (d > max) return true;
    for (const y of Object.values(x as object)) if (y && typeof y === "object") stack.push([y, d + 1]);
  }
  return false;
}

/** The problems of a board's text, without running it. `cuts`: of which round items it is said that their text is
 *  cut (all by default; a formula's size is known only with `math`). `every`: the format's problems not cut short at 200. */
export function checkText(text: string, o: { math?: MathRenderer; cuts?: (n: any) => boolean; every?: boolean } & Reader = {}): { problems: Problem[]; doc: any } {
  const problems: Problem[] = [];
  // (the nearest name for the first few alone: it is looked for among all the items or pictures)
  let missing = 0;
  const near = (name: string, known: () => Iterable<string>) => (++missing > 20 ? "" : nearest(name, [...known()]));
  const err = (path: string, message: string) => problems.push({ level: "error", path, message });
  const warn = (path: string, message: string) => problems.push({ level: "warning", path, message });
  let d: any;
  try {
    d = JSON.parse(text);
  } catch (e: any) {
    // (where, as a line and column: found here, since JSON.parse's message may not say)
    const msg = String(e?.message ?? e), at = jsonErrorAt(text);
    const before = text.slice(0, at), where = ` (line ${before.split("\n").length}, column ${at - before.lastIndexOf("\n")})`;
    // (what is wrong, without the board's own text V8 quotes: the line and column say where)
    err("", `not JSON: ${msg.replace(/^JSON\.parse: /, "").replace(/ in JSON at position \d+( \(line \d+ column \d+\))?/, "").replace(/, [\s\S]* is not valid JSON$/, "")}${where}`);
    return { problems, doc: null };
  }
  if (!isObj(d)) { err("", `not a board: a board is a JSON object, not ${Array.isArray(d) ? "a list" : typeof d}`); return { problems, doc: null }; }
  // (before anything that walks it recursively)
  if (tooDeep(d, MAX_DEPTH)) { err("", `not a board that can be checked: objects and lists nest more than ${MAX_DEPTH} deep (a group in a group is two levels)`); return { problems, doc: null }; }
  // the header
  const keys = Object.keys(d);
  if (d.format === undefined) err("", `no header: a board starts with "format": "sagebrush-board", "version": ${VERSION}`);
  else if (keys[0] !== "format" || (d.version !== undefined && keys[1] !== "version")) warn("", `write "format" first and "version" second, as the header`);
  if (d.format !== undefined && d.version === undefined) err("", `no version: write "version": ${VERSION} after "format"`);
  // (another format, a later version: nothing else to say)
  const fe = formatError(d, o);
  if (fe && !/two (items|pages)/.test(fe)) { err(/version/.test(fe) ? "version" : "format", fe); return { problems, doc: d }; }

  // the format, field by field
  for (const p of new SchemaValidator(BOARD_SCHEMA as any).validate(d, o.every ? Infinity : undefined)) err(p.path, p.message);

  // what a schema can't say, page by page
  const pages: { page: any; path: string; index: number }[] = Array.isArray(d.pages) ? d.pages.map((page: any, index: number) => ({ page, path: `pages[${index}]`, index })) : [{ page: d, path: "", index: 0 }];
  const used = new Map<string, string>(); // picture name -> where first used
  const images = isObj(d.images) ? d.images : {};
  // (a picture named constructor or __proto__ is one only if `images` has it, CORR-5DF-2)
  const hasImage = (name: string) => Object.prototype.hasOwnProperty.call(images, name);
  const templates = new Map<string, number>();
  if (Array.isArray(d.pages)) d.pages.forEach((p: any, i: number) => { if (isObj(p) && p.template === true && p.id != null) templates.set(String(p.id), i); });
  const idsOf = new Map<number, Map<string, string>>(); // page -> id -> path
  // (a page's id is one page's: a page made from a template names it, CORR-5DF-1)
  if (Array.isArray(d.pages)) {
    const seen = new Map<string, string>();
    d.pages.forEach((p: any, i: number) => {
      if (!isObj(p) || p.id == null) return;
      const id = String(p.id), at = `pages[${i}].id`;
      if (seen.has(id)) err(at, `the page id ${show(id)} is used twice (also ${seen.get(id)}): the board refuses a document whose pages share an id`);
      else seen.set(id, at);
    });
  }
  let clean: BoardDoc | undefined;
  for (const { page, path, index } of pages) {
    if (!isObj(page)) continue;
    const ids = new Map<string, string>();
    idsOf.set(index, ids);
    const walk = (ns: unknown, at: string) => {
      if (!Array.isArray(ns)) return;
      ns.forEach((n, i) => {
        const p = step(at, i);
        if (!isObj(n)) return;
        if (n.id != null) {
          const id = String(n.id);
          // (a stadium or circle of a given size: one the board sizes fits its text)
          if (n.kind !== "group" && isRound(n.shape) && (n.w != null || n.h != null) && (!o.cuts || o.cuts(n))) rounds.set(id, p);
          if (ids.has(id)) err(step(p, "id"), `the id ${show(id)} is on this page twice (also ${ids.get(id)}): an edge or a step names one item`);
          else ids.set(id, p);
        }
        if (n.kind === "group") walk(n.children, step(p, "children"));
        else if (n.kind === "ask") {
          // (a question the board keeps as one: its options, bounds and answer, past the schema)
          const q = cleanDoc({ nodes: [n] }).nodes?.[0];
          if (q?.kind === "ask") {
            for (const x of askProblems(q, typeof d.mode === "string" ? d.mode : "python")) (x.level === "error" ? err : warn)(x.field ? step(p, x.field) : p, x.message);
            if (q.next || q.decide?.some((o) => o.next !== undefined)) asks.push([q, p]);
          }
        }
        else if (n.kind === "sticker") { if (typeof n.emoji === "string" && !oneEmoji(n.emoji)) err(step(p, "emoji"), `${show(n.emoji)} is not one emoji: a sticker shows one (a single character such as 🌵), else it is left out`); }
        else if (n.kind !== "ink") {
          if (typeof n.image === "string" && !used.has(n.image)) used.set(n.image, step(p, "image"));
          if (typeof n.image === "string" && !hasImage(n.image)) err(step(p, "image"), `no picture named ${show(n.image)} in \`images\`${near(n.image, () => Object.keys(images))}`);
          if (n.preview !== undefined && n.code !== undefined && !cleanPreview(n.preview)) warn(step(p, "preview"), "not a preview the board can show (it is left out): previews are written by `sagebrush board run --store-previews`");
        }
      });
    };
    const asks: [DocAsk, string][] = [];
    const rounds = new Map<string, string>();
    walk(page.nodes, step(path, "nodes"));
    // (a stadium or circle whose text is cut, its round ends included, at the size it is given: the board sizes one
    //  of no given size to fit; as `board render` finds it (svg.ts cutNotes), the board cleaned once for all pages. An item's
    //  size and its cut lines are its own words' alone, so only these are laid out, never a long note beside them)
    if (rounds.size) {
      let cut: ReturnType<typeof cutNotes> = [];
      try { cut = cutNotes({ ...pageView((clean ??= cleanDoc(d)), index), nodes: itemsOf(pageView(clean, index).nodes).filter((n) => rounds.has(n.id)), edges: [] }, 0, { math: o.math }); } catch { /* the problems above say why */ }
      for (const it of cut) {
        const p = rounds.get(it.id);
        if (p && isRound(it.shape))
          warn(p, `this ${it.shape}'s text doesn't fit within it at ${Math.round(it.w)} × ${Math.round(it.h)}, so lines are cut: leave out \`w\` and \`h\` and the board sizes it to fit, or make it wider`);
      }
    }
    // (where a checked answer sends the reader: an item of its page)
    for (const [q, p] of asks) for (const k of ["right", "wrong"] as const) {
      const to = q.next?.[k];
      if (to !== undefined && !ids.has(to)) err(step(step(p, "next"), k), `no item ${show(to)} on this page${near(to, () => ids.keys())}: \`next\` names the item the reader is sent to`);
    }
    for (const [q, p] of asks) (q.decide ?? []).forEach((o, k) => {
      if (o.next !== undefined && !ids.has(o.next)) err(step(step(step(p, "decide"), k), "next"), `no item ${show(o.next)} on this page${near(o.next, () => ids.keys())}: \`next\` names the item the reader is sent to`);
    });
    const bg = page.background;
    if (isObj(bg) && typeof bg.image === "string") {
      if (!used.has(bg.image)) used.set(bg.image, step(step(path, "background"), "image"));
      if (!hasImage(bg.image)) err(step(step(path, "background"), "image"), `no picture named ${show(bg.image)} in \`images\`${near(bg.image, () => Object.keys(images))}`);
    }
    // a page made from a template
    if (Array.isArray(d.pages)) {
      if (page.template === true && page.id == null) err(path, "a template page needs an `id`: the pages made from it name it with `uses`");
      if (page.uses != null) {
        const t = templates.get(String(page.uses));
        if (page.template === true) warn(step(path, "uses"), "a template page is not made from another (its `uses` is left aside)");
        else if (t === undefined || t === index) err(step(path, "uses"), `no template page has the id ${show(String(page.uses))}${near(String(page.uses), () => templates.keys())}; a template page has "template": true and an \`id\``);
      }
    }
  }
  // edges and steps: items of their own page
  for (const { page, path, index } of pages) {
    if (!isObj(page)) continue;
    const ids = idsOf.get(index)!;
    const t = page.uses != null ? templates.get(String(page.uses)) : undefined;
    const tids = t !== undefined && t !== index ? idsOf.get(t) : undefined;
    const ref = (v: unknown, at: string, what: string) => {
      if (typeof v !== "string" && typeof v !== "number") return;
      const id = String(v);
      if (ids.has(id)) return;
      const onTemplate = tids?.has(id) ? `: it is an item of the template page, which an edge or a step of this page can't name` : "";
      err(at, `${what}: no item on ${pages.length > 1 ? "this page" : "the board"} has the id ${show(id)}${onTemplate || near(id, () => ids.keys())}`);
    };
    if (Array.isArray(page.edges)) page.edges.forEach((e: any, i: number) => { if (isObj(e)) { ref(e.from, step(step(step(path, "edges"), i), "from"), "an edge's start"); ref(e.to, step(step(step(path, "edges"), i), "to"), "an edge's end"); } });
    if (Array.isArray(page.steps)) page.steps.forEach((s: any, i: number) => {
      if (!isObj(s)) return;
      const at = step(step(step(path, "steps"), i), "focus");
      (Array.isArray(s.focus) ? s.focus : [s.focus]).forEach((f: unknown, k: number) => ref(f, Array.isArray(s.focus) ? step(at, k) : at, "a tour step's focus"));
    });
  }
  // pictures: each used, each one the board can show, all within its pixels
  const budget = new PixelBudget();
  for (const [name, v] of Object.entries(images)) {
    const at = step("images", name);
    if (!isObj(v)) continue;
    if (!used.has(name)) warn(at, "not used by any note or background");
    if (v.src === undefined) { warn(at, "no `src`: a file needs the picture itself, a data: URL or an https: address, or the board shows an empty frame"); continue; }
    if (typeof v.src !== "string" || !v.src.toLowerCase().startsWith("data:")) continue;
    // (an SVG, in any form a browser takes: what the board keeps of it, its one form, or nothing, said; P9a)
    const src = /^data:image\/svg\+xml/i.test(v.src) ? svgDataUrl(v.src) : v.src;
    if (src === null) { err(step(at, "src"), `the board won't show this SVG picture: ${svgWhy(v.src)}`); continue; }
    const u = pictureUrl(src);
    if (!u) continue; // (the schema says so)
    const size = pictureSize(u.type, u.base64), why = budget.take(size);
    if (why) err(step(at, "src"), `the board won't show this picture: ${why}`);
    else if (size && typeof v.w === "number" && typeof v.h === "number" && v.w > 0 && v.h > 0 && Math.abs(size.w / size.h - v.w / v.h) > 0.01 * (size.w / size.h))
      warn(at, `its w and h (${v.w} × ${v.h}) are not the picture's shape (${size.w} × ${size.h} pixels), so it is drawn stretched`);
  }
  // previews over the document's total, which the board drops (cleanDoc
  // builds a new document from d, sharing its strings: no second copy, HARD-5DF-2)
  const raw = countPreviews(d), kept = countPreviews(cleanDoc(d));
  if (kept < raw) warn("", `${raw - kept} of the ${raw} previews are left out: the board keeps at most 512 kB of them in all`);
  // (whatever the board refuses is an error here, said as the board says
  // it, if nothing above has said why: check and the board stay in step)
  if (!problems.some((p) => p.level === "error")) {
    const refused = formatError(d, o) ?? (isBoard(d) ? null : "not a board: a document needs nodes (or pages of them)");
    if (refused) err("", refused);
  }
  return { problems, doc: d };
}

/** Where JSON text stops being JSON: the offset of the first character
 * that can't be there (or the end, if it ends too soon). */
const NUMBER = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
export function jsonErrorAt(t: string): number {
  let i = 0;
  const ws = () => { while (i < t.length && " \t\n\r".includes(t[i])) i++; };
  const fail = () => { throw i; };
  const value = (): void => {
    ws();
    const c = t[i];
    if (c === "{") {
      i++; ws();
      if (t[i] === "}") { i++; return; }
      for (;;) { ws(); if (t[i] !== '"') fail(); string(); ws(); if (t[i] !== ":") fail(); i++; value(); ws(); if (t[i] === ",") { i++; continue; } if (t[i] === "}") { i++; return; } fail(); }
    }
    if (c === "[") {
      i++; ws();
      if (t[i] === "]") { i++; return; }
      for (;;) { value(); ws(); if (t[i] === ",") { i++; continue; } if (t[i] === "]") { i++; return; } fail(); }
    }
    if (c === '"') return string();
    for (const w of ["true", "false", "null"]) if (t.startsWith(w, i)) { i += w.length; return; }
    // (the whole number, however long: from i, CORR-5DF-3)
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(t);
    if (m && m[0]) { i += m[0].length; return; }
    fail();
  };
  const string = () => {
    i++;
    while (i < t.length && t[i] !== '"') {
      if (t.charCodeAt(i) < 0x20) fail();
      if (t[i] === "\\") { i++; if (t[i] === "u") { if (!/^[0-9a-fA-F]{4}$/.test(t.slice(i + 1, i + 5))) fail(); i += 4; } else if (!'"\\/bfnrt'.includes(t[i])) fail(); }
      i++;
    }
    if (i >= t.length) fail();
    i++;
  };
  try { value(); ws(); if (i < t.length) fail(); } catch (at) { return typeof at === "number" ? Math.min(at, t.length) : i; }
  return t.length;
}

function nearest(name: string, known: string[]) {
  const m = didYouMean(name, known);
  return m ? ` (did you mean ${show(m)}?)` : "";
}

function countPreviews(d: any): number {
  let n = 0;
  const walk = (ns: unknown) => { if (Array.isArray(ns)) for (const x of ns) if (isObj(x)) { if (x.kind === "group") walk(x.children); else if (x.preview !== undefined && x.code !== undefined) n++; } };
  walk(d?.nodes);
  for (const p of Array.isArray(d?.pages) ? d.pages : []) walk(p?.nodes);
  return n;
}

// Why the board won't show an SVG picture svgDataUrl refused: its data not decoding at all, its bytes past
// the bound or not UTF-8, else its root without a plain width and height (P9a).  (Base64 in another
// spelling, other pad bits, isn't a reason: svgDataUrl reads it in its one form.)
function svgWhy(src: string): string {
  // (past the length svgDataUrl reads, it is past 2 MB however written: said before anything is decoded,
  // the hardening review's SVG-DIAGNOSTIC-BOUND-1; base64 is 4 characters for 3 bytes, percent-encoding at most 3 for 1)
  if (src.length > 3 * SVG_MAX_BYTES + 64) return "it's over 2 MB of text";
  const m = /^data:image\/svg\+xml(?:;charset=utf-8)?(;base64)?,([\s\S]*)$/i.exec(src);
  const b64 = m?.[1] ? m[2].replace(/\s/g, "") : null;
  if (b64 !== null && b64Bytes(b64) > SVG_MAX_BYTES) return "it's over 2 MB of text";
  let bytes: Uint8Array | null = null;
  try {
    bytes = !m ? null : b64 !== null ? Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[2]));
  } catch {
    return "it can't be read as text";
  }
  if (bytes && bytes.length > SVG_MAX_BYTES) return "it's over 2 MB of text";
  try {
    if (bytes) new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return "it isn't UTF-8 text";
  }
  return "its root needs a width and a height in pixels (a number, or px)";
}
