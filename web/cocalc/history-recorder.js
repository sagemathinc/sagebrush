// Project copies of TimeTravel envelopes, history segment format v1. Only the entry with
// writes enabled starts a recorder. Notebook saves never wait for this queue.
const FLUSH_MS = 120_000, SEAL_MS = 300_000;
const MiB = 1024 * 1024;
const SEAL_BYTES = 64 * 1024, MAX_GZIP = 4 * MiB, MAX_JSON = 32 * MiB;
const MAX_FOLDER = 20 * MiB, MAX_FILES = 256;
const FULL = "Edit history isn't being saved to the project: disk full";
const LIMIT = "Edit history isn't being saved to the project: history folder limit reached";
const LARGE = "Edit history isn't being saved to the project: one change exceeds the segment limit";
const enc = new TextEncoder();
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (bytes) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
const ms = (e) => e?.wall ?? e?.at ?? null;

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
      s?.writes !== false && !s?.closed && !s?.paused && !["readOnly", "refused", "missing"].includes(s?.state);
  }
  // Size checks run off the editor's change stack. Activity never pushes either deadline back.
  changed() {
    if (this.closed) return;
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
    this.reset();
    this.off?.();
    this.afterSave?.();
    this.page.removeEventListener?.("pagehide", this.hide);
  }
  flush() { return this.run("flush"); }
  seal() { return this.run("seal"); }
  // The page shows another document, or the store closes: seal what this writer holds open, so it joins the chain now
  // rather than waiting as an open file no later writer seals. If the seal doesn't land, its envelopes are let go: the
  // next writer of this notebook writes them again (a reader merges by id).
  async retire() {
    if (this.closed) return;
    // (listening stops at once: the page has moved on; only what this writer already has is sealed)
    this.off?.(); this.off = null;
    this.page.removeEventListener?.("pagehide", this.hide);
    try { await this.seal(); } catch {}
    for (const e of this.open) this.queue.ids.delete(e.time);
    this.close();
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
      if (this.closed) return;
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
        if (!this.closed) this.schedule();
      }
      if (!this.closed && before !== this.notice) this.onNotice(this.notice);
    };
    return this.queue.done = this.queue.done.then(work);
  }

  fresh() {
    const found = new Map();
    for (const e of this.history.patches()) {
      if (this.queue.ids.has(e.time) || found.has(e.time)) continue;
      found.set(e.time, e.meta?.journal ? { ...e } : { ...e, author: accountOf(this.session), at: e.wall ?? this.now() });
    }
    return [...found.values()];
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
    // A transport failure may have lost just the reply. Resolve that exact write
    // before batching more edits under the same name or advancing the chain.
    if (this.uncertain) {
      const { path, size, digest, landed } = this.uncertain;
      const [v] = await this.files.versions([path]);
      if (v && !v.missing && v.size === size && (await this.files.read(path)).sha256 === digest) landed();
      this.uncertain = null;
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

  async publish(batch, bytes, sealed) {
    const name = sealed ? `seg-${ms(batch[0])}-${this.writer}-${this.seq}.json.gz` : `open-${this.writer}.json.gz`;
    const base = sealed ? null : this.openSha;
    const digest = await sha(bytes);
    const landed = () => {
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
    if (!this.dir) {
      const dir = `.local/share/sagebrush/history/v1/${await sha(enc.encode(this.path))}`;
      if (!this.available()) throw { code: "PAUSED" };
      await this.files.mkdir(dir);
      this.dir = dir;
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
      if (e?.code === "OFFLINE") this.uncertain = { path, size: bytes.length, digest, landed };
      throw e;
    }
    landed();
  }
}
