// Jupyter's nbformat cells as a Sagebrush notebook's (web/notebook/types.ts Cell): what ipynb.js's fromFile reads from an
// .ipynb file, and what the workspace (web/workspace/api.ts) makes of a notebook written as nbformat JSON (an agent's
// create or write: the agent sim's F1, Nov 9, both agents wrote {cell_type, source} and the page showed empty cells).
// No imports: every page that has the workspace carries it.

export const joinText = (t) => (Array.isArray(t) ? t.join("") : t ?? "");
/** The same for an older notebook's list of lines, of nbformat `v`, as nbformat's rejoin_lines: nbformat 2 wrote them
 * without their line ends, and so did early 3 (told by its first line). */
const joinOld = (t, v) => (Array.isArray(t) && (v === 2 || (v === 3 && !/[\n\r]$/.test(t[0]))) ? t.join("\n") : joinText(t));
// (an output's texts nbformat 2 and 3 split into lines)
const OLD_LINES = ["text", "html", "svg", "latex", "javascript", "json"];

/** A new cell id: nbformat's [a-zA-Z0-9-_]{1,64}. */
export const cellId = () => (crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, "").slice(0, 12);
const validId = (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id);

// (FNV-1a over a string, from a given basis: 32 bits)
const fnv = (s, h) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return h; };
/** The id of a stored cell that has none (or one nbformat wouldn't take): the same on every device and every load,
 * from the notebook's own id, the cell's place and a counter, and never one in `used` (taken into it).  Cells are
 * matched by id in the history and its merges, so an id made at random on each load made the cell a different one
 * each time (a typed edit became a second cell). */
export function cellIdFor(ref, index, used) {
  for (let n = 0; ; n++) {
    const s = `${ref ?? ""}:${index}:${n}`;
    const id = (fnv(s, 0x811c9dc5).toString(16).padStart(8, "0") + fnv(s, 0x9e3779b9).toString(16).padStart(8, "0")).slice(0, 12);
    if (!used.has(id)) { used.add(id); return id; }
  }
}
/** `cells` with every cell given an id (cellIdFor) that lacks a valid one, or repeats one an earlier cell has (two
 * cells with one id would be one cell to the history); the same array when none does.  What isn't a cell (not an
 * object) is left as it is. */
export function withCellIds(ref, cells) {
  if (!Array.isArray(cells)) return cells;
  const seen = new Set();
  const keep = cells.map((c) => { if (!c || typeof c !== "object") return true; const ok = validId(c.id) && !seen.has(c.id); if (ok) seen.add(c.id); return ok; });
  if (keep.every(Boolean)) return cells;
  return cells.map((c, i) => (keep[i] ? c : { ...c, id: cellIdFor(ref, i, seen) }));
}

/** Whether a notebook's metadata says R, by an exact signal only: the kernelspec's language or language_info's name R,
 * or the name of IRkernel's kernel ("ir") or of Sagebrush's own ("sagebrush-r", src/modes.ts); a language that is Python's says Python, whatever the kernel's name (a "python-r" kernel). */
export function isRKernel(metadata) {
  const k = metadata?.kernelspec ?? {};
  const langs = [k.language, metadata?.language_info?.name].map((v) => (typeof v === "string" ? v.trim().toLowerCase() : ""));
  if (langs.some((l) => /^python\d*$/.test(l))) return false;
  return langs.includes("r") || k.name === "ir" || k.name === "sagebrush-r";
}

/** The mode a notebook's metadata says (its kernel). */
/** The modes a share link names (#m=<mode>&...; web/index.html shareLink): Python, the default, isn't named. */
// (a plain array, not frozen: a bundle that never reads it leaves it out (Object.freeze is a call it must keep))
export const LINK_MODES = ["python", "sage", "magma", "matlab", "r", "cpython", "gnur", "octave"];
/** A share link's mode, from its hash: one of LINK_MODES, else Python. */
export const linkMode = (hash) => { const m = /(?:^#?|&)m=([a-z]+)(?=&|$)/.exec(hash)?.[1]; return LINK_MODES.includes(m) ? m : "python"; };
/** The fallback runtimes' modes (web/notebook/fallback-kernel.js), and the language each is a runtime of. */
export const FALLBACK_BASE = Object.freeze({ cpython: "python", gnur: "r", octave: "matlab" });
export function modeOf(metadata) {
  const k = metadata?.kernelspec ?? {};
  const lang = `${k.name ?? ""} ${k.language ?? ""} ${metadata?.language_info?.name ?? ""}`;
  // (MATLAB: the MathWorks kernel's notebooks too, jupyter_matlab_kernel, and Octave's)
  // (R: isRKernel, before Sage, whose test Sagebrush's own sagebrush-r would also pass)
  const base = /magma/i.test(lang) ? "magma" : /matlab|octave/i.test(lang) ? "matlab" : isRKernel(metadata) ? "r" : /sage/i.test(lang) ? "sage" : "python";
  // (a fallback runtime Sagebrush noted (ipynb.js): reopened in it, while its kernelspec is still that language's)
  const sb = metadata?.sagebrush?.mode;
  return typeof sb === "string" && Object.hasOwn(FALLBACK_BASE, sb) && FALLBACK_BASE[sb] === base ? sb : base;
}

// nbformat 3's short output keys and the MIME types nbformat 4 names them by (nbformat's v4 convert.py, _mime_map)
const V3_MIME = { text: "text/plain", html: "text/html", svg: "image/svg+xml", png: "image/png", jpeg: "image/jpeg", latex: "text/latex", json: "application/json", javascript: "application/javascript" };
/** `d`'s nbformat 3 keys by their MIME types, as nbformat's to_mime_key makes them: after the other keys, each short one in
 * _mime_map's order, its value taking the MIME key's (given both, the short one's value is the one kept, in either order). */
const toMimeKeys = (d) => {
  const r = { ...d };
  for (const [alias, mime] of Object.entries(V3_MIME)) if (Object.hasOwn(r, alias)) { const v = r[alias]; delete r[alias]; r[mime] = v; }
  return r;
};
/** `text`, the compact JSON of an object (exact numbers in it, which JSON.parse refuses), with toMimeKeys's keys. */
function mimeKeysText(text) {
  const items = [];
  let depth = 0, start = 1;
  for (const { 0: c, index } of text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\],]/g)) {
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
    if (c === "," ? depth === 1 : !depth) { items.push(text.slice(start, index)); start = index + 1; }
  }
  const parts = items.map((t) => { const k = /^"[^"\\]*(?:\\.[^"\\]*)*"/.exec(t)[0]; return [JSON.parse(k), t.slice(k.length)]; });
  return `{${Object.entries(toMimeKeys(Object.fromEntries(parts))).map(([k, t]) => JSON.stringify(k) + t).join()}}`;
}
/** The notes of a metadata's numbers (src/exact-json.ts: by path, or a part's whole text) as toMimeKeys has it: by the new
 * keys, without those of a key that a short one replaced. */
function mimeNotes(notes, metadata) {
  const out = {};
  for (const [path, t] of Object.entries(notes)) try {
    const [part, k, ...more] = JSON.parse(path);
    if (part !== "metadata" || Object.entries(V3_MIME).some(([alias, mime]) => mime === k && Object.hasOwn(metadata, alias))) continue;
    out[k === undefined ? path : JSON.stringify([part, Object.hasOwn(V3_MIME, k) ? V3_MIME[k] : k, ...more])] = k === undefined ? mimeKeysText(t) : t;
  } catch { /* (not a note of ours) */ }
  return out;
}
// (Python's json.loads also takes NaN, Infinity and -Infinity, as Python's json.dumps writes them: those as null, to test)
const pyJson = (t) => JSON.parse(t.replace(/"(?:[^"\\]|\\.)*"|-?Infinity|NaN/g, (m) => (m[0] === '"' ? m : "null")));
/** A v3 output's JSON (its `json` text) as nbformat 4's: the value parsed, or (with NaN or an Infinity, which JSON has no
 * value for, or a number too big for a double, 1e400) the text as it is. Not a JSON text, an Error, as nbformat refuses it (its json.loads raising). nbformat 5.10.4
 * hands back the text unparsed even when it parses it (the NotebookNode it returns is a copy made before); the parsed
 * value is kept here on purpose: it is what upgrade_output means to give and what nbformat 4 says the key holds. */
function v3Json(t) {
  if (typeof t !== "string") throw new Error(`an nbformat 3 output's json is JSON text, not ${t === null ? "null" : typeof t}`);
  // (a number too big for a double, 1e400, parses to an infinity, which JSON can't write back: the text, as NaN's)
  const finite = (v) => (typeof v === "number" ? Number.isFinite(v) : v && typeof v === "object" ? Object.values(v).every(finite) : true);
  try { const v = JSON.parse(t); if (finite(v)) return v; return t; } catch {}
  try { pyJson(t); return t; } catch {}
  throw new Error(`an nbformat 3 output's json is not JSON: ${JSON.stringify(t.slice(0, 40))}`);
}
/** One nbformat 3 output as nbformat 4's, as nbformat's own upgrade makes it (v4 convert.py, upgrade_output): pyout is an
 * execute_result (its prompt_number the execution_count) and it and display_data put every other key (but output_type,
 * execution_count and metadata) in data, by MIME type (toMimeKeys; a JSON one parsed: v3Json), and their metadata's keys
 * by MIME type too; pyerr is an error; a stream's name is its `stream` (none, stdout). Anything else, as it is. An Error
 * for JSON that isn't (v3Json). */
export function upgradeV3Output(o, v = 3) {
  if (!o || typeof o !== "object") return o;
  if (OLD_LINES.some((k) => Array.isArray(o[k]))) o = Object.fromEntries(Object.entries(o).map(([k, t]) => [k, OLD_LINES.includes(k) && Array.isArray(t) ? joinOld(t, v) : t]));
  if (o.output_type === "pyout" || o.output_type === "display_data") {
    const pyout = o.output_type === "pyout";
    const { output_type, metadata, execution_count, ...rest } = o;
    let count = execution_count;
    if (pyout) { count = rest.prompt_number ?? null; delete rest.prompt_number; }
    const data = toMimeKeys(rest);
    if (Object.hasOwn(data, "application/json")) data["application/json"] = v3Json(data["application/json"]);
    // (v2's images as bytes, an object not read from a file: as their ASCII text, as nbformat promotes them)
    for (const k of ["image/png", "image/jpeg"]) if (data[k] instanceof Uint8Array) data[k] = new TextDecoder().decode(data[k]);
    const md = toMimeKeys(metadata && typeof metadata === "object" ? metadata : {}), notes = md.sagebrush?.numbers;
    // (the notes of its numbers (src/exact-json.ts), by the new keys)
    if (notes && typeof notes === "object") md.sagebrush = { ...md.sagebrush, numbers: mimeNotes(notes, metadata) };
    return pyout
      ? { output_type: "execute_result", metadata: md, execution_count: count, data }
      : { output_type: "display_data", metadata: md, ...("execution_count" in o ? { execution_count: count } : {}), data };
  }
  if (o.output_type === "pyerr") return { ...o, output_type: "error" };
  if (o.output_type === "stream") {
    const { stream, ...rest } = o;
    return { ...rest, name: stream ?? "stdout" };
  }
  return o;
}

// A cell's text is read with "\n" for each line end, as an editor has it, and everything reads that.  A file's own text, when
// it has others ("\r\n", "\r"), is noted beside it, in the cell's metadata, under a key of its own (NOTE): [the text]; and is
// written back by sourceOf while the cell's text is still the one it was read as (#2891).  Never in a written file; one that
// came with it (an older page's export) isn't read, and is taken out.  With any other value of a file's own under that key:
// [the text or null, that value], so it is kept.  A note of another text than the cell's is an old text of it, which the
// person may have meant to be gone: fitSource drops it, at the edit (notebook.js) and in whatever is stored (stores.js,
// workspace/api.ts nbDoc).
const NOTE = "sagebrush_source";
const LF = (t) => t.replace(/\r\n?/g, "\n");
export const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isNote = (v) => Array.isArray(v) && ((typeof v[0] === "string" && v[0].includes("\r")) ? v.length === 1 || v.length === 2 : v[0] === null && v.length === 2);
/** A cell's metadata in two: [the metadata as its file has it, or null; the text noted, or null]. */
export function splitNote(metadata) {
  const note = metadata?.[NOTE];
  if (!isNote(note)) return [metadata ?? null, null];
  if (note.length > 1) return [{ ...metadata, [NOTE]: note[1] }, note[0]];
  const { [NOTE]: _n, ...own } = metadata;
  return [Object.keys(own).length ? own : null, note[0]];
}
/** ...and together again, for a cell whose text is `code` (when given): a noted text that isn't that one is dropped. */
export function joinNote(own, text, code) {
  if (own != null && !isObject(own)) return own; // (a file's, that can't hold a note)
  const has = own != null && Object.hasOwn(own, NOTE), keep = typeof text === "string" && text.includes("\r") && (code === undefined || LF(text) === code);
  return keep || has ? { ...own, [NOTE]: has ? [keep ? text : null, own[NOTE]] : [text] } : own;
}
/** A cell's text and metadata as its file has them. */
export function sourceOf(c) {
  const [own, text] = splitNote(c.metadata);
  return { source: text !== null && LF(text) === c.code ? text : c.code, metadata: own ?? {} };
}

/** The metadata of a cell whose text is `code`: without a note of another text; the same object when there is none. */
export function fitSource(metadata, code) {
  const [own, text] = splitNote(metadata);
  return text === null || LF(text) === code ? metadata : joinNote(own, null, code);
}
/** A notebook document's cells, each with fitSource's metadata; the same array when none has another. */
export function fitCells(cells) {
  let out = cells;
  if (Array.isArray(cells)) cells.forEach((c, i) => {
    const md = c && typeof c === "object" ? fitSource(c.metadata, c.code) : c?.metadata;
    if (md === c?.metadata) return;
    if (out === cells) out = [...cells];
    const { metadata: _md, ...rest } = c;
    out[i] = md ? { ...rest, metadata: md } : rest;
  });
  return out;
}

/** An Error for a notebook of a major version nbformat doesn't have (1 to 4 are read), as nbformat itself refuses one:
 * what its cells mean isn't known, and a download would say 4.  None given is read as it was. */
export function checkVersion(v) {
  if (v !== undefined && v !== null && ![1, 2, 3, 4].includes(v)) throw new Error(`Unsupported nbformat version ${String(JSON.stringify(v)).slice(0, 40)}`);
}
const V1_KEYS = ["cell_type", "code", "text", "prompt_number"];
/** The major version a notebook's cells are read as: the one it gives, but 3 for one whose cells are only in worksheets
 * (nbformat 4 has none); with none given, 3 for one with worksheets, and 1 for one whose cells are nbformat 1's, which its writer never named (code and text cells, of its keys only); else undefined. */
export function versionOf(doc) {
  const v = doc.nbformat ?? undefined;
  if (v < 4) return v;
  if (Array.isArray(doc.worksheets) && (v === undefined || !Array.isArray(doc.cells))) return 3;
  if (v !== undefined) return v;
  const v1 = (c) => !!c && typeof c === "object" && (c.cell_type === "code" || c.cell_type === "text") && Object.keys(c).every((k) => V1_KEYS.includes(k));
  return doc.cells.length && doc.cells.every(v1) ? 1 : undefined;
}
// (Python's str.splitlines, which nbformat joins a heading's lines by)
const splitLines = (t) => { const l = t.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/); if (l.at(-1) === "") l.pop(); return l; };
/** One nbformat cell (4, or when `v3` (its version, 1 to 3) an older one's as nbformat upgrades it: 3's input, prompt_number, collapsed, html
 * and heading, 1's code and text, its outputs upgraded) as Sagebrush's; an Error for a heading level not 1 to 6. */
export function cellOf(c, v3 = 0) {
  const t = joinOld(c.source ?? c.input ?? c.code ?? c.text, v3), given = typeof t === "string" ? t : String(t), src = LF(given), id = validId(c.id) ? c.id : cellId();
  let md = c.metadata, ms = null;
  // (a code cell's last run time: metadata.sagebrush.ms, taken out of the metadata)
  if (c.cell_type === "code" && typeof md?.sagebrush?.ms === "number" && md.sagebrush.ms >= 0 && md.sagebrush.ms < 9e15) {
    ms = md.sagebrush.ms;
    const { ms: _ms, ...sb } = md.sagebrush;
    const { sagebrush: _sb, ...others } = md;
    md = Object.keys(sb).length ? { ...others, sagebrush: sb } : others;
  }
  if (v3 && c.cell_type === "code" && c.collapsed !== undefined) md = { ...md, collapsed: c.collapsed };
  // (a heading's text is made here, on one line)
  md = joinNote(splitNote(md)[0], c.cell_type === "heading" ? null : given, src);
  const metadata = md && typeof md === "object" && Object.keys(md).length ? { metadata: md } : {};
  if (c.cell_type === "code") {
    const outputs = Array.isArray(c.outputs) ? (v3 ? c.outputs.map((o) => upgradeV3Output(o, v3)) : c.outputs) : [];
    return { id, code: src, outputs, n: c.execution_count ?? c.prompt_number ?? null, ...(ms != null ? { ms } : {}), ...metadata };
  }
  if (c.cell_type === "markdown" || (v3 && (c.cell_type === "html" || c.cell_type === "text"))) return { id, type: "markdown", code: src, attachments: c.attachments ?? null, ...metadata };
  // nbformat 3's heading cells are Markdown headings, on one line (a second line would be a paragraph): a level 1 to 6, as Markdown has (none given, 1); any other refused
  // before any text is made (the correctness review's NBF928-1: a workspace write converts under its lock)
  if (c.cell_type === "heading") {
    const level = c.level ?? 1;
    if (!Number.isInteger(level) || level < 1 || level > 6) throw new Error(`a heading cell's level is 1 to 6, not ${String(JSON.stringify(level)).slice(0, 40)}`);
    return { id, type: "markdown", code: "#".repeat(level) + " " + splitLines(src).join(" "), ...metadata };
  }
  return { id, type: "raw", code: src, ...(c.attachments ? { attachments: c.attachments } : {}), ...metadata };
}

// (an nbformat cell: its text in source (or 3's input), its kind in cell_type, and no Sagebrush code)
const isNbCell = (c) => !!c && typeof c === "object" && typeof c.code !== "string" && (typeof c.cell_type === "string" || "source" in c || "input" in c);

/** A notebook document written as nbformat (any cell in its shape, or an nbformat field) as Sagebrush's: those cells
 * converted (the others kept as given; nbformat 3's are its worksheets'), nbformat's version fields dropped (a minor past 5 kept, as fromFile keeps
 * it), its metadata kept (a new notebook's mode is its kernel's: kernelMode).  Anything else, as it is. */
export function fromNbformat(doc) {
  if (!doc || typeof doc !== "object" || !(Array.isArray(doc.cells) || Array.isArray(doc.worksheets))) return doc;
  const v = versionOf(doc);
  if (!Array.isArray(doc.cells)) { const { worksheets, ...others } = doc; doc = { ...others, cells: worksheets.flatMap((w) => w?.cells ?? []) }; }
  if (doc.nbformat === undefined && v === undefined && !doc.cells.some(isNbCell)) return doc;
  checkVersion(doc.nbformat);
  const { nbformat: _f, nbformat_minor: minor, ...rest } = doc;
  const v3 = v < 4 ? v : 0;
  // (nbformat 1's code is in `code`, as Sagebrush's is)
  const nb = (c) => isNbCell(c) || (v === 1 && typeof c?.cell_type === "string");
  return { ...rest, cells: doc.cells.map((c) => (nb(c) ? cellOf(c, v3) : c)), ...(doc.nbformat === 4 && minor > 5 ? { nbformat_minor: minor } : {}) };
}

/** The mode a document's metadata names by its kernel, or undefined when it names none. */
export const kernelMode = (doc) => {
  const md = doc?.metadata;
  return md && typeof md === "object" && (md.kernelspec || md.language_info) ? modeOf(md) : undefined;
};
