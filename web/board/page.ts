// The board page (web/board/index.html): sagebrush.space as a board's host
// (mount.ts).  /board/?doc=URL shows a board document (web/board/doc.ts);
// /board/ alone, Sagebrush's own architecture (examples/sagebrush.board.json);
// ?mermaid=TEXT, a Mermaid flowchart; an exported file (export.ts), the
// document it carries; ?items=N&strokes=N, a synthetic board for the
// benchmark (bench.mjs, window.boardBench).  A document's tour steps through
// its items with ← and →, and #N in the address is step N; #p2 is page 2,
// #p2-3 its step 3.
//
// What this host gives the board:
// - store: the document from the address (or the file), and this browser's
//   edits of it, kept in localStorage per source until Revert;
// - images: pictures as workspace files, or in this browser's IndexedDB (images.ts);
// - outputs: slow code items' outputs, kept between visits (outcache.ts);
// - code: the notebook's engine (code.ts), Python in the runner, an
//   opaque-origin sandboxed frame (?runner=0 on a loopback host: a plain worker);
// - math: KaTeX (sagebrush-math.js, or an exported file's own copy);
// - history: TimeTravel's versions in this browser's IndexedDB (history.ts,
//   patchflow from sagebrush-history.js);
// - the address's hash, the page's title, the examples, Download as HTML.
// An exported file has no code engine (its code shows, and a notice says it
// doesn't run), no TimeTravel and no examples.
//
// window.sagebrush.board is the API for an agent driving the page (in the
// shared browser, say): load(doc), focus(ids), step(n), snapshot(), run(),
// outputs(), versions(), version(i); window.board is the board itself.
//
// The workspace (web/workspace/, design/workspace-files.md): boards made
// here are documents of this browser's workspace, `/<title>.board.json`,
// kept in its IndexedDB under their ids (which the address still names,
// ?doc=local:ID, until routing by path comes).  At load, what this browser
// kept before (boards in localStorage) is brought in (migrate: nothing
// deleted).  Each save is also written at once to localStorage as pending
// (`sagebrush-workspace-pending:ID`) until the workspace has it, so a page
// closed mid-write loses nothing: the next load takes the pending copy.
// Where the workspace can't be opened, boards are kept in localStorage as
// before.  window.sagebrush.workspace is the workspace as an agent sees it
// (§8.2), its changes credited to agent:page.
import { notebookPage } from "../notebook-page";
import { synthetic } from "./board";
import { termKeep } from "../shell/term-keep.ts";
import { ITEM_MODES, anyCode, carryFields, cleanDoc, formatError, isBoard, type BoardDoc, type BoardMode } from "./doc";
import { FallbackKernel, fallbackMenus } from "../notebook/fallback-kernel.js";
import { BoardCode, siteEngine } from "./code";
import { createRunnerPill } from "../notebook/runner-pill.js";
import { RUNNER_BROWSER } from "../notebook/runner-browser.js";
import { OWN_ENGINE, chooseEngine, engineFromParent, fileEngine, publicLatestEngine, EngineRecovery } from "./engine";
import { IdbOutputCache, MemoryOutputCache, carriedOutputs } from "./outcache";
import { boardFromText, fromMermaid } from "./mermaid";
import { localFollow } from "./local-follow";
import { embedded, engineRef, exportHtml, fileOutputs } from "./export";
import { Written } from "./written";
import { explainRefusedPictures } from "./refused";
import { Images, keepHere } from "./images";
import { boardPictureFiles, copyBoardPictures, filePictureNames } from "../workspace/board-pictures";
import { BoardHistory, type HistoryModule } from "./history";
import { BoardRecordStore, boardKind, journalId } from "./journal";
import { canon, boardMerge3 } from "./merge";
// (a TimeTravel version's merge (history.ts recordInto): the journal's ledger, no deadline, the same on every device)
const pageMerge = (base: any[], head: any[], local: any[]) => boardMerge3(base, head, local, { work: 2_000_000 });
import { takeIn } from "./take";
import { readTypedCode, withTypedCode, type SavedIn, type TypedCode } from "./typed-code";
import { joinLeft, type LeftOpen } from "./open";
import { mountBoard, type BoardHost, type BoardTimeTravel, type FromElsewhere } from "./mount";
import { DOC_INDEX, prepareIndex, type DocEntry } from "../docsearch";
import { keepOffline } from "../keep-offline";
import { answerChannel, type AnswerChannel } from "./channel";
import { EditChannel, EDIT_BOUNDS, inlinePictures, utf8Length, type Kept } from "./edit-channel";
import { PictureChannel, byReference } from "./edit-pictures";
import { setSaveGate, IdbPatchStore, openBoardHistoryDb, openHistoryDb, openBlobDb, onHistoryRefused, HISTORY_STOPPED } from "../notebook/stores.js";
// (each from its own module, never the workspace barrel: the barrel re-exports the sync client by value, which
// would keep it in the frame's and exports' build without sync)
import { Workspace, LIMITS, registerJournalWriter, stripBoard, type BoardWrote, type Entry } from "../workspace/api";
import { migrate } from "../workspace/migrate";
import { filesLocked, LOCKED_WHY, othersHere, OTHERS_WHY } from "../workspace/signed-in";
import { filesToggle } from "../workspace/files-toggle";
import { backToAgentsTab } from "../workspace/mode-switch";
import { filesResize } from "../workspace/resize";
import { freePath, nameOf, parentOf, splitExt, safeName } from "../workspace/paths";
import { startMigrator } from "../workspace/migrator";
import { showReloadNotice, showLossNotice, showBusyNotice, hideBusyNotice, showStaleNotice, showHistoryNotice } from "../workspace/notice";
// (TimeTravel not keeping up while another tab holds the workspace's lock: said, notebook/stores.js HISTORY_BACKLOG;
// that it stopped in this tab, at the journal's activation: at the top with Reload, kept until then, which no busy
// notice (a deletion's progress, its end) replaces or hides: board's N2 on 7e4ddd5b)
onHistoryRefused((m: string) => showHistoryNotice(m, HISTORY_STOPPED));
import { uploadFiles, openableAsFile, blobHead, convertCopy, MystNotebookError, pauseBoard, unpause, carryNotice, takeNotice, type DocKind } from "../workspace/upload";
import { mayRun, testSwitch, gateHere, isShippedExample } from "./capability";
import { readBundle, keepBundle } from "../notebook/bundle.js";
import { openFilesDialog, recentOpened, recentLabel, recordOpened } from "../workspace/fileopen";
import { langOf } from "../code/langs";
import { codeUrl } from "../code/url";
import { openGallery } from "../examples/open";
import { mountBrowser } from "../workspace/browser";
import { followFiles, mountAccount } from "../workspace/account";
import { mountAgentPairing } from "../workspace/agent-ui";
import { pairLink } from "../workspace/pair-link";
import { handOver } from "../workspace/pair-handoff";
import * as gitBranches from "../workspace/git-branch";
import { openReviewDialog, showWhenBranches } from "../workspace/review/open-dialog";
import { SyncOwner } from "../workspace/sync-owner";
import { DocSync } from "../workspace/doc-sync";
import { pageDocKeys } from "../workspace/doc-keys";
import { answerPresence, TAB } from "../shell/presence";
import { docSyncAllowed, followDocSync, docSyncChannel } from "../workspace/doc-sync-switch";
// (the frame other sites embed and exported boards: built with __SB_NO_SYNC__, so no sync owner, and with it no
// client, is in that copy of the page: web/build.ts)
declare const __SB_NO_SYNC__: boolean | undefined;
const NO_SYNC = typeof __SB_NO_SYNC__ !== "undefined" && __SB_NO_SYNC__;
// (the examples this build ships, each file's SHA-256 by its name: web/build.ts; none in a build that doesn't list them)
declare const __SB_SHIPPED_BOARDS__: Record<string, string> | undefined;
const SHIPPED: Record<string, string> = typeof __SB_SHIPPED_BOARDS__ !== "undefined" ? __SB_SHIPPED_BOARDS__ : {};
import { within } from "./idb-open";
declare const __SB_TEX_EDITOR__: boolean;
import { modeOf, modeKey, rememberMode } from "../doc-mode";
import { tauri } from "../tauri-ipc";
import { exact } from "../shell/exact";
import { fetchEditor } from "../mdedit/option";

// (the site's own page, also beside a chat; an exported file may be on any site, and a frame has no worker. First of all,
//  for the page may be closed while its document is still being read)
if (!embedded() && /^\/board\/(index\.html)?$/.test(location.pathname)) keepOffline("/board/");
// (the app's IPC: the desktop app has no window.__TAURI__ global, web/tauri-ipc.ts)
const TAURI = tauri();
// (this build's boards work under an active journal (plan-sync-slice2-client r4 §2, option (ii) of Oct 27): a
// board's value is still saved as before, through Workspace.write, and its TimeTravel by a store that follows the
// fence's phase ({followPhase}), so the journal's activation doesn't stop them; a board page from before this build
// is still refused by the fences.  Boards' own journal (T1/T2), for a page loaded once the journal is active, is
// journal.ts's: `journalOn` below)
registerJournalWriter("boards");

const q = new URLSearchParams(location.search);

// (an agent's pairing link to the board page with nothing else in the address, as sagebrush-mcp prints it: the person
// pairs on the notebook page instead, which opens what the agent makes in place, so the pairing stays (decided Nov 18
// 2026). A link with a board in it (?doc=, ?agents, …) or a hash, a board saved as a file and the desktop app are as before)
{
  const link = pairLink();
  // (only the bare form, nothing else in the address, its hash included; the code handed over within this tab, never in
  //  the next URL (pair-handoff.ts); if it can't be stored, the person pairs here, as before)
  if (link && !location.search && !location.hash && !embedded() && !TAURI && handOver(link)) {
    location.replace(new URL("../", import.meta.url).href);
    await new Promise(() => {});
  }
}

// Boards made here (New board, Duplicate, and the notebook's New whiteboard
// and Whiteboard) are each a board of their own, `?doc=local:ID`, kept in
// this browser as the edits of the others are, and listed (their title,
// language and when last written) so that the notebook's Whiteboard opens
// its language's latest: `?recent=MODE` (or a new one, if there is none);
// `?new=MODE`, a new one.
// (while this browser's files are closed here, another account's or nobody's turn: what is made or changed then is kept
// apart, as the notebook page's is, for the next page that has the files open brings the others in as theirs (migrate.ts))
const APART = filesLocked(), KEPT_AS = APART ? "sagebrush-signed-out-board:" : "sagebrush-board:";
const LOCAL_LIST = APART ? "sagebrush-signed-out-boards" : "sagebrush-boards", MODES: readonly string[] = ITEM_MODES;
// (the list's bounds: its newest records, each title cut, HARD-7F9-2)
const LOCAL_MAX = 200, TITLE_MAX = 200;
// (why nothing is kept: said, and no board presented as kept, HARD-7F9-1)
const STORAGE_REFUSED = "this browser's storage for this site is full, or turned off";
type LocalBoard = { id: string; title: string; mode: string; at: number };
const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const localKey = (id: string) => KEPT_AS + "local:" + id;
// (the list as found: each record checked, its title cut, one record an id
// (its newest), none from the future, the newest LOCAL_MAX, newest first)
function localBoards(): LocalBoard[] {
  let l: unknown;
  try { l = JSON.parse(localStorage.getItem(LOCAL_LIST) ?? "[]"); } catch { return []; }
  if (!Array.isArray(l)) return [];
  const soon = Date.now() + 864e5, byId = new Map<string, LocalBoard>();
  for (const b of l) {
    if (!b || typeof b !== "object" || typeof b.id !== "string" || !/^[0-9a-f]{12}$/.test(b.id) || !MODES.includes(b.mode) || typeof b.at !== "number" || !Number.isFinite(b.at) || b.at < 0 || b.at > soon) continue;
    const r = { id: b.id, title: typeof b.title === "string" ? b.title.slice(0, TITLE_MAX) : "", mode: b.mode, at: b.at };
    const was = byId.get(r.id);
    if (!was || was.at < r.at) byId.set(r.id, r);
  }
  return [...byId.values()].sort((x, y) => y.at - x.at).slice(0, LOCAL_MAX);
}
const writeList = (l: LocalBoard[]) => { try { localStorage.setItem(LOCAL_LIST, JSON.stringify(l.slice(0, LOCAL_MAX))); return true; } catch { return false; } };
/** This board listed as written now (false: storage refused it) */
function listLocal(id: string, d: BoardDoc): boolean {
  const l = localBoards().filter((b) => b.id !== id);
  l.unshift({ id, title: String(d.title ?? "").slice(0, TITLE_MAX), mode: d.mode ?? "python", at: Date.now() });
  return writeList(l);
}
// (a board of this browser's, as kept: null if it is gone or not a board)
function localDoc(id: string): BoardDoc | null {
  try {
    const d = JSON.parse(localStorage.getItem(localKey(id)) ?? "null");
    return isBoard(d) ? d : null;
  } catch {
    return null;
  }
}
/** A new board of this browser's, written, listed, and read back as written:
 * its id; null if storage refused any of it (and nothing of it left).
 * `here`: marked as written here (as makeInWorkspace's: a copy no more
 * than what it copies, CORR-30D-1). */
function makeLocal(d: BoardDoc, here = true): string | null {
  const id = hex(6), key = localKey(id), text = JSON.stringify(d);
  try {
    localStorage.setItem(key, text);
    if (here) localStorage.setItem(key + "#here", "1");
    if (localStorage.getItem(key) !== text || !listLocal(id, d) || !localBoards().some((b) => b.id === id)) throw new Error(STORAGE_REFUSED);
    return id;
  } catch {
    try {
      localStorage.removeItem(key);
      localStorage.removeItem(key + "#here");
    } catch {}
    return null;
  }
}
// (the newest board of this language that is there: records of boards gone
// or not boards dropped, of another language now put right, HARD-7F9-2)
function latestLocal(mode: string): string | null {
  const l = localBoards();
  let changed = false, found: string | null = null;
  for (const b of [...l]) {
    const d = localDoc(b.id);
    if (!d) {
      l.splice(l.indexOf(b), 1);
      changed = true;
    } else if ((d.mode ?? "python") !== b.mode) {
      b.mode = d.mode ?? "python";
      changed = true;
    }
    if (d && !found && b.mode === mode) found = b.id;
  }
  if (changed) writeList(l);
  return found;
}
const blankBoard = (mode: string): BoardDoc => ({ title: "Untitled board", ...(mode !== "python" ? { mode: mode as BoardDoc["mode"] } : {}), seed: hex(32), nodes: [] });
// (?workspace=0, on a loopback host only (tests of the fallback, as ?runner=0): boards kept in localStorage as before)
const noWorkspace = q.get("workspace") === "0" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const localUrl = (id: string) => location.pathname + "?doc=local:" + id + (noWorkspace ? "&workspace=0" : "");
// This browser's workspace, what was kept before brought in (a page that
// keeps nothing, an exported file, a frame or the benchmark: none); none,
// where storage can't be opened in time (boards kept in localStorage as
// before)
// (one owner: a workspace that opens after the page gave up on it is closed
// unused, and the page keeps boards as before for this visit: LIMIT-12C-3)
let wsAbandoned = false;
const ws: Workspace | null = embedded() || q.has("items") || q.has("strokes") || noWorkspace ? null : await within(Workspace.open().then(async (w) => {
  try { await migrate(w, localStorage, { proceed: () => !wsAbandoned }); } catch (e) { console.warn("workspace: bringing in what was kept before:", e); }
  if (wsAbandoned) {
    w.close();
    return null;
  }
  return w;
}).catch((e) => {
  console.warn("workspace:", e);
  // (the workspace can't be opened: said, never taken for a first visit)
  showLossNotice({ durability: { state: (e as { code?: string })?.code === "locked" ? "locked" : "unknown", why: String((e as Error)?.message ?? e) } });
  return null;
}), 5000, null);
if (!ws) wsAbandoned = true;
// (the desktop app: its files are on disk, this workspace their copy for this launch; web/workspace/disk-mirror.ts:
// a quit or a page left waits for them to be on disk, and a disk that can't be read leaves nothing to edit here)
const desktopApp = !!ws && !!TAURI && (window as any).__SB_DESKTOP_APP__ === true;
const desktopModule = () => import(new URL("../sagebrush-desktop.js", location.href).href);
let diskMirror: any = null;
if (desktopApp) {
  const invoke = (c: string, a?: any, o?: any) => TAURI!.core.invoke(c, a, o);
  try { diskMirror = await (await desktopModule()).diskWorkspace(ws, invoke); } catch (e) {
    console.warn("disk workspace:", e);
    const shade = Object.assign(document.createElement("div"), { id: "sb-disk-blocked", role: "alertdialog" });
    shade.style.cssText = "position:fixed;inset:0;z-index:2147483002;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font:15px system-ui,sans-serif";
    const box = Object.assign(document.createElement("div"), { textContent: `Sagebrush couldn't open its folder of your files (${(e as Error)?.message ?? e}). Nothing you do now would be kept, so editing is off. Quit Sagebrush and open it again.` });
    box.style.cssText = "background:#fff;color:#222;padding:16px 20px;border-radius:8px;max-width:32em";
    shade.append(box);
    document.body.append(shade);
  }
  void desktopModule().then((d) => d.drainOnQuit({ mirror: () => diskMirror, invoke, listen: (ev: string, f: () => void) => TAURI!.event.listen(ev, f), freeze: () => document.body.setAttribute("inert", ""), flushEditor: () => wsFlush() })).catch((e) => console.warn("quit:", e));
}
// (the desktop app: the folder its workspace is kept in, for the Storage panel to say (#1539))
let boardWsFolder: string | undefined;
if (desktopApp) TAURI!.core.invoke("disk_where").then((p: unknown) => { if (typeof p === "string") boardWsFolder = p; }, () => {});
/** To `url`, once this page's changes are on disk (the desktop app; elsewhere at once). */
async function leaveTo(url: string) {
  if (diskMirror && !(await (await desktopModule()).beforeLeave(diskMirror, () => wsFlush()))) return;
  location.assign(url);
}
// (a newer page upgraded the workspace: said, with Reload; and its files moved beside the index, a little at a time)
if (ws) {
  ws.onClosed(() => showReloadNotice());
  if (ws.closed) showReloadNotice();
  // (this browser's copy of the workspace lost, or missing changes: said, with the person's choices; nothing written
  // until then; said again when that changes, another tab's say)
  showLossNotice(ws);
  ws.onDurability(() => showLossNotice(ws!));
  // (a long deletion of old versions: said as it goes, so it never looks stuck)
  ws.onDeleting((done) => (done < 1 ? showBusyNotice(`Deleting old versions… ${Math.floor(done * 100)}%`) : hideBusyNotice()));
  // (old copies that cleanups keep leaving: said, closable, as the last full cleanup found them)
  void showStaleNotice(ws);
  ws.onStaleStuck(() => void showStaleNotice(ws!));
  void startMigrator(ws);
  // (sync, step 5: the page's sync owner; it runs a client only while this browser's sync is on, for the account
  // signed in: nothing at all otherwise)
  if (!NO_SYNC) SyncOwner.of(ws).start();
  // (the switch for notebooks' contents (workspace/doc-sync-switch.ts): the account connection is whichever tab holds
  // it, this one's too, so this page's carries notebooks once the notebook page turned the switch on (the correctness review's DEVSW-1);
  // behind the same gate, evaluated here on every load (DEV's or PROD's origin, or a self-hosted site whose own server
  // states this origin).  Boards' own contents never: DocSync carries only notebooks)
  if (!NO_SYNC) void docSyncHere(ws).catch((e) => console.warn("sync: notebooks on this page's connection:", e));
}
async function docSyncHere(w: Workspace) {
  const owner = SyncOwner.of(w);
  const allowed = await docSyncAllowed({ origin: location.origin, fetch: globalThis.fetch.bind(globalThis), clientRunning: () => owner.clientRunning() });
  if (!allowed) return;
  await followDocSync({
    // (a document's changes stored from another device: its Files entry's last-modified time, here too; and the
    // account's end-to-end keys, read now, from the client the owner started (workspace/doc-keys.ts))
    makeDocs: () => new DocSync({ onPage: (p) => void ws?.touch(p.doc, p.at).catch(() => {}), keys: pageDocKeys(owner) }),
    makeChannel: () => (typeof BroadcastChannel === "function" ? new BroadcastChannel(docSyncChannel(w.ws.name)) : null),
    journalActive: () => w.journalActive(),
    setDocs: (docs) => owner.setDocs(docs),
    warn: (...a) => console.warn(...a),
  });
}
const PENDING = "sagebrush-workspace-pending:", PENDING_UNREAD = "sagebrush-workspace-pending-unread:";
/** What a page of a board left as it ended (keepAtOnce), by the board and the page: the board there, what that was made from
 * and what was open on it (open.ts). */
const LEFT = "sagebrush-board-left:";
/** A board's title typed here, by its id, until its file is renamed to follow. */
const RETITLED = "sagebrush-board-retitled:";
/** Code being typed in an item, not in its board yet (typed-code.ts), by the board and the page it is typed in. */
const TYPED = "sagebrush-board-typed:";
/** The largest save journaled as pending (characters of JSON): a larger board is kept by the workspace alone, and a pending value larger than this isn't ours to parse (LIMIT-12C-4). */
const PENDING_MAX = 8 * 2 ** 20;
/** A new board in the workspace, `/<title>.board.json` (the first free name): its id.
 * `here`: marked as written here, its notes' remote pictures shown at once
 * (SEC-89C-3); a board made blank here is, and a copy is as trusted as what
 * it copies: a copy the page makes by itself (a conflict's, a closed
 * page's changes) never more (CORR-30D-1). */
/** (`as`: its provenance (design/capabilities.md §6): `person`, made by the person here (New board, a first
 * visit's blank board); `copyOf`, a copy of that board, its provenance; else made from elsewhere) */
async function makeInWorkspace(w: Workspace, d: BoardDoc, here: boolean, signal?: AbortSignal, as: { person?: true; copyOf?: string; said?: string } = {}): Promise<string> {
  const top = new Set((await w.list("/")).map((e) => e.path));
  const p = freePath("/", safeTitle(d.title), ".board.json", (x) => top.has(x));
  if (!p) throw new Error("no free name for a new board");
  const opts = { content: d, mode: d.mode ?? "python", signal };
  const src = as.copyOf ? await w.pathOf("board", as.copyOf).then((q) => (q ? w.stat(q) : undefined)).catch(() => undefined) : undefined;
  const e = as.person ? await w.createByPerson(p, opts) : src ? await w.createCopyOf(src, p, opts) : await w.create(p, opts);
  // (a copy's pictures: copied to its own folder, made as the copy was)
  // (one that can't be copied as a file is kept in this browser, which the copy shows it from; one neither copied nor
  // kept, the person is told about before the copy opens: `said`, what the copy is called to them)
  if (as.copyOf && e.ref && d.images) {
    const lost = await copyBoardPictures(w, as.copyOf, e.ref, filePictureNames(d.images), (q, content) => (src ? w.createCopyOf(src, q, { content }) : w.create(q, { content })), keepHere);
    if (lost.length) {
      const n = lost.length === 1 ? "one of its pictures" : `${lost.length} of its pictures`;
      if (as.said) alert(`${as.said} is made, but without ${n}: they couldn't be copied into its folder or kept in this browser, so it shows them as missing.`);
      else console.warn(`board copy ${e.ref}: ${lost.length} picture(s) not copied`);
    }
  }
  if (here) try { localStorage.setItem(hereKey(e.ref!), "1"); } catch {}
  return e.ref!;
}
const hereKey = (id: string) => KEPT_AS + "local:" + id + "#here";
const isHere = (key: string) => { try { return localStorage.getItem(key) === "1"; } catch { return false; } };
const safeTitle = (t: unknown) => String(t ?? "").replace(/[\/\u0000-\u001f\u007f]/g, "-").trim().slice(0, 200).trim() || "Untitled board";
/** The workspace's latest board in this language (not in Trash, not missing): its id. */
async function latestInWorkspace(w: Workspace, mode: string): Promise<string | null> {
  const boards = (await w.list("/", { recursive: true })).filter((e) => e.kind === "board" && !e.missing && (e.mode ?? "python") === mode);
  boards.sort((a, b) => b.updated - a.updated);
  return boards[0]?.ref ?? null;
}
// ?new=MODE and ?recent=MODE: one of them says both what and in which
// language: new if it is there, else recent; the first value of either
// (CORR-7F9-3).  A new board storage refused: shown, as not kept, the
// address as it was (a reload tries again)
let unsaved: string | null = null;
{
  const made = q.getAll("new"), recent = !made.length, asked = (recent ? q.getAll("recent") : made)[0];
  if (asked !== undefined && !embedded()) {
    const mode = MODES.includes(asked) ? asked : "python";
    // (a notebook's language that boards don't have: the board is Python's, said on it)
    const other = ({ r: "R", octave: "MATLAB (GNU Octave)" } as Record<string, string>)[asked];
    if (other) carryNotice(`Boards don't run ${other}. This board is in Python; choose another language from its menu.`);
    let id: string | null = null;
    if (ws) {
      try { id = (recent ? await latestInWorkspace(ws, mode) : null) ?? (await makeInWorkspace(ws, blankBoard(mode), true, undefined, { person: true })); } catch (e) { console.warn("workspace:", e); }
    } else id = (recent ? latestLocal(mode) : null) ?? makeLocal(blankBoard(mode));
    if (id) {
      q.delete("new");
      q.delete("recent");
      q.set("doc", "local:" + id);
      history.replaceState(null, "", location.pathname + "?" + q.toString().replace("local%3A", "local:") + location.hash);
    } else unsaved = mode;
  }
}
// (what a conversion said (what it left out), for the board made from it:
// shown when that board opens, once; this tab only)
const CONVERTED = "sagebrush-board-converted:";
function convertedAsBoard(w: Workspace, e: Entry, mode: string): Promise<Entry> {
  let note = "";
  return convertCopy(w, e, "board", { maxBytes: LIMITS.maxBoardBytes, mode, asBoard: (name, text) => boardFromText(text, name, (md) => { note = md; }) }).then((made) => {
    if (note) try { sessionStorage.setItem(CONVERTED + made.ref, note); } catch {}
    // (made from a file the person brought in: its code waits for them)
    pauseBoard(made.ref!);
    return made;
  });
}
function takeConverted(id: string): string {
  try { const md = sessionStorage.getItem(CONVERTED + id) ?? ""; sessionStorage.removeItem(CONVERTED + id); return md; } catch { return ""; }
}
// ?openas=PATH&fid=FID: a data file opened as a board from the notebook
// page or the file browser (design §3, workspace/upload.ts): its converted
// copy, made beside it, opened, the file left as it is; one replaced
// meanwhile (another fid), or that isn't a board, said, nothing made
let openAsFailed = "";
// (a Jupytext MyST .md sent here (agents-ui's N-2): its notice offers the notebook page, by a link focused once shown)
let offerNotebook = false;
// the notebook page's address that opens a workspace file as a notebook (index.html ?openas)
const asNotebook = (e: { path: string; fid: string }) => "/?openas=" + encodeURIComponent(e.path) + "&fid=" + encodeURIComponent(e.fid);
// (a name as Markdown text: its marks escaped)
const mdText = (t: string) => t.replace(/[\\`*_[\]()<>#!|~]/g, "\\$&");
{
  const at = q.get("openas"), fid = q.get("fid");
  if (at !== null && !embedded()) {
    q.delete("openas");
    q.delete("fid");
    try {
      if (!ws) throw new Error("your files aren't open in this browser");
      const e = await ws.stat(at);
      if (!e || e.kind !== "file" || e.fid !== fid) throw new Error(`"${at}" isn't there any more`);
      const made = await convertedAsBoard(ws, e, "python");
      q.set("doc", "local:" + made.ref);
    } catch (err) {
      if (err instanceof MystNotebookError && fid !== null) {
        openAsFailed = `**"${mdText(nameOf(at))}" is a Jupytext MyST notebook,** so no board was made from it. [Open it as a notebook](<${asNotebook({ path: at, fid })}>)`;
        offerNotebook = true;
      } else openAsFailed = `**"${nameOf(at)}" couldn't be opened as a board:** ${String((err as Error)?.message ?? err)}`;
    }
    history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q.toString().replace("local%3A", "local:") : "") + location.hash);
  }
}
// (the corpus boards renamed to .board.json, Nov 7 2026: an old address opens the new file, and this browser's edits
// and history of it stay where they were, under the old name)
const RENAMED: Record<string, string> = Object.fromEntries(["live", "sagebrush", "primes", "museum-tour", "polynomials"]
  .map((n) => ["examples/" + n + ".json", "examples/" + n + ".board.json"]).concat([["examples/mermaid.md", "examples/mermaid.board.json"]]));
if (Object.hasOwn(RENAMED, q.get("doc") ?? "")) { q.set("doc", RENAMED[q.get("doc")!]); history.replaceState(null, "", location.pathname + "?" + q.toString() + location.hash); }
// (?mermaid=TEXT: a flowchart given in the address; an exported file, its own)
const source = unsaved ? "unsaved:" + unsaved : embedded() ? "embedded:" + location.pathname : q.get("doc") ?? (q.has("mermaid") ? "mermaid:" + q.get("mermaid") : "examples/sagebrush.board.json");
const storeName = Object.keys(RENAMED).find((o) => RENAMED[o] === source) ?? source;
const saveKey = KEPT_AS + storeName;
/** Whether nothing typed here now is kept as the files' own account's: another was in since this page opened them, or they
 * are closed since. */
const keepsNothing = () => (ws ? ws.others : !APART && noVersions());
// (nor as a version of a board of the files.  With no workspace, one that didn't open in time, as well: what is kept here
// is brought into the files by the next page)
const noVersions = () => (ws ? ws.others : filesLocked() || othersHere());
const keepsNotWhy = () => ws?.othersWhy ?? (ws || !filesLocked() ? OTHERS_WHY : LOCKED_WHY);
setSaveGate(() => (noVersions() ? keepsNotWhy() : null));
const local = /^local:[0-9a-f]{12}$/.test(source);
// (whether a board's code runs in the runner here: an opaque-origin sandboxed frame, design/runner.md; ?runner=0 only
// on a loopback host, for tests: elsewhere a link could add it to someone else's code; in every browser but WebKit's,
// as on the notebook page: notebook/runner-browser.js; not yet in the desktop app)
const runnerHere = !(q.get("runner") === "0" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) && globalThis.crossOriginIsolated === true && RUNNER_BROWSER && !TAURI;
// (a document's history in this browser: by its source and its name beside it)
const historyKey = (id: string | null) => "board:" + storeName + (id ? ":" + id : "");
// The board journal (DEV-only; journal.ts): a board of the workspace is saved through the
// journal's store once this browser's workspace journal is active, read once, at load (its gate).  Everything it
// changes here is behind `journalOn`; with it off, the page is as before
const journalOn = local && !!ws && (await ws.journalActive().catch(() => false));
// (the store, once opened and loaded: its row must exist first; one per page, the board's)
let jstore: any = null, jopening: Promise<any> | null = null, jkit: any = null;
// (TimeTravel's listeners, told after each version the store keeps and once it is opened: the facade)
const jSubs = new Set<() => void>();
// (a replacement's clear that failed: the versions kept before this time are another document's, so TimeTravel lists
// none of them; kept in localStorage, per board, until a later clear succeeds, which the next
// save tries again)
const UNCLEAR = (id: string) => "sagebrush-board-journal-unclear:" + id;
let jHideBefore = -Infinity;
if (journalOn) { try { const v = Number(localStorage.getItem(UNCLEAR(source.slice(6))) ?? NaN); if (Number.isFinite(v)) jHideBefore = v; } catch {} }
/** For tests (test-board-journal-page.mjs), under the board journal only: awaited by dropHistory before it drops, and
 * told after (test 6c holds mount's dropHistory until the new document's version is kept). */
export const BOARD_PAGE_HOOK: { beforeDropHistory?: () => Promise<void> | void; afterDropHistory?: () => void } = {};
const historyModule = () => import(new URL("../sagebrush-history.js", import.meta.url).href) as Promise<HistoryModule & { journalStoreClasses: any; hashOf: any }>;
const JOURNAL_NO_STORAGE = "this browser saves boards through sync's journal, which needs its storage: it isn't available here";
/** The board's journal store, opened and loaded (its load recovers: intents replayed, an old row stamped). */
function openJournal(id: string): Promise<any> {
  return (jopening ??= (async () => {
    const [mod, hdb] = await Promise.all([historyModule(), openBoardHistoryDb()]);
    if (!hdb) throw new Error(JOURNAL_NO_STORAGE);
    jkit ??= mod.journalStoreClasses({ IdbStore: BoardRecordStore, IdbPatchStore }, boardKind);
    const s = new jkit.JournalStore(ws, hdb, journalId(id), null, mod);
    s.hashOf = (d: BoardDoc) => mod.hashOf(s.kind, d);
    await s.load();
    s.history.on(() => { for (const f of jSubs) f(); });
    jstore = s;
    for (const f of jSubs) f();
    return s;
  })().catch((e) => { jopening = null; throw e; }));
}
/** TimeTravel under the journal: the journal store's versions, after the versions this document had before the
 * journal (read-only, from its own key); nothing recorded here (the store's saves are the versions); closing it lets
 * only its own listeners go, never the store. */
async function journalHistory(docId: string | null): Promise<BoardTimeTravel | null> {
  const [mod, db] = await Promise.all([historyModule(), openBoardHistoryDb()]);
  if (!db) return null;
  const legacy = docId ? await new BoardHistory(mod, new IdbPatchStore(db, historyKey(docId), { followPhase: true })).init() : null;
  const mine = new Set<() => void>();
  const own = () => (jstore?.history?.session ? jstore.history : null);
  // (the journal's first version, when it is the last one from before it (the load's stamp): not listed)
  let seam: { key: string; skip: boolean } | null = null;
  const parts = () => {
    const lv = legacy?.versions() ?? [], jh = own(), jv: { time: string; ms: number }[] = jh ? jh.versions().filter((v: { ms: number }) => v.ms > jHideBefore) : [];
    if (!lv.length || !jv.length) return { lv, jv };
    const key = lv[lv.length - 1].time + "|" + jv[0].time;
    if (seam?.key !== key) seam = { key, skip: canon(legacy!.docAt(lv[lv.length - 1].time)) === canon(jh.docAt(jv[0].time)) };
    return { lv, jv: seam.skip ? jv.slice(1) : jv };
  };
  return {
    record: () => null,
    docOfHead: () => ({ noVersions: true }),
    versions() {
      const { lv, jv } = parts();
      // (`index` is this list's own numbering, the legacy versions' and the journal's in one sequence: never the store's,
      // and never passed back to it; docAt takes a version's time)
      return [...lv, ...jv].map((v, index) => ({ time: v.time, ms: v.ms, index }));
    },
    docAt(time: string) {
      const { lv } = parts();
      return lv.some((v) => v.time === time) ? legacy!.docAt(time) : own().docAt(time);
    },
    on(f: () => void) { mine.add(f); jSubs.add(f); return () => { mine.delete(f); jSubs.delete(f); }; },
    close() { for (const f of mine) jSubs.delete(f); mine.clear(); legacy?.close(); },
  };
}
const bench = q.has("items") || q.has("strokes");
const file = !!embedded();
if (file) explainRefusedPictures(document.body);
// (whether this page holds the person's storage, which unconfined code could reach: Sagebrush's own board page, not a
// downloaded file (its own origin) nor a sandboxed frame (no storage at all: reading it throws))
// (?gate=0, for tests of the engine in a plain worker, the gate not theirs to test: only on an http: page of a loopback
// host, never the desktop app's, capability.ts testSwitch; the gate on every page of this origin, its storage readable
// or not, gateHere)
const gateOff = testSwitch(q, "gate", location, !!TAURI);
const holdsStorage = gateHere({ file, origin: location.origin, gateOff });
// (the board this page shows as Sagebrush shipped it, if it is one of its examples: capability.ts's shipped approval)
let shippedOriginal: BoardDoc | null = null;
const runnerPill = createRunnerPill({ enabled: !file && !TAURI && q.get("runner-info") === "1" });
// (the frame other sites show a board in, /frame/board/ (export.ts
// frameHtml, design/frame.md): an exported page whose document its parent
// posts, its engine the one it was built with, from the site it is served
// from, which exporting it again names too)
const fromParent = embedded()?.dataset.sbFrom === "parent";
if (fromParent && OWN_ENGINE && !document.getElementById("sb-engine-ref")) {
  const r = document.createElement("script");
  r.type = "application/json";
  r.id = "sb-engine-ref";
  r.textContent = JSON.stringify({ site: new URL("/", location.href).href, id: OWN_ENGINE.id });
  document.head.append(r);
}
// A board on this computer, shown by `sagebrush board open FILE` (src/board-open.ts): the frame's page, served
// by that command beside the file, which gives it the file's text (GET board, with the key it puts in #sb-local)
// and says when the file changes (GET events, a revision each time).  Each version is shown in place (its camera,
// outputs and interpreter kept); one that isn't a board (half written, or wrong) leaves the last good one shown,
// said in a bar.  Nothing is written back: Edit isn't offered (v1).
const fromLocal = embedded()?.dataset.sbFrom === "local";
const LOCAL_TEXT_MAX = 128 * 2 ** 20;
const localInfo = (() => {
  if (!fromLocal) return null;
  try {
    const v = JSON.parse(document.getElementById("sb-local")?.textContent ?? "null");
    const site = typeof v?.engineSite === "string" && /^(https:\/\/|http:\/\/127\.0\.0\.1:\d{1,5}\/$)/.test(v.engineSite) ? v.engineSite : "https://sagebrush.space/";
    return v && typeof v.key === "string" && /^[0-9a-f]{32,64}$/.test(v.key) && typeof v.name === "string" ? { key: v.key as string, name: v.name.slice(0, 255), engineSite: site as string } : null;
  } catch {
    return null;
  }
})();
// (its engine: the one its script was built with, from the site the command names, sagebrush.space unless a
// checkout built it, as an exported file's)
if (fromLocal && localInfo && OWN_ENGINE && !document.getElementById("sb-engine-ref")) {
  const r = document.createElement("script");
  r.type = "application/json";
  r.id = "sb-engine-ref";
  r.textContent = JSON.stringify({ site: localInfo.engineSite, id: OWN_ENGINE.id });
  document.head.append(r);
}
// (an exported file: the engine its code runs with, and the site it comes from)
const ref = file ? engineRef() : null;

/** The bar a board shown from a file says its trouble in (not a board right now, the command stopped); null: none. */
function localBar(message: string | null) {
  let bar = document.getElementById("sbb-local");
  if (message === null) { bar?.remove(); return; }
  if (!bar) {
    bar = Object.assign(document.createElement("div"), { id: "sbb-local" });
    bar.setAttribute("role", "alert");
    bar.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);top:44px;z-index:60;max-width:min(720px,94vw);background:#fdecea;color:#5f2120;border:1px solid #e57373;border-radius:6px;padding:6px 12px;font:13px system-ui,sans-serif;box-shadow:0 2px 6px #0002;white-space:pre-wrap;overflow-wrap:anywhere";
    document.body.append(bar);
  }
  bar.textContent = message;
}
/** The file's text now, as a board (or what is wrong with it), and its revision. */
async function localRead(): Promise<{ revision: string; doc?: BoardDoc; notice: string; error?: string }> {
  const r = await fetch(`board?key=${localInfo!.key}`, { cache: "no-store" });
  const revision = (r.headers.get("X-Sagebrush-Revision") ?? "").slice(0, 64);
  const text = await r.text();
  if (!r.ok) return { revision, notice: "", error: text.slice(0, 500) || `${r.status} ${r.statusText}` };
  if (text.length > LOCAL_TEXT_MAX) return { revision, notice: "", error: "too large for the board to open" };
  let notice = "";
  try {
    const doc = boardFromText(text, localInfo!.name, (md) => { notice = md; });
    if (!isBoard(doc)) throw new Error("not a board");
    return { revision, doc, notice };
  } catch (e: any) {
    return { revision, notice: "", error: String(e?.message ?? e).slice(0, 500) };
  }
}
const localTrouble = (error: string) => `${localInfo!.name} isn't a board right now: ${error}\nThe last good version is shown. This page shows the file again as soon as it is a board.`;
// (the revision shown, and the one first loaded: the events' first says the file's revision now)
let localShown = "";

// A frame's document: the first its parent posts, as
// { sagebrush: "board", version: 1, text, name? } (a file's contents and
// name: JSON, Mermaid, Markdown, a CoCalc whiteboard or a JSON Canvas, as
// Open… takes).  Only the parent's messages count.  The frame says
// { sagebrush: "ready", version: 1 } when it listens, and
// { sagebrush: "error", version: 1, message } for a text that isn't a board.
// A later board starts the frame afresh, a new page with a new interpreter
// (nothing the first board's code did reaches it: ISO-A75-2), which says
// ready again: its parent answers each ready with the board to show.
// Opened on its own, it shows an empty board that says what it is for.
//
// A host that takes answers (web/board-host-protocol.md) loads the frame
// with a nonce in its address, #sb-nonce=N: the frame removes it from the
// address at once and says it in its first ready, and takes a port only
// with the first board, only if it was given one.  On that port go the
// Submit bar's answers and the questions' requests to decide (channel.ts).
let fromParentDoc: (d: { doc: BoardDoc; notice: string }) => void = () => {};
const parentDoc = new Promise<{ doc: BoardDoc; notice: string }>((r) => (fromParentDoc = r));
let answers: AnswerChannel | null = null;
// Editing, when the host grants it (web/board-host-protocol.md, "Editing"): the frame's edits go to the host
// on the port (edit-channel.ts), and what the host says the board has become is shown in place.  Without a
// grant, a frame offers no Edit.
let editCh: EditChannel | null = null;
// (pictures by reference, when the host grants them: edit-pictures.ts)
let pics: PictureChannel | null = null;
let editShowing: Promise<void> = Promise.resolve();
const editSubs = new Set<(d: BoardDoc, notice?: string, from?: FromElsewhere) => unknown>();
type EditingState = { allowed: boolean; hidden?: boolean; why?: string };
// (`sagebrush board open`'s page: why it has no Edit)
const LOCAL_READ_ONLY = "Read only: this page follows the board's file and shows each version of it as it is saved. To change the board, change the file (in your editor, or have your agent rewrite it); to edit it in the browser instead, open the file at https://sagebrush.space/board/ (its menu's Open…).";
let editingNow: EditingState = { allowed: false, hidden: true };
const editingSubs = new Set<(s: EditingState) => void>();
const setEditing = (s: EditingState) => { editingNow = s; for (const f of editingSubs) f(s); };
// (the copies of unsaved changes kept for download: a bar, each with Download and Discard; one object URL
// live at a time, any earlier one revoked, the hardening review's check 3)
let liveUrl: string | null = null;
function showKept(copies: readonly Kept[]) {
  let bar = document.getElementById("sbb-unsaved");
  if (!copies.length) { bar?.remove(); return; }
  if (!bar) {
    bar = Object.assign(document.createElement("div"), { id: "sbb-unsaved" });
    bar.setAttribute("role", "status");
    bar.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:50;max-width:min(560px,90vw);background:#fff8e1;border:1px solid #e0b000;border-radius:6px;padding:6px 10px;font:13px system-ui,sans-serif;box-shadow:0 2px 6px #0002";
    document.body.append(bar);
  }
  bar.replaceChildren(...copies.map((c) => {
    const row = document.createElement("div"), msg = document.createElement("span");
    msg.textContent = `Unsaved changes (${c.txs.length}${c.view ? ", with the board as you saw it" : ""}): ${c.why} `;
    const dl = Object.assign(document.createElement("button"), { textContent: "Download" });
    dl.dataset.sbb = "unsaved-download";
    dl.onclick = () => {
      const r = editCh?.download(c.id);
      if (!r) return;
      if (liveUrl) URL.revokeObjectURL(liveUrl);
      const url = (liveUrl = URL.createObjectURL(r.blob));
      Object.assign(document.createElement("a"), { href: url, download: r.name }).click();
      // (handed to the browser: revoked soon after, unless a later download already did)
      setTimeout(() => { if (liveUrl === url) { URL.revokeObjectURL(url); liveUrl = null; } }, 1000);
    };
    const discard = Object.assign(document.createElement("button"), { textContent: "Discard" });
    discard.dataset.sbb = "unsaved-discard";
    discard.onclick = () => editCh?.discard(c.id);
    row.append(msg, dl, " ", discard);
    return row;
  }));
}
/** Whether changes that couldn't be saved are kept here (a copy of a board whose changes were all saved has none). */
const unsavedKept = (ch: EditChannel) => ch.copies().some((c) => c.txs.length > 0);
/** What is being written ended, and every edit answered by the host: false if one isn't in 4 s, editing has ended, or
 *  changes that couldn't be saved are kept here to download. */
async function settleEdits(ch: EditChannel): Promise<boolean> {
  if (!mountedYet) return true;
  await Promise.race([mounted.keepWriting().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
  for (const until = Date.now() + 4000; !ch.isEnded && (ch.pending || mounted.unkept()); ) {
    if (Date.now() > until) return false;
    ch.flush();
    await new Promise((r) => setTimeout(r, 25));
  }
  return !mounted.writing() && !mounted.unkept() && !(ch.isEnded && ch.pending) && !unsavedKept(ch);
}
let mountedYet = false;
// (?pane=1 in a frame: a file open in a pane of a page that has its own head over it: no name of ours there, and a board
// nobody named shown by its file's)
const framedPane = fromParent && q.get("pane") === "1";
let fileTitle = "";
// (…and the same for a board of this browser's in the Agents page's pane, ?embed=1)
const paneHere = q.get("embed") === "1" && window.parent !== window;
if (paneHere && local && ws) fileTitle = splitExt(nameOf((await ws.pathOf("board", source.slice(6)).catch(() => undefined)) ?? ""))[0].slice(0, 200);
// (…its code runs here, not where the file is: the files it writes are named, with Download)
const written = framedPane ? new Written() : null;
if (framedPane) document.head.append(Object.assign(document.createElement("style"), { textContent: '[data-sbb="top"] > [data-sbb="home"] { display: none !important; } [data-sbb="top"] > [data-sbb="title"] { margin-left: 2px !important; }' }));
if (fromParent) {
  // (nothing it says is secret: to any parent; the nonce only once)
  const said = /^#sb-nonce=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(location.hash);
  let nonce: string | null = said ? said[1] : null;
  if (said) try { history.replaceState(null, "", location.pathname + location.search); } catch {}
  const say = (m: { sagebrush: string; message?: string; nonce?: string; pictures?: string[] }) => parent.postMessage({ ...m, version: 1 }, "*");
  if (parent === window) fromParentDoc({ doc: { title: "Board", nodes: [] }, notice: "**This page shows a board another site's page gives it.** To open a board, go to [sagebrush.space/board](https://sagebrush.space/board/)." });
  else {
    let first = true;
    addEventListener("message", (e) => {
      const m = e.data;
      if (e.source !== parent || !m || m.sagebrush !== "board" || m.version !== 1 || typeof m.text !== "string") return;
      if (framedPane && typeof m.name === "string") fileTitle = m.name.replace(/\.board\.json$|\.[^.]*$/i, "").slice(0, 200);
      let notice = "", doc: BoardDoc;
      try {
        doc = boardFromText(m.text, typeof m.name === "string" ? m.name : undefined, (md) => { notice = md; });
        if (!isBoard(doc)) throw new Error("not a board");
      } catch (err: any) {
        say({ sagebrush: "error", message: String(err?.message ?? err) });
        return;
      }
      if (first) {
        // (its channel: the port given with it, to a frame given a nonce; name and revision echoed as posted)
        const port = e.ports?.[0], revision = m.revision === undefined || m.revision === null ? null : typeof m.revision === "string" && m.revision.length <= 200 ? m.revision : undefined;
        if (port && given && revision !== undefined) answers = answerChannel(port, typeof m.name === "string" ? m.name : null, revision);
        host.answers = answers;
        // (editing granted: a revision, a port given with a nonce, and a board an editable one's size)
        if (port && given && m.edit === true && typeof revision === "string" && utf8Length(m.text) <= EDIT_BOUNDS.boardBytes) {
          try {
            // (pictures by reference: the board names them only, and their bytes come apart: the host's own
            // changes may name pictures this browser doesn't hold, fetched before they are shown)
            const p = m.pictures === "by-reference" ? (pics = new PictureChannel((x, t) => port.postMessage(x, t ?? []), { blob: (n) => host.images.blob(n), put: (b) => host.images.put(b) })) : null;
            // (whether something is being written, not an edit yet, or kept here to download: the host asks before its page is left)
            let writing = false, keeps = false;
            const sayWriting = () => {
              const on = mountedYet ? mounted.writing() : false, kept = !!editCh && unsavedKept(editCh);
              if (on !== writing || kept !== keeps) port.postMessage({ sagebrush: "writing", version: 1, on: (writing = on), kept: (keeps = kept) });
            };
            const ch = (editCh = new EditChannel(m.text, revision, (x) => port.postMessage(x), {
              // (resolved once the editor shows it: the channel takes the user's actions against what they see)
              show: (d, note, from) => {
                const toEditor = () => Promise.all([...editSubs].map((f) => f(d, note, from)));
                if (!p) return toEditor();
                // (the pictures the host has: its own board's, never the unsaved ones over it: CORR-PICREF-1)
                for (const n of editCh?.hostPictures() ?? []) p.hostHas.add(n);
                const names = Object.keys(d.images ?? {});
                return (editShowing = editShowing.then(() => p.fetch(names)).then(toEditor).then(() => {}, (e) => console.warn("board: pictures not fetched:", e)));
              },
              allowed: (on, why) => setEditing({ allowed: on, ...(why ? { why } : {}) }),
              kept: (c) => { showKept(c); sayWriting(); },
              say: (md) => setEditing({ ...editingNow, why: md }),
            }, undefined, { pictures: p ? byReference(p) : inlinePictures({ sizeOf: (n) => host.images.sizeOf(n), dataUrl: (n) => host.images.dataUrl(n) }) }));
            // (in the site's own pane, that page gives the engine's parts, from the browser's cache)
            const parts = new Map<string, (b: ArrayBuffer | null) => void>();
            if (framedPane) engineFromParent((engine, name) => new Promise((done) => {
              const id = crypto.randomUUID?.() ?? `${Math.random()}${Date.now()}`, t = setTimeout(() => parts.get(id)?.(null), 60_000);
              parts.set(id, (b) => { clearTimeout(t); parts.delete(id); done(b); });
              port.postMessage({ sagebrush: "engineGet", version: 1, id, engine, name });
            }));
            port.addEventListener("message", (ev) => {
              if (ev.data?.sagebrush === "enginePart" && ev.data.version === 1) return parts.get(ev.data.id)?.(ev.data.bytes instanceof ArrayBuffer ? ev.data.bytes : null);
              if (p?.receive(ev.data)) return;
              // (the host about to close the frame: what is being written kept, and all of it sent, before it answers)
              if (ev.data?.sagebrush === "settle" && ev.data.version === 1 && typeof ev.data.id === "string") return void settleEdits(ch).then((ok) => { sayWriting(); port.postMessage({ sagebrush: "settled", version: 1, id: ev.data.id, ok }); });
              ch.receive(ev.data);
            });
            setInterval(sayWriting, 300);
            port.start();
            (window as any).sagebrushEdit = ch;
            (window as any).sagebrushImages = host.images;
            (window as any).sagebrushPictures = p;
            setEditing({ allowed: true });
          } catch (err) { console.warn("board: editing not taken:", err); }
        }
        // (the page gone: what waits for the host settled, the port closed)
        addEventListener("pagehide", () => answers?.close());
        // (pictures by reference: the board's, fetched before it is shown; those the host doesn't have, said)
        if (pics) {
          const names = Object.keys(doc.images ?? {});
          for (const n of names) pics.hostHas.add(n);
          void pics.fetch(names).then((missing) => fromParentDoc({ doc, notice: missing.length ? [notice, `**${missing.length} of this board's pictures couldn't be had from the host.**`].filter(Boolean).join("\n\n") : notice }), () => fromParentDoc({ doc, notice }));
        } else fromParentDoc({ doc, notice });
      } else location.reload();
      first = false;
    });
    const given = nonce !== null;
    // (and that it can take pictures by reference: web/board-host-protocol.md, "Pictures")
    say({ sagebrush: "ready", ...(nonce ? { nonce } : {}), pictures: ["by-reference"] });
    nonce = null;
  }
}

// Saving a board of the workspace: the document written to localStorage at
// once as pending, then to the workspace, one write at a time, the latest
// only (one written over by a later save is skipped).  A pending copy is
// "<session>:<n>\n<JSON>": this page's session (random, per load) and the
// save's number.  Once the workspace has a save, its pending copy is
// dropped, but only if it is still that save's (another tab's newer save
// is never dropped: CORR-12C-1).  The workspace's record is tagged with the
// session that wrote it, so a later load can tell a pending copy that is
// newer than the record (same session) from one the record has moved past
// (another writer: CORR-12C-2).  A write the workspace refused makes the
// next save say so (thrown, as a refused localStorage write was:
// HARD-7F9-1), and is tried again with it.
const SESSION = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
let wsSeq = 0, wsRev = 0; // (the workspace record's revision this page last loaded or wrote)
let wsFlight: { n: number; doc: BoardDoc } | null = null; // (a save under way, that may be kept yet as the page ends)
let wsAt: BoardDoc | null = null; // (and that revision's document: what a change made elsewhere is merged from; null: not known)
let wsTaken = -1; // (saves of the views up to this one are in what the page shows since: adoptWrite)
let wsWriting: Promise<void> = Promise.resolve(), wsRefused: (Error & { /** of an edit that was never on its way to being written */ edit?: true }) | null = null;
// (this board can't be written in this tab, as found when it was loaded: its content isn't in this browser yet (a
// board listed from another device), or its journal couldn't be opened.  Edit isn't offered, so nothing is typed that
// couldn't be kept, and the page says so, with the way back to the files.  Never, by itself, a reason to keep the
// page from going elsewhere: that is wsRefused alone, an edit not kept (DEV sync bug #4: a board with no edits kept
// the person on it))
let wsBlocked: Error | null = null, wsBlockedWhy = "";
const blockedSubs = new Set<(s: { allowed: boolean; why?: string }) => void>();
function blockBoard(e: Error, why: string, bar: string) {
  wsBlocked = e;
  wsBlockedWhy = why;
  for (const f of blockedSubs) f({ allowed: false, why });
  blockedBar(bar);
}
/** The bar a board that can't be written here says so in, with the way back to the files (the Files sidebar). */
function blockedBar(message: string) {
  let bar = document.getElementById("sbb-blocked");
  if (!bar) {
    bar = Object.assign(document.createElement("div"), { id: "sbb-blocked" });
    bar.setAttribute("role", "status");
    bar.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);top:44px;z-index:60;max-width:min(720px,94vw);background:#fff8e1;color:#5d4200;border:1px solid #e0b84a;border-radius:6px;padding:6px 12px;font:14px/1.4 system-ui,sans-serif;display:flex;gap:10px;align-items:center";
    const text = document.createElement("span");
    const back = Object.assign(document.createElement("button"), { textContent: "Back to files" });
    back.onclick = () => {
      const files = document.querySelector<HTMLButtonElement>('[data-sbb="files"]');
      if (!files) return void leaveTo("/");
      if (files.getAttribute("aria-pressed") !== "true") files.click();
      document.querySelector<HTMLElement>("#wssidebar .fsearch, #wssidebar")?.focus();
    };
    bar.append(text, back);
    document.body.append(bar);
  }
  (bar.firstChild as HTMLElement).textContent = message;
}
// (the latest save of each view: a save is passed over only for a later
// save of the same view; a save of a newer view never makes an older
// view's save skipped, CORR-105-2)
const wsLatest = new Map<number, BoardDoc>();
// (what happened to the saves, the latest 200: for tests and for finding out why)
const wsLog: { t: number; what: string; title: string; epoch: number; base?: number }[] = [];
const logSave = (what: string, d: BoardDoc, epoch: number, base?: number) => {
  wsLog.push({ t: Date.now(), what, title: String(d?.title ?? ""), epoch, ...(base !== undefined ? { base } : {}) });
  if (wsLog.length > 200) wsLog.shift();
};
// (the view's lineage: one more each time the board is shown a version
// written elsewhere; a save belongs to the view it was made on, and a save
// made on an older view never writes the board, only that conflict's copy:
// CORR-0FC-1)
let wsEpoch = 0, wsCopy: { epoch: number; ref: string; rev: number } | null = null;
// (under the board journal: the pending copy a load is bringing in (its original header), dropped once a save of its
// view is kept: the board journal's load bridge)
let wsBridge: { header: string; epoch: number } | null = null;
/** `bridge`: the original header of the pending copy `d` is (the board journal's load bridge): the save's tag. */
// A board's title is its file's name, as a notebook's is (William's B2, the notebook page's wsRenameSoon): a title
// changed by an edit on this page (mount.ts titleEdited; never a change from elsewhere) renames its file in the workspace, after the saves before it, to a free name beside it (never over
// another), only this board (its identity checked holding the lock). A rename in the file browser retitles the board
// instead (renamed, below), which then matches its file and renames nothing.
let boardRenameTimer: ReturnType<typeof setTimeout> | undefined, boardRenameGen = 0;
function boardRenameSoon(id: string, title: unknown) {
  clearTimeout(boardRenameTimer);
  const gen = ++boardRenameGen, base = safeTitle(title);
  boardRenameTimer = setTimeout(async () => {
    const w = ws;
    if (!w) return;
    try { localStorage.removeItem(RETITLED + id); } catch {}
    // (a conflict: the board written, moved or replaced since it was read; asked again from the start, at most three
    // times, so a save of this page's own in between still renames, and another's newer title renames nothing)
    for (let tries = 0; tries < 3; tries++) {
      try {
        await wsWriting;
        if (gen !== boardRenameGen) return;
        const from = await w.pathOf("board", id);
        if (!from || splitExt(nameOf(from))[0] === base) return;
        const e = await w.stat(from);
        if (!e || e.kind !== "board" || e.ref !== id) return;
        // (only if this board's file holds the edited title: one saved into a conflict's copy instead, or written over
        // by another since, renames nothing: CI on #531, test-workspace-pages' CORR-0FC-1 sequence.  Its revision is
        // the rename's too, checked holding the lock: anything written after this read stops it, the correctness review's BOARD-RENAME-1)
        const now = await w.read(from).catch(() => null);
        if (!now || safeTitle((now.content as BoardDoc | undefined)?.title) !== base) return;
        const folder = parentOf(from), taken = new Set((await w.list(folder)).map((x) => x.path));
        const to = freePath(folder, base, ".board.json", (x) => taken.has(x) && x !== from);
        if (!to || to === from) return;
        // (tests: a write between the read and the rename)
        await (globalThis as any).__SB_BOARD_TEST__?.beforeRename?.(from);
        await w.rename(from, to, { still: () => gen === boardRenameGen, expect: { kind: "board", ref: id, fid: e.fid, created: e.created, rev: now.rev } });
        return;
      } catch (err: any) {
        if (err?.code === "conflict") continue;
        // (moved meanwhile, or another put at its path: left as it is; the next title change tries again)
        if (err?.code !== "missing" && err?.code !== "exists") console.warn("workspace: a board's rename:", err);
        return;
      }
    }
  }, 800);
}
function wsSave(id: string, d: BoardDoc, bridge?: string) {
  // (a board that can't be written here: this edit isn't kept, said, and so leaving is held back from now on)
  const w = ws!, refused = wsRefused, no = (e: Error) => (wsRefused = Object.assign(e, { edit: true as const }));
  // (this save went well: what was refused before it is in it; an edit refused since isn't)
  const went = () => { if (!wsRefused?.edit || wsRefused === refused) wsRefused = null; };
  if (wsBlocked) throw no(wsBlocked);
  // (the workspace quarantined, being reset, or reset or upgraded elsewhere: nothing kept, not even the pending
  // copy in localStorage, and said: the correctness review's CORR-2A4-2 on 0eefec71)
  // (another account in since this page was opened: the pending copy too would be the files' own account's at the next load.
  // One kept before that is, and stays)
  if (w.quarantined || w.closed || w.others) {
    throw no(new Error(w.othersWhy ?? (w.closed ? "the workspace was reset or upgraded in another tab: reload this page" : "this browser's copy of your workspace was lost, is missing changes, or is being reset: nothing can be changed until that is settled")));
  }
  // (the board journal: a tab that isn't this board's writer (another has it open) keeps nothing,
  // and says so at its first edit)
  if (journalOn && jstore && !jstore.writer && jstore.viewOnly) {
    throw no(new Error(`${jstore.viewOnly}: this tab can't save it`));
  }
  if (wsAt) d = carryFields(wsAt, d);
  let journaled = true;
  const text = journalOn ? "" : JSON.stringify(d), header = bridge ?? `${SESSION}:${++wsSeq}:${wsRev}`, epoch = wsEpoch;
  if (bridge) wsBridge = { header: bridge, epoch };
  // (the board journal: no pending copy, T1's intent is it; so a refusal is said at the next save)
  if (journalOn) journaled = false;
  else if (text.length > PENDING_MAX) {
    // (too large to journal: the workspace alone keeps it; an older pending copy of this page's dropped, as it is older)
    journaled = false;
    dropPending(id, SESSION + ":");
  } else try { localStorage.setItem(PENDING + id, header + "\n" + text); } catch { journaled = false; }
  wsLatest.set(epoch, d);
  logSave("save", d, epoch, wsRev);
  wsWriting = wsWriting.then(async () => {
    if (wsLatest.get(epoch) !== d) return logSave("passed over", d, epoch);
    // (what it holds is on the board shown since, whose own save comes after this one)
    if (epoch <= wsTaken) { wsLatest.delete(epoch); dropPending(id, header + "\n"); return logSave("taken in", d, epoch); }
    try {
      if (epoch !== wsEpoch || wsCopy?.epoch === epoch) {
        // (made on the view before a conflict: into that conflict's copy,
        // never over the board; the copy is a board like any other: written
        // only over its own revision, else a new copy, CORR-105-1)
        const copy = wsCopy?.epoch === epoch ? wsCopy : null;
        let copyPath = copy ? await w.pathOf("board", copy.ref) : undefined;
        if (copy && copyPath) {
          try {
            copy.rev = (await w.write(copyPath, d, { base: copy.rev })).rev;
            logSave("to the copy", d, epoch, copy.rev);
          } catch (e: any) {
            if (e?.code !== "conflict") throw e;
            copyPath = undefined;
          }
        }
        if (!copyPath) {
          wsCopy = { epoch, ref: await makeInWorkspace(w, { ...d, title: safeTitle(d.title) + " (your changes, made while it changed elsewhere)" }, isHere(hereKey(id)), undefined, { copyOf: id }), rev: 1 };
          logSave("to a new copy", d, epoch);
        }
        if (wsLatest.get(epoch) === d) wsLatest.delete(epoch);
        dropPending(id, header + "\n");
        return;
      }
      let path = await w.pathOf("board", id);
      // (a board of this browser's kept before, not brought in: in the workspace now, under its own id)
      if (!path) {
        path = await adoptBoard(w, id, d);
        wsRev = 1;
        wsAt = d;
        // (the board journal: its row made first, then its store opened, whose load stamps it with `d`, its one
        // version: that is this save)
        if (journalOn) {
          wsRev = (await openJournal(id)).recovered.doc.rev;
          logSave("adopted", d, epoch, wsRev);
          went();
          if (wsLatest.get(epoch) === d) wsLatest.delete(epoch);
          return;
        }
      }
      if (journalOn) {
        // (the board journal: T1, then T2 (Workspace.journalWrite), over the revision this page knows, tagged as
        // write's: in this queue, after its passing-over and its views' routing)
        const js = jstore ?? (await openJournal(id));
        // (a replacement's clear that failed: tried again first, but only while the history still holds a version from
        // before its mark: done, every version is gone (the clear is all or nothing: any of the new
        // document's kept meanwhile too), so TimeTravel starts again from this save.  A mark with nothing before it is
        // spent: forgotten, never a cause to clear, so a mark whose removal failed (left in localStorage, read back at a
        // reload) can never clear the new document's versions)
        if (jHideBefore > -Infinity) {
          // (its history open first: an unopened one lists no version, and would read as a spent mark)
          await js.open();
          const before = js.history.versions().some((v: { ms: number }) => v.ms <= jHideBefore);
          if (!before || (await js.history.clear().then(() => true, () => false))) {
            jHideBefore = -Infinity;
            try { localStorage.removeItem(UNCLEAR(id)); } catch (e) { console.warn("board: TimeTravel: a spent mark not removed (harmless: nothing is before it):", e); }
            for (const f of jSubs) f();
          }
        }
        wsFlight = { n: Number(header.split(":")[1]), doc: d };
        const out = await js.save({ ...d, baseRev: wsRev }, { tag: header });
        wsFlight = null;
        if (typeof out === "string") throw new Error(out);
        if (out.conflict) throw Object.assign(new Error("this board was changed elsewhere"), { code: "conflict" });
        wsRev = out.rev;
        wsAt = d;
        logSave(out.late ? "written, entry late" : "written", d, epoch, wsRev);
        if (out.late) console.warn("workspace: a board's entry not updated after its save:", out.late);
        // (kept, without each version: said, as the notebook page says it)
        if (typeof out.saved === "string") showBusyNotice(out.saved);
        went();
        // (the pending copy being brought in, now in a kept save of its view: dropped, only if still its own)
        if (wsBridge && wsBridge.epoch === epoch) { dropPending(id, wsBridge.header + "\n"); wsBridge = null; }
        if (wsLatest.get(epoch) === d) wsLatest.delete(epoch);
        return;
      }
      // (tagged with this save's session and number: a later load orders the
      // record against a pending copy by them, CORR-2D1-2; and only over the
      // revision this page knows: what someone else wrote since is never
      // written over, CORR-AA2-1)
      // (always with a base: a page that knows no revision writes nothing over anything, it conflicts)
      wsFlight = { n: Number(header.split(":")[1]), doc: d };
      wsRev = (await w.write(path, d, { tag: header, base: wsRev })).rev;
      wsFlight = null;
      wsAt = d;
      logSave("written", d, epoch, wsRev);
      went();
      if (wsLatest.get(epoch) === d) {
        wsLatest.delete(epoch);
        dropPending(id, header + "\n");
      }
    } catch (e: any) {
      wsFlight = null;
      if (e?.code === "conflict") {
        logSave("conflict", d, epoch, wsRev);
        // (merged into what is shown, the save under way with it; else both kept)
        if (await adoptWrite(w, id)) { if (wsLatest.get(epoch) === d) wsLatest.delete(epoch); went(); dropPending(id, header + "\n"); }
        else await wsConflict(w, id, d, header, epoch);
      }
      else throw e;
    }
  }).catch((e) => {
    // A conflict read can fail too. Keep the pending edit and let the next save try again.
    wsRefused = e instanceof Error ? e : new Error(String(e));
  });
  // (the board journal: the refusal's own words, "Not kept in this browser: …")
  if (refused && !journaled) throw journalOn ? refused : new Error(STORAGE_REFUSED);
}
/** Recovery can return an in-memory proof (at/from, proof) alongside the
 * document. Compare the stored fields so those additions aren't mistaken
 * for unknown board fields, while preserving any that really are on disk. */
async function journalRevision(w: Workspace, id: string) {
  const rec = await jstore.load();
  return rec?.proof ? w.journalRecord(id) : rec;
}
/** The board changed elsewhere (an agent, another tab) since this page last
 * read or wrote it: both kept.  This page's version becomes a board of its
 * own; only once that is written is its pending copy dropped; then the
 * board shows the other version, saying so (CORR-AA2-1). */
const wsSubs = new Set<(d: BoardDoc, notice?: string, from?: FromElsewhere) => unknown>();
async function wsConflict(w: Workspace, id: string, d: BoardDoc, header: string, epoch: number) {
  try {
    const title = safeTitle(d.title) + " (your changes, made while it changed elsewhere)";
    wsCopy = { epoch, ref: await makeInWorkspace(w, { ...d, title }, isHere(hereKey(id)), undefined, { copyOf: id }), rev: 1 };
    dropPending(id, header + "\n");
    let cur: { content: unknown; rev: number } | null;
    if (journalOn && jstore) {
      // (the board journal: the version from elsewhere read by the store's load again, whose recovery stamps it and
      // keeps it as a version when the history's head isn't it, the load's rule)
      const rec = await journalRevision(w, id);
      cur = rec ? { content: stripBoard(rec), rev: rec.rev } : null;
    } else {
      const path = await w.pathOf("board", id);
      cur = path ? await w.read(path) : null;
    }
    if (!cur || !isBoard(cur.content)) return;
    if (formatError(cur.content)) {
      // This view keeps writing its own copy. Never advance the revision of the unreadable original.
      if (wsLatest.get(epoch) === d) wsLatest.delete(epoch);
      showBusyNotice(`This page can't read all of the other version. Your changes are kept separately in "${title}".`);
      return;
    }
    // (a new view from here, as the board is about to show the other
    // version: saves made on the old one, typed while this was handled,
    // carry the old epoch and go to the copy; only then the new base)
    if (epoch === wsEpoch) wsEpoch++;
    wsRev = cur.rev;
    wsAt = cur.content as BoardDoc;
    if (wsLatest.get(epoch) === d) wsLatest.delete(epoch);
    const notice = `**This board was changed elsewhere while you edited it.** Its version is shown; yours is kept as a board of its own, "${title}".`;
    // (the other version's new and changed code waits for the person's Run, as any write made elsewhere)
    for (const f of wsSubs) await f(cur.content as BoardDoc, notice, { held: true, instead: true });
  } catch (e: any) {
    wsRefused = e instanceof Error ? e : new Error(String(e));
  }
}
/** This board written elsewhere (an agent, another tab of this browser): put into what is shown here at once, item by
 * item (take.ts), whatever the person did or does here meanwhile; the page's own is then saved over it. Its new and
 * changed code waits for the person's Run, whoever wrote it (write access isn't leave to run code, and a write doesn't
 * say who made it). Read after this page's own save in flight (the same queue), so this page's own write is known by its
 * revision and passed over. What can't be merged: nothing is shown, and the page's next save meets the write as a
 * conflict, and both are kept (wsConflict); with nothing of the page's own, it is shown as it is. */
let wsFollowing = false, wsTakeNow: (() => Promise<unknown>) | null = null;
function followWrites(w: Workspace, id: string) {
  if (wsFollowing) return;
  wsFollowing = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const take = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    return (wsWriting = wsWriting.then(() => adoptWrite(w, id)).then((took) => { if (took && hidden() && mountedYet) keepAtOnce(); }, (e) => console.warn("board: a write made elsewhere not shown:", e)));
  };
  wsTakeNow = take;
  // (out of sight a browser runs timers once a second, or a minute: not waited for there)
  const hidden = () => document.visibilityState === "hidden";
  w.watch((c) => {
    if (!c.ops?.some((op) => op.kind === "board" && op.ref === id && op.op === "write")) return;
    if (timer) clearTimeout(timer);
    if (hidden()) take(); else timer = setTimeout(take, 100);
  });
  document.addEventListener("visibilitychange", () => { if (timer && hidden()) take(); });
}
/** Whether what was written elsewhere is in what this page shows now. */
async function adoptWrite(w: Workspace, id: string): Promise<boolean> {
  if (wsCopy?.epoch === wsEpoch) return false;
  let cur: { content: unknown; rev: number } | null;
  if (journalOn && jstore) {
    // This tab hears its own writes too. Leave its journal open on the revision it already has.
    // Loading it again starts recovery and takes the history away from a save in progress.
    if ((await w.boardProvenance(id))?.rev === wsRev) return false;
    const rec = await journalRevision(w, id);
    cur = rec ? { content: stripBoard(rec), rev: rec.rev } : null;
  } else {
    const path = await w.pathOf("board", id);
    cur = path ? await w.read(path) : null;
  }
  if (!cur || cur.rev === wsRev || !isBoard(cur.content)) return false;
  if (formatError(cur.content)) return false;
  const theirs = cleanDoc(cur.content as BoardDoc), was = wsAt && cleanDoc(wsAt), rev = cur.rev;
  // The editor sees embedded pictures by their content names. Compare like with like, including on first load.
  if (was) await host.images.absorb(was);
  let taken = false;
  const from: FromElsewhere = {
    asRead: cur.content as BoardDoc,
    held: true,
    with: (mine) => {
      // (what this page last had to save isn't in the board shown, as when it is brought in while the board is loaded:
      // both kept, wsConflict)
      const last = wsLatest.get(wsEpoch);
      if (last && last !== mine && canon(cleanDoc(last)) !== canon(mine)) return null;
      if (was) { const m = takeIn(was, mine, theirs); if (m) return { doc: m.doc, own: !m.same, base: was, ...(m.same ? {} : { theirs }) }; }
      // (not to be merged: only over a board with nothing of its own)
      return wsLatest.size ? null : { doc: theirs, own: false };
    },
    // (from here on this page writes over that revision; what it had to save is in the board shown)
    shown: () => {
      if (taken) return;
      taken = true;
      wsTaken = wsEpoch++;
      wsRev = rev;
      wsAt = cur.content as BoardDoc;
    },
  };
  for (const f of wsSubs) await f(theirs, undefined, from);
  return taken;
}
/** The pending copy of `id` dropped, only if it still starts with `prefix` (its own). */
function dropPending(id: string, prefix: string) {
  try {
    const cur = localStorage.getItem(PENDING + id);
    if (cur !== null && cur.startsWith(prefix)) localStorage.removeItem(PENDING + id);
  } catch {}
}
/** A pending copy as kept: its session and document; null if there is none; "unread" if it can't be read (too large, or not ours). */
function readPending(id: string): { header: string; session: string; n: number; base: number; doc: BoardDoc } | null | "unread" {
  const raw = localStorage.getItem(PENDING + id);
  if (raw === null) return null;
  const m = raw.length <= PENDING_MAX + 64 ? /^(([0-9a-f]{16}):(\d+):(\d+))\n/.exec(raw) : null;
  let doc: unknown = null;
  if (m) try { doc = JSON.parse(raw.slice(m[0].length)); } catch {}
  if (m && isBoard(doc)) return { header: m[1], session: m[2], n: Number(m[3]), base: Number(m[4]), doc: doc as BoardDoc };
  // (set aside, never parsed again, never dropped: LIMIT-12C-4)
  try { localStorage.setItem(PENDING_UNREAD + id, raw); localStorage.removeItem(PENDING + id); } catch {}
  return "unread";
}
const sameDoc = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Code as it is typed, kept in this browser beside its board, which it isn't in before its item is left or run: an engine
 * runs what a board says, in every tab that shows it. Null: the board has it, or it was let go; dropped once that is kept.
 * This page holds a lock of its own meanwhile, so another tab opening the board leaves that alone. */
const typedPrefix = TYPED + (local ? source.slice(6) : storeName) + ":", typedKey = typedPrefix + SESSION;
let typedCode: string | null = null, typedKept = false, holding: Promise<void> | null = null;
/** (a page's lock: held, it is open still) */
const PAGE_LOCK = "sagebrush-board-page:";
const hold = () => (holding ??= new Promise((is) => {
  if (!navigator.locks) return is();
  navigator.locks.request(PAGE_LOCK + SESSION, () => { is(); return new Promise(() => {}); }).catch(() => is());
}));
/** `drop` once all this page has given to be saved is written; not if some of it was refused. */
function onceKept(drop: () => void) {
  if (!local || !ws) return drop();
  const writing = wsWriting;
  // (more to write by then, as what others wrote meanwhile is put into it: that too)
  void writing.then(() => { if (wsWriting !== writing) onceKept(drop); else if (!wsRefused) drop(); });
}
/** Code kept beside the board, by its key, that is in the board as it is shown here: a board shown isn't one kept, so it stays
 * there until a save of the board from then on is written. `mark`: which save that is, said there once it is on its way, if
 * the page ends before it is known to be written; `gone`: told as it is dropped. */
const inShown = new Map<string, { mark?: () => void; gone?: () => void }>();
/** Whether the last save was refused at once: none of it is on its way. */
let refusedSave = false;
function codeShown(k: string, mark?: () => void, gone?: () => void) { inShown.set(k, { mark, gone }); }
/** A save is on its way, or everything shown is kept already. */
function codeSaved() {
  for (const [k, x] of inShown) {
    x.mark?.();
    x.mark = undefined;
    onceKept(() => {
      if (inShown.get(k) !== x) return;
      inShown.delete(k);
      if (k === typedKey) typedKept = false;
      try { localStorage.removeItem(k); } catch {}
      x.gone?.();
    });
  }
}
/** Whether nothing typed here can be kept, in the board or beside it. */
const cantKeep = () => fromParent || fromLocal || !!unsaved || !!wsBlocked || keepsNothing() || !!(ws && (ws.quarantined || ws.closed));
function keepTypedCode(t: TypedCode | null) {
  if (t === null && !typedKept) { typedCode = null; return; }
  if (cantKeep()) return;
  const last = typedCode;
  typedCode = t && JSON.stringify(t);
  if (typedCode !== null) {
    typedKept = true;
    inShown.delete(typedKey);
    void hold().then(() => { if (typedCode !== null) try { localStorage.setItem(typedKey, typedCode); } catch {} });
    return;
  }
  if (last || !inShown.has(typedKey)) codeShown(typedKey, () => { if (local && ws && last) try { localStorage.setItem(typedKey, JSON.stringify({ ...JSON.parse(last), saved: wsSeq })); } catch {} });
  if (refusedSave) return;
  codeSaved();
  if (local && ws) keepAtOnce();
}
/** What pages of this board left that ended: of those with a key that starts so, but one still open (its lock is held, unless
 * it `went`), each by its page's name; `held` is told of those passed over. */
async function leftKeys(prefix: string, went: (v: string) => boolean, held: (key: string, session: string) => void = () => {}): Promise<[key: string, session: string, value: string][]> {
  const out: [string, string, string][] = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(prefix) && !k.endsWith(SESSION)) out.push([k, k.slice(prefix.length), localStorage.getItem(k) ?? ""]); } } catch {}
  if (!out.length) return out;
  const open = new Set(((await navigator.locks?.query().catch(() => null))?.held ?? []).map((l) => l.name));
  return out.filter(([k, session, v]) => went(v) || !open.has(PAGE_LOCK + session) || held(k, session));
}
const NOBODY: BoardWrote = { saves: {}, last: [] };
const wroteLately = async () => (local && ws ? await ws.boardWrote(source.slice(6)).catch(() => NOBODY) : NOBODY);
/** Whether typed code is in the board by a save of its page, or of one that took it up. */
const typedIn = (t: TypedCode, session: string, has: ReturnType<typeof hasSave>) => (t.saved !== undefined && has([session, t.saved])) || has(t.in);
/** Code typed on a page whose lock was held as the board was opened here: a page that is open keeps it, but the browser may
 * only be letting go of one that ended. Once it has, that code is put into the board as it is here then. */
const awaited = new Set<string>();
function typedLater(k: string, session: string) {
  if (awaited.has(k)) return;
  awaited.add(k);
  navigator.locks.request(PAGE_LOCK + session, async () => {
    awaited.delete(k);
    await mounted.opened;
    const t = readTypedCode(localStorage.getItem(k));
    if (!t || cantKeep()) return;
    let there = typedIn(t, session, hasSave((await wroteLately()).saves)), dropped = () => {};
    const gone = new Promise<void>((is) => { dropped = is; });
    if (!there && !(await mounted.takeUp((d) => { const made = withTypedCode(d, t); there = !made; return made; }, () => codeShown(k, () => putIn(k, t), dropped))) && !there) return;
    if (there) {
      codeShown(k, undefined, dropped);
      if (!refusedSave) codeSaved();
    }
    // (this page's until it is written: another tab that waits for it finds it as this page ends before that, or gone)
    await gone;
  }).catch((e) => console.warn("board: code typed on a page that ended, not put into it yet:", e));
}
async function typedLeft(doc: BoardDoc): Promise<BoardDoc> {
  if (cantKeep()) return doc;
  const keys = await leftKeys(typedPrefix, () => false, typedLater), has = keys.length ? hasSave((await wroteLately()).saves) : () => false;
  for (const [k, session, v] of keys) {
    try {
      const t = readTypedCode(v);
      if (!t) continue;
      const d = typedIn(t, session, has) ? null : withTypedCode(doc, t);
      codeShown(k, d ? () => putIn(k, t) : undefined);
      if (d) host.store!.save((doc = d)); else if (!refusedSave) codeSaved();
    } catch (e) { console.warn("board: code typed on a page that ended, not put into it yet:", e); }
  }
  return doc;
}
/** What this page has of others' saves that the record may not have yet: the pending copy it took up, what ended pages left. */
const tookUp = new Map<string, number>();
/** What a page left (`v`, kept at `k`) is in this page's last save: said there, so if this page ends before that is known, it
 * isn't put into the board once more. */
function putIn(k: string, v: { in?: SavedIn }) {
  if (local && ws) try { localStorage.setItem(k, JSON.stringify({ ...v, in: [SESSION, wsSeq] satisfies SavedIn })); } catch {}
}
/** Whether a page's save is in the board opened here: the record has it, or had it (`saves`); this page took it up; or what
 * that page itself left, which is put into it too, has it. */
const hasSave = (saves: BoardWrote["saves"]) => (s: SavedIn | undefined): boolean => {
  if (!Array.isArray(s)) return false;
  const [session, n] = s, left = readLeft(localStorage.getItem(LEFT + source.slice(6) + ":" + session) ?? "");
  return Math.max(saves[session] ?? -1, tookUp.get(session) ?? -1, left?.n ?? -1) >= n;
};
/** A write so soon after a page ended is as if it had been open still: whoever made it may not have known what was typed last. */
const LEFT_MS = 100;
/** `n`, `rev`: its last save, and the board's revision it knew. */
type PageLeft = { gone: boolean; at: number; n: number; rev: number; doc: BoardDoc; base: BoardDoc; flight?: { n: number; doc: BoardDoc }; open: LeftOpen[]; in?: SavedIn };
function readLeft(v: string): PageLeft | null {
  try { const l = JSON.parse(v); return [l?.n, l?.rev, l?.at].every(Number.isSafeInteger) && isBoard(l.doc) && isBoard(l.base) && Array.isArray(l.open) && (!l.flight || isBoard(l.flight.doc)) ? l : null; } catch { return null; }
}
/** The board with what its pages left that ended: merged with what others wrote since, item by item, as if the page were
 * open still. Made from the last save of the page's the record has or had, which the others then knew. */
async function pagesLeft(id: string, doc: BoardDoc): Promise<{ doc: BoardDoc; notice?: string }> {
  let notice: string | undefined;
  const keys = await leftKeys(LEFT + id + ":", (v) => v.startsWith('{"gone":true')), { saves, last } = keys.length ? await wroteLately() : NOBODY;
  for (const [k, session, v] of keys) {
    const l = readLeft(v), pend = readPending(id), saved = saves[session] ?? -1;
    // (all of it is saved, and the others wrote later, or nobody did: they knew it, and the board is as they made it)
    const next = l && last.find(([rev, , by]) => rev > l.rev && by !== session), known = !!l && (hasSave(saves)(l.in) || (saved >= l.n && !(next && last[0][0] <= l.rev + 1 && next[1] <= l.at + LEFT_MS)));
    if (l && !known) try {
      const made = saved >= l.n ? l.doc : l.flight && saved >= l.flight.n ? l.flight.doc : l.base;
      for (const d of [l.doc, made, doc]) await host.images.absorb(d);
      const now = cleanDoc(doc), both = joinLeft({ doc: cleanDoc(l.doc), base: cleanDoc(made), open: l.open }, now);
      if (both && canon(both) !== canon(now)) { host.store!.save((doc = both)); putIn(k, l); }
      else if (!both && saved < l.n) {
        await makeInWorkspace(ws!, { ...l.doc, title: (l.doc.title || "Untitled board") + " (unsaved changes from a closed page)" }, isHere(hereKey(id)), undefined, { copyOf: id });
        notice = "**Changes left by a page closed while saving were made after this board changed elsewhere.** They are kept as a board of their own, \"" + safeTitle(l.doc.title) + " (unsaved changes from a closed page)\".";
      }
    } catch (e) { console.warn("board: what a page that ended left, not put into it yet:", e); continue; }
    if (l) tookUp.set(session, l.n);
    onceKept(() => { localStorage.removeItem(k); if (pend && pend !== "unread" && pend.session === session) dropPending(id, pend.header + "\n"); });
  }
  return { doc, notice };
}
/** Whether a page's pending copy is with what it left (pagesLeft): not taken up by itself. */
const isLeft = (id: string, session: string) => !!readLeft(localStorage.getItem(LEFT + id + ":" + session) ?? "");
/** Every save so far in the workspace (before the page goes elsewhere). */
const wsFlush = () => wsWriting;
/** A board kept before only in localStorage, put in the workspace under its id. */
function adoptBoard(w: Workspace, id: string, d: BoardDoc): Promise<string> {
  return w.locked(async () => {
    const top = new Set((await w.list("/")).map((e) => e.path));
    const p = freePath("/", safeTitle(d.title), ".board.json", (x) => top.has(x));
    if (!p) throw new Error("no free name for this board");
    const e = await w.adopt("/", p.slice(1, -".board.json".length), ".board.json", { kind: "board", ref: id, mode: d.mode ?? "python" }, { at: p, board: { id, doc: d, rev: 1, updated: Date.now() } });
    return e.path;
  });
}
/** A board of the workspace loaded through the board journal: its store's load first (the
 * writer's lock, then recovery: committed intents replayed, an old row stamped), then a pending copy left by a page
 * closed while saving ordered against what that settled, once:
 *   0. the copy is the record already, by hash (brought in before a crash, or the same): dropped;
 *   1. the record is the one the copy was made on, or an earlier save of the session that left it: the copy saved,
 *      through the queue, tagged with its own header, and dropped only once a save of it is kept;
 *   2. a later save of that session: dropped;
 *   otherwise another writer moved the record on: the copy kept as a board of its own, then dropped.
 * (One of a page that could say what it left as it ended: pagesLeft.) */
async function journalLoad(id: string, path: string, pend: ReturnType<typeof readPending>, notice: string): Promise<{ doc: BoardDoc; original: null; notice?: string }> {
  const say = (more: string) => [notice, more].filter(Boolean).join("\n\n");
  let js: any;
  try {
    js = await openJournal(id);
  } catch (e) {
    // (not opened: shown as kept, nothing written, Edit not offered, until a reload opens it; the page can still go
    // elsewhere, as nothing here is unkept)
    const err = e instanceof Error ? e : new Error(String(e));
    const why = `**This board can't be changed in this browser now:** ${String(err.message).slice(0, 200)}. Reload the page to try again, or open something else from your files.`;
    blockBoard(err, why, "This board can't be changed in this browser now.");
    const rec = await ws!.read(path).catch(() => null);
    wsEpoch++;
    if (rec) { wsRev = rec.rev; wsAt = rec.content as BoardDoc; }
    return rec && isBoard(rec.content) ? { doc: rec.content as BoardDoc, original: null, notice: say(why) } : { doc: blankBoard("python"), original: null, notice: say(why) };
  }
  const settled = js.recovered.doc;
  wsEpoch++;
  wsRev = settled.rev;
  wsAt = stripBoard(settled) as BoardDoc;
  if (pend && pend !== "unread") {
    if (typeof settled.hash === "string" && (await js.hashOf(pend.doc)) === settled.hash) dropPending(id, pend.header + "\n");
    else {
      // (the record's writer, a session and that session's save number, and, a pure stamp's, the revision whose exact
      // value it wraps: read at the settled revision; the copy is newer if it was made
      // on the record's revision or on the revision the stamp wraps, or after the session's last save the record has)
      const prov = await ws!.boardProvenance(id).catch(() => null);
      const at = prov && prov.rev === settled.rev ? prov : null;
      const [tagSession, tagN] = String(at?.tag ?? "").split(":");
      if (settled.rev === pend.base || (at?.stampOf !== undefined && at.stampOf === pend.base) || (tagSession === pend.session && Number(tagN) < pend.n)) {
        tookUp.set(pend.session, pend.n);
        try { wsSave(id, pend.doc, pend.header); } catch (e) { console.warn("workspace:", e); }
        return { doc: pend.doc, original: null, ...(notice ? { notice } : {}) };
      }
      if (tagSession === pend.session && Number(tagN) >= pend.n) dropPending(id, pend.header + "\n");
      else {
        try {
          await makeInWorkspace(ws!, { ...pend.doc, title: (pend.doc.title || "Untitled board") + " (unsaved changes from a closed page)" }, isHere(hereKey(id)), undefined, { copyOf: id });
          dropPending(id, pend.header + "\n");
          notice = say("**Changes left by a page closed while saving were made after this board changed elsewhere.** They are kept as a board of their own, \"" + safeTitle(pend.doc.title) + " (unsaved changes from a closed page)\".");
        } catch (e: any) {
          notice = say(`**Changes left by a page closed while saving couldn't be kept as a board of their own** (${String(e?.message ?? e)}); they stay in this browser.`);
        }
      }
    }
  }
  return { doc: stripBoard(settled) as BoardDoc, original: null, ...(notice ? { notice } : {}) };
}

// (the function search's indexes, by language, as fetched)
const docIndexes: Record<string, Promise<DocEntry[] | null>> = {};
// (the engine an exported file's code last ran with, as chooseEngine chose it)
let chosen: string | null = null;
// Only a reader's click may leave an exported file's pinned site. A posted
// frame cannot request this, and a hash mismatch never offers it.
const engineRecovery = new EngineRecovery();
let publicEngine = false;
// (a document opened from the file browser or the File menu: a board here, a notebook on its page; this board's saves made first)
// (U1, William Nov 2: a .tex file clicked in the board's file panel did nothing. It opens in the LaTeX editor, on the
// notebook page's /?tex=<fid>, where the editor is on (every build that has it: __SB_TEX_EDITOR__); this board left the way every
// open leaves it (leaveFor: what is being written kept first). Elsewhere, or a file without a stable id: its preview)
// (the LaTeX editor's module, from the site's root: a variable, so the bundler leaves it to the browser)
const TEX_PAGE = "/sagebrush-latex.js";
// New ▸ LaTeX document in `folder` (the File menu's and the file panel's, where the editor is on: U0): made by the
// editor's own newTex in this workspace, then opened there, this board left as New notebook leaves it
const newLatexHere = ws && !file && __SB_TEX_EDITOR__ ? (folder = "/") => departFor("A new LaTeX document", async () => {
  let url: string | undefined;
  await (await import(TEX_PAGE)).newTex(ws!, (e: Entry) => { url = "/?tex=" + e.fid; }, folder);
  return url;
}) : undefined;
// (a code or text file: its own page on the notebook page, /?code=<fid> (1a, web/code/page.ts), left for as a .tex is)
// (anyText: any file, as plain text when its extension isn't a language the code page knows: the file panel's New ▸ File…)
function openCode(e: Entry, tab: boolean, anyText = false): boolean {
  if ((anyText ? e.kind !== "file" : langOf(e.path) === null) || !e.fid) return false;
  const url = codeUrl(e.fid);
  if (tab) window.open(url, "_blank", "noopener");
  else void leaveFor(url, nameOf(e.path));
  return true;
}
function openTex(e: Entry, tab: boolean): boolean {
  if (!/\.tex$/i.test(e.path) || !e.fid || !__SB_TEX_EDITOR__) return false;
  const url = "/?tex=" + e.fid;
  if (tab) window.open(url, "_blank", "noopener");
  else void leaveFor(url, nameOf(e.path));
  return true;
}
function openEntry(e: Entry, how: "here" | "tab") {
  // (a file: in the LaTeX editor or the code page, as the file panel opens one (openFile below); a gallery's LaTeX copy
  //  is one, #18167. Neither: nothing to open it in here)
  if (e.kind === "file") return void (openTex(e, how === "tab") || openCode(e, how === "tab"));
  const url = e.kind === "board" ? location.pathname + "?doc=local:" + e.ref : notebookPage(e.ref!);
  // (in the app, a new window of its own, by the document's path; one another window shows brought to the front instead:
  // app/src-tauri/src/windows.rs window_open, #1541)
  if (how === "tab" && desktopApp) return void TAURI!.core.invoke("window_open", { at: "/?wsopen=" + encodeURIComponent(e.path), doc: e.path }).catch((err: any) => alert(`${e.path} didn't open in a new window: ${err?.message ?? err}`));
  if (how === "tab") return void window.open(url, "_blank", "noopener");
  if (e.kind === "board" && e.ref === source.slice(6)) return;
  // (in the app, a notebook or board another window shows: that window to the front instead, app/src-tauri/src/windows.rs
  // window_claim, #1541)
  if (desktopApp && (e.kind === "notebook" || e.kind === "board")) {
    void TAURI!.core.invoke("window_claim", { doc: e.path }).then((at: string | null) => { if (at == null) void leaveFor(url, nameOf(e.path)); }, () => void leaveFor(url, nameOf(e.path)));
    return;
  }
  void leaveFor(url, nameOf(e.path));
}
// Leaving this board for another page, whichever way (an open, an upload, the file browser): what
// is being written ended and kept, at the moment of leaving (so what was typed while an upload was
// read is kept too), the saves made, and, one refused, this board stays open, saying why: never left
// behind unsaved (the correctness review's CORR-4B3-2, CORR-BCD-1)
async function leaveFor(url: string, what: string): Promise<boolean> {
  // (not while a departure is under way: it owns the board until it goes or gives up, CORR-BF8-1)
  if (departing) { alert(`"${what}" isn't opened: this board is already going elsewhere (${departing}). Wait for it to finish.`); return false; }
  return go(url, what);
}
async function go(url: string, what: string): Promise<boolean> {
  if (!(await settled(what))) return false;
  // (the desktop app: and on disk)
  if (diskMirror && !(await (await desktopModule()).beforeLeave(diskMirror))) return false;
  // (to Agents from the Files tab the Agents page opened, while that page's agent is connected: back to it, #1620)
  if (await backToAgentsTab(url)) return true;
  location.assign(url);
  return true;
}
/** Leaving for somewhere `work` makes first (a new board, a copy, a notebook; this board to Trash):
 * what is being written kept first; nothing written while it is made (the board frozen); then left
 * through the same boundary.  Made but not left (a save refused), or not made: the board as it was.
 * (the correctness review's CORR-134-1: a check before the work is not a boundary at the leaving) */
// (the workspace's lock waited for at most this long by a departure: another tab may hold it for
// good; the work's lock request is then withdrawn, so it never runs, now or later: the hardening review's
// LIMIT-59D-1)
const DEPART_MS = 10_000;
// (the one departure under way: claimed before anything is awaited, released only by the one that
// claimed it; another asked for meanwhile is refused, saying so, so no departure's end can release
// the board while another still waits to change it: the correctness review's CORR-BF8-1)
let departing: string | null = null;
async function departFor(what: string, work: (signal: AbortSignal) => Promise<string | undefined>) {
  if (departing) throw new Error(`this board is already going elsewhere (${departing}): wait for it to finish`);
  departing = what;
  let left = false;
  try {
    if (!(await settled(what))) return;
    mounted.freeze(true);
    held = true;
    left = await departWork(what, work);
  } finally {
    if (!left) {
      mounted.freeze(false);
      held = false;
      departing = null;
    }
  }
}
// (whether the board is held for a departure now: for tests, which can't tell its wait for the workspace's
// lock from another's, the migrator's say)
let held = false;
/** The departure's work, its lock waited for at most DEPART_MS; then the page goes. Whether it went. */
async function departWork(what: string, work: (signal: AbortSignal) => Promise<string | undefined>): Promise<boolean> {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), DEPART_MS);
  let url: string | undefined;
  try {
    url = await work(ctl.signal);
  } catch (e: any) {
    if (e?.name === "AbortError") throw new Error("your files are busy (another tab is changing them), so nothing was done. Try again in a moment");
    throw e;
  } finally {
    clearTimeout(timer);
  }
  return url ? go(url, what) : false;
}
/** What is being written ended and kept, and every save made, until nothing more is being written
 * (what was typed while the last save was made, kept too); true to go: then the page goes in the
 * same step, with nothing written between.  False, said why: this board stays open. */
async function settled(what: string): Promise<boolean> {
  const why = await unsettled();
  if (why) alert(`"${what}" isn't opened: ${why}`);
  return why === null;
}
/** Whether `work` ended, waited for but not for good (one that waits on a lock another tab never gives up, or on a
 * download that stalls: LIMIT-59D-1). */
function inTime(work: Promise<unknown>): Promise<boolean> {
  let late: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work.then(() => true), new Promise<boolean>((r) => (late = setTimeout(() => r(false), DEPART_MS)))]).finally(() => clearTimeout(late));
}
/** The same, unsaid: null once everything is kept, or why it isn't ("" with nothing to say). */
async function unsettled(): Promise<string | null> {
  for (let i = 0; ; i++) {
    try { if (!(await inTime(mounted.keepWriting()))) return "this board's last change is still being drawn (a picture or the math in it is slow to load), so it stays open. Try again in a moment."; } catch (err) { return `what was being written here couldn't be kept (${String((err as Error)?.message ?? err).slice(0, 200)}), so this board stays open.`; }
    const saves = wsFlush();
    if (!(await inTime(saves))) return "this board's last changes are still being saved (your files are busy), so it stays open. Try again in a moment.";
    if (local && ws && wsRefused) return `this board's last changes aren't kept in your files (${String(wsRefused.message).slice(0, 200)}), so it stays open. Download it (File) to keep them.`;
    // (nothing changed meanwhile, being drawn or waiting to be saved: only then is everything kept)
    if (!mounted.writing() && !mounted.unkept() && wsFlush() === saves) return null;
    // (someone writing on and on as the page tries to go: after 10 passes it stays, nothing lost)
    if (i >= 9) return "";
  }
}
// (this board, opened: first in the File menu's Recent, both pages')
if (local && ws) recordOpened({ kind: "board", ref: source.slice(6) });
// Upload… and files dropped on the board (not pictures), with the workspace:
// design §3's rule (workspace/upload.ts), never converting unasked; then one
// document made is opened, and one file it recognises offered as what it can
// be.  Into this board's folder, or the one given.  What to say.
async function uploadToWorkspace(w: Workspace, files: File[], mode: string, folder?: string): Promise<string> {
  if (folder === undefined) {
    const at = local ? await w.pathOf("board", source.slice(6)).catch(() => undefined) : undefined;
    folder = at ? at.slice(0, Math.max(1, at.lastIndexOf("/"))) : "/";
  }
  const r = await uploadFiles(w, files, folder, {
    maxBytes: LIMITS.maxFileBytes,
    docMaxBytes: LIMITS.maxBoardBytes,
    mode,
    replay: async (bytes) => {
      const b = await readBundle(bytes);
      // (the notebook page's databases, opened for this and closed after)
      return { notebook: b.notebook, keep: async (ref) => {
        const hdb = await openHistoryDb(), bdb = await openBlobDb();
        try { await keepBundle(b, ref, { hdb, bdb }); } finally { hdb?.close(); bdb?.close(); }
      } };
    },
  });
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  const said = [r.made.length ? n(r.made.length, "document") + " made" : "", r.kept.length ? n(r.kept.length, "file") + " added" : ""].filter(Boolean).join(", ") || "Nothing added";
  const refused = r.refused.length ? `; not added: ${r.refused.join("; ")}` : "";
  // (a document opened, or a file offered, only for an upload of that one file; what was said carried
  // to the page it opens; a board brought in waits for the person to run its code: the correctness review's CORR-4B3-1)
  const single = files.length === 1;
  if (single && r.made.length === 1 && !r.kept.length) {
    const e = r.made[0];
    if (e.kind === "board") pauseBoard(e.ref!);
    carryNotice(refused ? said + refused : "");
    openEntry(e, "here");
  } else if (single && r.kept.length === 1 && !r.made.length) {
    // (a Jupytext MyST .md is a notebook by its first 4 KiB: web/notebook/myst.js)
    const e = r.kept[0], name = nameOf(e.path), as = openableAsFile(name, /\.md$/i.test(name) ? await blobHead(files[0]) : null);
    if (as && confirm(`Open "${name}" as a ${as}?\n\nA converted copy, "${splitExt(name)[0]}${as === "board" ? ".board.json" : ".ipynb"}", is made beside it; "${name}" stays as it is.`)) {
      const err = await openAsHere(w, e, as, mode);
      if (err) return `${said}${refused}. **"${name}" couldn't be opened as a ${as}:** ${err}`;
    }
  }
  return said + refused;
}
// (a data file opened as a document: its converted copy, made beside it, opened; the original stays; why not, if not)
async function openAsHere(w: Workspace, e: Entry, as: DocKind, mode: string): Promise<string | null> {
  // (a Jupytext MyST .md as a notebook: the notebook page reads it, which this page's bundle doesn't carry the reader for)
  if (as === "notebook" && /\.md$/i.test(e.path)) { void leaveTo(asNotebook(e as { path: string; fid: string })); return null; }
  try {
    const made = as === "board" ? await convertedAsBoard(w, e, mode) : await convertCopy(w, e, as, { maxBytes: LIMITS.maxBoardBytes, mode, said: (m) => carryNotice(m) });
    openEntry(made, "here");
    return null;
  } catch (err) { return String((err as Error)?.message ?? err); }
}
// (Download ▸ Everything (.zip)…: set by the Files sidebar below, which owns the file browser that exports)
let exportAllHere: (() => void) | null = null;
// (the Storage panel, from the account's menu: the files' own, opened, where this page has them)
let storageHere: (() => void) | null = null;
// An embedded or downloaded board never loads the site's runtimes. Check once, on
// first use, for a partial site (including a server returning its home page for a missing URL).
const fallbackPage = file ? "" : new URL("../fallback/", import.meta.url).href;
let fallbackAvailable: Promise<boolean> | undefined;
const host: BoardHost = {
  ...(framedPane || paneHere ? { titleOf: (d: BoardDoc) => (!d.title || /^untitled( board)?$/i.test(d.title) ? fileTitle || undefined : undefined) } : {}),
  fallbacks: !NO_SYNC && !file && !TAURI && window === top && window.isSecureContext ? {
    enabled: fallbackMenus(),
    available: () => fallbackAvailable ??= fetch(fallbackPage, { redirect: "error", signal: AbortSignal.timeout(15000) })
      .then(async (r) => r.ok && (await r.text()).includes("<title>Sagebrush fallback runtimes</title>")).catch(() => false),
    make: (options = {}) => new FallbackKernel({ src: fallbackPage, ...options }),
  } : undefined,
  // (this browser's boards open in View, except one made here or last left in Edit: web/doc-mode.ts)
  mode: local ? { start: modeOf(modeKey("board", source.slice(6))) === "edit", toggled: (on) => rememberMode(modeKey("board", source.slice(6)), on ? "edit" : "view") } : undefined,
  // (Sagebrush's board page: the one File menu as the notebook's, what it can't do here disabled)
  fullFileMenu: true,
  // (File ▸ New window: the app's page in a window of its own, #1541)
  ...(desktopApp ? { newWindow: () => void TAURI!.core.invoke("window_open", { at: "/" }).catch((err: any) => alert(`A new window didn't open: ${err?.message ?? err}`)) } : {}),
  // (the gate on code by capability, capability.ts: in the runner its code runs, whoever wrote it; unconfined, only if
  // approved by the person. The interim pause of a board brought in from a file is gone with it. Only on a page that
  // holds the person's storage: not a downloaded file, whose page is its own origin, nor a sandboxed frame, which has
  // none: there unconfined code reaches nothing of theirs)
  ...(holdsStorage ? { codeGate: {
    confined: runnerHere,
    // (the board, for "its last run was stopped": its workspace id, else where the page has it from, an example's path
    // or a link's: every board this page shows has one, Codex F2 on #2477)
    ref: local ? source.slice(6) : "source:" + storeName.slice(0, 512),
    shipped: () => shippedOriginal,
    // (the desktop app forgets this page's storage at quit: an approval kept in grants.json too, beside the grants)
    approved: () => { if (desktopApp && ws) void desktopModule().then((d) => d.saveGrants(ws!, (c: string, a?: any) => TAURI!.core.invoke(c, a))).catch((e) => console.warn("grants.json:", e)); },
  } } : {}),
  codeResumed: () => { if (local) unpause(source.slice(6)); },
  store: {
    async load() {
      if (bench) return null;
      if (fromParent) {
        const { doc, notice } = await parentDoc;
        return { doc, original: doc, notice };
      }
      // (a board on this computer: the file as it is now; not a board yet, an empty one until it is)
      if (fromLocal) {
        if (!localInfo) return { doc: { title: "Board", nodes: [] }, original: null, notice: "**This page can't reach the file it shows.** Run `sagebrush board open FILE` again." };
        const r = await localRead().catch((e) => ({ revision: "", notice: "", error: String(e?.message ?? e), doc: undefined }));
        localShown = r.revision;
        if (!r.doc) { localBar(localTrouble(r.error ?? "unknown")); return { doc: { title: localInfo.name, nodes: [] }, original: null }; }
        return { doc: r.doc, original: r.doc, ...(r.notice ? { notice: r.notice } : {}) };
      }
      // (a new board storage refused: shown, saying it isn't kept)
      if (unsaved) return { doc: blankBoard(unsaved), original: null, notice: `**This board isn't kept:** ${STORAGE_REFUSED}. Download it (File) to keep what you write, or make room and reload.` };
      // (a board of this browser's: as it was last written here, with no
      // original to go back to; gone, a blank one that says so)
      if (local && ws) {
        const id = source.slice(6);
        // (a save the workspace hadn't taken when a page closed)
        const left = readPending(id), pend = left && left !== "unread" && isLeft(id, left.session) ? null : left;
        let notice = pend === "unread" ? "**A copy of this board left by a page closed while saving couldn't be read.** It's set aside in this browser; the board as last kept is shown." : "";
        // (made just now from a file: what its conversion said, and what its upload said)
        const conv = [takeNotice(), takeConverted(id)].filter(Boolean).join("\n\n");
        if (conv) notice = conv + (notice ? "\n\n" + notice : "");
        let path = await ws.pathOf("board", id);
        // (listed from another device, its content not here: boards' contents don't sync (board/journal.ts sync.on false),
        // so it won't arrive, and the page says so, not that it's on its way (William's M9 (g)); nothing to show or
        // write; said, with the way back to the files, Edit not offered; nothing here holds the page (DEV sync bug #4))
        let entry = path ? await ws.stat(path).catch(() => undefined) : undefined;
        // (in Cloud, listed here without its contents: fetched; else said, with the way back to the files)
        if (path && entry?.remote && entry.cloud) {
          const listed = entry;
          // (by its identity from here on: it may have been renamed meanwhile, and another made at its old name)
          try {
            await ws.fetched(entry);
            path = await ws.pathOf("board", id);
            entry = path ? await ws.stat(path) : undefined;
            if (!path) throw new Error("it was deleted meanwhile");
          } catch (e) {
            const why = e instanceof Error ? e : new Error(String(e));
            blockBoard(why, `**This board couldn't be opened:** ${why.message}. Reload the page to try again.`, "This board couldn't be opened.");
            return { doc: { ...blankBoard((listed as { mode?: string }).mode ?? "python"), title: splitExt(nameOf(listed.path))[0] }, original: null, notice: `**This board couldn't be opened:** ${why.message}. Reload the page to try again.` };
          }
        }
        if (path && entry?.remote) {
          const why = "**This board was made on another device.** Boards don't sync yet, so its content isn't in this browser and it can't be opened here. Open it on the device that made it.";
          blockBoard(new Error(`${path}'s content isn't in this browser: boards don't sync yet`), why, "This board was made on another device. Boards don't sync yet.");
          return { doc: { ...blankBoard((entry as { mode?: string }).mode ?? "python"), title: splitExt(nameOf(path))[0] }, original: null, notice: why };
        }
        // (written elsewhere from now on, an agent's write too: shown here, followWrites)
        if (path) followWrites(ws, id);
        // (the board journal: its store's load first, then the pending copy ordered against what it settled)
        if (path && journalOn) return journalLoad(id, path, pend, notice);
        if (path) {
          const rec = await ws.read(path).catch(() => null);
          if (rec && isBoard(rec.content)) {
            if (pend && pend !== "unread") {
              // (the record's writer: a session and that session's save number)
              const [tagSession, tagN] = String(rec.tag ?? "").split(":");
              if (rec.rev === pend.base || (tagSession === pend.session && Number(tagN) < pend.n)) {
                // (the record is the one the copy was made on, or an earlier save of the session that left it: the copy is newer)
                wsEpoch++;
                wsRev = rec.rev;
                wsAt = rec.content as BoardDoc;
                tookUp.set(pend.session, pend.n);
                wsSave(id, pend.doc);
                return { doc: pend.doc, original: null };
              }
              if (sameDoc(rec.content, pend.doc) || (tagSession === pend.session && Number(tagN) >= pend.n)) dropPending(id, pend.header + "\n");
              else {
                // (the record moved on since, by another writer: neither is dropped; the copy kept as a board of its own: CORR-12C-2)
                try {
                  await makeInWorkspace(ws, { ...pend.doc, title: (pend.doc.title || "Untitled board") + " (unsaved changes from a closed page)" }, isHere(hereKey(id)), undefined, { copyOf: id });
                  dropPending(id, pend.header + "\n");
                  notice = "**Changes left by a page closed while saving were made after this board changed elsewhere.** They are kept as a board of their own, \"" + safeTitle(pend.doc.title) + " (unsaved changes from a closed page)\".";
                } catch (e: any) {
                  notice = `**Changes left by a page closed while saving couldn't be kept as a board of their own** (${String(e?.message ?? e)}); they stay in this browser.`;
                }
              }
            }
            wsEpoch++;
            wsRev = rec.rev;
            wsAt = rec.content as BoardDoc;
            return { doc: rec.content, original: null, ...(notice ? { notice } : {}) };
          }
        }
        // (a board only a pending copy holds: brought into the workspace, under its id: CORR-12C-3)
        if (!path && pend && pend !== "unread") {
          try {
            await adoptBoard(ws, id, pend.doc);
            wsEpoch++;
            wsRev = 1;
            wsAt = pend.doc;
            tookUp.set(pend.session, pend.n);
            // (the board journal: the row made, then its store's load stamps it; the copy dropped only after)
            if (journalOn) wsRev = (await openJournal(id)).recovered.doc.rev;
            dropPending(id, pend.header + "\n");
          } catch (e) {
            console.warn("workspace:", e);
            // (the copy stays in this browser (its pending copy isn't dropped), so nothing is lost by going elsewhere)
            if (journalOn) blockBoard(e instanceof Error ? e : new Error(String(e)), `**This board can't be changed in this browser now:** ${String((e as Error)?.message ?? e).slice(0, 200)}. Reload the page to try again.`, "This board can't be changed in this browser now.");
          }
          return { doc: pend.doc, original: null };
        }
        // (not in the workspace: as kept before, if it is; written into the workspace at the first save)
        const before = localDoc(id);
        return before ? { doc: before, original: null } : { doc: blankBoard("python"), original: null, notice: "**This board isn't in this browser** (any more): what you write here is kept as a board of its own." };
      }
      if (local) {
        const kept = localDoc(source.slice(6));
        return kept ? { doc: kept, original: null } : { doc: blankBoard("python"), original: null, notice: "**This board isn't in this browser** (any more): what you write here is kept as a board of its own." };
      }
      let notice = "";
      const url = new URL(source.startsWith("mermaid:") || source.startsWith("embedded:") ? "data:," : source, location.href);
      // (JSON, or a Mermaid flowchart, or Markdown with some, or a CoCalc whiteboard)
      let fetched = null as Response | null, fetchedSha: string | null = null;
      const original: BoardDoc = source.startsWith("embedded:") ? JSON.parse(embedded()!.textContent!) : source.startsWith("mermaid:") ? fromMermaid(source.slice(8)) : await fetch(url).then(async (r) => {
        fetched = r;
        if (!r.ok) throw new Error(`${url.pathname}: ${r.status} ${r.statusText}`);
        // (its bytes' SHA-256, for isShippedExample; read as r.text() would: UTF-8, a byte-order mark dropped)
        const b = await r.arrayBuffer();
        fetchedSha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
        return new TextDecoder().decode(b);
      }).then((t) => boardFromText(t, decodeURIComponent(url.pathname.split("/").pop() ?? ""), (md) => { notice = md; }));
      // (one of the boards Sagebrush ships, its very bytes, answered from its own URL under examples/: its code is
      // Sagebrush's own, approved as it was shipped, capability.ts isShippedExample; a copy changed since isn't)
      if (fetched && isShippedExample(source, location.href, fetched, fetchedSha, SHIPPED)) shippedOriginal = original;
      // (this browser's edits of it, if any)
      let saved: BoardDoc | null = null;
      try { saved = JSON.parse(localStorage.getItem(saveKey) ?? "null"); } catch {}
      const doc = isBoard(saved) ? saved! : original;
      // (an exported file with no engine to run its code: its code shows, and it says so)
      if (file && !ref && anyCode(doc)) notice = "**This file shows its code but doesn't run it.** To run it, download its JSON (⋯) and open that at [sagebrush.space/board](https://sagebrush.space/board/).";
      return { doc, original, notice };
    },
    // (refused by storage: said, HARD-7F9-1)
    // (a frame keeps nothing, by design, and has no storage to keep it in:
    // its answers are kept while it is open, and sent by Submit; nothing to
    // say, web/board-host-protocol.md "Unsent answers")
    save(d) {
      // (in a frame: to the host, if it granted editing; else kept nowhere.  Taken now, at the action, its pictures'
      // bytes prepared after: the correctness review's CORR-FRAMEEDIT-1)
      if (fromParent) { editCh?.save(d); return; }
      // (a board on this computer: the file is its only copy, written by whoever writes it; nothing kept here)
      if (fromLocal) return;
      if (unsaved) throw new Error(STORAGE_REFUSED);
      if (local && ws) return wsSave(source.slice(6), d);
      if (keepsNothing()) throw new Error(keepsNotWhy());
      try { localStorage.setItem(saveKey, JSON.stringify(d)); } catch { throw new Error(STORAGE_REFUSED); }
      if (local && !listLocal(source.slice(6), d)) throw new Error(STORAGE_REFUSED);
    },
    typedCode: keepTypedCode,
    caughtUp: async () => wsTakeNow?.(),
    revert() {
      if (keepsNothing()) return;
      try { localStorage.removeItem(saveKey); } catch {}
    },
    // (a board of the workspace: its version from elsewhere, when this page's write met it: CORR-AA2-1)
    ...(local && ws ? {
      subscribe(f: (d: BoardDoc, notice?: string, from?: FromElsewhere) => unknown) { wsSubs.add(f); return () => { wsSubs.delete(f); }; },
      // (Edit not offered while the board can't be written here: blockBoard)
      editing(f: (s: { allowed: boolean; why?: string }) => void) { blockedSubs.add(f); f(wsBlocked ? { allowed: false, why: wsBlockedWhy } : { allowed: true }); return () => { blockedSubs.delete(f); }; },
    } : {}),
    // (a frame: the host's changes, and whether Edit is offered at all)
    ...(fromParent ? {
      subscribe(f: (d: BoardDoc, notice?: string, from?: FromElsewhere) => unknown) { editSubs.add(f); return () => { editSubs.delete(f); }; },
      editing(f: (s: EditingState) => void) { editingSubs.add(f); f(editingNow); return () => { editingSubs.delete(f); }; },
    } : {}),
    // (a board on this computer: each new version of the file shown in place, one read at a time, the latest
    // revision said winning; Edit not offered)
    ...(fromLocal && localInfo ? {
      subscribe(f: (d: BoardDoc, notice?: string) => void | Promise<void>) {
        // (the bar a failed read or the stopped server put up: the one `answering` takes down)
        let transient = false;
        return localFollow({
          events: () => new EventSource(`events?key=${localInfo.key}`) as any,
          read: localRead,
          show: (d, note) => f(d as BoardDoc, note),
          shown: localShown,
          trouble: (t) => {
            if (t === null) { transient = false; localBar(null); }
            else if ("error" in t) { transient = false; localBar(localTrouble(t.error)); }
            else if ("failed" in t) { transient = true; localBar(`Couldn't read ${localInfo.name} from \`sagebrush board open\`: ${t.failed} (trying again)`); }
            else if ("stopped" in t) { transient = true; localBar("`sagebrush board open` isn't answering (stopped?). This page shows the board as it last was; run the command again to follow the file."); }
            else if (transient) { transient = false; localBar(null); }
          },
        });
      },
      // (read only: the file is the board, and nothing here writes it; Edit is shown, not allowed, with how to change it)
      editing(f: (s: EditingState) => void) { f({ allowed: false, why: LOCAL_READ_ONLY }); return () => {}; },
    } : {}),
    // (whether it was written here, a new board: kept beside it, never in it)
    writtenHere(set) {
      const k = saveKey + "#here";
      try {
        if (keepsNothing()) return localStorage.getItem(k) === "1";
        if (set === true) localStorage.setItem(k, "1");
        else if (set === false) localStorage.removeItem(k);
        return localStorage.getItem(k) === "1";
      } catch {
        return false;
      }
    },
    // (its name in this browser, its outputs' cache's and its history's:
    // random, kept beside it; under the key it had as the cache's alone)
    documentId(fresh) {
      const k = saveKey + "#outputs";
      let id: string | null = null;
      // (on a page that keeps nothing, never another: the copy kept from before is still there, and its versions are by this)
      const stays = keepsNothing();
      try { id = fresh && !stays ? null : localStorage.getItem(k); } catch {}
      if (!id || !/^[0-9a-f]{32}$/.test(id)) {
        id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
        if (!stays) try { localStorage.setItem(k, id); } catch {}
      }
      // (the board journal: a document replaced in place (Open…, New board) clears the board's versions, once, in the
      // saves' queue, so before any save of the new one; its journal rows stay)
      if (fresh && journalOn && !stays) {
        wsWriting = wsWriting.then(async () => {
          const js = jstore ?? (jopening ? await jopening.catch(() => null) : null);
          // (failed: said, and the versions kept until now hidden, so no Revert brings the other document back)
          if (js) await js.history.clear().catch((e: unknown) => {
            console.warn("board: TimeTravel: the versions before weren't cleared:", e);
            jHideBefore = Date.now();
            // (the mark kept for a reload, only if localStorage takes it, read back; if not, said: hidden in this tab only)
            let kept = false;
            try { localStorage.setItem(UNCLEAR(source.slice(6)), String(jHideBefore)); kept = localStorage.getItem(UNCLEAR(source.slice(6))) === String(jHideBefore); } catch {}
            for (const f of jSubs) f();
            showBusyNotice(kept
              ? "TimeTravel couldn't clear the previous document's versions. They stay hidden; at your next save they're cleared, and TimeTravel starts again from that save."
              : "TimeTravel couldn't clear the previous document's versions. They're hidden in this tab only (this browser didn't keep the mark: after a reload they show again); at your next save here they're cleared, and TimeTravel starts again from that save.");
          });
        });
      }
      return id;
    },
  },
  // pictures, by name: a workspace board's as its files (/Attachments/board-<id>), else kept in this browser
  images: new Images(local && ws ? boardPictureFiles(ws, source.slice(6), { save: true }) : null),
  // slow code items' outputs, kept in this browser (outcache.ts); in an
  // exported file, those it carries (and what runs, until the page closes)
  outputs: bench ? undefined : file ? new MemoryOutputCache(carriedOutputs(fileOutputs())) : new IdbOutputCache(OWN_ENGINE?.id),
  // the engine of code items: the site's, Python in the runner, an
  // opaque-origin sandboxed frame, as on the notebook page (design/runner.md);
  // an exported file's, carried in it or fetched from its site, by its id or
  // the latest (engine.ts)
  // (?runner=0 only on a loopback host, for tests: elsewhere a link could add
  // it to someone else's code; in every browser but WebKit's, as on the notebook page: notebook/runner-browser.js)
  code: !file ? () => new BoardCode({ ...siteEngine(new URL("../", import.meta.url), runnerHere), makeFallback: host.fallbacks?.make }, { gate: holdsStorage ? { mayRun } : undefined, observeRunner: (kernel, mod) => runnerPill.watch(kernel, (w: any) => { const x = w?.raw ?? w; return x instanceof mod.RunnerWorker && !x.inner; }) })
    // (a frame's, always the engine it was built with: a posted board can't ask for another, DOC-A75-3)
    // (one for each language the board's items are in: Sage's with its library, item 16)
    : ref ? (d, mode) => new BoardCode(engineRecovery.track(mode, (unavailable) => fileEngine(() => (publicEngine ? publicLatestEngine() : chooseEngine(ref, fromParent ? "pinned" : d.engine)).then((e) => ((chosen = e.id), e)), { sage: mode === "sage", math: document.getElementById("sb-math")?.textContent, unavailable })), written ? { runner: true, onMessage: (m) => void written.heard(m) } : undefined) : undefined,
  engineRecovery: file && ref && !fromParent ? () => !publicEngine ? engineRecovery.action(() => { publicEngine = true; }) : null : undefined,
  // KaTeX, the notebook's (its stylesheet and fonts beside it); an exported
  // file carries the module as text: imported from a Blob
  math: () => {
    const own = document.getElementById("sb-math")?.textContent;
    return import(own ? URL.createObjectURL(new Blob([own], { type: "text/javascript" })) : new URL("../sagebrush-math.js", import.meta.url).href);
  },
  // (an exported file has no such file beside it: its notes are written as blocks)
  mdEditor: file ? undefined : () => fetchEditor<import("./inplace").MdModule>(new URL("../sagebrush-mdeditor.js", import.meta.url).href),
  // TimeTravel: patchflow (in sagebrush-history.js) and a database of its own; not in an exported file
  // (each document its own: by its name beside it in this browser)
  // (the board journal: the journal store's versions, the ones from before it first, through a facade)
  // (an example's, too, on a page that keeps none of what is changed in it)
  noVersions: () => keepsNothing() || (source.startsWith("local:") && noVersions()),
  history: file ? undefined : journalOn ? journalHistory : async (id) => {
    const [mod, db] = await Promise.all([import(new URL("../sagebrush-history.js", import.meta.url).href) as Promise<HistoryModule>, openBoardHistoryDb()]);
    return db ? new BoardHistory(mod, new IdbPatchStore(db, historyKey(id), { followPhase: true }), pageMerge).init() : null;
  },
  // (a document replaced: its versions, without opening its history)
  // (the board journal: only the versions from before it, under the document's own name; never the journal's,
  // which documentId's clear replaces)
  dropHistory: file ? undefined : async (id) => {
    if ((journalOn && !id) || keepsNothing()) return;
    if (journalOn) await BOARD_PAGE_HOOK.beforeDropHistory?.();
    const db = await openBoardHistoryDb();
    if (db) await new IdbPatchStore(db, historyKey(id), { followPhase: true }).drop();
    if (journalOn) BOARD_PAGE_HOOK.afterDropHistory?.();
  },
  // (where you were in this board, kept in this browser: a board of this computer's, by its id)
  view: local ? { kind: "board", id: source.slice(6) } : undefined,
  address: {
    get: () => location.hash,
    set: (hash) => history.replaceState(null, "", location.pathname + location.search + hash),
  },
  title: (t) => { document.title = (t ? t + " — " : "") + "Board — Sagebrush"; },
  home: file ? "https://sagebrush.space/board/" : "/",
  // (an exported file has no examples beside it)
  examples: file ? undefined : {
    // (the gallery's panel, boards first: a copy opens as any document from the File menu)
    panel: () => openGallery(ws, (e) => openEntry(e, "here"), "board"),
  },
  // (which Sagebrush: the site's /version.json, each field checked, as data;
  // an exported file, or a site without it, the engine that ran its code
  // (the latest, or its own when it fell back: CORR-20A-1), else the one it
  // was built with or carries)
  version: async () => {
    const own = chosen ?? ref?.id ?? OWN_ENGINE?.id, v: { version?: string; build?: string; engine?: string } = {};
    if (!file) {
      try {
        const r = await fetch(new URL("/version.json", location.href), { cache: "no-store" });
        const j = r.ok ? await r.json() : null;
        if (j && typeof j === "object") {
          if (typeof j.version === "string" && /^[\w.+-]{1,40}$/.test(j.version)) v.version = j.version;
          if (typeof j.build === "string" && /^[0-9a-f]{6,64}$/.test(j.build)) v.build = j.build;
          if (typeof j.engine === "string" && /^[0-9a-f]{6,64}$/.test(j.engine)) v.engine = j.engine;
        }
      } catch {}
    }
    v.engine ??= own && /^[0-9a-f]{6,64}$/.test(own) ? own : undefined;
    return v.version || v.build || v.engine ? v : null;
  },
  exportHtml: (d, o) => exportHtml(d, o),
  // (a title changed by an edit on this page: its file renamed to follow; a change from elsewhere, an agent's write
  // or another tab's, is never a rename: CI on #531)
  // (`from`, what it was: it is still being typed, and the file renamed once it's done; the page closed before that, at
  // the next opening: RETITLED)
  titleEdited: (t, from) => {
    if (!local || !ws) return;
    const id = source.slice(6);
    try { if (from === t) localStorage.removeItem(RETITLED + id); else localStorage.setItem(RETITLED + id, t); } catch {}
    if (from === undefined) boardRenameSoon(id, t);
  },
  // (an exported file is itself the saved board: Ctrl/Cmd+S is the browser's, CORR-2C4-1)
  saveKey: !file,
  savedElsewhere: () => !!editCh,
  // (the engine's parts, compressed, with the Sage library: every language
  // runs, after the board's is changed too)
  exportPython: () => (OWN_ENGINE ? "8 MB" : null),
  // (boards of their own here, which this one stays beside; not in an exported file)
  // (made, kept and listed first, or not gone to: HARD-7F9-1)
  newBoard: file ? undefined : ws ? (mode) => departFor("A new board", async (signal) => localUrl(await makeInWorkspace(ws, blankBoard(mode), true, signal, { person: true }))) : async (mode) => { if (!(await settled("A new board"))) return; const id = makeLocal(blankBoard(mode)); if (!id) throw new Error(STORAGE_REFUSED); await leaveFor(localUrl(id), "A new board"); },
  duplicate: file ? undefined : ws ? (d) => departFor("The copy", async (signal) => localUrl(await makeInWorkspace(ws, { ...JSON.parse(JSON.stringify(d)), title: (d.title || "Untitled board") + " (copy)" }, isHere(saveKey + "#here"), signal, { copyOf: local ? source.slice(6) : undefined, said: "The copy" }))) : async (d) => { if (!(await settled("The copy"))) return; const id = makeLocal({ ...JSON.parse(JSON.stringify(d)), title: (d.title || "Untitled board") + " (copy)" }, isHere(saveKey + "#here")); if (!id) throw new Error(STORAGE_REFUSED); await leaveFor(localUrl(id), "The copy"); },
  // The File menu's items that are the workspace's (design §3): a new
  // notebook, a folder, Open… (the file browser as a dialog), Recent, and
  // this board to Trash; none without the workspace, or in an exported file
  files: ws && !file ? {
    newNotebook: (mode: string) => departFor("A new notebook", async (signal) => {
      const top = new Set((await ws!.list("/")).map((e) => e.path));
      const p = freePath("/", "Untitled", ".ipynb", (x) => top.has(x));
      if (!p) throw new Error("no free name for a new notebook");
      const e = await ws!.createByPerson(p, { mode, signal });
      return "/?nb=" + encodeURIComponent(e.ref!);
    }),
    ...(newLatexHere ? { newLatex: newLatexHere } : {}),
    async newFolder() {
      const name = prompt("A new folder, at the top of your files: its name", "New folder");
      if (!name?.trim()) return;
      await ws!.mkdir("/" + safeName(name.trim()));
    },
    open: () => openFilesDialog(ws!, openEntry, () => (local ? { kind: "board", ref: source.slice(6) } : undefined)),
    recent: async () => (await recentOpened(ws!, local ? { kind: "board", ref: source.slice(6) } : undefined)).map((e) => ({ label: recentLabel(e), title: e.path, open: () => openEntry(e, "here") })),
    upload: (files: File[], mode: string) => uploadToWorkspace(ws!, files, mode),
    // (Download ▸ Everything: the Files sidebar's export, the sidebar shown; set once the sidebar is made, below)
    exportAll: local ? () => exportAllHere?.() : undefined,
    // (this board, by its identity, to Trash; then the latest other board, or a new one)
    delete: local ? async () => {
      const id = source.slice(6), p = await ws!.pathOf("board", id), e = p ? await ws!.stat(p) : undefined;
      if (!p || !e || e.kind !== "board" || e.ref !== id) throw new Error("this board isn't in your files");
      if (!confirm(`Move "${nameOf(p)}" to Trash? Trash keeps it until you empty it.`)) return;
      await departFor("The next board", async (signal) => {
        await ws!.remove(p, { kind: "board", ref: id, fid: e.fid, created: e.created }, signal);
        const next = (await recentOpened(ws!, { kind: "board", ref: id })).find((x) => x.kind === "board");
        return location.pathname + (next ? "?doc=local:" + next.ref : "?new=" + encodeURIComponent(e.mode ?? "python"));
      });
    } : undefined,
  } : undefined,
  // (an exported file's or a frame's empty board opens as any other)
  editBlank: !file || framedPane,
  // the function search beside a code item being written: the notebook's
  // indexes, at the site's root, each fetched once (a failure: tried again
  // at the next search); not in an exported file, which has no site
  docs: file ? undefined : (lang) => {
    const f = DOC_INDEX[lang];
    if (!f) return Promise.resolve(null);
    return (docIndexes[lang] ??= fetch(new URL("../" + f, import.meta.url)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${f}: ${r.status}`)))).then((d) => prepareIndex(d, lang)).catch((e) => {
      delete docIndexes[lang];
      throw e;
    }));
  },
};

// (a data file that couldn't be opened as a board: said over what opens instead)
if (openAsFailed && host.store) {
  const load0 = host.store.load.bind(host.store);
  host.store.load = async () => { const r = await load0(); return r ? { ...r, notice: openAsFailed + (r.notice ? "\n\n" + r.notice : "") } : r; };
}
// (what pages of this board left that ended, and code typed on one before its item was left: in it from now on)
if (host.store) {
  const load0 = host.store.load.bind(host.store), save0 = host.store.save.bind(host.store);
  // (one that throws may be on its way all the same: wsSave, which numbers it then)
  host.store.save = (d) => {
    const n = wsSeq;
    refusedSave = true;
    try { save0(d); refusedSave = false; } finally { if (wsSeq !== n) refusedSave = false; if (!refusedSave) codeSaved(); }
  };
  host.store.load = async () => {
    const r = await load0();
    if (!r) return r;
    const l = local && ws && !wsBlocked && !unsaved ? await pagesLeft(source.slice(6), r.doc) : { doc: r.doc, notice: undefined };
    return { ...r, doc: await typedLeft(l.doc), ...(l.notice ? { notice: [r.notice, l.notice].filter(Boolean).join("\n\n") } : {}) };
  };
}
const mounted = mountBoard(document.getElementById("board")!, host);
mountedYet = true;
// The page going, or out of sight: what was being typed is given to be saved by now (typing.ts), so all that isn't saved
// yet is put where it is at once. A save has its pending copy in localStorage already (wsSave); under the board journal it
// has none, as a save can't end once the page is gone: made here, taken up at the next load (pagesLeft), and
// dropped if the page stays and its saves end. In a frame: sent to the host now, not with the next edits.
let pageGone = false;
const keepAtOnce = () => {
  editCh?.flush();
  const id = source.slice(6);
  if (!local || !ws || wsBlocked || unsaved) return;
  const last = wsLatest.get(wsEpoch), n = wsSeq;
  if (last && journalOn) {
    const text = JSON.stringify(last);
    if (text.length <= PENDING_MAX) try {
      localStorage.setItem(PENDING + id, `${SESSION}:${n}:${wsRev}\n${text}`);
      void wsWriting.then(() => { if (!wsLatest.size && !wsRefused) dropPending(id, SESSION + ":"); });
    } catch {}
  }
  if (!pageGone && document.visibilityState !== "hidden") return;
  // (and what it was made from, with what is open here, for the next load to put it into what others write: pagesLeft)
  const key = LEFT + id + ":" + SESSION, open = mounted.leftOpen(), at = Date.now(), put = () => {
    try {
      if (!wsAt || (!last && !open.length)) return localStorage.removeItem(key);
      localStorage.setItem(key, JSON.stringify({ gone: pageGone, at, n, rev: wsRev, doc: last ?? wsAt, base: wsAt, flight: wsFlight ?? undefined, open } satisfies PageLeft));
    } catch { try { localStorage.removeItem(key); } catch {} }
  };
  if (pageGone) put();
  else void hold().then(() => { if (!pageGone && document.visibilityState === "hidden") put(); });
};
addEventListener("pagehide", () => { pageGone = true; keepAtOnce(); });
// (here again: nothing is left)
const back = () => { pageGone = false; if (local) try { localStorage.removeItem(LEFT + source.slice(6) + ":" + SESSION); } catch {} };
addEventListener("pageshow", (e) => { if (e.persisted) back(); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") back(); else if (!pageGone) keepAtOnce(); });
// (a title being typed as the page was closed: its file, if that is still its title, follows it now)
if (local) void mounted.opened.then(wsFlush).then(() => {
  const id = source.slice(6), to = localStorage.getItem(RETITLED + id);
  if (to === null) return;
  if ((wsAt?.title ?? "") === to) boardRenameSoon(id, to); else localStorage.removeItem(RETITLED + id);
}).catch(() => {});
// (for the page whose pane this is in, of this very origin: Activity)
if (q.get("embed") === "1") (window as any).sagebrushBoard = { tab: TAB, kernel: mounted.kernel, stop: mounted.stop };
// (in a page's pane: that the board is drawn, for it to take its "Opening…" away)
if (window.parent !== window && (framedPane || q.get("embed") === "1")) void mounted.opened.catch(() => {}).then(() => requestAnimationFrame(() => parent.postMessage({ sagebrush: "shown", version: 1 }, "*")));
// (embedded in the Agents page's pane: that page asks before it loads afresh, {t: "may-close", id}, as it asks a .tex's
//  editor, and hears whether everything here is kept, {t: "may-close", id, ok}; only from the frame's own parent, of this
//  very origin. Marked in one step with the board: from here there may be something to keep)
if (q.get("embed") === "1" && window.parent !== window) {
  document.documentElement.dataset.asks = "may-close";
  // (the pane has the site's name, the account and the file's name: here only a title of the board's own)
  const at = (k: string) => document.querySelector<HTMLElement>(`#board [data-sbb="${k}"]`), title = at("title");
  for (const k of ["home", "acct"]) at(k)?.style.setProperty("display", "none");
  if (title) {
    const own = () => title.style.setProperty("visibility", title.querySelector("input") || !/^(Untitled( board)?)?$/.test(title.textContent!.trim()) ? "visible" : "hidden");
    new MutationObserver(own).observe(title, { childList: true, characterData: true, subtree: true });
    own();
  }
  addEventListener("message", (e) => {
    if (e.source !== parent || e.origin !== location.origin || e.data?.t !== "may-close") return;
    const id = e.data.id;
    void unsettled().catch(() => "").then((why) => parent.postMessage({ t: "may-close", id, ok: why === null }, location.origin));
  });
}
// the account, right of Share (../workspace/account.ts): Sign in, or your initial and its menu; the site's board page
// only, not a board saved as a file, nor in the Agents page's pane, which has its own; hidden for any other answer
{
  const slot = document.querySelector<HTMLElement>('#board [data-sbb="acct"]');
  if (slot && !file && !paneHere) mountAccount(slot, { storage: () => storageHere?.() });
}
// (its account no longer signed in here: this board's last changes kept first, or asked about)
if (ws) {
  let kept: string | null = null;
  followFiles({ others: () => ws!.others, flush: async () => { kept = ""; kept = await unsettled(); }, unsaved: () => (kept === null ? 0 : 1), close: (why) => ws!.letGo(why) });
}
// (N-2's offer focused once the caption shows it)
if (offerNotebook) {
  let tries = 0;
  const focusOffer = () => { const a = document.querySelector<HTMLAnchorElement>('a[href^="/?openas="]'); if (a) a.focus(); else if (++tries < 50) setTimeout(focusOffer, 100); };
  focusOffer();
}
// (an agent on this computer, paired with this page (workspace/agent-ui.ts): ⋯ ▸ Connect an agent…, a ?pair= link, or an
// agent this browser remembers. Not in the desktop app or a board saved as a file: pages the agent's program doesn't accept)
if (ws && !file && !TAURI) {
  // (a reload of this tab keeps the agent, from the tab's reload record, while the grant lasts (decided Nov 19 2026))
  const agent = mountAgentPairing(ws, { branches: gitBranches, reload: { scope: { workspace: `sagebrush-workspace/${ws.identity.workspace}`, page: location.origin + location.pathname } } });
  const item = document.querySelector<HTMLButtonElement>('#board [data-sbb="agent"]');
  if (item) {
    item.hidden = false;
    item.onclick = () => agent.connect(undefined, undefined, document.querySelector<HTMLElement>('#board [data-sbb="menubtn"]') ?? undefined);
  }
  // (⋯ ▸ Review changes…: the person's review of an agent's branches, in a dialog, its chunk fetched at the click)
  const rv = document.querySelector<HTMLButtonElement>('#board [data-sbb="review"]');
  if (rv) {
    showWhenBranches(ws, rv);
    rv.onclick = () => void openReviewDialog(ws.reviewHost(), new URL("../", import.meta.url));
  }
}
// ⋯ ▸ Terminal (plan-bash-shell r8c E5.1, TP-5's follow-up to #326): the notebook page's bottom dock, on the board page
// too, on every host as the terminal is (T358-1); and the terminal's ps and top (web/shell/presence.ts): this tab's board,
// by name, path, language and visibility only, and its terminal.  The shell's module and set are the site's, a directory
// up (this page is /board/).  One ShellHost per page tab, made at the first open, with the person principal.
{
  let term: any = null, clearing: Promise<unknown> = Promise.resolve();
  const here = async () => {
    let path: string | undefined, mode: string | undefined;
    try {
      if (ws && local) {
        path = await ws.pathOf("board", source.slice("local:".length));
        if (path) mode = (await ws.stat(path))?.mode;
      }
    } catch {}
    const procs: any[] = [{ tab: TAB, kind: "board" as const, name: document.title.replace(/\s*[\u00b7\u2014-]\s*Sagebrush$/, "") || "board", path, mode,
      state: document.hidden ? "hidden" : "idle", since: Math.round(performance.timeOrigin), heap: (performance as any).memory?.usedJSHeapSize }];
    const state = mounted.kernel();
    if (state === "running") procs[0].state = state;
    if (state) procs[0].kernel = { state, key: "board", ...(state === "running" ? { end: "Stop" } : {}) };
    if (term) procs.push({ tab: TAB, kind: "terminal", name: "bash", mode: "bash", state: term.busy ? "running" : "idle", since: term.since });
    return procs;
  };
  answerPresence(here, (_, how) => { if (how !== "Stop" || mounted.kernel() !== "running") return false; mounted.stop(); return true; });
  const termBtn = document.querySelector<HTMLButtonElement>('#board [data-sbb="term"]');
  const termEnd = document.querySelector<HTMLButtonElement>('#board [data-sbb="termend"]');
  if (termBtn && ws) {
    termBtn.hidden = false;
    // (End terminal session…: shown while the Terminal is open (William's H9: the dock's ✕ only closes it; with it
    //  closed, Terminal opens it again first, as on the notebook page)
    if (termEnd) {
      termEnd.onclick = () => term?.endAsk();
      addEventListener("sb-term-place", () => { termEnd.hidden = !term?.shown; });
    }
    // (the panel gives focus back to its opener, else to the page's ⋯ button, #morebtn, as on the notebook page: TP-7)
    const more = document.querySelector<HTMLElement>('#board [data-sbb="menubtn"]');
    if (more && !document.getElementById("morebtn")) more.id = "morebtn";
    // (a press on the board takes the focus from the dock, so its keys are the board's again: board's B363-1)
    document.getElementById("board")!.addEventListener("pointerdown", () => {
      const a = document.activeElement as HTMLElement | null;
      if (a?.closest(".sb-term")) a.blur();
    }, true);
    // (open FILE: a notebook or board in a new tab, as the file browser's open in a new tab does)
    const open = async (p: string) => {
      const e = await ws.stat(p);
      if (!e) throw new Error("No such file or directory");
      if (e.kind === "folder") throw new Error("Is a directory");
      if (e.kind !== "notebook" && e.kind !== "board") throw new Error("only a notebook or a board opens from here (a data file opens in the notebook page's preview)");
      openEntry(e, "tab");
      return `opened ${p} (a ${e.kind}, in a new tab)`;
    };
    const shellSet = async () => {
      for (const url of ["../shell/preview-set.json", "../pkgset/latest.json"]) {
        try {
          const r = await fetch(url, { cache: "no-store", redirect: "error" });
          if (!r.ok) continue;
          const j = await r.json();
          const S = j?.S ?? j?.id ?? (typeof j === "string" ? j : null);
          if (typeof S === "string" && /^[0-9a-f]{64}$/.test(S)) return S;
        } catch {}
      }
      return null;
    };
    termBtn.onclick = async () => {
      if (!term) {
        const S = await shellSet();
        if (!S) return alert("The terminal isn't available on this site: it has no shell package set.");
        // (the module, a directory up: a variable, so the bundler leaves it to the browser)
        const mod = "../shell/terminal.js";
        let openTerminal: any;
        try { ({ openTerminal } = await import(mod)); } catch (e) { return alert("The terminal didn't load: " + String((e as Error)?.message ?? e)); }
        if (term) return term.toggle();
        // (H9: the folder and commands this workspace's Terminal kept, given back, and kept again as commands end)
        // (an End session's clear finished first, and none since what was read: never cleared commands in the new Terminal;
        //  an End meanwhile (another Open's Terminal, ended) makes a new clear, so what was read is read again after it)
        let keep: Awaited<ReturnType<typeof termKeep>>, was: Promise<unknown>;
        do {
          await (was = clearing);
          keep = await termKeep(ws);
          if (term) return term.toggle();
        } while (was !== clearing);
        term = openTerminal({ ws, S, base: "../", exact, open, here, tab: TAB });
        keep.attach(term);
        term.onEnd = () => {
          term = null; (window as any).__sbTerm = null; if (termEnd) termEnd.hidden = true;
          clearing = keep.clear().then((ok) => { if (!ok) alert("The commands kept in this browser couldn't be cleared."); });
        };
        if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) (window as any).__sbTerm = term; // (the tests' handle, on a loopback host only: web/shell/test-panel-page.mjs)
      }
      term.toggle();
    };
  }
}
if (bench) {
  mounted.board.setItems(synthetic(Number(q.get("items") ?? 2000), Number(q.get("strokes") ?? 20000)));
  mounted.board.setCamera({ x: 0, y: 0, z: 1 });
}
// first paint: the end of the first render after load
requestAnimationFrame(() => requestAnimationFrame(() => { (window as any).firstPaint = performance.now(); }));

// (for tests: mount and unmount boards on this page with its host: test-mount.mjs)
export { mountBoard, host, mounted };
// (for a host whose documents are kept elsewhere: a copy in this browser first; the tests' fake remote)
export { cachedStore, IdbDocCache, merge3, docHash } from "./cached";

// (?embed=1 in a frame of this site's own: the Agents page's pane beside a chat, which has its own file browser: no
//  sidebar and no Files button here, as the LaTeX editor's embed (William, Dec 15: the board "appears all wrong" there))
const inPane = q.get("embed") === "1" && window.parent !== window;
if (inPane) document.head.append(Object.assign(document.createElement("style"), { textContent: '[data-sbb="top"] > [data-sbb="home"] { display: none !important; }' }));
// The file browser (design §4): a sidebar on the left, over the board's
// left edge (which moves aside), shown and hidden by Files in the window's top-left corner (workspace/files-toggle.ts),
// remembered with the notebook page's; on every board the workspace is open for, this browser's or not
if (ws && !inPane) {
  const side = document.createElement("div");
  side.id = "wssidebar";
  side.style.cssText = "position:fixed;left:0;top:0;bottom:0;width:272px;border-right:1px solid #d4d4cb;z-index:30";
  side.hidden = true;
  document.body.append(side);
  const btn = document.createElement("button");
  btn.textContent = "Files";
  btn.title = "Your notebooks, boards and files (in this browser)";
  btn.setAttribute("aria-pressed", "false");
  btn.dataset.sbb = "files";
  const boardEl = document.getElementById("board")!;
  let browser: ReturnType<typeof mountBrowser> | null = null;
  exportAllHere = () => { show(true); browser?.exportAll(); };
  storageHere = () => { show(true); browser?.storage(); };
  const phone = () => matchMedia("(max-width: 640px)").matches;
  const show = (on: boolean) => {
    side.hidden = !on;
    document.body.classList.toggle("wsfiles", on);
    boardEl.style.left = on && !phone() ? "var(--sbfw, 272px)" : "";
    side.style.width = phone() ? "" : "var(--sbfw, 272px)";
    side.style.right = phone() ? "0" : "";
    btn.setAttribute("aria-pressed", String(on));
    try { localStorage.setItem("sagebrush-files-sidebar", on ? "1" : "0"); } catch {}
    dispatchEvent(new Event("resize"));
    if (on && !browser) browser = mountBrowser(side, {
      ws,
      current: () => (local ? { kind: "board", ref: source.slice(6) } : undefined),
      open: openEntry,
      openFile: (e: Entry, tab: boolean, anyText?: boolean) => openTex(e, tab) || openCode(e, tab, anyText),
      ...(newLatexHere ? { newLatex: (folder: string) => void newLatexHere(folder) } : {}),
      // (From an example…: the board's own, as its File menu has it)
      fromExample: () => document.querySelector<HTMLElement>('[data-sbb="filemenu"] [data-sbb="examples"]:not([disabled])')?.click(),
      upload: (files, folder) => uploadToWorkspace(ws, files, mounted.agent.snapshot().doc?.mode ?? "python", folder),
      openAs: (e, as) => openAsHere(ws, e, as, mounted.agent.snapshot().doc?.mode ?? "python").then((err) => (err ? `"${nameOf(e.path)}" couldn't be opened as a ${as}: ${err}` : undefined)),
      close: () => show(false),
      // (Agents…: the agents page, left as for any other page, this board's saves made first; not in the desktop app,
      // which has no agents page yet (#1542))
      ...(desktopApp ? {} : { agents: () => void leaveFor("/agents/", "Agents") }),
      // (Show in folder, and where the files are: the desktop app's workspace is real files on the computer (#1539))
      ...(desktopApp ? { reveal: (p: string) => TAURI!.core.invoke("disk_reveal", { path: p }), where: () => boardWsFolder } : {}),
      // (the Storage panel's export: its lazy chunk at the site's root, beside the notebook page)
      exportUrl: (f) => new URL("/" + f, location.href).href,
      // (a file's preview: the PDF preview's lazy chunk, at the site's root as the export's is)
      assetUrl: (f) => new URL("/" + f, location.href).href,
      // (and this board's own saves settled first, as settled() waits for them before the page goes elsewhere:
      // what is being written kept, every save made, a refused save said, never a second writer (the correctness review's E1-A5))
      saveOpen: async () => {
        for (let i = 0; ; i++) {
          if (!(await inTime(mounted.keepWriting()))) throw new Error("this board's last change is still being drawn (a picture or the math in it is slow to load); try again in a moment");
          const saves = wsFlush();
          if (!(await inTime(saves))) throw new Error("this board's last changes are still being saved (your files are busy); try again in a moment");
          if (local && ws && wsRefused) throw new Error(`this board's last changes aren't kept in your files (${String(wsRefused.message).slice(0, 200)}), so it isn't exported as it is now`);
          if (!mounted.writing() && !mounted.unkept() && wsFlush() === saves) return;
          if (i >= 9) throw new Error("this board is still being written; try again in a moment");
        }
      },
      // (this board renamed here: its title follows, saved by this page as
      // its other changes are, never written beside them: CORR-0B0-2)
      retitles: (e) => e.kind === "board" && e.ref === source.slice(6),
      renamed(e, was) {
        if (e.kind === "board" && e.ref === source.slice(6)) {
          const base = (p: string) => splitExt(nameOf(p))[0];
          void mounted.retitle(base(e.path), base(was));
        }
      },
    });
  };
  btn.onclick = () => show(side.hidden !== false);
  filesToggle(btn, () => show(side.hidden !== false), () => !side.hidden);
  // (their width: the edge at their right; the board redraws for the room it has)
  filesResize(side, () => dispatchEvent(new Event("resize")));
  let pref: string | null = null;
  try { pref = localStorage.getItem("sagebrush-files-sidebar"); } catch {}
  if (pref === "1") show(true);
}
(window as any).board = mounted.board;
(window as any).boardBench = mounted.bench;
(window as any).sagebrush = { ...(window as any).sagebrush, leaving: () => held, board: mounted.agent, ...(ws ? { workspace: ws.forAgent("agent:page"), saveLog: () => wsLog.slice(), wsFlush } : {}),
  // (wsFlush: the page's save queue, for tests to await until it stops changing: test-workspace-pages.mjs)
  // (the board journal's store, for tests: test-board-journal-page.mjs)
  ...(journalOn ? { boardJournal: () => jstore, boardJournalHook: BOARD_PAGE_HOOK } : {}) };
