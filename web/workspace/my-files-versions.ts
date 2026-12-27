// TimeTravel's versions of My files' files, in every browser of the account (my-files.ts): this browser's own are sent to the
// drive's one place for them (tt-sender.ts, tt-drive.ts), and the pages that show TimeTravel get everyone's (tt-ask.ts).
// Only histories of the account's own files, and only while it is the one signed in here.
import type { Entry, Workspace } from "./api";
import { browserName } from "./browser-name";
import type { CloudClient } from "./cloud-client";
import type { Repo } from "./cloud-core";
import { DRIVE_FOLDER, NOT_OURS, identOf } from "./my-files-ws";
import { awayFrom } from "./signed-in";
import { IdbPatchStore } from "../notebook/stores.js";
import { answer } from "./tt-ask";
import { TtDrive, type Here } from "./tt-drive";
import { withoutHistories } from "./tt-hidden";
import { Notes, type FileNote, type Rename, type Sent } from "./tt-notes";
import { TtSender } from "./tt-sender";
import type { Side } from "./tt-carry";
import { HISTORIES, linesBy, snapBy } from "./tt-here";
import type { Line } from "./tt-logs";
import { NotNow, versionLine, type Env, type TtFile } from "./tt-store";

const AT_ONCE = 20;
const worker = () => new URL("sagebrush-tt.js", import.meta.url), linesHere = linesBy(worker);
/** Whose history a key is, of a file of this browser's: its identity and its kind; null: a place's (a host's), or no file's. */
export function ownKey(key: string): { doc: string; kind: TtFile["kind"] } | null {
  const text = /^file:(.+):text$/.exec(key), board = /^board:local:([^:]+)(:|$)/.exec(key);
  if (text) return { doc: text[1], kind: "text" };
  if (board) return { doc: board[1], kind: "board" };
  return /^[A-Za-z0-9_-]{1,64}$/.test(key) ? { doc: key, kind: "notebook" } : null;
}

export type VersionsOptions = {
  ws: Workspace; vid: string; client: CloudClient; device: string; account: string;
  open(): Promise<Repo>;
  owned(entries: Entry[]): Promise<(e: Entry) => boolean>;
  still(): boolean; sends(): boolean; ended(): Promise<void>;
  /** the last state of the drive its files here agreed with */
  agreed(): { generation: number; files: Record<string, string> } | null;
};
export class MyVersions {
  private readonly notes = new Notes();
  private readonly drive: TtDrive;
  private readonly sender: TtSender;
  private off: (() => void)[] = [];
  private pages: { shut(): void; off(): void } | null = null;
  private listed: Promise<Map<string, Here>> | null = null;
  private listedAt = 0;
  /** the files that were looked through for versions from before, and whether all of these went */
  private seen = "";
  private behind = true;
  private catching = false;
  constructor(private readonly o: VersionsOptions) {
    this.drive = new TtDrive({
      vid: o.vid, client: o.client, device: browserName(), notes: this.notes, open: o.open, files: () => this.files(), renamed: (after) => this.renamed(after),
      still: o.still, sends: o.sends, ended: o.ended, agreed: o.agreed, gather: () => this.sender.offered(),
    });
    this.sender = new TtSender({ place: this.drive, notes: this.notes, histories: HISTORIES, fileOf: (k) => this.fileOf(k), may: (e) => this.may(e), mine: o.sends,
      lines: linesHere, snapshot: snapBy(worker) });
  }
  /** `repo` as the sync has it: without the histories, and with what is to go along. */
  hide(repo: Repo): Repo { return withoutHistories(repo, this.drive.along(repo)); }
  /** This page answers for the drive's histories from now on; in the tab that syncs, this browser's are sent. */
  start() {
    this.off.push(this.o.ws.watch(() => { this.listed = null; }));
    this.pages ??= answer(this.drive, (k) => this.fileOf(k));
  }
  send() { this.sender.start(false); }
  /** The notebooks here whose saves left versions that no page has put into their histories yet (stores.js pendingHistory). */
  private async unsettled(): Promise<string[]> {
    const main = this.o.ws.main;
    if (!main?.objectStoreNames.contains("pendingHistory")) return [];
    const out: string[] = [], files = await this.files();
    await new Promise<void>((ok, no) => {
      const r = main.transaction("pendingHistory", "readonly").objectStore("pendingHistory").openKeyCursor();
      r.onsuccess = () => { const c = r.result; if (!c) return ok(); const [nb] = c.key as [string, number]; if (files.has(nb)) out.push(nb); c.continue([nb, []]); };
      r.onerror = () => no(r.error);
    });
    return out;
  }
  /** …put there now, as the page that shows one does (notebook/history.js drain: one page at a time, each version once). */
  private async settle(): Promise<void> {
    const l = await this.unsettled(), db = l.length ? await HISTORIES[0].open() : null;
    if (!db) return;
    const m: any = await import(/* @vite-ignore */ new URL("sagebrush-history.js", import.meta.url).href);
    for (const nb of l) {
      const h = new m.NotebookHistory(new IdbPatchStore(db, nb));
      try { await h.init(); await h.drain(this.o.ws.main); } finally { h.close(); }
    }
  }
  stop() { for (const f of this.off.splice(0)) f(); this.pages?.off(); this.sender.stop(); this.drive.close(); this.notes.close(); }
  /** Another account, or nobody, is signed in here: nothing of the drive is held in memory. */
  lock() { this.pages?.shut(); this.drive.lock(); }
  /** A sync ended; `moved`: at another state of the drive than the last one. */
  async synced(moved: boolean) {
    this.listed = null;
    await this.drive.synced(moved).catch((e) => { if (!(e instanceof NotNow)) throw e; });
    // (files that are the account's since: moved into My files, or back from Trash)
    const now = [...(await this.files()).keys()].sort().join(" ");
    if (now !== this.seen) { this.seen = now; this.behind = true; }
    if (!this.behind || this.catching || !this.o.sends()) return;
    this.catching = true;
    try {
      await this.settle();
      const l = await this.sender.waiting();
      this.behind = false;
      // (a few at a time: the histories of years are never all in memory, nor in one commit; nor in many small ones)
      for (let i = 0; i < l.length; i += AT_ONCE) {
        if (!this.o.sends()) { this.behind = true; return; }
        for (const k of l.slice(i, i + AT_ONCE)) this.sender.look(k);
        await this.sender.offered();
        await this.drive.some();
      }
      await this.drive.some(true);
      await this.sender.noted();
    } catch (e) { this.behind = true; throw e; } finally { this.catching = false; }
  }
  /** What was kept while another account was signed in here is noted as not to go: nothing else will tell it apart, once the
   *  others' turns are forgotten (my-files-bind.ts notePast). */
  async others(): Promise<void> { if (awayFrom(this.o.account, null)) await this.sender.leave((k) => !!ownKey(k)); }
  /** A sync wrote the drive's file at this path here (as the drive has it), or made it here (`e`). */
  async pulled(e: string | Entry) {
    if (typeof e !== "string") return this.drive.pulled(relOf(e), identOf(e), true);
    const path = e.normalize("NFC"), here = await this.o.ws.stat("/" + path);
    let doc = here && here.kind !== "folder" ? identOf(here) : undefined;
    // (a name written another way here)
    if (doc === undefined) { this.listed = null; doc = [...(await this.files())].find(([, f]) => f.path === path)?.[0]; }
    if (doc !== undefined) await this.drive.pulled(path, doc, false);
  }

  /** The files here that go to the drive, by identity. */
  private files(): Promise<Map<string, Here>> {
    // (whose a new file is may be known a moment after it's made, which no change of the list tells)
    if (Date.now() - this.listedAt > 2000) { this.listed = null; this.listedAt = Date.now(); }
    return (this.listed ??= (async () => {
      const { ws, account } = this.o, entries = await ws.list("/", { recursive: true }), ours = await this.o.owned(entries), away = awayFrom(account, null);
      return new Map(entries.filter((e) => e.kind !== "folder" && !e.trashed && !e.remote && !e.missing && ours(e) && !DRIVE_FOLDER.test(relOf(e)) && !NOT_OURS.test(relOf(e)) && !(away && awayFrom(account, e.updated)))
        .map((e) => [identOf(e), { path: relOf(e) }]));
    })().catch((e) => { this.listed = null; throw e; }));
  }
  private async fileOf(key: string): Promise<TtFile | null> {
    const k = ownKey(key), here = k && (await this.files()).get(k.doc);
    return here ? { path: here.path, kind: k!.kind, doc: k!.doc } : null;
  }
  private may(e: Env): boolean { return typeof e.wall !== "number" || !awayFrom(this.o.account, e.wall); }
  private async renamed(after: number | null): Promise<{ last: number; l: Rename[] }> {
    const { ws } = this.o;
    if (after === null) return { l: [], last: await new Promise<number>((ok, no) => { const r = ws.ws.transaction("ops", "readonly").objectStore("ops").openKeyCursor(null, "prev"); r.onsuccess = () => ok(Number(r.result?.key ?? 0)); r.onerror = () => no(r.error); }) };
    const ops = await ws.ops(after), rel = (p: string) => p.slice(1).normalize("NFC");
    return { last: ops.reduce((n, x) => Math.max(n, x.seq ?? 0), after), l: ops.filter((x) => x.op === "rename" && x.kind === "folder" && x.to && x.seq !== undefined).map((x) => ({ seq: x.seq!, path: rel(x.path), to: rel(x.to!) })) };
  }

  /** My files as a volume that files come from or go to (tt-carry.ts). */
  side(): Side {
    const docOf = async (path: string) => { this.listed = null; const rel = path.slice(1).normalize("NFC"); for (const [doc, f] of await this.files()) if (f.path === rel) return doc; return null; };
    const drive = this.drive;
    return {
      // (sent at once, rather than with the next push of files: a move waits for it)
      place: { id: drive.id, read: (f) => drive.read(f), moved: (l) => drive.moved(l), close() {},
        // (none of it was typed here: it is this file's, whatever it was before)
        add: (f, l, o) => { const went = drive.add(f, l, { ...o, cut: Infinity }); setTimeout(() => void drive.now(true).catch((e) => console.warn("history:", e)), 200); return went; } },
      file: async (path, kind) => { const doc = await docOf(path); return doc ? { path: path.slice(1).normalize("NFC"), kind, doc } : null; },
      own: async (path) => { const doc = await docOf(path); return doc ? this.ownOf(doc) : []; },
      // (its identity here, which it keeps in the Trash too, and its history in the drive)
      mark: async (path, kind) => { const doc = await docOf(path); return doc && JSON.stringify([doc, await drive.idOf({ path: path.slice(1).normalize("NFC"), kind, doc }).catch(() => null)]); },
      marked: async (mark) => {
        const [doc, h] = JSON.parse(mark) as [string, string | null], id = h ?? (await this.notes.get<FileNote>("file", drive.id, doc))?.h;
        return { files: id ? await drive.byId(id) : null, own: await this.ownOf(doc) };
      },
      there: async (path) => { const e = await this.o.ws.stat(path); return !!e && !e.trashed; },
    };
  }
  /** A file's versions that are in this browser, but for another account's. */
  private async ownOf(doc: string): Promise<Line[]> {
    if (!this.o.still()) throw new NotNow("gone");
    const out: Line[] = [], its = new Map<string, Env[]>();
    // (what its last saves left beside it too)
    await this.settle().catch((e) => console.warn("history:", e));
    for (const h of HISTORIES) {
      const st = (await h.open())?.transaction("history", "readonly").objectStore("history");
      // (a board's may have more after its identity: ";" comes after ":")
      for (const [key, end] of st ? [[doc, doc], [`file:${doc}:text`, `file:${doc}:text`], [`board:local:${doc}`, `board:local:${doc};`]] : []) {
        const rows = await new Promise<{ nb: string; env?: Env }[]>((ok, no) => { const r = st!.getAll(IDBKeyRange.bound([key, ""], [end, []], false, true)); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
        for (const { nb, env } of rows) if (typeof env?.time === "string") its.set(nb, [...(its.get(nb) ?? []), env]);
      }
    }
    // (another account's, made while it was signed in here, stay; and those of another file whose place this one took)
    for (const [nb, all] of its) {
      const sent = await this.notes.get<Sent>("sent", this.drive.id, nb), stay = new Set(sent?.left), other = all.map((e) => e.time).filter((t) => t <= (sent?.cut ?? ""));
      for (const e of all) if (!this.may(e)) stay.add(e.time);
      const go = all.filter((e) => !stay.has(e.time) && !other.includes(e.time));
      out.push(...(stay.size || other.length ? (await linesHere(ownKey(nb)!.kind, all, go, 0, [...stay], other)).lines : go.map(versionLine)));
    }
    return out;
  }
  /** Everything here that the drive wasn't seen to have sent now, `ms` at most (before a sign-out). */
  async flush(ms: number): Promise<void> {
    this.listed = null;
    const end = new Promise<void>((r) => setTimeout(r, ms));
    await Promise.race([this.settle().catch((e) => console.warn("history:", e)), end]);
    for (const k of await this.sender.waiting()) this.sender.look(k);
    await Promise.race([this.sender.offered(), end]);
    await Promise.race([this.drive.now().catch((e) => console.warn("history:", e)), end]);
    // (noted once it is said to be there)
    await Promise.race([this.sender.noted(), end]);
  }
  /** The files here with versions the drive wasn't seen to have, by path as the drive has it: they are only here. */
  async waiting(): Promise<string[]> {
    this.listed = null;
    const out = new Set<string>();
    for (const k of [...(await this.unsettled()), ...(await this.sender.waiting(true))]) { const f = await this.fileOf(k); if (f) out.add(f.path); }
    return [...out].sort();
  }
  /** What is noted of files that aren't here any more goes, their paths with it. */
  async wiped(): Promise<void> {
    const { ws } = this.o, here = new Set([...(await ws.list("/", { recursive: true })), ...(await ws.list("/.Trash", { recursive: true }).catch(() => []))].map((e) => identOf(e)));
    for (const doc of (await this.notes.all<FileNote>("file", this.drive.id)).keys()) if (!here.has(doc)) await this.notes.drop("file", this.drive.id, doc);
    for (const k of (await this.notes.all<Sent>("sent", this.drive.id)).keys()) if (!here.has(ownKey(k)?.doc ?? "")) await this.notes.drop("sent", this.drive.id, k);
  }
}
const relOf = (e: Pick<Entry, "path">) => e.path.slice(1).normalize("NFC");
