// Project copies of TimeTravel envelopes, history segment format v1. Only the entry with
// writes enabled starts a recorder. Notebook saves never wait for this queue.
const FLUSH_MS = 120_000, SEAL_MS = 300_000;
const MiB = 1024 * 1024;
const SEAL_BYTES = 64 * 1024, MAX_GZIP = 4 * MiB, MAX_JSON = 32 * MiB;
const MAX_FOLDER = 20 * MiB, MAX_FILES = 256, MAX_UNPACKED = 64 * MiB;
const FULL = "Edit history isn't being saved to the project: disk full";
const LIMIT = "Edit history isn't being saved to the project: history folder limit reached";
const LARGE = "Edit history isn't being saved to the project: one change exceeds the segment limit";
const enc = new TextEncoder();
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (bytes) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
const ms = (e) => e?.wall ?? e?.at ?? null;

// Charge even malformed files against the scan budget. Stop inflating before
// parsing if either the per-file or the remaining folder allowance runs out.
async function unpack(bytes, budget) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.length;
      budget.left -= value.length;
      if (size > MAX_JSON || budget.left < 0) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); }
}

// Copy only the two public fields, even if the session has more.
export function accountOf({ account }) {
  return { account_id: account?.account_id ?? null, name: account?.name ?? null };
}

// Writers using the same file client can see the same patch ids. Serialize their folder
// checks and remember successful writes for that client. Each chain still has its own head.
const clients = new WeakMap();
function folderQueue(files, path) {
  if (!clients.has(files)) clients.set(files, new Map());
  const folders = clients.get(files);
  if (!folders.has(path)) folders.set(path, { ids: new Set(), done: Promise.resolve() });
  return folders.get(path);
}

export class HistoryRecorder {
  constructor({ files, session, path, history, env = globalThis, store = null, onNotice = () => {} }) {
    this.files = files; this.session = session; this.path = path; this.history = history;
    this.env = env; this.store = store; this.onNotice = onNotice;
    this.writer = hex(crypto.getRandomValues(new Uint8Array(4)));
    this.seq = 0; this.prev = null; this.open = []; this.openSha = null;
    this.queue = folderQueue(files, path);
    this.notice = null; this.closed = false;
    this.page = env.page ?? globalThis;
    this.hide = () => this.seal();
    this.page.addEventListener?.("pagehide", this.hide);
    this.off = history.on(() => this.changed());
    if (history.patches().length) this.changed();
  }

  now() { return this.env.now?.() ?? Date.now(); }
  writable() {
    const s = this.store;
    return !this.closed && !this.session.lapsed && this.session.caps?.write !== false &&
      s?.writes !== false && !s?.discardingHistory && !s?.closed && !s?.paused && !s?.diskSeen?.()?.missing &&
      !["readOnly", "refused", "missing"].includes(s?.state);
  }
  // Size checks run off the editor's change stack. Activity never pushes either deadline back.
  changed() {
    if (this.closed || this.finalPatches || this.overLimit) return;
    this.schedule();
    if (this.checkTimer == null && !this.notice) this.checkTimer = this.env.setTimeout(() => {
      this.checkTimer = null;
      if (!this.notice) return this.run("size");
    }, 0);
  }
  schedule() {
    if (this.flushTimer == null) this.flushTimer = this.env.setTimeout(() => {
      this.flushTimer = null;
      return this.flush();
    }, FLUSH_MS);
    if (this.started == null) {
      this.started = this.now();
      this.sealTimer = this.env.setTimeout(() => this.seal(), SEAL_MS);
    }
  }
  reset() {
    for (const timer of [this.flushTimer, this.sealTimer, this.checkTimer]) this.env.clearTimeout(timer);
    this.started = this.flushTimer = this.sealTimer = this.checkTimer = null;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.input?.close();
    this.reset();
    this.off?.();
    this.afterSave?.();
    this.page.removeEventListener?.("pagehide", this.hide);
  }
  flush() { return this.run("flush"); }
  seal() { this.input?.flush(); return this.run("seal"); }
  hasUnsealed() { return !!this.input?.rec || this.open.length > 0 || this.fresh().length > 0; }
  // Discard supplies its existing deadline. A switch has its own save allowance.
  async waitForSave(deadline) {
    const s = this.store;
    let off, timer;
    const settled = new Promise((resolve) => {
      off = s.onState?.(() => { if ((!s.pending && !s.inflight) || !this.writable()) resolve(); });
    });
    deadline ??= new Promise((resolve) => { timer = this.env.setTimeout(resolve, this.env.retireWaitMs ?? 10_000); });
    try { await Promise.race([settled, deadline]); }
    finally { off?.(); this.env.clearTimeout(timer); }
  }
  // Stop listening at the switch. Give a coalesced or in-flight save time to
  // land before the final seal, without keeping a stuck store alive forever.
  async retire() {
    if (this.closed) return;
    if (!this.writable()) return this.close();
    this.input?.flush();
    this.input?.close();
    this.off?.(); this.off = null;
    this.page.removeEventListener?.("pagehide", this.hide);
    this.reset();
    this.finalPatches = [...this.history.patches()];
    const s = this.store;
    let sealTimer;
    try {
      if (s?.pending || s?.inflight) await this.waitForSave();
      if (this.writable() && !s?.pending && !s?.inflight) {
        const deadline = new Promise((resolve) => {
          sealTimer = this.env.setTimeout(resolve, this.env.historySealMs ?? 10_000);
        });
        await Promise.race([this.seal(), deadline]);
      }
    } finally { this.env.clearTimeout(sealTimer); this.close(); }
  }

  // Recheck priority after asynchronous compression and before any project write.
  // A pending save can span the five-second write gap. Resume as soon as it lands.
  available() {
    if (!this.writable()) return false;
    if (!this.store?.pending && !this.store?.inflight) return true;
    this.afterSave ??= this.store.onState?.(() => {
      if (this.store.pending || this.store.inflight) return;
      this.afterSave?.();
      this.afterSave = null;
      this.changed();
    });
    return false;
  }

  run(reason) {
    const work = async () => {
      if (this.closed || this.overLimit) return;
      const before = this.notice;
      if (reason === "seal") this.sealDue = true;
      try {
        // Leave the notebook's own write first in line, including a coalesced save.
        if (!this.available()) return this.schedule();
        await this.record(reason);
        this.notice = null;
      } catch (e) {
        if (e?.code === "PAUSED") { if (!this.closed) this.schedule(); return; }
        this.notice = ["DISK_FULL", "ENOSPC", "EDQUOT"].includes(e?.code) ? FULL :
          e?.code === "FOLDER_LIMIT" ? LIMIT : e?.code === "SEGMENT_LIMIT" ? LARGE :
          "Edit history couldn't be saved to the project";
        if (this.overLimit) this.reset();
        else if (!this.closed) this.schedule();
      }
      if (!this.closed && before !== this.notice) this.onNotice(this.notice);
    };
    return this.queue.done = this.queue.done.then(work);
  }

  fresh() {
    const found = new Map();
    for (const e of this.finalPatches ?? this.history.patches()) {
      if (this.queue.ids.has(e.time) || found.has(e.time)) continue;
      found.set(e.time, e.meta?.journal ? { ...e } : { ...e, author: accountOf(this.session), at: e.wall ?? this.now() });
    }
    return [...found.values()];
  }

  // A fresh file client has no knowledge of earlier writers, including their
  // open files. File versions supply the modification times absent from list.
  async seed() {
    const dir = `.local/share/sagebrush/history/v1/${await sha(enc.encode(this.path))}`;
    let entries;
    try { entries = await this.files.list(dir); }
    catch (e) { if (e?.code !== "NOT_FOUND") throw e; entries = []; }
    const candidates = entries.filter((e) => !e.isDir && !e.isSymlink && /^(seg|open)-[^/]+\.json\.gz$/.test(e.name));
    // Bound version requests even in an overfull folder. Open files have no
    // timestamp in their names, so keep them ahead of dated segments.
    if (candidates.length > 4 * MAX_FILES) {
      const first = (e) => e.name.startsWith("open-") ? Infinity : parseInt(e.name.slice(4), 10) || 0;
      candidates.sort((a, b) => first(b) - first(a));
      candidates.length = 4 * MAX_FILES;
    }
    const paths = candidates.map((e) => `${dir}/${e.name}`);
    const versions = [];
    for (let i = 0; i < paths.length; i += 64) {
      if (!this.available()) throw { code: "PAUSED" };
      versions.push(...await this.files.versions(paths.slice(i, i + 64)));
    }
    const newest = versions.filter((v) => !v.missing).sort((a, b) => Number(BigInt(b.mtime_ns) - BigInt(a.mtime_ns)));
    const budget = { left: MAX_UNPACKED };
    let remaining = MAX_FOLDER;
    for (const v of newest.slice(0, MAX_FILES)) {
      if (budget.left <= 0 || remaining <= 0) break;
      if (v.size > MAX_GZIP || v.size > remaining) continue;
      if (!this.available()) throw { code: "PAUSED" };
      let bytes;
      try { ({ bytes } = await this.files.read(v.path)); }
      catch (e) { if (e?.code === "NOT_FOUND") continue; throw e; }
      remaining -= bytes.length;
      if (bytes.length > MAX_GZIP || remaining < 0) continue;
      const data = await unpack(bytes, budget).catch(() => null);
      if (data?.format !== "sagebrush-history-segment" || data.v !== 1 || data.path !== this.path ||
          data.project_id !== this.session.projectId || !Array.isArray(data.envs)) continue;
      for (const e of data.envs) if (typeof e?.time === "string") this.queue.ids.add(e.time);
    }
    this.dir = dir;
  }

  async pack(envs, sealed) {
    const header = {
      format: "sagebrush-history-segment", v: 1, project_id: this.session.projectId,
      path: this.path, writer: this.writer,
    };
    const range = { from: ms(envs[0]), to: ms(envs.at(-1)) };
    const chain = { seq: this.seq, prev: this.prev };
    // Reserve room for the chain fields even in the open file, so it can always
    // be sealed. Stop encoding at the byte limit, even for a long initial history.
    const prefix = JSON.stringify({ ...header, ...(sealed ? chain : {}), ...range }).slice(0, -1) + ',"envs":[';
    const parts = [prefix];
    let size = enc.encode(prefix).length + 2 + (sealed ? 0 : JSON.stringify(chain).length);
    for (const e of envs) {
      const part = enc.encode((parts.length === 1 ? "" : ",") + JSON.stringify(e));
      size += part.length;
      if (size > MAX_JSON) return null;
      parts.push(part);
    }
    parts.push("]}");
    const blob = new Blob(parts);
    const gzip = blob.stream().pipeThrough(new CompressionStream("gzip"));
    const bytes = new Uint8Array(await new Response(gzip).arrayBuffer());
    return bytes.length <= MAX_GZIP ? bytes : null;
  }

  async record(reason) {
    if (!this.dir && (this.finalPatches ?? this.history.patches()).length) await this.seed();
    // A transport failure may have lost just the reply. Resolve that exact write
    // before batching more edits under the same name or advancing the chain.
    if (this.uncertain) {
      const { path, size, digest, landed, retry, created } = this.uncertain;
      const [v] = await this.files.versions([path]);
      if (v && !v.missing && v.size === size && (await this.files.read(path)).sha256 === digest) {
        landed();
        if (created) await this.checkCreated();
      } else if (retry) await retry();
      else this.uncertain = null;
    }
    let envs = this.open.concat(this.fresh());
    const due = this.sealDue || (this.started != null && this.now() - this.started >= SEAL_MS);
    let force = due, sealed = false;
    while (envs.length && (force || envs.length > this.open.length)) {
      // Split only between envelopes. Never split a prefix already durable in the open file.
      let batch = envs, bytes;
      for (;;) {
        bytes = await this.pack(batch, force);
        if (bytes && !force && bytes.length >= SEAL_BYTES) { force = true; continue; }
        if (bytes) break;
        if (batch.length <= Math.max(1, this.open.length)) throw { code: "SEGMENT_LIMIT" };
        force = true;
        batch = batch.slice(0, Math.max(this.open.length, Math.floor(batch.length / 2)));
      }
      if (!force && !sealed && reason === "size") return;
      await this.publish(batch, bytes, force);
      sealed ||= force;
      envs = envs.slice(batch.length);
      // A hard size split seals the prefix. The remainder gets its own size check.
      force = due;
    }
    this.sealDue = false;
    // Advance the chain before this CAS: a failed cleanup must never reseal those ids.
    if (this.clearOpen) {
      const newer = this.fresh();
      const bytes = await this.pack(newer, false);
      if (bytes && bytes.length < SEAL_BYTES) await this.publish(newer, bytes, false);
      else await this.publish([], await this.pack([], false), false);
    }
    if (this.closed) return;
    if (sealed || !this.open.length) this.reset();
    if (this.open.length) this.schedule();
    if (this.fresh().length) this.changed(); // edits during compression or a file call
  }

  // There is no atomic folder reservation across clients. At most one create
  // per concurrent writer can slip past the limit. Never remove a landed file.
  async checkCreated() {
    const entries = await this.files.list(this.dir);
    if (entries.length > MAX_FILES || entries.reduce((n, e) => n + e.size, 0) > MAX_FOLDER) {
      this.overLimit = true;
      throw { code: "FOLDER_LIMIT" };
    }
  }

  async publish(batch, bytes, sealed) {
    const name = sealed ? `seg-${ms(batch[0])}-${this.writer}-${this.seq}.json.gz` : `open-${this.writer}.json.gz`;
    const base = sealed ? null : this.openSha;
    const digest = await sha(bytes);
    const landed = () => {
      this.uncertain = null;
      for (const e of batch) this.queue.ids.add(e.time);
      if (sealed) {
        this.prev = digest;
        this.seq++;
        this.open = [];
        this.clearOpen = this.openSha != null;
      } else {
        this.openSha = digest;
        this.open = batch;
        this.clearOpen = false;
      }
    };
    if (!this.createdDir) {
      if (!this.available()) throw { code: "PAUSED" };
      await this.files.mkdir(this.dir);
      this.createdDir = true;
    }
    const entries = await this.files.list(this.dir);
    const size = entries.reduce((n, e) => n + (e.name === name ? 0 : e.size), 0);
    if (entries.length + (base == null ? 1 : 0) > MAX_FILES || size + bytes.length > MAX_FOLDER)
      throw { code: "FOLDER_LIMIT" };
    if (!this.available()) throw { code: "PAUSED" };
    const path = `${this.dir}/${name}`;
    try {
      if (base == null) await this.files.create(path, bytes);
      else await this.files.writeIfUnchanged(path, bytes, base);
    } catch (e) {
      if (e?.code === "OFFLINE") this.uncertain = {
        path, size: bytes.length, digest, landed, created: base == null,
        retry: sealed ? () => this.publish(batch, bytes, true) : null,
      };
      throw e;
    }
    landed();
    if (base == null) await this.checkCreated();
  }
}
