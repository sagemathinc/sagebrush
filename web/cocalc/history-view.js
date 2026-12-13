// One click takes one snapshot. The reader and Export both use the same gzip
// bytes, including any file the reader couldn't decode.
import { DEFAULT_PARAMS, fileInfo, NOTEBOOK_PACKED, PACKED, readExport, sha256, summarize } from "./history-reader.js";
import { BlobSink, hand, Spool, ZipWriter } from "../workspace/export/zip.ts";
import { crc32Final, crc32Init, crc32Update } from "../workspace/export/crc32.ts";

const encoder = new TextEncoder();
const json = (data) => encoder.encode(JSON.stringify(data));
const snapshots = new WeakMap();
const MAX_FILES = 256;

export async function loadProjectHistory({ files, path, hostLog = async () => null, signal }) {
  const k = await sha256(encoder.encode(path));
  const dir = `.local/share/sagebrush/history/v1/${k}`;
  const entries = [], notices = [], snapshot = new Map();
  let listing;
  signal?.throwIfAborted();
  try { listing = await files.list(dir); }
  catch (e) {
    notices.push(e.code === "NOT_FOUND" ? "No project history found." : "Could not list project history.");
    listing = [];
  }
  // list returns one array, without paging. Only inspect the first MAX_FILES.
  if (listing.length > MAX_FILES) notices.push(`Only the first ${MAX_FILES} files were listed.`);
  const newest = [];
  for (const { name, size, isDir, isSymlink } of listing.slice(0, MAX_FILES)) {
    if (isDir || isSymlink || typeof name !== "string" || !/^(seg|base|open)-/.test(name)) continue;
    const info = fileInfo(name);
    if (!info || /[\\\x00-\x1f\x7f]/.test(name)) {
      notices.push(name + ": invalid segment file");
      continue;
    }
    newest.push({ name, size, ms: info.ms });
  }
  let left = NOTEBOOK_PACKED;
  for (const { name, size } of newest.sort((a, b) => b.ms - a.ms)) {
    signal?.throwIfAborted();
    if (!Number.isSafeInteger(size) || size < 0 || size > PACKED) {
      notices.push(name + ": invalid or oversized segment");
      continue;
    }
    if (size > left) {
      notices.push("Notebook compressed limit reached. Remaining files were skipped.");
      break;
    }
    try {
      const { bytes } = await files.read(dir + "/" + name);
      left -= bytes.length;
      if (left < 0) {
        notices.push(name + ": grew past the notebook compressed limit");
        break;
      }
      if (bytes.length > PACKED) {
        notices.push(name + ": segment compressed limit exceeded");
        continue;
      }
      entries.push({ name, bytes: bytes.length, sha256: await sha256(bytes) });
      snapshot.set("segments/" + name, bytes);
    } catch { notices.push(name + ": could not read file"); }
  }
  signal?.throwIfAborted();
  snapshot.set("manifest.json", json({ format: "sagebrush-history-export", v: 1, exported_by: "sagebrush",
    exported_at: new Date().toISOString(), project_id: files.projectId, path, k, files: entries }));
  // Never use a project file as evidence from the host.
  try {
    const log = await hostLog(k);
    if (log && !Array.isArray(log.records)) notices.push("host-log.json: invalid file list");
    else if (log?.records.length) snapshot.set("host-log.json", json(log));
  } catch { notices.push("Could not read host records."); }
  signal?.throwIfAborted();
  const result = await readExport(snapshot);
  result.notices.unshift(...notices);
  if (result.manifest) snapshots.set(result, snapshot);
  return result;
}

// ZipWriter normally sends each slice to a worker for CRC and SHA. Here
// the bytes are already hashed and bounded, so just update the CRC locally.
function localCrc() {
  let crc;
  return { ask(op, args) {
    if (op === "hashInit") crc = crc32Init();
    else if (op === "hashAdd") crc = crc32Update(crc, args.data);
    else if (op === "hashEnd") return { crc: crc32Final(crc) };
    else throw new Error("Unknown ZIP operation");
  } };
}

/** Return a download for the snapshot from loadProjectHistory. */
export async function exportZip(result) {
  const snapshot = snapshots.get(result);
  if (!snapshot) throw new Error("No project history snapshot");
  const { k, path, exported_at } = result.manifest;
  const name = path.split("/").at(-1).replace(/\.ipynb$/, "") + "-history.zip";
  const prefix = `sagebrush-history/${k}/`;
  // STORE: local header + descriptor + central record, two copies of
  // the name, and the writer's end records. No large offsets here.
  let total = 98, directory = 0;
  for (const [key, bytes] of snapshot) {
    const n = encoder.encode(prefix + key).length;
    directory += 46 + n;
    total += 30 + n + bytes.length + 16 + 46 + n;
  }
  let blob;
  const sink = new BlobSink(total, (b) => { blob = b; });
  const cd = new Spool("history", null, directory);
  const zip = new ZipWriter(sink, cd, { signal: new AbortController().signal, crc: localCrc(), progress() {} });
  for (const [key, bytes] of snapshot) {
    await zip.member(prefix + key, [bytes], false, Date.parse(exported_at), bytes.length, "History file grew");
  }
  await zip.finish();
  await sink.close(name);
  return { name, blob };
}

function integrityText({ state, at }) {
  if (state === "intact") return "intact: the history wasn't changed after the host recorded it";
  if (state === "altered") return at ? "altered at " + at : "altered (time unknown)";
  return "not checked (no host records)";
}

function time(ms) {
  const date = new Date(ms);
  return Number.isFinite(+date) ? date.toISOString() : "time unknown";
}

function add(doc, parent, tag, text) {
  const el = doc.createElement(tag);
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

const labels = {
  largeInsertionChars: "Minimum insertion size (characters)",
  activeGapSeconds: "Maximum active gap (seconds)",
  topPastes: "Number of largest pastes",
};

export function historyPanel({ root, doc, result, params, onParams, onExport }) {
  root.replaceChildren();
  const current = { ...DEFAULT_PARAMS, ...params };
  const put = (tag, text) => add(doc, root, tag, text);
  const list = (parent, rows) => {
    const ul = add(doc, parent, "ul");
    for (const row of rows) add(doc, ul, "li", row);
  };
  const save = put("button", "Export");
  save.className = "primary";
  save.disabled = !onExport || !result.manifest;
  save.onclick = async () => {
    save.disabled = true;
    try { await onExport(result); }
    catch { put("p", "Could not export project history."); }
    finally { save.disabled = false; }
  };
  put("p", integrityText(result.integrity));
  if (result.notices.length) list(root, result.notices);
  for (const [key, label] of Object.entries(labels)) {
    const input = add(doc, put("label", label), "input");
    input.type = "number";
    input.name = key;
    input.min = "0";
    input.style.width = "8em";
    input.style.marginLeft = "auto";
    input.value = String(current[key]);
    input.onchange = () => {
      const n = Number(input.value);
      if (!input.value || !Number.isSafeInteger(n) || n < 0) {
        input.value = String(current[key]);
        return;
      }
      current[key] = n;
      render();
      onParams?.({ ...current });
    };
  }
  const facts = put("div");
  // (facts per status, never one total: input that is pending, not checked or not verified is never counted beside
  //  "intact" with what the host recorded (a SEC review condition))
  const groups = [["verified", "Verified input"], ["not checked", "Input, not checked (no host records)"],
    ["pending (not yet sealed)", "Input not yet sealed (pending)"], ["not verified", "Input not verified"]];
  function render() {
    const s = summarize(result, current);
    facts.replaceChildren();
    let shown = 0;
    for (const [status, heading] of groups) {
      const g = s.byStatus[status];
      if (!g) continue;
      shown++;
      add(doc, facts, "h3", heading);
      const { byAgent, ...counts } = g.counts;
      add(doc, facts, "h4", "Characters");
      list(facts, [...Object.entries(counts).map(([kind, n]) => `${kind}: ${n}`),
        ...Object.entries(byAgent).map(([name, n]) => `agent ${name}: ${n}`)]);
      add(doc, facts, "p", `Active time: ${g.activeSeconds} seconds`);
      for (const [title, events] of [["Largest pastes", g.largestPastes],
        [`Insertions of at least ${current.largeInsertionChars} characters`, g.largeInsertions]]) {
        add(doc, facts, "h4", title);
        if (!events.length) add(doc, facts, "p", "None");
        else list(facts, events.map((e) => {
          const where = e.cellId === undefined ? `${e.cells} cells` : "cell " + e.cellId;
          return `${e.chars} characters · ${time(e.time)} · ${where}${e.kind ? " · " + e.kind : ""}`;
        }));
      }
    }
    if (!shown) add(doc, facts, "p", "No input recorded.");
    add(doc, facts, "h4", s.source);
    list(facts, s.cannotShow);
  }
  render();
  put("h4", "Versions");
  for (const segment of result.segments) {
    if (segment.sealedLate) put("p", `${segment.name} · sealed late, by another tab, at ${segment.sealedLate.at}`);
  }
  if (!result.versions.length) put("p", "No versions to show.");
  else list(root, result.versions.map((v) => {
    const account = v.recordedAs === undefined ? "" : " · recorded as written by " + v.recordedAs;
    return `${time(v.at)} · ${v.author.name ?? "name not recorded"} · ${v.status}${account}`;
  }));
}

// The menu item follows this store. Closing the dialog, switching notebooks
// or signing out discards a load or export that finishes afterwards.
export function wireProjectHistory({ doc, after, files, path, notebook, store, hostLog }) {
  const button = doc.createElement("button");
  button.textContent = "Project history";
  button.setAttribute("role", "menuitem");
  button.setAttribute("aria-haspopup", "dialog");
  after.after(button);
  let dialog;
  const shown = () => !store.closed && notebook.store === store;
  const sync = () => {
    button.hidden = !shown();
    if (button.hidden) dialog?.close();
  };
  sync();
  const off = notebook.on("attached", sync);
  store.onClose(() => { off(); dialog?.close(); button.remove(); });
  button.onclick = async () => {
    if (!shown() || dialog?.open) return;
    const view = dialog = doc.createElement("dialog");
    view.className = "pick";
    view.setAttribute("aria-label", "Project history");
    const loading = new AbortController();
    const close = add(doc, view, "button", "Close");
    close.style.float = "right";
    close.onclick = () => view.close();
    add(doc, view, "b", "Project history");
    add(doc, view, "p", path).className = "result";
    const root = add(doc, view, "div", "Loading project history…");
    root.className = "result";
    view.onclose = () => {
      loading.abort();
      view.remove();
      if (dialog === view) dialog = null;
    };
    doc.body.append(view);
    view.showModal();
    try {
      const result = await loadProjectHistory({ files, path, hostLog, signal: loading.signal });
      if (!view.open || !shown()) return;
      historyPanel({ root, doc, result, onExport: async () => {
        const { name, blob } = await exportZip(result);
        if (view.open && shown()) hand(blob, name);
      } });
    } catch { if (view.open) root.textContent = "Could not load project history."; }
  };
}
