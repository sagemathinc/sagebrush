// TimeTravel history carried inside an .ipynb, under the notebook's metadata (William, Dec 5 2026: one file that opens
// with its history in Sagebrush and as a plain notebook anywhere else).  Never added silently: File > Download writes
// it only when the person chooses a range, and published copies (share links, share-folder, the Gradescope PDF) never
// carry it.
//
//   metadata.sagebrush.history = { v: 1, format, gz_b64, cells_hash, versions, from, to }
//
// gz_b64 is a .sbreplay (bundle.js's format) with no files of its own, gzipped, in base64: the history as published
// (history.js publishedHistory, its `since` the range's start): the versions TimeTravel shows, recorded again by one
// anonymous writer, with no execution journal and no device's id.  History holds what was typed, never outputs; the
// notebook's current outputs are the .ipynb's own cells.
//
// cells_hash is the SHA-256 of the cells' ids, types and sources as written (not outputs, which a run anywhere
// changes): an opener compares it with the file's cells, so a file edited elsewhere after it was written (Jupyter,
// CoCalc) is known to have moved on from its history's last version.
import { BUNDLE, readBundle } from "./bundle.js";

export const HISTORY_FORMAT = BUNDLE;
/** What an embedded history may hold when read, checked before any of it is kept: as a .sbreplay's, with no files
 * (the danger is in reading, a small gzip unpacking to anything; writing is the person's choice of range). */
export const EMBEDDED_LIMITS = Object.freeze({ unpacked: 256 * 2 ** 20, history: 200_000, blobs: 0, blobBytes: 0, blobsBytes: 0 });
/** Above this many bytes in the file, the download dialog warns and asks before writing (never refused). */
export const EMBED_WARN_BYTES = 10 * 2 ** 20;

const enc64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const dec64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sourceOf = (s) => (Array.isArray(s) ? s.join("") : typeof s === "string" ? s : "");

/** The SHA-256 (hex) of an .ipynb object's cells: each one's id, type and source, in order. */
export async function cellsHash(ipynb) {
  const cells = Array.isArray(ipynb?.cells) ? ipynb.cells : [];
  const text = JSON.stringify(cells.map((c) => [c?.id ?? null, c?.cell_type ?? null, sourceOf(c?.source)]));
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** The embedded record of a history: `envs` its patches (publishedHistory's), `versions` how many, `from`/`to` the
 * times (ms) of its first and last.  `ipynb` is the object it goes in (its cells are hashed). */
export async function historyRecord(ipynb, { envs, versions, from, to, name = "", mode = "python" }) {
  const json = JSON.stringify({ format: BUNDLE, version: 1, notebook: { name, mode, cells: [] }, history: envs, blobs: {} });
  const gz = await pipe(new TextEncoder().encode(json), new CompressionStream("gzip"));
  return { v: 1, format: HISTORY_FORMAT, gz_b64: enc64(gz), cells_hash: await cellsHash(ipynb), versions, from, to };
}

/** `ipynb` with `record` as its history (a new object; its other metadata kept). */
export function withHistory(ipynb, record) {
  const md = ipynb.metadata ?? {};
  return { ...ipynb, metadata: { ...md, sagebrush: { ...(md.sagebrush ?? {}), history: record } } };
}

/** `metadata` without any embedded history (a new object, or the same one when it has none): what a notebook keeps
 * once its history is in TimeTravel, so nothing writes the old one out again unasked. */
export function withoutHistory(metadata) {
  if (!metadata?.sagebrush || !("history" in metadata.sagebrush)) return metadata;
  const { history: _h, ...rest } = metadata.sagebrush;
  const md = { ...metadata };
  if (Object.keys(rest).length) md.sagebrush = rest;
  else delete md.sagebrush;
  return md;
}

/** Whether an .ipynb object carries an embedded history (well formed or not). */
export const hasHistory = (ipynb) => !!ipynb?.metadata?.sagebrush && "history" in ipynb.metadata.sagebrush;

/** An .ipynb object's embedded history, read and checked: null when it has none; else {history (patches), versions,
 * from, to, current (whether the file's cells are still its last version's)}.  Throws, saying why, when it is there
 * but can't be used (an unknown version, not base64, too large, not a history, a journal in it): the caller then
 * opens the notebook without it and says so. */
export async function readHistory(ipynb, limits = EMBEDDED_LIMITS) {
  if (!hasHistory(ipynb)) return null;
  const r = ipynb.metadata.sagebrush.history;
  if (!r || typeof r !== "object" || r.v !== 1 || r.format !== HISTORY_FORMAT || typeof r.gz_b64 !== "string") throw new Error("its history is in a form this version of Sagebrush doesn't read");
  // (base64's decoded size bounds the gzip read; the unpacked size is bounded as it unpacks, bundle.js)
  if (Math.floor((r.gz_b64.length * 3) / 4) > limits.unpacked) throw new Error(`its history is over ${limits.unpacked / 2 ** 20} MiB`);
  let gz;
  try { gz = dec64(r.gz_b64); } catch { throw new Error("its history isn't readable (not base64)"); }
  const b = await readBundle(gz, limits);
  const { checkPublishedHistory } = await import("./history.js");
  checkPublishedHistory(b.history);
  return { history: b.history, versions: b.history.length, from: num(r.from), to: num(r.to), current: r.cells_hash === (await cellsHash(ipynb)) };
}
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** The ranges the download dialog offers (William, Dec 5: none by default; last hour for "what I did just now"). */
export const RANGES = Object.freeze([
  { key: "none", label: "none", ms: null },
  { key: "hour", label: "last hour", ms: 3600e3 },
  { key: "day", label: "last day", ms: 86400e3 },
  { key: "week", label: "last week", ms: 7 * 86400e3 },
  { key: "all", label: "all", ms: Infinity },
]);
/** A range's start (ms since the epoch) at `now`: null for none, 0 for all. */
export function rangeSince(key, now = Date.now()) {
  const r = RANGES.find((x) => x.key === key);
  if (!r || r.ms === null) return null;
  return r.ms === Infinity ? 0 : now - r.ms;
}
