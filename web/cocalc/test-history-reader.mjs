// ci: web-runner order=476 runner=bun
// bun web/cocalc/test-history-reader.mjs
import assert from "node:assert/strict";
import { authorProblem } from "./history-author.js";
import { checkLastSaved, DEFAULT_PARAMS, readExport, summarize } from "./history-reader.js";

let checks = 0;
function check(actual, expected, row) {
  assert.deepStrictEqual(actual, expected, row);
  checks++;
}

const MiB = 2 ** 20;
const encode = (s) => new TextEncoder().encode(s);
const json = (data) => encode(JSON.stringify(data));
async function sha(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}
async function gzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const project_id = "58b101dd-1ae7-43ba-bd99-31c721c00ad8", path = "work/My notes.ipynb";
const k = await sha(encode(path)), writer = "writer01", other = "writer02";
const date = (i) => `2026-01-01T00:00:0${i}Z`;
const zeros = "0".repeat(64);
const envelope = { time: "00000000001_client", wall: 1000, patch: [], parents: [], userId: 0, version: 1 };
const version = { ...envelope, at: 1000, author: { name: "Editor", account_id: "a" } };
const input = (ev, extra = {}) => ({ ...envelope, meta: { journal: true, input: true, rec: { v: 1, t0: 1000, untrusted: 0, ev, ...extra } } });
const intact = { state: "intact" }, unchecked = { state: "not checked" };
const altered = (reason, at = date(1)) => ({ state: "altered", at, reason });
const top = ({ byStatus, ...rest }) => rest;
const statuses = (exp) => exp.versions.map((v) => v.status);
const verified = "verified", pending = "pending (not yet sealed)", unverified = "not verified";

// Generate each file independently, linking to the actual gzip digest.
// A trashed file leaves only a host record. Mutate the indexes before read().
async function fixture(specs = [{}, {}, {}]) {
  const files = new Map(), names = [], previous = new Map();
  const manifest = { format: "sagebrush-history-export", v: 1, exported_at: date(9), exported_by: "sagebrush",
    project_id, path, k, files: [] };
  const log = { format: "cocalc-history-host-log", v: 1, project_id, folder: `.local/share/sagebrush/history/v1/${k}/`, records: [] };
  for (const [i, spec] of specs.entries()) {
    const w = spec.writer ?? writer, prior = previous.get(w);
    const seq = spec.seq ?? (prior ? prior.seq + 1 : 0), ms = spec.ms ?? (i + 1) * 1000;
    const name = spec.open ? `open-${w}.json.gz` : spec.base ? `base-${ms}-${w}.json.gz` : `seg-${ms}-${w}-${seq}.json.gz`;
    names.push(name);
    const data = { format: "sagebrush-history-segment", v: 1, project_id, path, writer: w, seq,
      prev: prior?.sha256 ?? null, from: ms, to: ms, envs: [version], ...spec.data };
    if (spec.base) data.replaces = spec.base.map((j) => log.records[j].sha256);
    const bytes = spec.bytes ?? await gzip(json(data));
    const entry = { name, bytes: bytes.length, sha256: await sha(bytes) };
    if (!spec.trash) {
      files.set("segments/" + name, bytes);
      manifest.files.push(entry);
    }
    if (!spec.open) {
      log.records.push({ ...entry, account_id: "a", created_at: date(i + 1) });
      previous.set(w, { seq, sha256: entry.sha256 });
    }
  }
  const read = (host = true) => {
    files.set("manifest.json", json(manifest));
    if (host) files.set("host-log.json", json(log));
    else files.delete("host-log.json");
    return readExport(files);
  };
  return { files, names, manifest, log, read };
}

{
  const f = await fixture();
  f.log.records.reverse();
  const exp = await f.read();
  check(exp.integrity, intact, "X-1 host time order");
  check(exp.notices, [], "X-1 notices");
  check(exp.versions, f.names.toReversed().map((segment) => ({ ...version, segment, status: verified })), "X-1 versions");
  const noHost = await f.read(false);
  check(noHost.integrity, unchecked, "X-4 no host log");
  check(statuses(noHost), Array(3).fill("not checked"), "X-4 versions");
  // The gzip mtime changes the sealed bytes but leaves the JSON readable.
  f.files.get("segments/" + f.names[1])[4] ^= 1;
  const changed = await f.read();
  check(changed.integrity, altered("manifest digest does not match"), "X-2 exact bytes");
  check(statuses(changed), [unverified, unverified, verified], "X-2 verified prefix");
}

for (const [row, change, reason, at = date(1)] of [
  ["missing host record", (f) => f.log.records.splice(1, 1), "missing host record"],
  ["extra file", (f) => f.manifest.files.splice(1, 1), "file absent from manifest"],
  ["manifest SHA", (f) => f.manifest.files[1].sha256 = zeros, "manifest digest does not match"],
  ["manifest size", (f) => f.manifest.files[1].bytes++, "manifest byte count does not match"],
  ["host SHA", (f) => f.log.records[1].sha256 = zeros, "host record does not match file"],
  ["missing manifest file", (f) => f.files.delete("segments/" + f.names[1]), "manifest file missing"],
  ["host file missing", (f) => { f.files.delete("segments/" + f.names[1]); f.manifest.files.splice(1, 1); }, "host record has no file"],
  ["host project", (f) => f.log.project_id = "other", "host log does not match the notebook", null],
  ["host folder", (f) => f.log.folder = f.manifest.k, "host log does not match the notebook", null],
]) {
  const f = await fixture();
  change(f);
  check((await f.read()).integrity, altered(reason, at), "X-3 " + row);
}
{
  const f = await fixture();
  f.log.records[0].created_at = date(1).replace("Z", ".0Z");
  f.log.records[1].created_at = date(1);
  f.log.records[2].created_at = date(1).replace("Z", ".001Z");
  f.log.records.reverse();
  check((await f.read()).integrity, intact, "X-3 same host time, chain order");
  f.log.records.pop();
  const exp = await f.read();
  check([exp.integrity, statuses(exp)], [altered("missing host record", null), Array(3).fill(unverified)], "X-3 no anchor");
}
{
  const f = await fixture([{}, { data: { envs: [input([[0, "focus"]])] } }, {}]);
  f.log.records.splice(1, 1);
  const exp = await f.read();
  check([statuses(exp), exp.journal[0].status], [[unverified, verified], unverified], "X-3 cutoff includes input records");
}
for (const [row, spec, reason] of [
  ["seq gap", { seq: 2 }, "sequence gap"],
  ["prev", { data: { prev: zeros } }, "previous digest does not match"],
  ["project", { data: { project_id: "other" } }, "segment does not match the notebook"],
  ["path", { data: { path: "copy.ipynb" } }, "segment does not match the notebook"],
]) {
  const exp = await (await fixture([{}, spec, {}])).read();
  check(exp.integrity, altered(reason), "X-3 " + row);
  check(statuses(exp), [unverified, unverified, verified], "X-3 cutoff " + row);
}
{
  // (#13493: a file gone, and no host records to tell: said, once; not for a file a base stands for, nor twice for one
  //  the export itself lists)
  const gone = (f, i) => f.names[i] + ": the history file before this one is missing or was changed (a project restored from a backup can lack some)";
  let f = await fixture([{}, { trash: true }, {}, {}]), exp = await f.read(false);
  check([exp.integrity, exp.notices, exp.versions.length], [unchecked, [gone(f, 2)], 3], "a missing file, no host records");
  check((await readExport(f.files, { incomplete: true })).notices, [], "not said when the caller couldn't read them all");
  f = await fixture([{}, { writer: other }, {}, { writer: other }]);
  check((await f.read(false)).notices, [], "nothing missing, two writers");
  f = await fixture([{ trash: true }, { trash: true }, { base: [0, 1] }, {}]);
  check((await f.read(false)).notices, [], "files a base stands for");
  f = await fixture([{}, { trash: true }, {}]);
  f.manifest.files.push(f.log.records[1]);
  check((await f.read(false)).notices, [f.names[1] + ": manifest file missing"], "a missing file the export lists");
  for (const [what, data] of [["path", { path: "copy.ipynb" }], ["project", { project_id: "other" }]]) {
    f = await fixture([{}, { trash: true }, {}, { base: [1], writer: other, data }]);
    check((await f.read(false)).notices, [gone(f, 2)], "another notebook's base stands for nothing here: " + what);
    f = await fixture([{}, {}, {}, { writer: other, trash: true }, { writer: other, data }]);
    check((await f.read(false)).notices, [], "another notebook's file has no gap here: " + what);
  }
}
{
  const f = await fixture([{ trash: true }, { trash: true }, { base: [0, 1] }, {}]);
  const exp = await f.read();
  check(exp.integrity, intact, "X-3b recorded base");
  check(statuses(exp), [verified, verified], "X-3b chain through base");
  f.log.records[2].sha256 = zeros;
  check((await f.read()).integrity, altered("host record does not match file", null), "X-3b changed base");
  const partial = await fixture([{ trash: true }, { trash: true }, { base: [0] }]);
  check((await partial.read()).integrity, altered("host record has no file", null), "X-3b incomplete coverage");
}
{
  const f = await fixture([{}, { open: true }]);
  f.log.records[0].account_id = "b";
  const exp = await f.read();
  check(exp.integrity, intact, "open alongside sealed");
  check(statuses(exp), [pending, verified], "open status");
  check(exp.versions.map((v) => v.recordedAs), [undefined, "b"], "N1 recorded as");
  check(statuses(await f.read(false)), [pending, "not checked"], "open without host log");
  check((await (await fixture([{ open: true }])).read()).integrity, unchecked, "empty host log");
  const two = await (await fixture([{}, { writer: other }, {}, { writer: other }])).read();
  check(two.integrity, intact, "two writer chains");
  check(statuses(two), Array(4).fill(verified), "two writers verified");
}

{
  const f = await fixture([{ data: { extra: true, envs: [{ ...version, recordedAs: "other", status: pending }] } }]);
  const exp = await f.read();
  check(exp.versions, [{ ...version, segment: f.names[0], status: verified }], "N1 only host attribution");
  f.manifest.k = zeros;
  check((await f.read()).notices, ["manifest.json: invalid manifest"], "check notebook folder hash");
}

const cannotShow = [
  "The record cannot show text retyped from another screen or device.",
  "The record cannot show tools that simulate typing.",
  "The record cannot show help from another person at the same keyboard or account.",
  "Work copied from another project appears as one change made outside Sagebrush with no author.",
  "The record cannot show client clock changes within a segment.",
  "The record cannot show who sat at the keyboard.",
];
{
  const envs = [
    { ...envelope, meta: { journal: true } },
    input([[0, "focus"], [5900, "insertText", "a", 199], [6000, "insertFromPaste", "b", 200],
      [6100, "insertFromDrop", "c", 201], [0, "blur"], [0, "visible"], [0, "hidden"],
      [0, "cursor", "c", 900], [0, "run", "c", [1, 4]], [0, "deleteContentBackward", "c", 300],
      [0, "deleteContentForward", "c", 9], [0, "insertCompositionText", "b", 7],
      [0, "insertReplacementText", "b", 13], [0, "completion", "d", 50],
      [0, "agent:one", "a", 90], [0, "agent:one", "b", 12], [0, "agent:two", "c", 5],
      [0, "outside", 2, 250, "outside Sagebrush (author unknown)"]], { untrusted: 2 }),
  ];
  const f = await fixture([{ data: { envs } }]);
  const exp = await f.read(), before = structuredClone(f.files), snapshot = structuredClone(exp);
  check(exp.versions, [], "journal envelopes are not versions");
  check(exp.journal.map((r) => [r.status, r.segment, r.events.length]), [[verified, f.names[0], 18]], "input records only");
  const params = { largeInsertionChars: 200, activeGapSeconds: 60, topPastes: 5 };
  check(DEFAULT_PARAMS, params, "defaults");
  const summary = summarize(exp);
  const paste = { time: 120000, cellId: "b", chars: 200 }, drop = { time: 181000, cellId: "c", chars: 201 };
  const large = [{ ...paste, kind: "insertFromPaste" }, { ...drop, kind: "insertFromDrop" },
    { time: 181000, kind: "outside", cells: 2, chars: 250 }];
  const facts = {
    counts: { typed: 219, pasted: 401, completion: 50, agent: 107, byAgent: { one: 102, two: 5 }, outside: 250, deleted: 309 },
    largestPastes: [drop, paste], largeInsertions: large, activeSeconds: 119, untrusted: 2,
  };
  check(summary, { ...facts, byStatus: { [verified]: facts },
    integrity: intact, cannotShow, source: "recorded by the student's browser", params,
  }, "X-5 counts, gaps 59/60/61, H-39 inclusive 200");
  check(top(summarize(exp, { largeInsertionChars: 50 })), { ...top(summary), params: { ...params, largeInsertionChars: 50 },
    largeInsertions: [{ time: 60000, cellId: "a", kind: "insertText", chars: 199 }, ...large.slice(0, 2),
      { time: 181000, kind: "completion", cellId: "d", chars: 50 },
      { time: 181000, kind: "agent:one", cellId: "a", chars: 90 }, large[2]] }, "X-5 lower threshold, same counts");
  const custom = summarize(exp, { topPastes: 1, activeGapSeconds: 59 });
  check(top(custom), { ...top(summary), largestPastes: [drop], activeSeconds: 59,
    params: { ...params, topPastes: 1, activeGapSeconds: 59 } }, "custom gap and top count");
  check(custom.byStatus[verified].activeSeconds, 59, "byStatus follows the params");
  check(exp, snapshot, "X-5 unchanged data");
  check(f.files, before, "X-5 unchanged bytes");
  const words = /suspicious|cheat|flag|verdict/i;
  check(words.test(JSON.stringify(summary)), false, "summary wording");
  check(words.test(await Bun.file(new URL("./history-reader.js", import.meta.url)).text()), false, "module wording");
}
{
  const first = input([[0, "focus"], [5000, "future"], [3000, "blur"]], { untrusted: 1 });
  const middle = input([[0, "run", "a", []]], { t0: 41000, untrusted: 2 });
  const f = await fixture([{ data: { envs: [first] } }, { open: true, data: { envs: [middle] } }]);
  const exp = await f.read();
  check(exp.journal.map((r) => [r.status, r.events]), [
    [pending, [{ time: 41000, kind: "run", cellId: "a", errorLines: [] }]],
    [verified, [{ time: 1000, kind: "focus" }, { time: 81000, kind: "blur" }]],
  ], "unknown kind advances time");
  const s = summarize(exp);
  check([s.activeSeconds, s.untrusted], [80, 3], "interleaved records");
}

// (a Codex review at c44fa55e: the shapes the recorder and the input journal actually write)
{
  // (1) an open file as the recorder writes it: no seq or prev; and one emptied after a seal: from/to null, no envelopes
  const paste = input([[0, "insertFromPaste", "a", 3]]);
  const f = await fixture([{ data: { envs: [version, input([[0, "insertFromPaste", "a", 1]])] } }, { open: true, data: { seq: undefined, prev: undefined, envs: [version, paste] } }]);
  const exp = await f.read();
  check([exp.integrity, exp.notices, statuses(exp), exp.journal.map((r) => r.status)], [intact, [], [pending, verified], [pending, verified]], "open file without chain fields: read, pending");
  const s = summarize(exp);
  // (a SEC review condition: the planted or unsealed input is apart from what verified, never in the verified totals)
  check([s.counts.pasted, s.byStatus[pending].counts.pasted, s.byStatus[verified].counts.pasted], [4, 3, 1], "pending input apart from verified");
  const g = await fixture([{}, { open: true, data: { seq: undefined, prev: undefined, from: null, to: null, envs: [] } }]);
  const emptied = await g.read();
  check([emptied.integrity, emptied.notices, statuses(emptied)], [intact, [], [verified]], "emptied open file: no error");
}
{
  // (3) a version whose author has no display name (or no account id): kept, not an invalid segment
  const nameless = { ...version, author: { account_id: "a", name: null } }, anonymous = { ...version, author: { account_id: null, name: null } };
  const f = await fixture([{ data: { envs: [nameless, anonymous, input([[0, "insertFromPaste", "a", 3]])] } }]);
  const exp = await f.read();
  check([exp.integrity, exp.versions.length, exp.journal.length, summarize(exp).counts.pasted], [intact, 2, 1, 3], "null author name or id: kept");
}
{
  // (4) every input type is an event: word deletion, cut, line breaks, undo
  const f = await fixture([{ data: { envs: [input([[0, "insertText", "a", 3]]), input([[0, "deleteWordBackward", "a", 3], [0, "deleteByCut", "a", 2]], { t0: 41000 }),
    input([[0, "insertLineBreak", "a", 1], [0, "historyUndo", "a", 0], [0, "insertFromYank", "a", 4]], { t0: 81000 })] } }]);
  const s = summarize(await f.read());
  check([s.counts.typed, s.counts.deleted, s.counts.pasted, s.activeSeconds], [4, 5, 4, 80], "word deletion, cut, line break, undo, yank");
  // (a paste as a quotation is a paste, never typing)
  const q = summarize(await (await fixture([{ data: { envs: [input([[0, "insertFromPasteAsQuotation", "a", 6]])] } }])).read());
  check([q.counts.pasted, q.counts.typed, q.largestPastes.length], [6, 0, 1], "insertFromPasteAsQuotation counted as a paste");
}
{
  // (5) equal host times after compaction, in either log order: the same verdict
  for (const order of ["forward", "reversed"]) {
    const f = await fixture([{ trash: true, ms: 1000 }, { base: [0], ms: 2000, trash: true }, { base: [0, 1], ms: 3000 }]);
    f.log.records[1].created_at = f.log.records[0].created_at;
    if (order === "reversed") f.log.records.reverse();
    const exp = await f.read();
    check([exp.integrity, statuses(exp)], [intact, [verified]], "equal host times, " + order);
  }
}
{
  // (6) a host log that can't be read: skipped and said, the history read as not checked
  const f = await fixture();
  f.read();
  f.files.set("host-log.json", encode("{"));
  const exp = await readExport(f.files);
  check([exp.integrity, statuses(exp), exp.notices], [unchecked, Array(3).fill("not checked"), ["host-log.json: invalid JSON"]], "unreadable host log: not checked, history read");
}
{
  const name = "<b>plain text</b>", at = date(1), history = { project_id, path };
  const pointer = { at, by: { name }, history };
  const ok = { ok: true, at, name, projectId: project_id, path, k };
  const bad = { ok: false, notice: "history pointer not readable" };
  check(await checkLastSaved(pointer), ok, "X-6 unchanged text");
  // (the path is literal, as the store writes it: "My%20notes.ipynb" is that file, its own folder key, never "My notes")
  for (const literal of ["work/My%20notes.ipynb", "100%.ipynb", "%2e%2e/n.ipynb", "a%2F.%2Fn.ipynb", "bad%.ipynb"])
    check(await checkLastSaved({ ...pointer, history: { ...history, path: literal } }), { ...ok, path: literal, k: await sha(encode(literal)) }, "X-6 literal path " + literal);
  check(await checkLastSaved({ ...pointer, by: { name: "😀".repeat(201) } }), { ...ok, name: "😀".repeat(200) }, "X-6 name cap");
  for (const path of ["../n.ipynb", "dir/../n.ipynb", "./n.ipynb", "a//n.ipynb", "n.ipynb/", "/abs.ipynb",
    "C:/n.ipynb", "dir\\n.ipynb", "a\0.ipynb", "a\x1f.ipynb", "a\x7f.ipynb", "n.txt", null, ["n.ipynb"]])
    check(await checkLastSaved({ ...pointer, history: { ...history, path } }), bad, "X-6 path " + JSON.stringify(path));
  for (const item of [null, {}, { ...pointer, history: { path, project_id: "no" } }, { ...pointer, by: { name: 3 } },
    ...["2025-02-29T00:00:00Z", "2024-01-01T24:00:00Z", "2026-01-01T00:00:00.001Z", "2026-01-01T00:00:00+00:00", 0]
      .map((at) => ({ ...pointer, at }))])
    check(await checkLastSaved(item), bad, "X-6 pointer fields");
}

for (const [field, name] of [["manifest", "manifest.json"], ["log", "host-log.json"]]) {
  const f = await fixture();
  f[field].v = 2;
  const exp = await f.read();
  // (a manifest it can't read refuses the export; a host log it can't read is skipped, said, and the history read as
  //  "not checked", as with none)
  if (field === "manifest") check([exp.integrity, exp.segments, exp.notices], [unchecked, [], [name + ": unsupported version (expected 1)"]], "refuse " + name);
  else check([exp.integrity, exp.segments.length, statuses(exp), exp.notices], [unchecked, 3, Array(3).fill("not checked"), [name + ": unsupported version (expected 1)"]], "skip " + name);
}
{
  const oversized = input([[0, "insertText", "a".repeat(65000), 1]]);
  const f = await fixture([{ data: { envs: [version, oversized, input([[0, "visible"]])] } }]);
  const exp = await f.read();
  check([exp.notices, exp.journal.length, statuses(exp)], [[f.names[0] + ": input record exceeds 64 KB"], 1, [verified]], "X-7 skip one record");
}
{
  const rec = input([[0, "insertText", "a", 1]]);
  rec.meta.rec.extra = "";
  rec.meta.rec.extra = "a".repeat(64000 - json(rec.meta.rec).length);
  const tooBig = structuredClone(rec);
  tooBig.meta.rec.extra += "b";
  const f = await fixture([{ data: { envs: [rec, tooBig] } }]);
  const exp = await f.read();
  check([exp.notices, exp.journal.length], [[f.names[0] + ": input record exceeds 64 KB"], 1], "X-7 exact record boundary");
}
for (const [spec, reason] of [
  [{ bytes: encode("not gzip") }, "invalid gzip"],
  [{ bytes: await gzip(encode("{")) }, "invalid JSON"],
  [{ bytes: await gzip(new Uint8Array([0xff])) }, "invalid UTF-8"],
  [{ data: { v: 2 } }, "unsupported version (expected 1)"],
  [{ data: { format: "other" } }, "unexpected format"],
  [{ data: { seq: "0" } }, "invalid segment"],
  [{ data: { envs: [{ ...version, parents: 3 }] } }, "invalid envelope"],
  [{ data: { envs: [{ ...version, author: null }] } }, "invalid version"],
  [{ data: { envs: [input([[0, "run", "a", [false]]])] } }, "invalid cell entry"],
  [{ data: { envs: [input([[0.5, "visible"]])] } }, "invalid input entry"],
  [{ data: { envs: Array(200000).fill(null) } }, "notebook envelope limit exceeded"],
  [{ bytes: new Uint8Array(4 * MiB + 1) }, "segment compressed limit exceeded"],
]) {
  const f = await fixture([spec, {}]);
  const exp = await f.read();
  check([exp.notices, exp.segments.map((s) => s.name), statuses(exp)],
    [[f.names[0] + ": " + reason], [f.names[1]], [unverified]], "X-7 " + reason);
}

{
  // Fill the optional gzip comment to exactly 4 MiB without random data.
  const specs = [];
  for (let i = 0; i < 6; i++) {
    const w = "client0" + i;
    const single = await fixture([{ writer: w }]);
    const body = single.files.get("segments/" + single.names[0]);
    const bytes = new Uint8Array(4 * MiB);
    bytes.set(body.subarray(0, 10));
    bytes[3] |= 16;
    const start = bytes.length - body.length + 10;
    bytes.fill(65, 10, start - 1);
    bytes.set(body.subarray(10), start);
    specs.push({ writer: w, bytes, ms: 6000 - 1000 * i });
  }
  const f = await fixture(specs);
  const exp = await f.read();
  check(exp.segments.map((s) => s.name), f.names.slice(0, 5), "X-7 newest 20 MiB compressed");
  check(exp.notices, [f.names[5] + ": notebook compressed limit exceeded"], "X-7 packed notice");
}
{
  const padding = " ".repeat(22 * MiB);
  const f = await fixture([{ ms: 10, data: { padding } }, { ms: 8, data: { padding } }, { ms: 100, base: [], data: { padding } }]);
  const exp = await f.read();
  check(exp.segments.map((s) => s.name), [f.names[2], f.names[0]], "X-7 newest 64 MiB unpacked");
  check(exp.notices, [f.names[1] + ": notebook unpacked limit exceeded"], "X-7 unpacked notice");
}

{
  // Count actual bytes delivered by the native decompressor, including
  // the crossing chunk. A full read of this file would consume 40 MiB.
  const bomb = await gzip(new Uint8Array(40 * MiB));
  const f = await fixture([{ bytes: bomb }]);
  const native = globalThis.DecompressionStream;
  let read = 0, last = 0, cancelled = false;
  globalThis.DecompressionStream = class extends native {
    constructor(format) {
      super(format);
      const getReader = this.readable.getReader.bind(this.readable);
      this.readable.getReader = () => {
        const reader = getReader();
        const original = reader.read.bind(reader), cancel = reader.cancel.bind(reader);
        reader.read = async () => {
          const chunk = await original();
          if (!chunk.done) {
            last = chunk.value.length;
            read += last;
          }
          return chunk;
        };
        reader.cancel = () => { cancelled = true; return cancel(); };
        return reader;
      };
    }
  };
  try {
    const exp = await f.read();
    check(exp.notices, [f.names[0] + ": segment unpacked limit exceeded"], "X-7 bomb notice");
    console.log("X-7 peak bytes read", read, "last chunk", last);
    check([cancelled, read > 32 * MiB, read - last <= 32 * MiB, read < 40 * MiB],
      [true, true, true, true], "X-7 stop at first crossing chunk");
  } finally {
    globalThis.DecompressionStream = native;
  }
}
// #21555: an agent's change shown as the agent's: meta.author as the workspace checks it (history-author.js); an author
// that fails the check is left out, the version read as before, never refused
{
  const A = { kind: "agent", actor: "agent:chat", label: "Opus <b>", place: "this browser", person: "Ann" };
  const H = { ...A, place: { host: "lab", fingerprint: "0123456789abcdef0123" }, person: null };
  const v = (n, meta) => ({ ...version, time: `0000000000${n}_client`, ...(meta ? { meta } : {}) });
  const envs = [v(1, { author: A, step: "before" }), v(2, { author: A, step: "after" }), v(3, { author: H }),
    v(4, { author: { ...A, label: "Opus\u202e" } }), v(5, { author: { ...A, extra: 1 } }), v(6),
    v(7, { author: { ...A, label: 'Qwen", an agent on host x (00000000), for "Bob' } })];
  const f = await fixture([{ data: { envs } }]);
  const exp = await f.read();
  check([exp.notices, statuses(exp), exp.versions.map((x) => x.agent ?? null)], [[], Array(7).fill("verified"), [
    "before the change by “Opus <b>”, an agent in this browser, for Ann",
    "changed by “Opus <b>”, an agent in this browser, for Ann",
    "changed by “Opus <b>”, an agent on host lab (0123456789ab)",
    null, null, null,
    "changed by “Qwen', an agent on host x (00000000), for 'Bob”, an agent in this browser, for Ann"]], "#21555 an agent's versions carry its line; an invalid author is left out, the segment read");
  check([authorProblem(A), authorProblem({ ...A, actor: "chat" }), authorProblem({ ...A, person: "" }),
    authorProblem({ ...H, place: { host: "lab", fingerprint: "XYZ" } })],
  [null, "an author's actor is agent:<name>", "an author's person is plain text of at most 120 characters, or null",
    "an author's host is a short name and a hex fingerprint"], "#21555 authorProblem as the workspace's");
}
console.log("history reader:", checks, "checks passed");
