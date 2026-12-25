// ci: web-runner order=477 runner=bun
// bun web/cocalc/test-history-view.mjs
import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { open } from "../zip/read.ts";
import { ENTRY_WRITES, finishCocalcEntry } from "./entry-boot.js";
import { memoryKv } from "./entry-writes.js";
import { fakeSession } from "./fake-session.js";
import { readExport, summarize } from "./history-reader.js";
import { exportZip, historyPanel, loadProjectHistory } from "./history-view.js";

let checks = 0;
function check(actual, expected, row) {
  assert.deepStrictEqual(actual, expected, row);
  checks++;
}
const encode = (s) => new TextEncoder().encode(s);
async function sha(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}
async function gzip(data) {
  const stream = new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const project_id = "58b101dd-1ae7-43ba-bd99-31c721c00ad8", path = "work/My notes.ipynb";
const k = await sha(encode(path)), writer = "writer01";
const folder = `.local/share/sagebrush/history/v1/${k}/`;
const date = (i) => `2026-01-01T00:00:0${i}Z`;
const late = { by: "writer02", at: date(5) };
const name = "<b>Editor</b>", author = { name, account_id: "a" };
const envelope = { time: "00000000001_client", wall: 1000, patch: [], parents: [], userId: 0, version: 1 };
const version = { ...envelope, at: 1000, author };
const ev = [[0, "insertText", "a", 11], [100, "insertFromPaste", "b", 200],
  [100, "insertFromPaste", "c", 50], [0, "completion", "c", 23], [0, "agent:one", "a", 14],
  [0, "agent:two", "b", 3], [0, "outside", 2, 30, "outside Sagebrush (author unknown)"], [0, "deleteContentBackward", "d", 8]];
const input = { ...envelope, meta: { journal: true, input: true, rec: { v: 1, t0: 1000, untrusted: 0, ev } } };
const segment = { format: "sagebrush-history-segment", v: 1, project_id, path, writer, seq: 0,
  prev: null, from: 1000, to: 1000, envs: [version] };
const load = (f, hostLog) => loadProjectHistory({ files: f.files, path, hostLog });

async function fixture() {
  const f = fakeSession({ projectId: project_id });
  const log = { format: "cocalc-history-host-log", v: 1, project_id, folder, records: [] };
  const names = [], original = new Map();
  let prev = null;
  for (let seq = 0; seq < 4; seq++) {
    const ms = (seq + 1) * 1000;
    const file = seq === 3 ? `open-${writer}.json.gz` : `seg-${ms}-${writer}-${seq}.json.gz`;
    const bytes = await gzip({ ...segment, seq, prev, from: ms, to: ms, envs: seq ? [version] : [version, input],
      ...(seq === 1 ? { sealedLate: late } : {}) });
    bytes[4] = 42; // Non-default gzip mtime, lost if the JSON is compressed again.
    f.touch(folder + file, bytes);
    original.set(file, bytes.slice());
    names.push(file);
    prev = await sha(bytes);
    if (seq !== 3) log.records.push({ name: file, sha256: prev, bytes: bytes.length, created_at: date(seq + 1), account_id: "b" });
  }
  f.touch(folder + "host-log.json", JSON.stringify(log)); // Never a host source.
  return { ...f, names, original, log };
}

function element(tag) {
  return {
    tag, children: [], textContent: "", style: {},
    set innerHTML(_) { throw new Error("innerHTML used for " + tag); },
    setAttribute(key, value) { this[key] = value; },
    append(...els) { for (const e of els) { e.parent = this; this.children.push(e); } },
    after(el) { el.parent = this.parent; this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, el); },
    replaceChildren(...els) { this.children = []; this.textContent = ""; this.append(...els); },
    remove() { this.parent.children = this.parent.children.filter((e) => e !== this); },
    showModal() { this.open = true; },
    close() { this.open = false; this.onclose(); },
  };
}
const doc = { createElement: element, body: element("body") };
const all = (root) => [root, ...root.children.flatMap(all)];
const lines = (root) => all(root).map((e) => e.textContent).filter(Boolean);
const text = (root) => lines(root).join("\n");
function panel(result, options) {
  const root = element("div");
  historyPanel({ root, doc, result, ...options });
  return root;
}

const f = await fixture(), result = await load(f);
const pending = "pending (not yet sealed)";
check(f.calls, { list: 1, read: 4 }, "only project segments read");
check(result.versions.map((v) => v.segment), f.names.toReversed(), "newest first");
check(result.versions.map((v) => v.status), [pending, "not checked", "not checked", "not checked"], "no records");
check(result.integrity, { state: "not checked" }, "no host log");
check(result.notices, [], "no notices");
check(result.segments[2].sealedLate, late, "segment late seal");
check(result.versions[2].sealedLate, late, "version late seal");
check(summarize(result).counts, { typed: 11, pasted: 250, completion: 23, agent: 17, outside: 30,
  deleted: 8, byAgent: { one: 14, two: 3 } }, "input counts");
const expectedFiles = [];
for (const file of f.names.toReversed()) {
  const bytes = f.original.get(file);
  expectedFiles.push({ name: file, bytes: bytes.length, sha256: await sha(bytes) });
}
check(result.manifest.files, expectedFiles, "manifest bytes and hashes");
check([result.manifest.project_id, result.manifest.path, result.manifest.k, result.manifest.exported_by],
  [project_id, path, k, "sagebrush"], "session and path");

{
  let params, exported;
  const calls = { ...f.calls };
  const root = panel(result, { onParams: (p) => { params = p; }, onExport: (r) => { exported = r; } });
  check(text(root).includes("intact"), false, "never intact without host records");
  check(lines(root).includes("not checked (no host records)"), true, "unchecked wording");
  check(text(root).includes(name + " · " + pending), true, "literal author and pending");
  check(text(root).includes("sealed late, by another tab, at " + date(5)), true, "late wording");
  check(/suspicious|cheat|flag|verdict/i.test(text(root)), false, "neutral wording");
  check(["recorded by the student's browser", ...summarize(result).cannotShow].every((s) => lines(root).includes(s)), true, "source and limitations");
  const counts = ["typed: 11", "pasted: 250", "completion: 23", "agent: 17", "outside: 30", "deleted: 8", "agent one: 14", "agent two: 3"];
  const renderedCounts = () => lines(root).filter((s) => /: \d+$/.test(s));
  check(renderedCounts(), counts, "exact displayed character counts");
  const rows = () => lines(root).filter((s) => s.includes(" characters · "));
  const big = "200 characters · 1970-01-01T00:00:02.000Z · cell b", small = "50 characters · 1970-01-01T00:00:03.000Z · cell c";
  const paste = " · insertFromPaste";
  check(rows(), [big, small, big + paste], "largest pastes and inclusive 200");
  check(lines(root).includes("Active time: 2 seconds"), true, "active time");
  const inputs = all(root).filter((e) => e.type === "number");
  check(inputs.map((e) => [e.name, e.value]), [["largeInsertionChars", "200"], ["activeGapSeconds", "60"], ["topPastes", "5"]], "visible defaults");
  const set = (i, value) => { inputs[i].value = value; inputs[i].onchange(); };
  set(0, "50");
  check(rows(), [big, small, big + paste, small + paste], "inclusive 50");
  check(renderedCounts(), counts, "counts unchanged");
  set(1, "0");
  set(2, "1");
  check(params, { largeInsertionChars: 50, activeGapSeconds: 0, topPastes: 1 }, "parameter callback");
  check([rows(), lines(root).includes("Active time: 0 seconds")], [[big, big + paste, small + paste], true], "custom paste count and active gap");
  await all(root).find((e) => e.textContent === "Export").onclick();
  check(exported === result, true, "export callback receives same snapshot");
  check(f.calls, calls, "parameters and callback do not read files");
}

const host = async (key) => { assert.equal(key, k); return f.log; };
const intact = await load(f, host);
check(intact.integrity, { state: "intact" }, "matching host records");
check(lines(panel(intact)).includes("intact: the history wasn't changed after the host recorded it"), true, "intact wording");
check(text(panel(intact)).includes("recorded as written by b"), true, "host attribution");
const changed = f.original.get(f.names[1]).slice();
changed[4] ^= 1;
f.touch(folder + f.names[1], changed);
const altered = await load(f, host);
check(altered.integrity, { state: "altered", reason: "host record does not match file", at: date(1) }, "one byte changed");
check(lines(panel(altered)).includes("altered at " + date(1)), true, "altered wording");

for (const exp of [result, intact, altered]) {
  const { name, blob } = await exportZip(exp);
  check(name, "My notes-history.zip", "download name");
  const prefix = `sagebrush-history/${k}/`;
  const keys = ["manifest.json", ...f.names.map((n) => "segments/" + n)];
  if (exp !== result) keys.push("host-log.json");
  const zip = open(new Uint8Array(await blob.arrayBuffer()), { zip64End: true, accept: () => true,
    caps: { entries: keys.length, perEntry: blob.size, total: blob.size } });
  check(zip.entries.map((e) => e.name).sort(), keys.map((key) => prefix + key).sort(), "zip layout");
  const files = new Map();
  for (const entry of zip.entries) {
    const key = entry.name.slice(prefix.length);
    const bytes = await zip.read(entry.name);
    check([entry.method, entry.crc32], [0, crc32(bytes)], "stored and CRC-32 " + key);
    if (key.startsWith("segments/")) {
      const file = key.slice(9);
      check(bytes, exp === altered && file === f.names[1] ? changed : f.original.get(file), "original gzip bytes " + file);
    }
    files.set(key, bytes);
  }
  const back = await readExport(files);
  check([back.integrity, back.versions, back.manifest], [exp.integrity, exp.versions, exp.manifest], "round trip " + exp.integrity.state);
}

for (const sealedLate of [null, [], { by: 2, at: date(2) }, { by: writer, at: "2026-02-29T00:00:00Z" }]) {
  const bad = fakeSession({ projectId: project_id });
  const file = "base-1000-writer01.json.gz";
  bad.touch(folder + file, await gzip({ ...segment, replaces: [], sealedLate, envs: [{ ...version, sealedLate: late }] }));
  const exp = await load(bad);
  check([exp.notices, exp.segments[0].sealedLate, exp.versions[0].sealedLate],
    [[file + ": invalid sealedLate"], undefined, undefined], "bad segment seal ignored, envelope cannot supply one");
}
{
  const empty = await load(f, async () => ({ ...f.log, records: [] }));
  check(empty.integrity, { state: "not checked" }, "empty record list");
  const failed = await load(f, async () => { throw new Error(); });
  check([failed.integrity.state, failed.versions.length, failed.notices], ["not checked", 4, ["Could not read host records.",
    f.names[2] + ": the history file before this one is missing or was changed (a project restored from a backup can lack some)"]], "host unavailable, and a file changed above (#13493)");
  const mismatch = await load(f, async () => ({ ...f.log, project_id: "other" }));
  check(lines(panel(mismatch)).includes("altered (time unknown)"), true, "no invented cutoff time");
  const partial = await fixture();
  partial.fail("OFFLINE", { verbs: ["read"] });
  const exp = await load(partial);
  check([exp.versions.length, exp.notices], [3, [partial.names[3] + ": could not read file"]], "other files still shown");
}

{
  // A valid 4 MiB file using the optional gzip comment, as in test-history-reader.
  const b = await gzip(segment), padded = new Uint8Array(4 * 2 ** 20);
  padded.set(b.subarray(0, 10));
  padded[3] |= 16;
  const offset = padded.length - b.length + 10;
  padded.fill(65, 10, offset - 1);
  padded.set(b.subarray(10), offset);
  const big = fakeSession({ projectId: project_id });
  const names = [9, 10, 11, 12, 13, 100].map((ms) => `seg-${ms}-writer01-0.json.gz`);
  for (const n of names) big.touch(folder + n, padded);
  big.touch(folder + "seg-999-writer01-0.json.gz", new Uint8Array(padded.length + 1));
  const exp = await load(big);
  check([big.calls.read, exp.versions.map((v) => v.segment)], [5, names.toReversed().slice(0, 5)], "read newest 20 MiB, skip oversized");
  check(exp.notices.some((n) => n.includes("compressed limit")), true, "notice for older files");
  // (each skip alone makes the read incomplete: host records that name every file then aren't applied, so it reads
  //  "not checked", never "altered")
  const records = async (fake) => ({ format: "cocalc-history-host-log", v: 1, project_id, folder, records: await Promise.all(
    [...fake.disk].filter(([p]) => p.startsWith(folder)).map(async ([p, f]) =>
      ({ name: p.slice(folder.length), sha256: await sha(f.bytes), bytes: f.bytes.length, created_at: date(1), account_id: "b" }))) });
  const budget = fakeSession({ projectId: project_id });
  for (const n of names) budget.touch(folder + n, padded);
  const log1 = await records(budget), onlyBudget = await load(budget, async () => log1);
  check([onlyBudget.incomplete, onlyBudget.integrity.state], [true, "not checked"], "20 MiB budget skip alone: incomplete, not altered");
  const over = fakeSession({ projectId: project_id });
  over.touch(folder + "seg-100-writer01-0.json.gz", await gzip(segment));
  over.touch(folder + "seg-999-writer01-0.json.gz", new Uint8Array(padded.length + 1));
  const log2 = await records(over), onlyOver = await load(over, async () => log2);
  check([onlyOver.incomplete, onlyOver.integrity.state], [true, "not checked"], "oversized segment skip alone: incomplete, not altered");
  // (the read-time checks too: a file that reads larger than it was listed, alone or past the notebook budget)
  const grown = async (count, size) => {
    const g = fakeSession({ projectId: project_id });
    for (let i = 0; i < count; i++) g.touch(folder + `seg-${100 + i}-writer01-0.json.gz`, await gzip(segment));
    const log = await records(g);
    const read = g.files.read;
    const files = { ...g.files, read: async (p) => { const r = await read(p); return { ...r, bytes: new Uint8Array(size) }; } };
    return loadProjectHistory({ files, path, hostLog: async () => log });
  };
  const one = await grown(1, padded.length + 1);
  check([one.incomplete, one.integrity.state, one.notices.some((n) => n.includes("segment compressed limit exceeded"))], [true, "not checked", true], "a file read larger than listed: incomplete, not altered");
  const many = await grown(6, padded.length - 1000); // (5 reads leave 5000 bytes: the 6th, listed small, reads past them)
  check([many.incomplete, many.integrity.state, many.notices.some((n) => n.includes("grew past the notebook compressed limit"))], [true, "not checked", true], "reads past the notebook budget: incomplete, not altered");
}
{
  const many = fakeSession({ projectId: project_id }), b = await gzip(segment);
  for (let i = 0; i < 257; i++) many.touch(folder + `seg-${1000 + i}-writer01-0.json.gz`, b);
  const exp = await load(many);
  check([many.calls, exp.versions.length, exp.notices.some((n) => n.includes("256"))],
    [{ list: 1, read: 256 }, 256, true], "listing stops at 256 files");
  // (the cap comes after a newest-first sort: the newest file is kept, the oldest one dropped)
  const read = new Set(exp.segments.map((x) => x.name));
  check([read.has("seg-1256-writer01-0.json.gz"), read.has("seg-1000-writer01-0.json.gz"), exp.incomplete], [true, false, true], "256 newest kept, oldest dropped");
}
{
  // (a network failure is never "altered": with host records that match, an unread listing or newest file reads
  //  "incomplete … not checked", and Export is off)
  for (const verb of ["list", "read"]) {
    const g = await fixture();
    g.fail("OFFLINE", { verbs: [verb], times: 1 });
    const exp = await load(g, async () => g.log);
    const t = lines(panel(exp, { onExport: async () => {} }));
    const button = all(panel(exp, { onExport: async () => {} })).find((e) => e.textContent === "Export");
    check([exp.integrity.state, exp.incomplete, t.some((l) => /^incomplete: /.test(l)), t.some((l) => /^altered/.test(l)), button.disabled],
      ["not checked", true, true, false, true], "OFFLINE on " + verb + ": incomplete, not altered, no Export");
    let refused = false;
    try { await exportZip(exp); } catch { refused = true; }
    check(refused, true, "OFFLINE on " + verb + ": no zip of an incomplete snapshot");
  }
}
{
  // (#13493: a file gone, no host records: the panel says so. One that only couldn't be read is not called missing, and
  //  another notebook's files neither hide a gap nor make one)
  const gap = "the history file before this one is missing", said = (exp) => lines(panel(exp)).filter((l) => l.includes(gap)).map((l) => l.split(":")[0]);
  const g = await fixture();
  check(said(await load(g)), [], "nothing missing");
  const read = g.files.read, unread = { ...g.files, read: async (p, ...o) => { if (p.endsWith(g.names[1])) throw Object.assign(new Error("offline"), { code: "OFFLINE" }); return read(p, ...o); } };
  const part = await loadProjectHistory({ files: unread, path });
  check([part.incomplete, said(part)], [true, []], "a file that couldn't be read isn't said to be missing");
  const lost = { ...g.files, list: async (...o) => (await g.files.list(...o)).filter((e) => e.name !== g.names[1]) };
  check(said(await loadProjectHistory({ files: lost, path })), [g.names[2]], "a missing file said, once");
  const second = await sha(g.original.get(g.names[1]));
  g.touch(folder + "base-9000-writer02.json.gz", await gzip({ ...segment, path: "copy.ipynb", writer: "writer02", replaces: [second] }));
  g.touch(folder + "seg-9500-writer03-1.json.gz", await gzip({ ...segment, path: "copy.ipynb", writer: "writer03", seq: 1, prev: "0".repeat(64) }));
  check(said(await loadProjectHistory({ files: lost, path })), [g.names[2]], "another notebook's files change nothing");
}
{
  // (a late seal only on a sealed file, by another tab: on an open file, or by its own writer, it's dropped, said)
  for (const [file, sealedLate, what] of [[`open-${writer}.json.gz`, late, "open file"], [`seg-1000-${writer}-0.json.gz`, { by: writer, at: date(2) }, "own writer"],
    [`seg-1000-${writer}-0.json.gz`, { by: "", at: date(2) }, "empty by"], [`seg-1000-${writer}-0.json.gz`, { by: "writer2", at: date(2) }, "7-character by"],
    [`seg-1000-${writer}-0.json.gz`, { by: "writer:2", at: date(2) }, "by with ':'"]]) {
    const g = fakeSession({ projectId: project_id });
    g.touch(folder + file, await gzip({ ...segment, sealedLate }));
    const exp = await load(g);
    check([exp.segments[0].sealedLate, exp.notices, text(panel(exp)).includes("sealed late")], [undefined, [file + ": invalid sealedLate"], false], "late seal refused: " + what);
  }
}
{
  // (a name the zip writer can't hold, ":" in the writer, is never history: skipped, said, and Export still works)
  const g = await fixture();
  g.touch(folder + "seg-5000-ab:cdefg-0.json.gz", await gzip(segment));
  const exp = await load(g);
  check([exp.notices.includes("seg-5000-ab:cdefg-0.json.gz: invalid segment file"), exp.incomplete, (await exportZip(exp)).name], [true, false, "My notes-history.zip"], "unwritable name skipped, Export works");
}
{
  // (no host log checks a segment's own notebook: one naming another is said)
  const g = fakeSession({ projectId: project_id });
  g.touch(folder + `seg-1000-${writer}-0.json.gz`, await gzip({ ...segment, path: "other.ipynb" }));
  const exp = await load(g);
  check(exp.notices.includes(`seg-1000-${writer}-0.json.gz: written for another notebook, not shown`), true, "segment for another notebook said");
  // (and none of it is counted: a foreign paste of 17 beside this notebook's own paste of 2)
  const paste = (n) => ({ ...envelope, meta: { journal: true, input: true, rec: { v: 1, t0: 1000, untrusted: 0, ev: [[0, "insertFromPaste", "a", n]] } } });
  const m = fakeSession({ projectId: project_id });
  m.touch(folder + `seg-1000-${writer}-0.json.gz`, await gzip({ ...segment, path: "other.ipynb", envs: [version, paste(17)] }));
  m.touch(folder + `seg-2000-${writer}-1.json.gz`, await gzip({ ...segment, seq: 1, from: 2000, to: 2000, envs: [version, paste(2)] }));
  const mixed = await load(m);
  check([summarize(mixed).counts.pasted, mixed.versions.map((v) => v.segment), mixed.segments.map((x) => x.name)],
    [2, [`seg-2000-${writer}-1.json.gz`], [`seg-2000-${writer}-1.json.gz`]], "another notebook's segment not counted or shown");
  const h = fakeSession({ projectId: project_id });
  h.touch(folder + `seg-1000-${writer}-0.json.gz`, await gzip({ ...segment, project_id: "00000000-0000-4000-8000-000000000000" }));
  check((await load(h)).notices.includes(`seg-1000-${writer}-0.json.gz: written for another notebook, not shown`), true, "segment for another project said");
}

check(ENTRY_WRITES, false, "write gate off by default");
check((await Bun.file(new URL("../index.html", import.meta.url)).text()).includes("notebook: nb, historyAfter: ttBtn"), true, "page supplies TimeTravel item");
{
  // (only a notebook gets the item: another file opened from the project, with writes on, has none)
  const project = await fixture();
  project.session.path = "work/notes.txt";
  const menu = element("div"), historyAfter = element("button");
  menu.append(historyAfter);
  const notebook = { on: () => () => {} };
  const entry = await finishCocalcEntry({ ready: Promise.resolve(project) }, {
    doc, root: element("div"), historyAfter, writes: true, notebook, kv: memoryKv(), open: async () => {},
  });
  await Bun.sleep(0);
  check([menu.children.length, project.calls.list ?? 0], [1, 0], "no Project history for a file that isn't a notebook");
  entry.store?.close?.();
}
for (const writes of [undefined, true]) {
  const project = await fixture();
  project.session.path = path;
  const menu = element("div"), historyAfter = element("button"), listeners = new Set();
  menu.append(historyAfter);
  const notebook = { on(event, cb) {
    if (event === "attached") listeners.add(cb);
    return () => listeners.delete(cb);
  } };
  const entry = await finishCocalcEntry({ ready: Promise.resolve(project) }, {
    doc, root: element("div"), historyAfter, writes, notebook, kv: memoryKv(),
    open: async (store) => { notebook.store = store; },
  });
  assert.ifError(entry.failed);
  await Bun.sleep(0);
  check(project.calls, {}, "no history reads on page load");
  check(menu.children.map((e) => e.textContent), writes ? ["", "Project history"] : [""], "entry gate");
  if (writes) {
    const button = menu.children[1];
    const dialog = () => doc.body.children[0];
    await button.onclick();
    check([dialog().open, text(dialog()).includes(name), lines(dialog()).includes("Export")], [true, true, true], "opens and offers Export");
    const input = all(dialog()).find((e) => e.name === "largeInsertionChars");
    input.value = "50";
    await input.onchange();
    await Bun.sleep(0);
    check(project.calls, { list: 1, read: 4 }, "parameter changes do not reread project files");
    notebook.store = {};
    for (const cb of listeners) cb();
    check([button.hidden, dialog()], [true, undefined], "switch hides item and dismisses view");
    notebook.store = entry.store;
    for (const cb of listeners) cb();
    check(button.hidden, false, "back to the project notebook");
    project.fail("OFFLINE", { verbs: ["list"] });
    await button.onclick();
    check([dialog().open, lines(dialog()).includes("Could not list project history.")], [true, true], "list failure opens with notice");
    dialog().close();
    project.touch(folder + project.names[0], encode("bad"));
    await button.onclick();
    check(lines(dialog()).includes(project.names[0] + ": invalid gzip"), true, "reader notice in open panel");
    dialog().close();
    const calls = { ...project.calls };
    const loading = button.onclick();
    entry.store.close();
    await loading;
    check(project.calls, calls, "closing before the folder hash finishes stops the load");
    check([dialog(), menu.children.length], [undefined, 1], "close discards late result and removes item");
  }
  entry.store.close();
}
{
  // (the SEC review condition: verified and pending input are shown apart, never one total beside "intact")
  const rec = (status, chars) => ({ status, segment: "s", v: 1, t0: 1000, untrusted: 0, events: [{ time: 1000, kind: "insertFromPaste", cellId: "a", chars }] });
  const mixed = { manifest: {}, integrity: { state: "intact" }, notices: [], segments: [], versions: [],
    journal: [rec("verified", 1), rec("pending (not yet sealed)", 3), rec("not verified", 7), rec("not checked", 9)] };
  const t = lines(panel(mixed));
  const at = (line) => t.indexOf(line);
  check([at("Verified input") >= 0, at("Input not yet sealed (pending)") > at("Verified input"),
    t.slice(at("Verified input"), at("Input not yet sealed (pending)")).includes("pasted: 1"),
    t.slice(at("Input not yet sealed (pending)")).includes("pasted: 3"), t.includes("pasted: 4")],
  [true, true, true, true, false], "verified and pending input apart, no mixed total");
  // (altered input is shown, under its own heading, never dropped from the panel; nor input not checked)
  check([at("Input not verified") >= 0, t.slice(at("Input not verified")).includes("pasted: 7"),
    at("Input, not checked (no host records)") >= 0, t.slice(at("Input, not checked (no host records)")).includes("pasted: 9"),
    t.includes("pasted: 20")], [true, true, true, true, false], "not-verified and not-checked input each shown apart");
  const nameless = { ...mixed, journal: [], versions: [{ at: 1000, author: { account_id: "a", name: null }, status: "verified" }] };
  const u = lines(panel(nameless));
  check([u.includes("No input recorded."), u.some((l) => /name not recorded · verified/.test(l)), u.some((l) => /null/.test(l))], [true, true, false], "no input; a version without a name");
}
// #21555: an agent's version shows the reader's line for it, as plain text, after the account's name (#22200)
{
  const agent = "changed by <b>Opus</b>, an agent in this browser, for Bob"; // (a person other than the account)
  // (the fake DOM refuses innerHTML: the line is text)
  const result = { manifest: {}, integrity: { state: "intact" }, notices: [], segments: [], journal: [],
    versions: [{ at: 1000, author: { account_id: "a", name: "Ann" }, status: "verified", agent },
      { at: 1000, author: { account_id: "a", name: "Ann" }, status: "verified" }] };
  const u = lines(panel(result));
  check([u.some((l) => l.includes(" · Ann · " + agent + " · verified")), u.some((l) => / · Ann · verified$/.test(l))],
    [true, true], "#21555 an agent's version: the account, then the agent's line, as text; another as before");
}
console.log("history view:", checks, "checks passed");
