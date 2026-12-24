// Read one notebook's history export. All paths are keys in the supplied map.
// Hash the files as received, before interpreting their contents.
import { stepText } from "./history-author.js";
const MiB = 2 ** 20;
export const PACKED = 4 * MiB, NOTEBOOK_PACKED = 20 * MiB;
const UNPACKED = 32 * MiB;
const encoder = new TextEncoder();
const string = (x) => typeof x === "string";
const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const count = (x) => Number.isSafeInteger(x) && x >= 0;
const hash = (x) => string(x) && /^[0-9a-f]{64}$/.test(x);
const arrayOf = (xs, test) => Array.isArray(xs) && xs.every(test);

export async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

function utc(s) {
  if (!string(s) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(s)) return false;
  const date = new Date(s);
  return Number.isFinite(+date) && date.toISOString().slice(0, 19) === s.slice(0, 19);
}

function notebookPath(path) {
  return string(path) && path.endsWith(".ipynb") && !/^[A-Za-z]:\//.test(path) &&
    !/[\\\x00-\x1f\x7f]/.test(path) && !path.split("/").some((s) => !s || s === "." || s === "..");
}

/** Check metadata.sagebrush.last_saved. The name is plain text for the caller to render. */
export async function checkLastSaved(meta) {
  const bad = { ok: false, notice: "history pointer not readable" };
  try {
    const { at, by, history } = meta;
    const { project_id: projectId, path: encoded } = history;
    const name = by.name;
    if (!string(projectId) || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(projectId) ||
        !utc(at) || at.length !== 20 || !string(name) || !string(encoded)) return bad;
    // (the path as the store writes it: literal, never percent-decoded, so "My%20notes.ipynb" names that file, not
    //  "My notes.ipynb"; it's checked as it is, and the caller encodes it if it ever goes into a URL)
    const path = encoded;
    if (!notebookPath(path)) return bad;
    const display = [];
    for (const c of name) {
      if (display.length === 200) break;
      display.push(c);
    }
    return { ok: true, at, name: display.join(""), projectId, path, k: await sha256(encoder.encode(path)) };
  } catch {
    return bad;
  }
}

export function fileInfo(name) {
  const seg = /^seg-(\d+)-([^/]{8})-(\d+)\.json\.gz$/u.exec(name);
  const base = /^base-(\d+)-([^/]{8})\.json\.gz$/u.exec(name);
  const open = /^open-([^/]{8})\.json\.gz$/u.exec(name);
  if (open) return { open: true, ms: Infinity, writer: open[1] };
  const m = seg ?? base;
  if (!m || !count(+m[1]) || (seg && !count(+m[3]))) return null;
  return { base: !!base, ms: +m[1], writer: m[2], seq: seg ? +m[3] : undefined };
}

function parse(text, format) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("invalid JSON"); }
  if (data?.format !== format) throw new Error("unexpected format");
  if (data.v !== 1) throw new Error("unsupported version (expected 1)");
  if (!string(data.project_id)) throw new Error("invalid project id");
  return data;
}

function indexFiles(entries, host = false) {
  const index = new Map();
  if (!Array.isArray(entries)) throw new Error("invalid file list");
  for (const entry of entries) {
    if (!string(entry?.name) || !hash(entry.sha256) || !count(entry.bytes) || index.has(entry.name) ||
        (host && (!utc(entry.created_at) || !string(entry.account_id)))) throw new Error("invalid file record");
    index.set(entry.name, entry);
  }
  return index;
}

// Keep the compressed chunks small too: one write to the decompressor can
// produce many chunks of output before downstream backpressure takes effect.
async function unpack(bytes, budget) {
  let offset = 0;
  const input = new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(offset, offset + 1024));
      offset += 1024;
    },
  });
  const reader = input.pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  for (;;) {
    let chunk;
    try { chunk = await reader.read(); } catch { throw new Error("invalid gzip"); }
    if (chunk.done) break;
    size += chunk.value.length;
    budget.unpacked -= chunk.value.length;
    if (size > UNPACKED || budget.unpacked < 0) {
      await reader.cancel().catch(() => {});
      throw new Error(size > UNPACKED ? "segment unpacked limit exceeded" : "notebook unpacked limit exceeded");
    }
    try { text += decoder.decode(chunk.value, { stream: true }); }
    catch {
      await reader.cancel().catch(() => {});
      throw new Error("invalid UTF-8");
    }
  }
  try { return text + decoder.decode(); }
  catch { throw new Error("invalid UTF-8"); }
}

// Every InputEvent type is recorded as the browser gave it. Pastes and drops are counted apart; any other insert*
// is typed, and any delete* is deleted. history* and format* count only as activity.
const pasted = new Set(["insertFromPaste", "insertFromPasteAsQuotation", "insertFromDrop", "insertFromYank"]);
const isInputType = (k) => /^(insert|delete|history|format)[A-Za-z]*$/.test(k);
const typed = { has: (k) => k.startsWith("insert") && !pasted.has(k) };
const focus = new Set(["focus", "blur", "visible", "hidden"]);

function decodeRecord(rec) {
  if (!object(rec) || rec.v !== 1 || !count(rec.t0) || !count(rec.untrusted) || !Array.isArray(rec.ev))
    throw new Error("invalid input record");
  const events = [];
  let time = rec.t0;
  for (const entry of rec.ev) {
    if (!Array.isArray(entry) || !count(entry[0]) || !string(entry[1])) throw new Error("invalid input entry");
    const [dt, kind, cellId, chars] = entry;
    time += dt * 10;
    if (!count(time)) throw new Error("invalid event time");
    const event = { time, kind };
    if (focus.has(kind)) {
      if (entry.length !== 2) throw new Error("invalid focus entry");
    } else if (kind === "outside") {
      // (cells is the count of cells changed, as the input journal records it)
      if (entry.length !== 5 || !count(cellId) || !count(chars) || entry[4] !== "outside Sagebrush (author unknown)")
        throw new Error("invalid outside entry");
      Object.assign(event, { cells: cellId, chars });
    } else if (kind === "run" || kind === "cursor" || isInputType(kind) || kind === "completion" || kind.startsWith("agent:")) {
      if (entry.length !== 4 || !string(cellId) || (kind === "run" ? !arrayOf(chars, Number.isSafeInteger) : !count(chars)))
        throw new Error("invalid cell entry");
      event.cellId = cellId;
      if (kind === "run") event.errorLines = chars;
      else if (kind === "cursor") event.offset = chars;
      else event.chars = chars;
    } else continue; // An unknown event still advances the clock.
    events.push(event);
  }
  return { v: rec.v, t0: rec.t0, untrusted: rec.untrusted, events };
}

function readSegment(text, info, budget, notices) {
  const s = parse(text, "sagebrush-history-segment");
  // (an open file has no chain fields, and an emptied one has from/to null: only sealed files carry seq and prev)
  const time = (t) => count(t) || (info.open && t === null);
  if (s.writer !== info.writer || !string(s.path) || !Array.isArray(s.envs) || !time(s.from) || !time(s.to) ||
      (info.open ? s.seq !== undefined && !count(s.seq) : !count(s.seq) || !(s.prev === null || hash(s.prev))) ||
      (info.base ? !arrayOf(s.replaces, hash) : s.replaces !== undefined)) throw new Error("invalid segment");
  if (s.envs.length > budget.envelopes) throw new Error("notebook envelope limit exceeded");
  const inputs = [], envs = [];
  for (const env of s.envs) {
    if (!string(env?.time) || !count(env.wall) || !(string(env.patch) || object(env.patch) || Array.isArray(env.patch)) ||
        !arrayOf(env.parents, string) || !count(env.userId) || !count(env.version) ||
        (env.meta !== undefined && !object(env.meta)) ||
        (env.meta?.journal !== undefined && typeof env.meta.journal !== "boolean"))
      throw new Error("invalid envelope");
    if (!env.meta?.journal) {
      const nameOrNull = (x) => x === null || string(x);
      if (!count(env.at) || !object(env.author) || !nameOrNull(env.author.account_id) || !nameOrNull(env.author.name)) throw new Error("invalid version");
    } else if (env.meta.input === true) {
      const rec = env.meta.rec;
      if (rec !== undefined && encoder.encode(JSON.stringify(rec)).length > 64_000) {
        notices.push(info.name + ": input record exceeds 64 KB");
        continue;
      }
      inputs.push(decodeRecord(rec));
    } else if (env.meta.input !== undefined && env.meta.input !== false) throw new Error("invalid journal type");
    envs.push(env);
  }
  if (s.sealedLate !== undefined) {
    const late = s.sealedLate;
    // (only a sealed file, sealed by another tab: never an open file, nor its own writer, nor an unnamed one)
    if (!info.open && object(late) && string(late.by) && /^[A-Za-z0-9]{8}$/.test(late.by) && late.by !== s.writer && utc(late.at))
      s.sealedLate = { by: late.by, at: late.at };
    else {
      delete s.sealedLate;
      notices.push(info.name + ": invalid sealedLate");
    }
  }
  budget.envelopes -= s.envs.length;
  return { ...s, name: info.name, envs, inputs };
}

// The first problem supplies the reason. Only the uninterrupted prefix of
// the host log can verify, even when a later file passes its individual checks.
function verify(manifest, host, records, files, problems) {
  const verified = new Set();
  if (!host) return { verified, integrity: { state: "not checked" } };
  const matches = (s) => s.project_id === manifest.project_id && s.path === manifest.path;
  // The host names the project folder the segments were written in.
  if (host.project_id !== manifest.project_id || host.folder !== `.local/share/sagebrush/history/v1/${manifest.k}/`)
    problems.set("host-log.json", "host log does not match the notebook");

  const covered = new Set();
  for (const [name, file] of files) {
    if (file.open) continue;
    const record = records.get(name);
    if (problems.has(name)) continue;
    if (!record) problems.set(name, "missing host record");
    else if (record.sha256 !== file.digest || record.bytes !== file.bytes.length)
      problems.set(name, "host record does not match file");
    else if (file.base && matches(file.segment)) {
      for (const digest of file.segment.replaces) covered.add(digest);
    }
  }

  // UTC dates may carry different numbers of fractional digits.
  const key = ({ created_at: s }) => s.slice(0, 19) + s.slice(20, -1).replace(/0+$/, "");
  // (equal host times: by the name's own time, a sealed file before a base, then its sequence; never by the log's
  //  array order, nor by a sequence a missing base doesn't have)
  const tie = (r) => { const i = fileInfo(r.name); return i ? [i.ms, i.base ? 1 : 0, i.seq ?? files.get(r.name)?.segment?.seq ?? 0] : [Infinity, 2, 0]; };
  const ordered = [...records.values()].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x !== y) return x < y ? -1 : 1;
    const p = tie(a), q = tie(b);
    return p[0] - q[0] || p[1] - q[1] || p[2] - q[2];
  });
  for (const r of ordered) {
    const info = fileInfo(r.name);
    if (!info || info.open) problems.set(r.name, "unexpected host record");
    else if (!files.has(r.name) && !covered.has(r.sha256) && !problems.has(r.name))
      problems.set(r.name, "host record has no file");
  }

  // A replaced segment still occupies its place in the writer's chain.
  // Its name carries the sequence and the host retained the exact digest.
  const writers = new Map();
  for (const r of ordered) {
    const info = fileInfo(r.name);
    if (!info || info.open) continue;
    const previous = writers.get(info.writer);
    const s = files.get(r.name)?.segment;
    const next = previous ? previous.seq + 1 : 0;
    const seq = s?.seq ?? info.seq ?? next;
    if (!problems.has(r.name)) {
      if (seq !== next || (info.seq !== undefined && info.seq !== seq))
        problems.set(r.name, "sequence gap");
      else if (s && s.prev !== (previous?.sha256 ?? null))
        problems.set(r.name, "previous digest does not match");
    }
    writers.set(info.writer, { seq, sha256: r.sha256 });
  }
  for (const [name, file] of files) {
    if (file.segment && !matches(file.segment) && !problems.has(name))
      problems.set(name, "segment does not match the notebook");
  }

  // Without a host time for a file, only its recorded predecessor
  // can give us a cutoff. With no such anchor, verify no prefix.
  let end = ordered.length;
  const byDigest = new Map(ordered.map((r, i) => [r.sha256, i]));
  for (const name of problems.keys()) {
    if (records.has(name)) continue;
    const file = files.get(name);
    const i = byDigest.get(file?.segment?.prev);
    const prior = i === undefined ? null : files.get(ordered[i].name)?.segment;
    if (!prior || file.open || prior.writer !== file.writer || prior.seq + 1 !== file.segment.seq) end = 0;
    else end = Math.min(end, i + 1);
  }
  let at = null;
  for (let i = 0; i < end; i++) {
    const r = ordered[i];
    if (problems.has(r.name)) break;
    if (files.get(r.name)?.segment) {
      at = r.created_at;
      verified.add(r.name);
    }
  }
  const integrity = problems.size ? { state: "altered", at, reason: problems.values().next().value }
    : { state: records.size ? "intact" : "not checked" };
  return { verified, integrity };
}

/** Read an export relative to its notebook folder. Segments, versions and
 * input records are newest file first, in envelope order within each file.
 * incomplete: the caller couldn't read every file, and says so itself. */
export async function readExport(files, { incomplete = false } = {}) {
  const notices = [], segments = [], versions = [], journal = [];
  const result = { manifest: null, integrity: { state: "not checked" }, segments, versions, journal, notices };
  const header = (name, format) => {
    const bytes = files.get(name);
    if (!(bytes instanceof Uint8Array)) throw new Error("missing or invalid file");
    return parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes), format);
  };
  let manifest, listed, host, records = new Map();
  try {
    manifest = header("manifest.json", "sagebrush-history-export");
    if (!utc(manifest.exported_at) || !["cocalc", "sagebrush"].includes(manifest.exported_by) ||
        !notebookPath(manifest.path) || manifest.k !== await sha256(encoder.encode(manifest.path)))
      throw new Error("invalid manifest");
    listed = indexFiles(manifest.files);
    result.manifest = manifest;
  } catch (e) {
    notices.push("manifest.json: " + e.message);
    return result;
  }
  if (files.has("host-log.json")) {
    try {
      host = header("host-log.json", "cocalc-history-host-log");
      if (!string(host.folder)) throw new Error("invalid folder");
      records = indexFiles(host.records, true);
    } catch (e) {
      // (skipped and said, as a missing log: the history is still read, "not checked")
      notices.push("host-log.json: " + e.message);
      host = undefined; records = new Map();
    }
  }

  const actual = new Map(), problems = new Map();
  for (const [path, bytes] of files) {
    if (!string(path) || !path.startsWith("segments/")) continue;
    const name = path.slice("segments/".length);
    actual.set(name, { name, bytes, ...fileInfo(name) });
  }
  const newest = [...actual.values()].sort((a, b) => (b.ms ?? -1) - (a.ms ?? -1));
  const budget = { packed: NOTEBOOK_PACKED, unpacked: 64 * MiB, envelopes: 200_000 };
  for (const file of newest) {
    const { name, bytes } = file;
    const entry = listed.get(name);
    if (!entry) problems.set(name, "file absent from manifest");
    try {
      if (!file.writer || !(bytes instanceof Uint8Array)) throw new Error("invalid segment file");
      if (bytes.length > PACKED) throw new Error("segment compressed limit exceeded");
      if (bytes.length > budget.packed) throw new Error("notebook compressed limit exceeded");
      budget.packed -= bytes.length;
      // The caller owns the map. Hash and decompress the same snapshot.
      const packed = new Uint8Array(bytes);
      file.digest = await sha256(packed);
      if (entry && entry.sha256 !== file.digest) problems.set(name, "manifest digest does not match");
      else if (entry && entry.bytes !== bytes.length) problems.set(name, "manifest byte count does not match");
      if (budget.unpacked <= 0) throw new Error("notebook unpacked limit exceeded");
      const text = await unpack(packed, budget);
      file.segment = readSegment(text, file, budget, notices);
    } catch (e) {
      file.error = e.message;
      notices.push(name + ": " + file.error);
    }
  }
  for (const name of listed.keys()) {
    if (!actual.has(name)) problems.set(name, "manifest file missing");
  }
  // Manifest differences take precedence over errors decoding a sealed file.
  for (const { name, error, open, digest } of newest) {
    if (error && (!open || !digest) && !problems.has(name)) problems.set(name, error);
  }
  const { integrity, verified } = verify(manifest, host, records, actual, problems);
  result.integrity = integrity;
  for (const [name, reason] of problems) {
    if (reason !== actual.get(name)?.error) notices.push(name + ": " + reason);
  }

  // (without the host's records nothing above tells of a file that is gone, as after the project is restored from a
  //  backup: each file names the digest of the one before it, #13493)
  if (!host && !incomplete) {
    // (another notebook's file, copied in say, neither stands for one of this notebook's nor has a gap of its own here)
    const foreign = new Set(newest.filter(({ segment: g }) => g && (g.project_id !== manifest.project_id || g.path !== manifest.path)));
    const known = new Set([...listed].filter(([name]) => !foreign.has(actual.get(name))).map(([, e]) => e.sha256));
    const own = newest.filter((file) => !foreign.has(file));
    for (const { digest, base, segment } of own) {
      known.add(digest);
      if (base) for (const d of segment?.replaces ?? []) known.add(d);
    }
    for (const { name, open, segment } of own) {
      if (!open && segment?.prev && !known.has(segment.prev))
        notices.push(name + ": the history file before this one is missing or was changed (a project restored from a backup can lack some)");
    }
  }

  for (const { name, open, segment } of newest) {
    if (!segment) continue;
    const status = open ? "pending (not yet sealed)" : !host ? "not checked"
      : verified.has(name) ? "verified" : "not verified";
    const { inputs, ...data } = segment;
    segments.push({ ...data, status });
    for (const env of data.envs) {
      if (env.meta?.journal) continue;
      const version = { ...env, segment: name, status };
      delete version.recordedAs;
      delete version.sealedLate;
      delete version.agent;
      // (an agent's change: its line, only from an author that passes the workspace's check; any other meta.author
      //  is left out, the version read as before, never the segment refused for it, #21555)
      const agent = stepText(env.meta?.author, env.meta?.step);
      if (agent !== null) version.agent = agent;
      if (data.sealedLate) version.sealedLate = data.sealedLate;
      const record = !open && records.get(name);
      if (record && record.account_id !== env.author.account_id) version.recordedAs = record.account_id;
      versions.push(version);
    }
    for (const rec of inputs) journal.push({ ...rec, segment: name, status });
  }
  return result;
}

export const DEFAULT_PARAMS = Object.freeze({ largeInsertionChars: 200, activeGapSeconds: 60, topPastes: 5 });
const cannotShow = Object.freeze([
  "The record cannot show text retyped from another screen or device.",
  "The record cannot show tools that simulate typing.",
  "The record cannot show help from another person at the same keyboard or account.",
  "Work copied from another project appears as one change made outside Sagebrush with no author.",
  "The record cannot show client clock changes within a segment.",
  "The record cannot show who sat at the keyboard.",
]);

/** Compute facts from decoded input records, without changing their order. The totals cover every record; `byStatus`
 * gives the same facts for each status apart ("verified", "not checked", "pending (not yet sealed)", "not verified"), so
 * a caller never shows "intact" beside totals that include pending or not-verified input (a SEC review condition). */
export function summarize(exp, params = {}) {
  const used = { ...DEFAULT_PARAMS, ...params };
  const byStatus = {};
  for (const status of new Set(exp.journal.map((rec) => rec.status)))
    byStatus[status] = facts(exp.journal.filter((rec) => rec.status === status), used);
  return {
    ...facts(exp.journal, used), byStatus,
    integrity: exp.integrity, cannotShow, source: "recorded by the student's browser", params: used,
  };
}

function facts(journal, used) {
  const counts = { typed: 0, pasted: 0, completion: 0, agent: 0, outside: 0, deleted: 0 };
  const byAgent = new Map(), pastes = [], largeInsertions = [];
  const events = journal.flatMap((rec) => rec.events).sort((a, b) => a.time - b.time);
  let activeMs = 0, previous;
  for (const event of events) {
    const { time, kind, chars } = event;
    const gap = previous === undefined ? 0 : time - previous;
    if (gap <= used.activeGapSeconds * 1000) activeMs += gap;
    previous = time;
    if (pasted.has(kind)) {
      counts.pasted += chars;
      pastes.push({ time, cellId: event.cellId, chars });
    } else if (typed.has(kind)) counts.typed += chars;
    else if (kind === "completion") counts.completion += chars;
    else if (kind.startsWith("agent:")) {
      const name = kind.slice(6);
      counts.agent += chars;
      byAgent.set(name, (byAgent.get(name) ?? 0) + chars);
    } else if (kind === "outside") counts.outside += chars;
    else {
      if (kind.startsWith("delete")) counts.deleted += chars;
      continue;
    }
    if (chars >= used.largeInsertionChars) largeInsertions.push({ ...event });
  }
  return {
    counts: { ...counts, byAgent: Object.fromEntries(byAgent) },
    largestPastes: pastes.sort((a, b) => b.chars - a.chars).slice(0, used.topPastes),
    largeInsertions, activeSeconds: activeMs / 1000,
    untrusted: journal.reduce((n, rec) => n + rec.untrusted, 0),
  };
}
