// The file browser (design/workspace-files.md §4): the workspace's tree, in
// both pages: a sidebar (on a phone, a full-screen sheet).  Folders open and
// close; an icon for each kind; Recent at the top; a search; each row's ⋯
// (Open, Open in a new tab (a new window in the app), Rename, Duplicate, Download, Copy path, Move to
// Trash); New (notebook, board, folder) and Upload; files dropped on a
// folder are uploaded there; Trash, with Restore and, for the person alone,
// Delete forever and Empty Trash.  Opening is the page's (host.open).
// A data file opens its preview, with its earlier versions; a folder's ⋯
// deletes older versions in it; the foot's meter opens the Storage panel
// (preview.ts, step 2b).
// On a CoCalc project's files (project-files.ts, Sagebrush in a cocalc.ai project, plan S7) the tree is the project's,
// read folder by folder as they open; what only this browser's workspace has (sync, versions and the file preview,
// the Storage panel, Open in 3D) isn't offered, nor, while the project's files are read-only here, any write.
import { Workspace, WorkspaceError, LIMITS, type Entry, type TrashGate } from "./api";
import { TRASH, freePath, join, kindOf, nameOf, parentOf, splitExt, within, type DocKind } from "./paths";
import { fileHead, openableAsFile } from "./upload";
import { dropFolderVersions, estimate, fmtBytes, openPreview, openStorage } from "./preview";
import { SyncOwner } from "./sync-owner";
import { NB_AGAIN_MS, readNotebooks, sidebarLine, sidebarTitle, type Notebooks, type ReadUnacked } from "./sync-panel";
import { rowIcons, ROWICON } from "./sync-rows";
import { fileRowMeta, fileRowTitle, fmtSize, isElsewhere, staysThere, type ContentHere } from "./row-meta";
import { stayAsker } from "./doc-sync-switch";
import { fileLabel, NEW_ITEMS } from "./filemenu";
import { agentsIcon, modeSwitch } from "./mode-switch";
import { inApp as tauriApp } from "../tauri-ipc";
import { spaceOffered } from "./space-gate";
import { serialRefresh } from "./serial-refresh";
import type { ProjectFiles } from "./project-files";
import { locations, onLocations, registerLocation, type FileLocation, type LocationEntry } from "./locations";
import { browserLocation } from "./location-browser";
/** (the registry, from the browser's own module: a page and its tests register through the same one) */
export { registerLocation, locations } from "./locations";
// (a board copy's pictures not copied as files: kept in this browser, which the copy shows them from)
import { keepHere } from "../board/images";
// (built with __SB_NO_SYNC__ (the board frame and exports, web/build.ts): no sync owner, panel or client is in that
// copy; elsewhere the define is absent or false, and everything is as before)
declare const __SB_NO_SYNC__: boolean | undefined;
// (the LaTeX editor's define: true only in a build with it, web/build.ts; false or absent, its hooks fold away)
declare const __SB_LATEX__: boolean | undefined;
const NO_SYNC = typeof __SB_NO_SYNC__ !== "undefined" && __SB_NO_SYNC__;
// (the 3D view's hooks, Open in 3D: offered where ./space-gate.ts says (a build with them, a host of web/build.ts
// SPACE_HOSTS, never the desktop app); their code is a chunk of its own, sagebrush-space3d.js (./space3d.ts), fetched when chosen)
declare const __SB_SPACE__: boolean | undefined;
// (each use tests the define first, so a build without them drops the use whole; openIn3D is at the end of this file)

/** Empty Trash's question.  In the desktop app, whose Trash is a folder on the computer (.Trash in Sagebrush's
 * folder), it says that everything in it goes, a file changed by another program while it was there too. */
export const emptyTrashQuestion = (desktop: boolean) =>
  desktop
    ? "Delete everything in Trash for good, including files changed outside Sagebrush while they were in Trash? This can't be undone: their histories and old versions go too."
    : "Delete everything in Trash for good? This can't be undone: their histories and old versions go too.";

export type BrowserHost = {
  /** This browser's workspace, or a CoCalc project's files (project-files.ts). */
  ws: Workspace | ProjectFiles;
  /** The heading over the tree ("This browser" if none: a CoCalc project's page names the project). */
  heading?: string;
  /** The document open in the page, if any: known by its id, wherever it is
   * moved to meanwhile (here, or in another tab). */
  current?: () => { kind: "notebook" | "board"; ref: string } | undefined;
  /** Open an entry: in this page, or in a new tab (in the desktop app, a new window: `windows`). */
  open(e: Entry, how: "here" | "tab"): void;
  /** The desktop app (#1541): "tab" opens a window of the app's own, so the menu says "Open in a new window". */
  windows?: boolean;
  /** A file the page opens in an editor of its own rather than the file preview (the board page: a .tex file in the
   * LaTeX editor, on the notebook page's /?tex=); true if it took the file. (The notebook page's own hook, __sbTex,
   * is web/latex/boot.ts's.) */
  openFile?(e: Entry, tab: boolean, anyText?: boolean): boolean;
  /** openFile is asked first, before the LaTeX and code editors' own hooks (the agents page: a file opens beside the
   *  chat rather than on its own page, and the hooks take only what openFile declines). */
  openFileFirst?: boolean;
  /** New ▸ LaTeX document, in `folder` (the page's LaTeX editor: web/latex/boot.ts); none: not offered (U0). */
  newLatex?(folder: string): void;
  /** New ▸ From an example… (the page's examples); none: not offered (U0). */
  fromExample?(): void;
  /** A data file of a kind the page recognises opened as a document: a converted copy beside it (upload.ts, design §3); none: not offered. */
  openAs?(e: Entry, as: DocKind): void | Promise<void | string>;
  /** Upload files into a folder (the notebook page tells Python); else the browser writes them itself. */
  upload?(files: File[], folder: string): Promise<void | string>;
  /** An entry about to be renamed here: its rename asked for anywhere else on the page is superseded. */
  renaming?(e: Entry): void;
  /** Whether the page has this document open and retitles it itself (in renamed), saved with its other changes. */
  retitles?(e: Entry): boolean;
  /** An entry renamed or moved here, from `was` (the page retitles what it has open). */
  renamed?(e: Entry, was: string): void;
  /** (tests) whether notebooks' contents stay on the device that made them; else the page's one asker (pageStay) */
  notebooksStay?: () => Promise<boolean>;
  /** (tests) the notebooks' count the sync line reads (readNotebooks), else the history database's */
  readUnacked?: ReadUnacked;
  /** Hide the file browser (its ✕); none: no ✕. */
  close?(): void;
  /** To the agents page (Agents… at the foot, and the switch's Agents): the page leaves the way it leaves for any
   * other page, its own saves made first; none (the Open… dialog, the desktop app): no Agents…, and no Files | Agents
   * switch. */
  agents?(): void;
  /** Open a file of another Files location (locations.ts: a Cloud volume, a machine): the page shows it (the Agents
   *  page: beside the chat). None: those rows have no open action (as before), their folders still open in place. */
  openLocation?(loc: FileLocation, e: LocationEntry, how: "here" | "tab"): void;
  /** Show in folder (the desktop app, whose workspace is real files on the computer: #1539): the system's file
   * manager at this workspace path ("/" the workspace's own folder); none: not offered. */
  reveal?(path: string): Promise<unknown>;
  /** Where the workspace's files are on the computer (the desktop app's folder), for the Storage panel to say;
   * none or undefined: not said. */
  where?(): string | undefined;
  /** The Storage panel's "Export all current files (.zip)" (export plan E1 r2c): where the lazy export chunk's files
   * are, and this tab's open documents saved first; without exportUrl, not offered. */
  exportUrl?: (file: string) => string;
  /** Where the page's lazy chunks are, for a file's preview (a PDF's, preview.ts PDF_CHUNK); without it, a PDF is only
   * downloaded. */
  assetUrl?: (file: string) => string;
  /** Share folder… on a folder's ⋯ (book links B2): the page's dialog; without it, not offered */
  shareFolder?: (e: Entry) => void;
  /** whether this browser holds My files' recent files only: what stays is the person's to say (Keep on this device) */
  recent?: () => boolean;
  saveOpen?: () => Promise<void>;
  /** The document open in the page (e, or inside the folder e) is about to go to Trash: the page saves what it has
   * yet to save, then opens another document in its place. A string: not done, and why (it stays open, nothing is
   * moved). None: the page can't, and an open document isn't moved to Trash. */
  trashing?(e: Entry): Promise<string | void | TrashGate>;
  /** Every Move to Trash of what is open here, once it has settled (moved, refused or failed): `gate` is what trashing
   * returned (none if it refused), `moved` what went to Trash if it did (the page releases its navigation hold, and
   * tells a navigation that waited into it, with `dropped`). */
  trashDone?(gate: TrashGate | undefined, moved?: TrashMoved): void;
};
/** What went to Trash, for a navigation that waited into it (#447 r5c, board's (A)): said as not opened, with Restore
 * and open while it can still be put back (`open` opens the notebook asked for once it is). */
export type TrashMoved = { entry: Entry; dropped(name: string, open: () => Promise<unknown>): void };

const OPEN_KEY = "sagebrush-files-open";
/** New ▸ File…'s words (the file panel's New, and a folder's ⋯ as "New file here…") */
export const NEW_FILE = "File…";
/** Recent's lengths to choose from (clicking Recent), the first the default; kept in this browser. */
export const RECENT_CHOICES = [5, 10, 20, 50];
const RECENT_KEY = "sagebrush-files-recent";
const recentCount = () => { const n = Number(localStorage.getItem(RECENT_KEY)); return RECENT_CHOICES.includes(n) ? n : RECENT_CHOICES[0]; };
/** Files' order in a folder: by name, or by last modified (newest first); folders first either way.  Kept in this browser. */
const sortBy = (): "name" | "modified" => { try { return localStorage.getItem("sagebrush-files-sort") === "modified" ? "modified" : "name"; } catch { return "name"; } };
const setSortBy = (v: "name" | "modified") => { try { localStorage.setItem("sagebrush-files-sort", v); } catch {} };
/** At most this many rows drawn at once; past it, a row says how many more (LIMIT-0B0-2). */
const MAX_ROWS = 1000;

const ICONS: Record<string, string> = {
  notebook: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="1.5" width="11" height="13" rx="1.5" fill="none" stroke="#2a6fb0" stroke-width="1.4"/><path d="M5 5h6M5 8h6M5 11h4" stroke="#2a6fb0" stroke-width="1.3"/></svg>',
  board: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="#8a3b8f" stroke-width="1.4"/><rect x="3.5" y="5" width="4" height="3" rx=".6" fill="#8a3b8f"/><rect x="9" y="8.5" width="3.5" height="3" rx=".6" fill="#8a3b8f"/></svg>',
  table: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1" fill="none" stroke="#0b7a52" stroke-width="1.4"/><path d="M1.5 6h13M1.5 9.5h13M6 2.5v11M10.5 2.5v11" stroke="#0b7a52" stroke-width="1"/></svg>',
  image: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="#975200" stroke-width="1.4"/><circle cx="5.5" cy="6" r="1.4" fill="#975200"/><path d="M2.5 12.5l4-4 3 3 2-2 3 3" fill="none" stroke="#975200" stroke-width="1.2"/></svg>',
  file: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 1.5h6l3 3v10h-9z" fill="none" stroke="#5f665f" stroke-width="1.4"/><path d="M5.5 7.5h5M5.5 10h5M5.5 12.5h3" stroke="#5f665f" stroke-width="1"/></svg>',
  folder: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4a1 1 0 0 1 1-1h3.5l1.5 1.5h6a1 1 0 0 1 1 1V12.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" fill="#d8cfa8" stroke="#a89a5c" stroke-width="1"/></svg>',
};
const iconOf = (e: Entry) => {
  if (e.kind !== "file") return ICONS[e.kind];
  const ext = splitExt(nameOf(e.path))[1].toLowerCase();
  if ([".csv", ".tsv", ".xlsx", ".xls"].includes(ext)) return ICONS.table;
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"].includes(ext)) return ICONS.image;
  return ICONS.file;
};
/** The narrowest list (px) that shows each row's last-modified time, measured: a row's fixed parts take 135 px of a
 * 271 px list and the time 60 more, so a 24-character name ("Number theory (10).ipynb", 169 px) keeps all its room
 * from 364 px on.  The page's default left sidebar (272 px) shows names only; the side panel (380 px) shows times. */
const TIME_MIN_WIDTH = 364;
const fmtExact = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const fmtWhen = (t: number) => {
  const d = Date.now() - t;
  if (d < 60e3) return "just now";
  if (d < 3600e3) return `${Math.floor(d / 60e3)} min`;
  if (d < 864e5) return `${Math.floor(d / 3600e3)} h`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

const STYLE = `
.sbfiles { display: flex; flex-direction: column; min-height: 0; height: 100%; background: var(--sbf-bg, #f6f5f0); color: var(--sbf-fg, #1f2421); font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
.sbfiles .fh { display: flex; gap: 4px; padding: 10px 10px 6px; align-items: center; }
.sbfiles .fh .sb-mode { margin-left: 4px; }
.sbfiles .fh b { flex: 1; }
.sbfiles .fwho { padding: 0 12px 6px; font-size: 12px; color: #5a615a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sbfiles .ib { border: 0; background: none; padding: 3px 7px; border-radius: 5px; color: #5d645f; font: inherit; font-size: 15px; line-height: 1; cursor: pointer; }
.sbfiles .ib:hover, .sbfiles .ib:focus-visible { background: #e6e5de; }
/* (U2, William: "Selecting a checkbox MUST NOT move the checkbox or row". The search box and the selection bar share
   one slot, stacked in a grid cell, both always laid out (the bar hidden by visibility, not display): its height never
   changes, so nothing under it moves; while rows are selected the bar covers the search box) */
.sbfiles .ftop { display: grid; margin: 0 10px 6px; }
.sbfiles .ftop > * { grid-area: 1 / 1; min-width: 0; }
.sbfiles.selecting .fsearch { visibility: hidden; }
.sbfiles .fsearch { margin: 0; border: 1px solid #d4d4cb; border-radius: 6px; padding: 5px 8px; font: inherit; font-size: 13px; background: #fff; }
.sbfiles .ftree { flex: 1; overflow: auto; padding: 0 4px 8px; container-type: inline-size; }
.sbfiles .fgrp { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: #5d645f; padding: 8px 8px 3px; }
/* (Recent's heading a button: how many it shows, a menu; its open chevron as the folders' and the dropdowns') */
.sbfiles button.fgrp { display: flex; align-items: center; gap: 6px; border: 0; background: none; font-family: inherit; cursor: pointer; border-radius: 4px; }
.sbfiles button.fgrp:hover { color: var(--sbf-fg, #1f2421); }
.sbfiles button.fgrp::after { content: ""; width: 5px; height: 5px; border-right: 1.4px solid currentColor; border-bottom: 1.4px solid currentColor; transform: translateY(-2px) rotate(45deg); }
/* (a recent file whose name another recent one has too: its folder after the name, so the two can be told apart) */
/* (its folder small, on the line above the name (William: the path first is clearer), so neither is cut short) */
.sbfiles .frow .n.withdir { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.sbfiles .frow .n .nm, .sbfiles .frow .n .rdir { overflow: hidden; text-overflow: ellipsis; }
.sbfiles .frow .n .rdir { color: #5d645f; font-size: 11px; font-weight: 400; }
.sbfiles .frow { display: flex; align-items: center; gap: 7px; padding: 3px 4px 3px 8px; border-radius: 6px; white-space: nowrap; cursor: pointer; user-select: none; }
.sbfiles .frow:hover { background: #ecebe4; }
.sbfiles .frow:focus-visible { outline: 2px solid #4a6b49; outline-offset: -2px; }
.sbfiles .frow.cur { background: #e6eedf; font-weight: 600; }
.sbfiles .frow.drop { outline: 2px dashed #4a6b49; background: #eef4ea; }
.sbfiles .frow.missing .n, .sbfiles .frow.elsewhere .n { color: #8a8f8b; font-style: italic; }
.sbfiles .frow .ic { width: 16px; height: 16px; flex: none; display: inline-flex; }
.sbfiles .frow .ic svg { width: 16px; height: 16px; }
.sbfiles .frow .chev { display: inline-grid; place-items: center; width: 14px; height: 14px; color: #6b716c; flex: none; }
.sbfiles .frow .chev.folder::before { content: ""; width: 6px; height: 6px; border-right: 1.6px solid currentColor; border-bottom: 1.6px solid currentColor; transform: translateX(-1px) rotate(-45deg); }
.sbfiles .frow .chev.folder.open::before { transform: translateY(-2px) rotate(45deg); }
.sbfiles .frow .n { overflow: hidden; text-overflow: ellipsis; flex: 1; }
.sbfiles .frow .m { color: #5d645f; font-size: 11.5px; }
/* (a row's last-modified time, beside its kind: only where the list is wide enough that the names keep their room;
   a phone's list, or one dragged narrow, shows names only; the exact time is on the name's hover either way) */
.sbfiles .frow .t { color: #5d645f; font-size: 11.5px; flex: none; width: 4.6em; text-align: right; font-variant-numeric: tabular-nums; }
@container (max-width: ${TIME_MIN_WIDTH - 1}px) { .sbfiles .frow .t { display: none; } }
/* (a phone's layout: names only, whatever the width) */
@media (max-width: 640px) { .sbfiles .frow .t { display: none; } }
.sbfiles .frow .si { color: #5d645f; font-size: 11.5px; }
.sbfiles .fsync { font-size: 12px; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sbfiles .frow .more { visibility: hidden; }
.sbfiles .frow:hover .more, .sbfiles .frow:focus-within .more, .sbfiles .frow.cur .more { visibility: inherit; }
.sbfiles .frow input { flex: 1; font: inherit; padding: 1px 4px; border: 1px solid #4a6b49; border-radius: 4px; min-width: 0; }
.sbfiles .frow .extnote { flex: none; font-size: 11.5px; color: #8a5a00; }
/* (B2: a row's checkbox, at its left: shown on the row pointed at or focused, and on every row while any is selected) */
/* (a span with role=checkbox, not an <input>: a row's one input stays its name typed in place) */
.sbfiles .frow .sel { flex: none; box-sizing: border-box; width: 14px; height: 14px; border: 1.5px solid #8a8f8b; border-radius: 3px; display: inline-flex; align-items: center; justify-content: center; font-size: 10px; line-height: 1; color: #fff; cursor: pointer; visibility: hidden; }
.sbfiles .frow .sel[aria-checked=true] { background: #4a6b49; border-color: #4a6b49; }
.sbfiles .frow:hover .sel, .sbfiles .frow:focus-within .sel, .sbfiles.selecting .frow .sel { visibility: inherit; }
.sbfiles .frow.picked { background: #e6eedf; }
.sbfiles .fsel { display: flex; gap: 8px; align-items: center; margin: 0; padding: 0 0 0 4px; font-size: 12.5px; color: #5d645f; background: var(--sbf-bg, #f6f5f0); }
.sbfiles .fsel[hidden] { display: flex; visibility: hidden; }
.sbfiles .fsel input { margin: 0; cursor: pointer; }
.sbfiles .fsel .sp { flex: 1; }
.sbfiles .ffoot { border-top: 1px solid #d4d4cb; padding: 7px 12px; font-size: 12px; color: #5d645f; display: flex; gap: 12px; align-items: center; }
.sbfiles .ffoot .sp { flex: 1; }
/* (Agents…, one big button above the foot: a person in their files finds the agents chat without knowing the small
   switch at the top) */
.sbfiles .fagents { flex: none; display: flex; align-items: center; gap: 10px; margin: 8px 10px; padding: 10px 12px; border: 1px solid #d4d4cb; border-radius: 10px; background: #fff; color: inherit; font: inherit; font-size: 15px; font-weight: 600; text-align: left; cursor: pointer; }
.sbfiles .fagents:hover { border-color: #b9b6a8; }
.sbfiles .fagents:focus-visible { outline: 2px solid #4a6b49; outline-offset: 1px; }
.sbfiles .fagents svg { width: 20px; height: 20px; flex: none; }
.sbfiles .fempty { padding: 12px; color: #5d645f; font-size: 13px; }
.sbfiles .lerr { margin-left: 8px; color: #a1260d; font-size: 12px; }
.sbfiles .lbadge { margin-left: 8px; color: #5d645f; font-size: 12px; }
.sbfiles .lrow[aria-expanded]::before { content: "▸"; color: #5d645f; width: 1.1em; display: inline-block; flex: none; }
.sbfiles .lrow[aria-expanded="true"]::before { content: "▾"; }
.sbfiles .lrow[aria-expanded], .sbfiles .lrow.lopen { cursor: pointer; }
.sbfiles .lkeep, .sbfiles .lrestore { margin-left: 8px; font-size: 12px; padding: 0 6px; }
/* (another location's row in a narrow panel: its name keeps room; its state and error words give way, cut short with
   an ellipsis (whole in the row's accessible name and title); Keep never shrinks) */
.sbfiles .lrow .n { flex: 1 1 40%; min-width: 3em; }
.sbfiles .lrow .lbadge, .sbfiles .lrow .lerr { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.sbfiles .lrow .lkeep, .sbfiles .lrow .lrestore { flex: none; }
.sbfiles .ftoastslot { flex: none; }
.sbfiles .ftoast { margin: 6px 10px; padding: 6px 10px; background: #1f2421; color: #fff; border-radius: 6px; font-size: 13px; display: flex; gap: 10px; align-items: center; box-shadow: 0 2px 8px rgba(0,0,0,.12); }
.sbfiles .ftoast span { flex: 1; min-width: 0; }
.sbfiles .ftoast button { background: none; border: 0; color: #b9e0a5; font: inherit; cursor: pointer; text-decoration: underline; }
.sbfiles .ftoast.err { background: #fdecea; color: #7a2418; border: 1px solid #e0897c; font-weight: 500; }
.sbfiles .ftoast.err::before { content: "⚠"; font-weight: 700; }
.sbfiles .ftoast.err button { color: #7a2418; }
.sbfmenu { position: fixed; z-index: 1000; background: #fff; border: 1px solid #d4d4cb; border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,.14); padding: 5px; min-width: 190px; font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1f2421; }
.sbfmenu button { display: block; width: 100%; text-align: left; border: 0; background: none; padding: 6px 10px; border-radius: 5px; font: inherit; cursor: pointer; color: inherit; }
.sbfmenu button:hover, .sbfmenu button:focus-visible { background: #e6eedf; }
.sbfmenu button.danger { color: #b3261e; }
.sbfmenu hr { border: 0; border-top: 1px solid #d4d4cb; margin: 4px; }
.sbfmenu button.danger:hover, .sbfmenu button.danger:focus-visible { background: #fbe9e7; }
/* (dark: the site's own theme when chosen, else the system's, as index.html's colours are; the focused item as the
   hovered one, never the light theme's pale green under light text) */
:root[data-theme="dark"] .sbfiles { --sbf-bg: #1d211e; --sbf-fg: #e4e6e1; }
:root[data-theme="dark"] .sbfiles .fsearch { background: #161917; color: #e4e6e1; border-color: #39403a; }
:root[data-theme="dark"] .sbfiles .frow:hover { background: #262b27; } :root[data-theme="dark"] .sbfiles .frow.cur, :root[data-theme="dark"] .sbfiles .frow.picked { background: #2b3a29; }
:root[data-theme="dark"] .sbfmenu { background: #1d211e; color: #e4e6e1; border-color: #39403a; box-shadow: 0 8px 24px rgba(0,0,0,.5); }
:root[data-theme="dark"] .sbfmenu button:hover, :root[data-theme="dark"] .sbfmenu button:focus-visible { background: #34452f; color: #f4f6f1; }
:root[data-theme="dark"] .sbfmenu button.danger { color: #ff8a80; }
:root[data-theme="dark"] .sbfmenu button.danger:hover, :root[data-theme="dark"] .sbfmenu button.danger:focus-visible { background: #4a2724; }
:root[data-theme="dark"] .sbfmenu hr { border-top-color: #39403a; }
:root[data-theme="dark"] .sbfiles .fagents { background: #262b27; border-color: #39403a; }
:root[data-theme="dark"] .sbfiles .fwho { color: #b3bab2; }
:root[data-theme="dark"] .sbfiles .lerr { color: #ff8a80; }
:root[data-theme="dark"] .sbfiles .lbadge { color: #b3bab2; }
:root[data-theme="dark"] .sbfiles .lrow[aria-expanded]::before { color: #b3bab2; }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) .sbfiles { --sbf-bg: #1d211e; --sbf-fg: #e4e6e1; }
  :root:not([data-theme="light"]) .sbfiles .fsearch { background: #161917; color: #e4e6e1; border-color: #39403a; }
  :root:not([data-theme="light"]) .sbfiles .frow:hover { background: #262b27; } :root:not([data-theme="light"]) .sbfiles .frow.cur, :root:not([data-theme="light"]) .sbfiles .frow.picked { background: #2b3a29; }
  :root:not([data-theme="light"]) .sbfmenu { background: #1d211e; color: #e4e6e1; border-color: #39403a; box-shadow: 0 8px 24px rgba(0,0,0,.5); }
  :root:not([data-theme="light"]) .sbfmenu button:hover, :root:not([data-theme="light"]) .sbfmenu button:focus-visible { background: #34452f; color: #f4f6f1; }
  :root:not([data-theme="light"]) .sbfmenu button.danger { color: #ff8a80; }
  :root:not([data-theme="light"]) .sbfmenu button.danger:hover, :root:not([data-theme="light"]) .sbfmenu button.danger:focus-visible { background: #4a2724; }
  :root:not([data-theme="light"]) .sbfmenu hr { border-top-color: #39403a; }
  :root:not([data-theme="light"]) .sbfiles .fagents { background: #262b27; border-color: #39403a; }
  :root:not([data-theme="light"]) .sbfiles .fwho { color: #b3bab2; }
  :root:not([data-theme="light"]) .sbfiles .lerr { color: #ff8a80; }
  :root:not([data-theme="light"]) .sbfiles .lbadge { color: #b3bab2; }
  :root:not([data-theme="light"]) .sbfiles .lrow[aria-expanded]::before { color: #b3bab2; }
}
`;
let styled = false;
function style() {
  if (styled) return;
  styled = true;
  document.head.append(Object.assign(document.createElement("style"), { textContent: STYLE }));
}
// (an element: its properties set, "style" as text, its children)
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "style") el.setAttribute("style", String(v));
    else (el as any)[k] = v;
  }
  el.append(...kids);
  return el;
}

/** A popup menu at an element: [label, action] pairs, "-" a rule; closes on a choice, Esc or a click elsewhere. */
type Item = [string, () => void, string?] | "-";
function popup(at: HTMLElement, items: Item[]) {
  // (one open before closed as it closes itself, its listeners too: else its Escape, still listening, took a later
  //  key, a name being typed in place's)
  document.querySelectorAll(".sbfmenu").forEach((m) => ((m as any).sbClose ?? (() => m.remove()))());
  const menu = h("div", { className: "sbfmenu", role: "menu" });
  for (const it of items) {
    if (it === "-") { menu.append(h("hr")); continue; }
    const [label, act, cls] = it;
    const b = h("button", { role: "menuitem", textContent: label, className: cls ?? "" });
    b.onclick = (ev) => { ev.stopPropagation(); close(); act(); };
    menu.append(b);
  }
  // (inside the window, measured: below the element, else above it; scrolling if the window is too short: LIMIT-0B0-3)
  menu.style.maxHeight = `${Math.max(80, innerHeight - 8)}px`;
  menu.style.overflowY = "auto";
  menu.style.visibility = "hidden";
  document.body.append(menu);
  const r = at.getBoundingClientRect(), m = menu.getBoundingClientRect();
  const left = Math.max(4, Math.min(r.left, innerWidth - m.width - 4));
  const below = r.bottom + 2, above = r.top - 2 - m.height;
  const top = below + m.height <= innerHeight - 4 ? below : above >= 4 ? above : Math.max(4, innerHeight - 4 - m.height);
  menu.style.left = left + "px";
  menu.style.top = top + "px";
  menu.style.visibility = "";
  (menu.querySelector("button") as HTMLElement | null)?.focus();
  const close = () => { menu.remove(); removeEventListener("pointerdown", away, true); removeEventListener("keydown", esc, true); };
  const away = (ev: Event) => { if (!menu.contains(ev.target as Node)) close(); };
  const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") { close(); at.focus(); } };
  // (the arrow keys move between the items, wrapping, Home and End to the first and last, as a menu's do)
  menu.onkeydown = (ev) => {
    const bs = [...menu.querySelectorAll("button")].filter((b) => !b.disabled && !b.hidden), i = bs.indexOf(document.activeElement as HTMLButtonElement);
    const to = ev.key === "ArrowDown" ? (i + 1) % bs.length : ev.key === "ArrowUp" ? (i <= 0 ? bs.length - 1 : i - 1) : ev.key === "Home" ? 0 : ev.key === "End" ? bs.length - 1 : -1;
    if (to < 0 || !bs.length) return;
    ev.preventDefault(); ev.stopPropagation(); bs[to].focus();
  };
  (menu as any).sbClose = close;
  setTimeout(() => { if (menu.isConnected) { addEventListener("pointerdown", away, true); addEventListener("keydown", esc, true); } });
  return menu;
}

/** One asker for the page (stayAsker), however many file browsers it mounts */
let pageStay: (() => Promise<boolean>) | null = null;
/** …and what each of them does once it says that they stay, whichever asked: the sidebar and File ▸ Open… say the same */
const onStay = new Set<() => void>();
/** A message at the foot of the list; `under`: what it covers for now, shown again when it goes. */
type Toast = { text: string; undo?: () => unknown; sticky?: boolean; error?: boolean; label?: string; under?: Toast };
export type Browser = { el: HTMLElement; refresh(): Promise<void>; destroy(): void; /** Tests: the minute's refresh, as its timer runs it (true if one started: shown, and none running); how many it started so far. */ minute(): boolean; minutes(): number; /** A message in the file browser's toast; `sticky`: kept until closed (✕), as an upload's refusals are. */ say(text: string, sticky?: boolean): void; /** The Storage panel, with its sync section (the page's account menu). */ storage(): void;
  /** "Export all current files (.zip)": the Storage panel, its export started (File ▸ Download ▸ Everything) */ exportAll(): void };

// (this browser's workspace as the location "browser", while any browser on it is mounted: each mounted browser's
//  handle held; the location registered over one of them, and when that one's browser goes while others stay, over
//  another (separate handles on the one workspace: a page's panel and its Open… dialog))
const ownHolds: { ws: Workspace; label: string }[] = [];
let ownReg: { ws: Workspace; release: () => void } | null = null;
function holdOwn(ws: Workspace, label: string): () => void {
  const h = { ws, label };
  ownHolds.push(h);
  if (!ownReg && !locations().some((l) => l.id === "browser")) ownReg = { ws, release: registerLocation(browserLocation(ws, label)) };
  let done = false;
  return () => {
    if (done) return;
    done = true;
    ownHolds.splice(ownHolds.indexOf(h), 1);
    if (ownReg && ownReg.ws === ws && !ownHolds.some((o) => o.ws === ws)) {
      ownReg.release();
      ownReg = null;
      const next = ownHolds[0];
      if (next) ownReg = { ws: next.ws, release: registerLocation(browserLocation(next.ws, next.label)) };
    }
  };
}

export function mountBrowser(container: HTMLElement, host: BrowserHost): Browser {
  // (the desktop app, #1541: "tab" opens a window of the app's own; the page says so, or the app's markers do)
  const inApp = host.windows ?? ((globalThis as any).__SB_DESKTOP_APP__ === true && tauriApp());
  style();
  const w = host.ws;
  // (a CoCalc project's files, known by their own mark (a test's stand-in for the workspace stays one); else this
  //  browser's workspace, `ws`, null on a project's, where its own features aren't, and writes only once the project's
  //  tree says they are)
  const remote = (w as ProjectFiles).project === true ? (w as ProjectFiles) : null;
  const ws = remote ? null : (w as Workspace);
  const writable = remote ? remote.writable : true;
  // (the Files section's other registered locations, as last read: locations.ts)
  // (its Trash, where it has one (trashDir): read when opened, and again on each change while open)
  // (its folders opened in place: each read when opened, and again on each change while open, numbered as the top's)
  type OtherLocation = { loc: FileLocation; entries: LocationEntry[] | null; error?: string; off: () => void; asked: number; trashOpen: boolean; trash: LocationEntry[] | null; trashError?: string; trashAsked: number; open: Set<string>; kids: Map<string, LocationEntry[] | null>; kidError: Map<string, string>; kidAsked: Map<string, number>; /** Paths whose Keep is asked and not answered yet. */ pinning: Set<string> };
  const others = new Map<string, OtherLocation>();
  // (each write the browser offers: all of them on this browser's workspace; on a project's files only those its tree
  //  says it can do (project-files.ts `can`: New folder, Rename and Move, Move to Trash), so nothing is offered that
  //  would only be refused)
  type Write = "mkdir" | "rename" | "trash" | "create" | "upload" | "duplicate" | "restore" | "emptyTrash";
  const can = (v: Write) => !remote || (remote.can as ReadonlySet<string>).has(v);
  let entries: Entry[] = [], trashView = false, query = "", toast: Toast | null = null;
  const open = new Set<string>(JSON.parse((() => { try { return localStorage.getItem(OPEN_KEY) ?? "[]"; } catch { return "[]"; } })()));
  const saveOpen = () => { try { localStorage.setItem(OPEN_KEY, JSON.stringify([...open].slice(-500))); } catch {} };

  const root = h("aside", { className: "sbfiles" });
  root.setAttribute("aria-label", "Files");
  // (whose files these are, said in the heading itself: on a page whose notebook can run on one of your machines
  //  (?host=), the browser's own panel and the machine's are told apart at a glance, William Dec 9)
  // (the desktop app's workspace is real files on the computer (#1539), not this browser's storage)
  const where = host.heading ?? (host.where || inApp ? "This computer" : "This browser");
  const head = h("div", { className: "fh" }, h("b", { textContent: "Files" }));
  const whose = h("div", { className: "fwho", textContent: where === "This browser" ? "In this browser" : where === "This computer" ? "On this computer" : where, title: `The files shown here: ${where}` });
  const newBtn = h("button", { className: "ib", textContent: "＋", title: "New notebook, board, file or folder" });
  const upBtn = h("button", { className: "ib", textContent: "⇪", title: "Upload files from this computer" });
  const moreBtn = h("button", { className: "ib", textContent: "⋯", title: "Trash, Storage" });
  newBtn.setAttribute("aria-label", "New");
  upBtn.setAttribute("aria-label", "Upload");
  moreBtn.setAttribute("aria-label", "More");
  head.append(newBtn, upBtn, moreBtn);
  newBtn.hidden = !can("create") && !can("mkdir");
  upBtn.hidden = !can("upload");
  // (⋯ offers Trash and Storage (this browser's workspace), else only what the page adds: none, no button)
  moreBtn.hidden = !ws && !writable && !host.reveal && !host.exportUrl;
  // (the page's side panel: the Files | Agents switch where its ✕ was; the corner toggle hides the panel, William Nov 12.
  // Only where the page gives a way to the agents page: none (the desktop app, which has no agents page yet, #1542),
  // no switch, as no Agents… below)
  if (host.close && host.agents) {
    const sw = modeSwitch("files");
    // (its Agents, as Agents… below: the page's own way out)
    const a = sw.querySelector<HTMLButtonElement>('[data-mode="agents"]');
    if (a) a.onclick = () => host.agents!();
    head.append(sw);
  }
  const search = h("input", { className: "fsearch", placeholder: "Search files", type: "search" });
  search.setAttribute("aria-label", "Search files");
  // (the toast at the foot of the files, under the list (board's (d)): a message never moves a row; while it shows the
  // list is that much shorter at its bottom, and what it covers scrolls into view)
  const toastEl = h("div", { className: "ftoastslot" });
  const tree = h("div", { className: "ftree", role: "tree" });
  const foot = h("div", { className: "ffoot" });
  const picker = h("input", { type: "file", multiple: true, hidden: true });
  // (B2, William: rows selected by their checkboxes; a click toggles one, a shift-click the range from the last one
  // clicked, in the order shown; the bar above the list says how many, selects or clears them all, and acts on them.
  // Only rows drawn in the tree are selectable (not Recent's, not Trash's): a row that stops being drawn (its folder
  // closed, a search) leaves the selection, so an action never reaches a row out of sight)
  const selected = new Set<string>();
  let anchor: string | null = null;
  // (U4: the rows being dragged within the list, by path; their drag data's type, which a drop from outside never has)
  let dragging: string[] | null = null;
  // (the rows a drag or Move to… began with, as they were then: a move acts on what the person saw, never on what a
  //  refresh meanwhile shows at that path (a project's file replaced elsewhere is a new entry, refused))
  let draggingSeen: Entry[] = [];
  const MOVE_TYPE = "application/x-sagebrush-paths";
  // (the location this drag was last told it can't drop on, null if none yet; when the last dragover was; the toast that
  //  said so)
  let refusedBy: string | null = null, overAt = -Infinity, refusedToast: typeof toast = null;
  const selAll = h("input", { type: "checkbox" });
  selAll.setAttribute("aria-label", "Select all shown");
  const selCount = h("span");
  const selDownload = h("button", { className: "ib", textContent: "Download", title: "Download the selected files", style: "font-size:12.5px" });
  const selClear = h("button", { className: "ib", textContent: "Clear", title: "Clear the selection (Esc)", style: "font-size:12.5px" });
  const selBar = h("div", { className: "fsel", hidden: true }, selAll, selCount, h("span", { className: "sp" }), selDownload, selClear);
  selBar.setAttribute("role", "toolbar");
  selBar.setAttribute("aria-label", "Selected files");
  // (Agents…, above the foot, where the page gives a way to the agents page)
  const agentsBtn = host.agents ? h("button", { className: "fagents", type: "button", title: "Chat with an agent (Claude, Codex) about your files" }, agentsIcon(), "Agents…") : null;
  if (agentsBtn) agentsBtn.onclick = () => host.agents!();
  root.append(head, whose, h("div", { className: "ftop" }, search, selBar), tree, toastEl, ...(agentsBtn ? [agentsBtn] : []), foot, picker);
  container.append(root);

  // (a toast that isn't sticky goes after 10 s, but never while it is pointed at or holds the focus: its Undo is still
  // being reached for)
  const hideLater = (t: NonNullable<typeof toast>, ms: number) => setTimeout(() => {
    if (toast !== t) return;
    if (toastEl.matches(":hover") || toastEl.contains(document.activeElement)) return void hideLater(t, 2000);
    uncover();
  }, ms);
  const uncover = () => {
    toast = toast?.under ?? null;
    if (toast && !toast.sticky) hideLater(toast, 10_000);
    renderToast();
  };
  const say = (text: string, undo?: () => unknown, sticky = false, error = false, label = "Undo") => {
    toast = { text, undo, sticky, error, label };
    renderToast();
    if (!sticky) hideLater(toast, 10_000);
  };
  /** Said over a warning kept until dismissed, or an Undo: covered, and shown again after */
  const sayOver = (text: string) => {
    let under = toast ?? undefined;
    while (under && !under.sticky && !under.undo) under = under.under;
    say(text);
    toast!.under = under;
  };
  // (focus once the toast it was in has gone: the row given, else the current one, else the list's first; never the body)
  const focusList = (path?: string) => {
    const r = (path ? tree.querySelector<HTMLElement>(`.frow[data-path="${CSS.escape(path)}"]`) : null) ?? tree.querySelector<HTMLElement>(".frow.cur") ?? tree.querySelector<HTMLElement>(".frow");
    r?.focus();
  };
  const renderToast = () => {
    toastEl.replaceChildren();
    if (!toast) return;
    // (an error looks like one, and is announced as one: role=alert, kept until closed)
    const t = h("div", { className: toast.error ? "ftoast err" : "ftoast", role: toast.error ? "alert" : "status" }, h("span", { textContent: toast.text }));
    // (Undo: the focus to the list meanwhile, its row after; another action (Restore and open) takes the focus itself)
    if (toast.undo) { const label = toast.label ?? "Undo", u = h("button", { textContent: label }); const f = toast.undo; u.onclick = () => { toast = null; renderToast(); if (label === "Undo") focusList(); void f(); }; t.append(u); }
    if (toast.sticky) { const x = h("button", { textContent: "✕", title: "Dismiss" }); x.setAttribute("aria-label", "Dismiss"); x.onclick = () => { const had = toastEl.contains(document.activeElement); toast = null; renderToast(); if (had) focusList(); }; t.append(x); }
    toastEl.append(t);
  };
  const sayError = (text: string) => say(text, undefined, true, true);
  const fail = (e: unknown) => sayError(e instanceof WorkspaceError ? e.message : String((e as Error)?.message ?? e));

  // (sync, step 5: the foot's line, "Synced · 2 min ago", … (role=status); hidden with sync off and nothing to say)
  const syncEl = h("button", { className: "ib fsync", title: "Sync: opens the Storage panel" });
  syncEl.setAttribute("role", "status");
  syncEl.onclick = () => storage();
  // (the notebooks' words (readNotebooks) as last read, kept while the state is the same, so the line doesn't flicker;
  // a read is drawn only if no newer draw began meanwhile)
  let syncGen = 0, sideNb: { state: string; nb: Notebooks | undefined } | null = null;
  function showSync() {
    if (NO_SYNC || !ws) { syncEl.hidden = true; return; }
    const o = SyncOwner.of(ws), v = o.view().s, gen = ++syncGen;
    const draw = (nb: Notebooks | undefined) => {
      syncEl.textContent = sidebarLine(v, Date.now(), nb);
      syncEl.title = sidebarTitle(v, nb) ?? "Sync: opens the Storage panel";
      syncEl.hidden = !syncEl.textContent;
    };
    draw(sideNb?.state === v.state ? sideNb.nb : undefined);
    if (v.state === "off") return;
    readNotebooks(o, host.readUnacked).then((nb) => {
      if (gen !== syncGen) return;
      sideNb = { state: v.state, nb };
      draw(nb);
      // (notebooks still going up once Files is synced, or lacking what another device has: read again, as nothing else
      // says when that is over)
      if (v.state === "synced" && (nb?.waiting || nb?.behind || nb?.unsure || nb?.unknown)) setTimeout(() => { if (gen === syncGen && syncEl.isConnected) showSync(); }, NB_AGAIN_MS);
    }, () => {});
  }
  // (the rows drawn by the last render, and that render's icons: an older read never paints a newer render's rows)
  let drawnRows: { e: Entry; si: HTMLElement }[] = [], iconGen = 0;
  function paintIcons() {
    if (!NO_SYNC && ws) {
      const rows = drawnRows, gen = ++iconGen;
      const ids = rows.map((r) => r.e.ident).filter((x): x is string => !!x).slice(0, ROWICON.max);
      if (!rows.length) return;
      rowIcons(ws, ids, rows.map((r) => r.e.path)).then((ic) => {
        if (gen !== iconGen) return;
        for (const { e, si } of rows) {
          const marks: string[] = [];
          if (e.ident && ic.up.has(e.ident)) marks.push("↑");
          if (ic.conflict.has(e.path) || (e.ident && ic.tooLarge.has(e.ident))) marks.push("⚠");
          si.textContent = marks.join(" ");
          const why = [e.ident && ic.up.has(e.ident) ? "waiting to go up" : "", ic.conflict.has(e.path) ? "conflict copy" : "", e.ident && ic.tooLarge.has(e.ident) ? "too large to sync yet" : ""].filter(Boolean).join(", ");
          si.title = why;
          si.setAttribute("aria-label", why);
        }
      }, () => {});
    }
  }

  // (each folder's entries, sorted, built once per refresh: LIMIT-0B0-2)
  let byParent = new Map<string, Entry[]>();
  // (P0 #1: the documents whose content is in this browser, read at each refresh, so another device's that hasn't
  // arrived reads "on another device", and stops as soon as it is here)
  let here: ContentHere & { unread?: boolean } = { notebook: new Set(), board: new Set() };
  // (whether `here` was read this time: if it couldn't be, a notebook missing from it may well be in this browser)
  let hereRead = false;
  // (whether this site's server leaves notebooks' contents on the device that made them: asked only once one from another
  // device is listed, and the rows drawn again if so)
  let stay = false;
  const askStay = host.notebooksStay ?? (pageStay ??= stayAsker(location.origin, (u, init) => fetch(u, init), undefined, () => Date.now()));
  const stays = () => { if (!stay) { stay = true; render(); } };
  if (ws && !host.notebooksStay) onStay.add(stays);
  const staysAway = (e: Entry) => stay && hereRead && e.kind === "notebook" && isElsewhere(e, here);
  /** Open a listed document; another device's notebook that never arrives here is said to be there instead, whichever way
   * it was asked for (never a click that does nothing) */
  const openDoc = (e: Entry, how: "here" | "tab") => staysAway(e) ? sayOver(staysThere(nameOf(e.path))) : host.open(e, how);
  // (one refresh at a time: serial-refresh.ts. An older list, answered late, never draws over a newer one, and each
  // caller's promise ends after a list read since its call)
  const refresh = serialRefresh(() => refreshOnce());
  async function refreshOnce() {
    // (a project's tree: the folders open here only, each read as it opens (toggle); what's drawn is the project's
    //  record of each folder's latest listing (project-files.ts tree), whichever reply came last)
    const top = trashView ? TRASH : "/";
    try { entries = await (ws ? ws.list(top, { recursive: true }) : remote!.list(top, { recursive: true, open })); } catch (e) { fail(e); }
    if (entries.some((e) => e.remote && (e.kind === "notebook" || e.kind === "board"))) try { here = await w.contentIds(); hereRead = !here.unread; } catch { hereRead = false; }
    index();
    render();
    meter(false);
    if (ws && !stay && hereRead && entries.some((e) => e.kind === "notebook" && isElsewhere(e, here))) void askStay().then((y) => { if (y) for (const f of host.notebooksStay ? [stays] : [...onStay]) f(); });
  }
  // (each folder's entries from `entries`, sorted; the open document's path)
  function index() {
    byParent = new Map();
    for (const e of entries) {
      const p = parentOf(e.path);
      let l = byParent.get(p);
      if (!l) byParent.set(p, (l = []));
      l.push(e);
    }
    const byTime = !remote && sortBy() === "modified";
    for (const l of byParent.values()) l.sort((a, b) => (a.kind === "folder" ? 0 : 1) - (b.kind === "folder" ? 0 : 1) || (byTime && a.kind !== "folder" ? b.updated - a.updated : 0) || a.path.localeCompare(b.path));
    const cur = host.current?.();
    curPath = cur ? entries.find((e) => e.kind === cur.kind && e.ref === cur.ref)?.path : undefined;
  }
  const children = (folder: string) => byParent.get(folder) ?? [];
  // (the open document's path, as of the latest refresh)
  let curPath: string | undefined;

  // (P0 #1: the row's words, row-meta.ts: another device's whose content isn't here, and this device's own renamed by
  // the server's index)
  const elsewhere = (e: Entry) => isElsewhere(e, here);
  const metaOf = (e: Entry) => fileRowMeta(e, here);

  function row(e: Entry, depth: number, opts: { recent?: boolean; dir?: boolean } = {}) {
    const r = h("div", { className: "frow", tabIndex: 0 });
    r.setAttribute("role", "treeitem");
    r.dataset.path = e.path;
    if (opts.recent) r.dataset.recent = "";
    r.style.paddingLeft = 8 + depth * 16 + "px";
    if (curPath === e.path) r.classList.add("cur");
    if (e.missing) r.classList.add("missing");
    if (elsewhere(e)) r.classList.add("elsewhere");
    const isOpen = e.kind === "folder" && (open.has(e.path) || query !== "");
    if (e.kind === "folder") r.setAttribute("aria-expanded", String(isOpen));
    const chev = h("span", { className: e.kind === "folder" ? (isOpen ? "chev folder open" : "chev folder") : "chev" });
    const ic = h("span", { className: "ic", innerHTML: iconOf(e) });
    const name = h("span", { className: "n", textContent: nameOf(e.path) });
    // (the name's hover: why it reads as it does, and its exact last-modified time: row-meta.ts)
    // (a project's files have no times here (its listing gives none): said so, never as 1970)
    name.title = fileRowTitle(e, here, remote ? () => "not known" : fmtExact, hereRead ? staysAway(e) : "unread");
    if (opts.dir) {
      const d = parentOf(e.path);
      name.classList.add("withdir");
      name.replaceChildren(h("span", { className: "rdir", textContent: d === "/" ? "/" : d.replace(/^\//, "") + "/" }), h("span", { className: "nm", textContent: nameOf(e.path) }));
    }
    const meta = h("span", { className: "m", textContent: opts.recent ? fmtWhen(e.updated) : metaOf(e) });
    const more = h("button", { className: "ib more", textContent: "⋯", title: "More" });
    more.setAttribute("aria-label", `More: ${nameOf(e.path)}`);
    // (its sync icon, painted after the render (sync-rows.ts), as text a screen reader says too)
    const si = h("span", { className: "si" });
    const selectable = !opts.recent && !trashView;
    if (selectable) {
      const on = selected.has(e.path);
      const cb = h("span", { className: "sel", textContent: on ? "✓" : "" });
      cb.setAttribute("role", "checkbox");
      cb.setAttribute("aria-checked", String(on));
      cb.setAttribute("aria-label", `Select ${nameOf(e.path)}`);
      cb.onclick = (ev) => { ev.stopPropagation(); pick1(e.path, !selected.has(e.path), ev.shiftKey); };
      r.dataset.sel = "1";
      if (selected.has(e.path)) r.classList.add("picked");
      r.append(cb);
    }
    if (selectable && can("rename")) {
      // (U4: a row dragged onto a folder moves there; a selected row carries the whole selection)
      r.draggable = true;
      r.addEventListener("dragstart", (ev) => {
        if (renamingNow() || !ev.dataTransfer) return void ev.preventDefault();
        refusedBy = null;
        dragging = selected.has(e.path) ? [...selected] : [e.path];
        draggingSeen = entries.filter((x) => dragging!.includes(x.path));
        ev.dataTransfer.setData(MOVE_TYPE, JSON.stringify(dragging));
        ev.dataTransfer.effectAllowed = "move";
      });
      r.addEventListener("dragend", () => { dragging = null; tree.querySelectorAll(".drop").forEach((x) => x.classList.remove("drop")); });
    }
    // (its last-modified time, in the folder list: Recent's kind line shows it already)
    const when = opts.recent ? null : h("span", { className: "t", textContent: e.kind === "folder" || remote ? "" : fmtWhen(e.updated) });
    r.append(chev, ic, name, si, meta, ...(when ? [when] : []), more);
    if (!trashView) drawnRows.push({ e, si });
    r.onclick = (ev) => {
      if ((ev.target as HTMLElement).closest("input")) return;
      // (a shift-click on a row while some are selected extends the selection to it, rather than opening it)
      if (ev.shiftKey && selectable && selected.size) { pick1(e.path, true, true); return; }
      if (e.kind === "folder") { toggle(e.path); return; }
      if (trashView) return;
      // (a .tex file: the LaTeX editor, in a build with it and when it is on; web/latex/boot.ts)
      // (both editors open this browser's workspace files: not a project's, whose file the page's own hook, openFile,
      //  takes if it can)
      if (host.openFileFirst && e.kind === "file" && host.openFile?.(e, ev.ctrlKey || ev.metaKey || ev.button === 1)) return;
      if (typeof __SB_LATEX__ !== "undefined" && __SB_LATEX__ && ws && e.kind === "file" && (globalThis as any).__sbTex?.(e, ev.ctrlKey || ev.metaKey || ev.button === 1)) return;
      // (a code or text file: the code page, where the notebook page has installed it; web/code/boot.ts)
      if (ws && e.kind === "file" && (globalThis as any).__sbCode?.(e, ev.ctrlKey || ev.metaKey || ev.button === 1)) return;
      // (U1: a page with an editor of its own for the file, the board page's .tex)
      if (e.kind === "file" && host.openFile?.(e, ev.ctrlKey || ev.metaKey || ev.button === 1)) return;
      if (e.kind === "file") { preview(e); return; }
      openDoc(e, ev.ctrlKey || ev.metaKey || ev.button === 1 ? "tab" : "here");
    };
    r.onauxclick = (ev) => {
      // (a middle-click on a file: in a new tab, the LaTeX editor for a .tex it takes (in a build with it), else the code
      // page for a code or text file (where the notebook page has installed it), else, in a build without the editor,
      // the page's own (a board's .tex); any other file, nothing, as before)
      if (ev.button === 1 && e.kind === "file") {
        if (trashView) return;
        const latex = typeof __SB_LATEX__ !== "undefined" && __SB_LATEX__, g = globalThis as any;
        if (!ws) { host.openFile?.(e, true); return; }
        if (!(latex && g.__sbTex?.(e, true)) && !g.__sbCode?.(e, true) && !latex) host.openFile?.(e, true);
        return;
      }
      if (ev.button === 1 && e.kind !== "folder" && e.kind !== "file" && !trashView) openDoc(e, "tab");
    };
    r.onkeydown = (ev) => {
      if (ev.target !== r) return;
      if (ev.key === "Enter") r.click();
      else if (ev.key === "F2" && !trashView && can("rename")) startRename(r, e);
      else if (ev.key === "Delete" && !trashView && can("trash")) toTrash(e);
      else if (ev.key === " " && selectable) { ev.preventDefault(); pick1(e.path, !selected.has(e.path), ev.shiftKey); }
      else if (ev.key === "Escape" && selected.size) clearSel();
      else if (ev.key === "ArrowRight" && e.kind === "folder" && !open.has(e.path)) toggle(e.path);
      else if (ev.key === "ArrowLeft" && e.kind === "folder" && open.has(e.path)) toggle(e.path);
      else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        const rows = [...tree.querySelectorAll<HTMLElement>(".frow")], i = rows.indexOf(r);
        rows[i + (ev.key === "ArrowDown" ? 1 : -1)]?.focus();
        ev.preventDefault();
      }
    };
    r.oncontextmenu = (ev) => { ev.preventDefault(); rowMenu(r, e); };
    more.onclick = (ev) => { ev.stopPropagation(); rowMenu(more, e); };
    if (e.kind === "folder" && !trashView && (can("rename") || can("upload") || (remote && writable))) dropTarget(r, e.path);
    return r;
  }

  // (B2: the selectable rows as drawn, in order)
  const selRows = () => [...tree.querySelectorAll<HTMLElement>(".frow[data-sel]")];
  // (one row's checkbox set to `on`; with shift, every row from the last one clicked to it, in the order shown)
  function pick1(path: string, on: boolean, shift: boolean) {
    const paths = selRows().map((r) => r.dataset.path!);
    const i = anchor === null ? -1 : paths.indexOf(anchor), j = paths.indexOf(path);
    const range = shift && i >= 0 && j >= 0 ? paths.slice(Math.min(i, j), Math.max(i, j) + 1) : [path];
    for (const p of range) if (on) selected.add(p); else selected.delete(p);
    anchor = path;
    paintSel();
  }
  function clearSel() {
    selected.clear();
    anchor = null;
    paintSel();
  }
  // (the rows' checkboxes and marks, and the bar, from the selection, without drawing the tree again)
  function paintSel() {
    const rows = selRows();
    let shown = 0;
    for (const r of rows) {
      const on = selected.has(r.dataset.path!);
      if (on) shown++;
      r.classList.toggle("picked", on);
      const cb = r.querySelector<HTMLElement>(".sel");
      if (cb) { cb.setAttribute("aria-checked", String(on)); cb.textContent = on ? "✓" : ""; }
    }
    root.classList.toggle("selecting", selected.size > 0);
    selBar.hidden = selected.size === 0;
    selCount.textContent = `${selected.size} selected`;
    selAll.checked = rows.length > 0 && shown === rows.length;
    selAll.indeterminate = shown > 0 && shown < rows.length;
  }
  selAll.onchange = () => {
    if (selAll.checked) for (const r of selRows()) selected.add(r.dataset.path!);
    else selected.clear();
    anchor = null;
    paintSel();
  };
  selClear.onclick = () => { clearSel(); focusList(); };
  selDownload.onclick = async () => {
    const files = entries.filter((e) => selected.has(e.path) && e.kind === "file");
    const skipped = selected.size - files.length;
    if (!files.length) {
      if (host.exportUrl) say("Only files download: no file is selected", () => storage(true), false, false, "Export all (.zip)");
      else say("Only files download: no file is selected");
      return;
    }
    // (one after another: a browser asks once before a page downloads several files)
    for (const e of files) await download(e);
    // (what isn't a file: offered the whole workspace as one .zip, which holds folders, notebooks and boards)
    const text = `${files.length} file${files.length === 1 ? "" : "s"} downloaded` + (skipped ? ` (${skipped} not a file: folders, notebooks and boards have their own export)` : "");
    if (skipped && host.exportUrl) say(text, () => storage(true), false, false, "Export all (.zip)");
    else say(text);
  };

  function toggle(p: string) {
    if (open.has(p)) open.delete(p); else open.add(p);
    saveOpen();
    // (a project's folder: read as it opens, that folder (and those open inside it) alone, drawn open at once and its
    //  entries once read; closed, forgotten, so neither the change check nor a search reaches what isn't shown. Either
    //  way the tree drawn is the project's record (project-files.ts tree), so a reply answering late changes nothing)
    const fromRecord = () => { entries = remote!.tree(trashView ? TRASH : "/", open); index(); render(); };
    if (remote && open.has(p)) remote.openFolder(p, open).then(fromRecord, (e) => { fail(e); fromRecord(); });
    else if (remote) { remote.closeFolder(p); entries = remote.tree(trashView ? TRASH : "/", open); index(); }
    render();
  }

  // (while a name is being typed in place, the tree isn't drawn again: a
  // change meanwhile, here or elsewhere, would take the half-typed name
  // away; it is drawn once the name is done)
  // (known by its box, while that is in the tree: one that isn't drawn never holds the tree back)
  let renameBox: HTMLElement | null = null;
  const renamingNow = () => !!renameBox && tree.contains(renameBox);
  // (nor while the mouse is held on something in it: drawn between the press and the release, what was pressed would be
  //  gone, and its click with it; drawn once the click is over.  Not for a press on the tree itself: its scroll bar's
  //  release isn't told)
  let pressed = false, drawAfter = false;
  tree.addEventListener("pointerdown", (ev) => { if (ev.button === 0 && ev.target !== tree) pressed = true; });
  const released = (ev: Event) => {
    if (!pressed || (ev.type === "blur" && ev.target !== window)) return;
    pressed = false;
    if (drawAfter) setTimeout(render);
  };
  const RELEASES = ["pointerup", "pointercancel", "dragend", "drop", "blur"];
  for (const t of RELEASES) addEventListener(t, released, true);
  // (a row that had the focus keeps it across a redraw: the same path's new row takes it, so a refresh (a file
  // opened, a change from elsewhere) never drops the focus to the body)
  function render() {
    const a = document.activeElement as HTMLElement | null;
    const fp = a && tree.contains(a) ? a.dataset.path : undefined;
    // (another location's Trash row focused: focused again once drawn)
    const ft = a && tree.contains(a) && a.classList.contains("ltrash") ? a.dataset.location : undefined;
    // (another location's own row focused (a folder just opened, its listing arriving): focused again once drawn)
    const fr = a && tree.contains(a) && a.classList.contains("lrow") && a.dataset.lpath !== undefined ? { id: a.dataset.location!, path: a.dataset.lpath } : undefined;
    // (a Keep toggle focused: the same row's toggle focused again once drawn)
    const kr = a && tree.contains(a) && a.classList.contains("lkeep") ? a.closest<HTMLElement>(".lrow") : null;
    const fk = kr ? { id: kr.dataset.location!, path: kr.dataset.lpath! } : undefined;
    renderTree();
    if (fp !== undefined && !tree.contains(document.activeElement)) tree.querySelector<HTMLElement>(`.frow[data-path="${CSS.escape(fp)}"]`)?.focus();
    if (ft !== undefined && !tree.contains(document.activeElement)) tree.querySelector<HTMLElement>(`.ltrash[data-location="${CSS.escape(ft)}"]`)?.focus();
    if (fk !== undefined && !tree.contains(document.activeElement)) tree.querySelector<HTMLElement>(`.lrow[data-location="${CSS.escape(fk.id)}"][data-lpath="${CSS.escape(fk.path)}"] .lkeep`)?.focus();
    if (fr !== undefined && !tree.contains(document.activeElement)) tree.querySelector<HTMLElement>(`.lrow[data-location="${CSS.escape(fr.id)}"][data-lpath="${CSS.escape(fr.path)}"]`)?.focus();
  }
  function renderTree() {
    if (renamingNow()) return;
    if (pressed) { drawAfter = true; return; }
    drawAfter = false;
    drawnRows = [];
    tree.replaceChildren();
    const q = query.toLowerCase();
    if (trashView) {
      tree.append(h("div", { className: "fgrp", textContent: "Trash" }));
      const top = children(TRASH);
      if (!top.length) tree.append(h("div", { className: "fempty", textContent: "Trash is empty." }));
      for (const e of top) if (!q || nameOf(e.path).toLowerCase().includes(q)) tree.append(row(e, 0));
    } else {
      if (!q) {
        const recent = remote ? [] : entries.filter((e) => e.kind !== "folder" && !e.missing).sort((a, b) => b.updated - a.updated).slice(0, recentCount());
        if (recent.length > 1) {
          const head = h("button", { className: "fgrp", textContent: "Recent", title: "How many recent files to show" });
          head.setAttribute("aria-haspopup", "menu");
          head.onclick = () => popup(head, RECENT_CHOICES.map((n): Item => [(n === recentCount() ? "✓ " : "\u2003") + `${n} recent files`, () => { localStorage.setItem(RECENT_KEY, String(n)); refresh(); }]));
          tree.append(head);
          // (two with the same name, in different folders: each says its folder)
          const names = new Map<string, number>();
          for (const e of recent) names.set(nameOf(e.path), (names.get(nameOf(e.path)) ?? 0) + 1);
          for (const e of recent) tree.append(row(e, 0, { recent: true, dir: names.get(nameOf(e.path))! > 1 }));
        }
        tree.append(h("div", { className: "fgrp", textContent: host.heading ?? "This browser" }));
      }
      const shown = q ? new Set(entries.filter((e) => nameOf(e.path).toLowerCase().includes(q)).flatMap((e) => ancestors(e.path).concat(e.path))) : null;
      let drawn = 0, more = 0;
      const frag = document.createDocumentFragment();
      const walk = (folder: string, depth: number) => {
        for (const e of children(folder)) {
          if (shown && !shown.has(e.path)) continue;
          if (drawn >= MAX_ROWS) { more++; continue; }
          frag.append(row(e, depth));
          drawn++;
          if (e.kind === "folder" && (open.has(e.path) || shown)) walk(e.path, depth + 1);
        }
      };
      walk("/", 0);
      tree.append(frag);
      if (more) tree.append(h("div", { className: "fempty", textContent: `${more} more not shown${q ? ": search for more of the name" : ": close some folders, or search"}` }));
      if (!entries.length && !can("create") && !can("upload")) tree.append(h("div", { className: "fempty", textContent: "Nothing here yet." }));
      else if (!entries.length) {
        const empty = h("div", { className: "fempty", textContent: "Nothing here yet: New makes a notebook or a board, Upload (or a drop) brings files." });
        // (on a phone, where the panel's own buttons may be out of reach: a LaTeX document and the examples here too)
        if (host.newLatex) empty.append(" ", h("button", { textContent: "New " + fileLabel("newLatex"), onclick: () => host.newLatex!("/") }));
        if (host.fromExample) empty.append(" ", h("button", { textContent: fileLabel("fromExample"), onclick: () => host.fromExample!() }));
        tree.append(empty);
      }
      // (the Files section's other locations (locations.ts): each a top-level node with its tree, its folders opened in
      //  place, after this tree; none registered but this one: nothing drawn, the panel as before)
      if (!q) for (const [id, x] of others) {
        // (a line said in this location's place (loading, empty, not reachable, how many more): its own, so a drop on it
        //  is refused as on its rows, never taken into this browser's folders)
        const note = (text: string) => { const el = h("div", { className: "fempty", textContent: text }); el.dataset.location = id; return el; };
        const head = h("div", { className: "fgrp floc", textContent: x.loc.label });
        head.dataset.location = id;
        tree.append(head);
        const st = x.loc.status();
        if (st !== "online") tree.append(note(st === "locked" ? `${x.loc.label}: this device can't open it yet` : `${x.loc.label} can't be reached (offline)`));
        else if (x.error) tree.append(note(x.error));
        else if (!x.entries) tree.append(note("Loading…"));
        else if (!x.entries.length) tree.append(note("Nothing here yet."));
        else {
          // (its tree: a folder opened in place shows its own entries below it, read when opened; at most MAX_ROWS
          //  rows in all, the rest said)
          let n = 0, more = 0;
          const walk = (list: LocationEntry[], depth: number) => {
            for (const e of list) {
              if (n >= MAX_ROWS) { more++; continue; }
              tree.append(locationRow(id, e, 8 + depth * 12, x.loc, x));
              n++;
              if (e.kind !== "folder" || !x.open.has(e.path)) continue;
              const kids = x.kids.get(e.path), err = x.kidError.get(e.path);
              // (its notes are the location's too (data-location): a drop over one is refused as over its rows)
              const under = (t: string) => { const d = note(t); d.style.paddingLeft = 8 + (depth + 1) * 12 + "px"; tree.append(d); };
              if (err) under(err);
              else if (!kids) under("Loading…");
              else if (!kids.length) under("Empty folder");
              else walk(kids, depth + 1);
            }
          };
          walk(x.entries, 0);
          if (more) tree.append(note(`${more} more not shown`));
        }
        // (its Trash, where it has one: a row that opens it in place; a location without trashDir shows none)
        if (x.loc.trashDir && x.entries && st === "online" && !x.error) {
          const t = h("div", { className: "frow ltrash", tabIndex: 0, textContent: x.trashOpen ? "▾ Trash" : "▸ Trash" });
          t.setAttribute("role", "treeitem");
          t.setAttribute("aria-expanded", String(x.trashOpen));
          t.setAttribute("aria-label", `${x.loc.label}: Trash`);
          t.dataset.location = id;
          t.style.paddingLeft = "8px";
          t.onclick = () => toggleTrash(id);
          t.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleTrash(id); } };
          tree.append(t);
          if (x.trashOpen) {
            if (x.trashError) tree.append(note(x.trashError));
            else if (!x.trash) tree.append(note("Loading…"));
            else if (!x.trash.length) tree.append(note("Trash is empty."));
            else {
              for (const e of x.trash.slice(0, MAX_ROWS)) { const r = locationRow(id, e, 20); r.dataset.trash = "1"; if (x.loc.caps.restore && x.loc.restore) restoreAction(id, r, e); tree.append(r); }
              if (x.trash.length > MAX_ROWS) tree.append(note(`${x.trash.length - MAX_ROWS} more not shown`));
            }
          }
        }
      }
    }
    foot.replaceChildren();
    const trashLink = h("button", { className: "ib", textContent: trashView ? "← All files" : "Trash", style: "font-size:12px" });
    trashLink.onclick = () => { trashView = !trashView; refresh(); };
    // (Trash, where things can go to it: a read-only project's has nothing to do there)
    foot.append(...(writable ? [trashLink] : []), syncEl, h("span", { className: "sp" }));
    paintIcons();
    if (trashView && children(TRASH).length && can("emptyTrash")) {
      const empty = h("button", { className: "ib", textContent: "Empty Trash…", style: "font-size:12px;color:#b3261e" });
      empty.onclick = emptyAll;
      foot.append(empty);
    } else if (ws) foot.append(meterEl);
    // (B2: a selected row no longer drawn (its folder closed, a search, Trash shown, gone) leaves the selection)
    const drawn = new Set(selRows().map((r) => r.dataset.path!));
    for (const p of selected) if (!drawn.has(p)) selected.delete(p);
    if (anchor !== null && !drawn.has(anchor)) anchor = null;
    paintSel();
  }
  /** Of what was to be deleted for good, what wasn't (Workspace.emptyTrash's `kept`). */
  const stayed = (kept: string[]) => (!kept.length ? [] : [kept.length === 1 ? `"${nameOf(kept[0])}" was changed after it was deleted: it's in ${nameOf(parentOf(kept[0])) || "Files"} now` : `${kept.length} files were changed after they were deleted: they're in Recovered now`]);
  async function emptyAll() {
    if (!confirm(emptyTrashQuestion((window as any).__SB_DESKTOP_APP__ === true))) return;
    const kept: string[] = [];
    try { const n = await w.emptyTrash(undefined, undefined, kept); say([...(n || !kept.length ? [`${n} item${n === 1 ? "" : "s"} deleted for good`] : []), ...stayed(kept)].join(". ")); } catch (e) { fail(e); }
    refresh();
  }
  // (the storage meter, "34 MB used of 2.1 GB": opens the Storage panel; asked again at most every few seconds)
  const meterEl = h("button", { className: "ib fmeter", style: "font-size:12px", title: "Storage in this browser" });
  meterEl.onclick = () => storage();
  let meterAt = 0;
  async function meter(force = true) {
    if (!ws) return;
    if (!force && Date.now() - meterAt < 5000) return;
    meterAt = Date.now();
    const est = await estimate();
    meterEl.textContent = est ? `${fmtBytes(est.usage)} of ${fmtBytes(est.quota)}` : "Storage";
  }
  // (a project's file: no preview here yet, its Download offered)
  const preview = (e: Entry) => ws ? openPreview(ws, e, { say, fail, assetUrl: host.assetUrl }).then(() => meter()) : say(`"${nameOf(e.path)}" can't be shown here yet`, () => download(e), false, false, "Download");
  // (Show in folder: refused (not on disk yet, or the file manager didn't start) said, never thrown)
  const reveal = (p: string) => void Promise.resolve(host.reveal?.(p)).catch(fail);
  const storage = (startExport = false) => ws && openStorage(ws, { say, fail, showTrash: () => { trashView = true; refresh(); }, emptyTrash: emptyAll, exportUrl: host.exportUrl, saveOpen: host.saveOpen, startExport, where: host.where?.(), reveal: host.reveal ? () => reveal("/") : undefined }).then(() => meter());
  const ancestors = (p: string) => { const out: string[] = []; for (let a = parentOf(p); a !== "/"; a = parentOf(a)) out.push(a); return out; };

  /** The same file, folder or document, not another that has come to its path. */
  const sameEntry = (a: Entry, b: Entry) => a.kind === b.kind && a.ref === b.ref && (!a.fid || !b.fid || a.fid === b.fid) && a.created === b.created;

  async function rowMenu(at: HTMLElement, e: Entry) {
    if (trashView) {
      // (a project's Trash: only what its tree can do (no Restore or Delete for good yet, M2b: nothing offered))
      const items: ([string, () => void, string?] | "-")[] = [];
      if (can("restore")) items.push(["Restore", () => w.restore(e.path).then((x) => say(`Restored to ${x.path}`)).catch(fail).then(refresh)]);
      if (can("emptyTrash")) items.push(...(items.length ? ["-" as const] : []), ["Delete for good…", () => {
        if (!confirm(`Delete "${nameOf(e.path)}" for good? This can't be undone.`)) return;
        const kept: string[] = [];
        w.emptyTrash([e.path], undefined, kept).then((n) => say([...(n || !kept.length ? [`"${nameOf(e.path)}" deleted for good`] : []), ...stayed(kept)].join(". "))).catch(fail).then(refresh);
      }, "danger"]);
      if (!writable || !items.length) return;
      popup(at, items);
      return;
    }
    // (the tree may be drawn again under the menu: its row as it is shown when an item is chosen)
    //  (the one it was opened on, in Recent or in the tree, or else the other; another entry that has its path now: none)
    const recent = at.closest<HTMLElement>(".frow")?.dataset.recent !== undefined;
    const rowNow = () => {
      if (!entries.some((x) => x.path === e.path && sameEntry(x, e))) return null;
      const rows = [...tree.querySelectorAll<HTMLElement>(`.frow[data-path="${CSS.escape(e.path)}"]`)];
      return rows.find((r) => (r.dataset.recent !== undefined) === recent) ?? rows[0] ?? null;
    };
    const atNow = () => (at.isConnected ? at : rowNow() ?? at);
    const rename = () => { const r = rowNow(); if (r) startRename(r, e); else say(`"${nameOf(e.path)}" was moved or replaced meanwhile: not renamed`); };
    const items: ([string, () => void, string?] | "-")[] = [];
    if (e.kind === "notebook" || e.kind === "board") items.push(["Open", () => openDoc(e, "here")], [inApp ? "Open in a new window" : "Open in a new tab", () => openDoc(e, "tab")], "-");
    // (a file it recognises: opened as what it can be, a converted copy made beside it; the original stays; a .md
    //  by its first 4 KiB, read in at most 300 ms, else by its name: a Jupytext MyST one is a notebook)
    const as = e.kind === "file" && host.openAs && ws ? openableAsFile(nameOf(e.path), /\.md$/i.test(e.path) ? await fileHead(ws, e.path, LIMITS.maxBoardBytes) : null) : null;
    if (as) items.push([as === "notebook" ? "Open as a notebook" : "Open as a board", () => void Promise.resolve(host.openAs!(e, as)).then((m) => { if (m) say(m); }, fail)]);
    if (e.kind === "file" && ws) items.push(["Preview and versions", () => preview(e)], "-");
    if (e.kind === "folder") {
      const made: Item[] = [
        ...(can("create") ? [["New notebook", () => make(e.path, "notebook")] as Item, ["New board", () => make(e.path, "board")] as Item, ...(host.newLatex ? [["New LaTeX", () => host.newLatex!(e.path)] as Item] : []), ["New file here…", () => makeFile(e.path)] as Item] : []),
        ...(can("mkdir") ? [["New folder here", () => make(e.path, "folder")] as Item] : []),
        ...(can("upload") ? [["Upload here…", () => pick(e.path)] as Item] : []),
      ];
      if (made.length) items.push(...made, "-");
    }
    if (can("rename")) items.push(["Rename", rename], ["Move to…", () => void moveTo(atNow(), e)]);
    if (e.kind !== "folder" && can("duplicate")) items.push(["Duplicate", () => w.duplicate(e.path, undefined, { pictures: { keep: keepHere } }).then((x) => say(`Copied as ${nameOf(x.path)}` + (x.picturesLeft ? `, without ${x.picturesLeft === 1 ? "one of its pictures" : `${x.picturesLeft} of its pictures`}: they couldn't be copied, so the copy shows them as missing` : ""))).catch(fail).then(refresh)]);
    if (e.kind === "file") items.push(["Download", () => download(e)]);
    if (ws && host.recent?.()) {
      const C = await ws.cloudFiles(), on = (await C.keptBy(ws, e.path)) === null;
      items.push([on ? "Keep on this device" : "Stop keeping on this device", () => void C.keep(ws, e.path, on).catch(fail).then(refresh)]);
    }
    if (e.kind === "folder" && host.shareFolder) items.push(["Share folder…", () => host.shareFolder!(e)]);
    if (typeof __SB_SPACE__ !== "undefined" && __SB_SPACE__ && ws && !trashView && e.kind === "file" && /\.space\.json$/i.test(e.path) && spaceOffered())
      items.push(["Open in 3D", () => void window.open("/space/?file=" + encodeURIComponent(e.path), "_blank", "noopener")]);
    // (a folder as rooms; a notebook as its own room, its cells laid out by what each defines and reads, Back to its folder)
    if (typeof __SB_SPACE__ !== "undefined" && __SB_SPACE__ && ws && (e.kind === "folder" || e.kind === "notebook") && spaceOffered()) items.push(["Open in 3D", () => void openIn3D(ws, e.path, e.kind === "notebook").catch(fail)]);
    items.push(["Copy path name", () => navigator.clipboard?.writeText(e.path).then(() => say(`Copied path '${e.path}'`), () => say(e.path))]);
    if (host.reveal) items.push(["Show in folder", () => reveal(e.path)]);
    // (only a person deletes old versions, §2.5)
    if (e.kind === "folder" && ws && ws.actor === "person") items.push(["Delete older versions in this folder…", () => dropFolderVersions(ws, e.path, { say, fail }).then(() => meter())]);
    if (can("trash")) items.push("-", ["Move to Trash", () => toTrash(e), "danger"]);
    popup(atNow(), items);
  }

  // (H3: Move to…, the folders this row can move into, as a drag would offer them (a selected row carries the
  //  selection); the move is moveInto's, as a drop's)
  async function moveTo(at: HTMLElement, e: Entry) {
    const paths = selected.has(e.path) ? [...selected] : [e.path];
    // (the file the menu was opened on, and the others selected as they are now, when Move to… is chosen: a refresh while
    //  the folders load, or before one is chosen, never swaps them)
    const seenNow = [e, ...entries.filter((x) => x.path !== e.path && paths.includes(x.path))];
    let folders: string[] = [];
    try { folders = (await w.list("/", { recursive: true })).filter((x) => x.kind === "folder" && !x.trashed && x.path !== TRASH && !x.path.startsWith(TRASH + "/")).map((x) => x.path); } catch (err) { return fail(err); }
    const to = ["/", ...folders.sort((a, b) => a.localeCompare(b))].filter((f) => movableOf(paths, f).length);
    if (!to.length) return say(`There's no folder to move ${paths.length === 1 ? "it" : "them"} to`);
    popup(at, to.map((f): Item => [f === "/" ? "Top folder" : f.slice(1), () => void moveInto(f, movableOf(paths, f), seenNow)]));
  }

  async function download(e: Entry) {
    try {
      const { content } = await w.read(e.path);
      const url = URL.createObjectURL(new Blob([content]));
      const a = h("a", { href: url, download: nameOf(e.path) });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) { fail(err); }
  }

  async function toTrash(e: Entry) {
    const cur = host.current?.(), at = cur ? await w.pathOf(cur.kind, cur.ref).catch(() => undefined) : undefined;
    // (the document open here, or a folder it is in: the page saves it and opens another in its place first, so what
    // goes to Trash is what was last seen, and Undo opens it again; a page that can't, says so and moves nothing)
    const wasOpen = cur && at && within(at, e.path) ? cur : null;
    // (the page's own condition for the move, checked by the workspace holding its lock (the correctness review's R2 on #447), and its
    // navigation held from then until the move settles, told here once it has, whatever happened (the correctness review's
    // B1-R4-CODE-1, #447 r5c))
    let gate: TrashGate | undefined, moved: Entry | undefined;
    if (wasOpen) {
      if (!host.trashing) return sayError(`Not moved to Trash: "${nameOf(at!)}" is open on this page, and this page can't close it`);
      const r = await host.trashing(e).catch((err: unknown) => String((err as Error)?.message ?? err));
      if (typeof r === "string") { host.trashDone?.(undefined); return sayError(`Not moved to Trash: ${r}`); }
      gate = r || undefined;
    }
    try { await toTrashGated(e, wasOpen, gate, (t) => (moved = t)); }
    finally {
      if (wasOpen) host.trashDone?.(gate, moved && {
        entry: moved,
        // (a navigation that waited into what went: not opened (board's (A)); Restore and open while it is still there)
        dropped: (name, open) => {
          const text = `“${name}” was moved to Trash, so it wasn't opened.`;
          void w.stat(moved!.path).then((x) => {
            if (!can("restore") || !x || x.created !== moved!.created || x.fid !== moved!.fid) return say(text);
            say(text, async () => {
              try { await w.restore(moved!.path, moved!); } catch (err) { await refresh(); return fail(err); }
              await refresh();
              await open();
            }, false, false, "Restore and open");
          }, () => say(text));
        },
      });
    }
  }
  async function toTrashGated(e: Entry, wasOpen: ReturnType<NonNullable<BrowserHost["current"]>> | null, gate: TrashGate | undefined, done: (t: Entry) => void) {
    // (a file too large to move beside the index can't go to Trash: deleted for good, asked first, never read)
    if (e.kind === "file" && e.unmoved) {
      if (!confirm(`"${nameOf(e.path)}" is too large to put in Trash (${fmtSize(e.size ?? 0)}, kept by an older version of Sagebrush). Delete it for good? To keep it, Download it first.`)) return;
      try {
        await w.discard(e.path, e);
        say(`"${nameOf(e.path)}" deleted for good`);
      } catch (err) { fail(err); }
      return refresh();
    }
    try {
      // (by its identity: whatever is at that path now, if not the entry chosen (replaced meanwhile, as across the
      // trashing hook's waits), is refused, the correctness review's R1 on #447)
      const t = await w.remove(e.path, e, undefined, gate ?? {});
      done(t);
      // (Undo: that entry, put in Trash that time, if it is still there: CORR-0B0-3)
      // (and the document that was open, open again where Undo put it back)
      const reopen = async () => {
        if (!wasOpen) return;
        const p = await w.pathOf(wasOpen.kind, wasOpen.ref);
        const back = p ? await w.stat(p) : undefined;
        if (back) host.open(back, "here");
      };
      // (Undo: back where it was, the document open again, and the focus on its row)
      if (!can("restore")) say(`"${nameOf(e.path)}" moved to Trash`);
      else say(`"${nameOf(e.path)}" moved to Trash`, async () => {
        let back: Entry | undefined;
        try { back = await w.restore(t.path, t); await reopen(); } catch (err) { fail(err); }
        await refresh();
        if (back) focusList(back.path);
      });
    } catch (err) { fail(err); }
    refresh();
  }

  // (after: called once the name is settled, with the entry as it is then (renamed or not), or null when it was moved,
  // deleted or not renamed for a conflict meanwhile)
  function startRename(r: HTMLElement, e: Entry, after?: (now: Entry | null) => void, whole = false) {
    const nameEl = r.querySelector<HTMLElement>(".n");
    if (!nameEl) return;
    const full = nameOf(e.path);
    // (a document keeps its extension: only its name is edited)
    const [base, ext] = e.kind === "notebook" || e.kind === "board" ? splitExt(full) : [full, ""];
    // (U9, William Nov 2: a file's box holds its whole name with only the base selected; a name typed without an
    // extension keeps the old one; a different extension is allowed and said beside the box while it is typed, before
    // Enter (or leaving the box) renames. A folder's name is all name)
    const file = e.kind === "file", fileExt = file ? splitExt(full)[1] : "";
    // (a notebook's or board's name typed with its own extension gets it once, not twice: sage's n8 walkthrough,
    // "chapter1.ipynb.ipynb"; the extension alone is no name, and leaves the old one)
    const stem = (v: string) => (ext && v.toLowerCase().endsWith(ext.toLowerCase()) ? v.slice(0, -ext.length).trimEnd() : v);
    // (whole: a new file's name, typed in full: its placeholder extension isn't kept on a name typed without one)
    const finalName = (v: string) => (file && fileExt && !whole && !splitExt(v)[1] ? v + fileExt : !stem(v) ? full : stem(v) + ext);
    const input = h("input", { value: base });
    input.setAttribute("aria-label", `New name for ${full}`);
    const note = h("span", { className: "extnote" });
    note.setAttribute("role", "status");
    const sayExt = () => {
      const typed = splitExt(input.value.trim())[1];
      note.textContent = file && !whole && typed && typed.toLowerCase() !== fileExt.toLowerCase() ? `changes the file type: ${fileExt || "(none)"} → ${typed}` : "";
    };
    input.addEventListener("input", sayExt);
    nameEl.replaceWith(input);
    input.after(note);
    renameBox = input;
    input.focus();
    if (file && fileExt && !whole) input.setSelectionRange(0, full.length - fileExt.length);
    else input.select();
    let done = false;
    const finish = async (keep: boolean) => {
      if (done) return;
      done = true;
      if (renameBox === input) renameBox = null;
      note.remove();
      // (whole: a new file's name exactly as typed, spaces included (the workspace allows them); only all-blank is none)
      const v = whole && input.value.trim() ? input.value : input.value.trim();
      let now: Entry | null = e;
      // (a new file's name can't make it a notebook or a board: New ▸ Notebook and Board make those (U9's kinds))
      if (keep && whole && v && v.includes("/")) {
        say(`A file's name can't contain "/". Kept as "${full}"`, undefined, true);
      } else if (keep && whole && v && kindOf(join(parentOf(e.path), finalName(v))) !== "file") {
        say(`"${finalName(v)}" is a notebook's or board's name: use New ▸ Notebook or Board. Kept as "${full}"`, undefined, true);
      } else if (keep && v && finalName(v) !== full) {
        host.renaming?.(e);
        try {
          // (a document renamed since the row was drawn, as by its typed
          // title: where it is now; gone, not renamed.  Whatever it is, only
          // that entry: checked holding the lock, never another put at its
          // path meanwhile, CORR-4B2-1)
          const from = (e.kind === "notebook" || e.kind === "board") && e.ref ? await w.pathOf(e.kind, e.ref) : e.path;
          // (gone, or put in Trash meanwhile (another tab, an agent): either way not renamed, and not opened)
          if (!from || within(from, TRASH)) { now = null; say(`"${full}" was moved or deleted meanwhile: not renamed`); }
          else {
            // (the rename first, then the host told: an optional call evaluates nothing, its arguments included, when the
            // host has no `renamed`, as File ▸ Open…'s hasn't (sim run 11, X05: every rename there was silently dropped))
            now = await w.rename(from, join(parentOf(from), finalName(v)), { retitle: !host.retitles?.(e), expect: { kind: e.kind, ref: e.ref, fid: e.fid, created: e.created } });
            host.renamed?.(now, from);
          }
        } catch (err) {
          now = null;
          if (err instanceof WorkspaceError && err.code === "conflict") say(`"${full}" was moved or replaced meanwhile: not renamed`);
          else fail(err);
        }
      }
      refresh();
      after?.(now);
    };
    input.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === "Enter") finish(true); else if (ev.key === "Escape") finish(false); };
    input.onblur = () => finish(true);
  }

  // (a new notebook or board is opened once its name is settled (Enter, or Esc keeping "Untitled"), as a click on its
  // row opens it: sage's n8 walkthrough found the page left on the notebook before, and typing went there; a folder
  // stays as it is.  mode: a notebook's language, as MATLAB notebook's)
  async function make(folder: string, kind: "notebook" | "board" | "folder", mode?: string) {
    // (on a project's files: made from Trash or while searching, shown where it's made, so it's never made unseen)
    if (remote && (trashView || query)) { trashView = false; query = ""; search.value = ""; await refresh(); }
    // (a project's new folder is named first, then made under that name, never made and renamed after: another
    //  client making a folder of the same name meanwhile shares it (mkdir accepts it), and a rename then would move
    //  their files)
    if (remote && kind === "folder") {
      const taken0 = new Set(entries.map((x) => x.path));
      const name = (globalThis.prompt?.("Name of the new folder", nameOf(freePath(folder, "New folder", "", (x) => taken0.has(x)) ?? "/New folder")) ?? "").trim();
      if (!name) return;
      if (name.includes("/") || name === "." || name === "..") return sayError(`"${name}" can't be a folder's name`);
      try {
        const e = await w.mkdir(join(folder, name));
        if (folder !== "/") { open.add(folder); saveOpen(); }
        await refresh();
        focusList(e.path);
      } catch (err) { fail(err); await refresh(); }
      return;
    }
    const taken = new Set(entries.map((x) => x.path));
    const [base, ext] = kind === "notebook" ? ["Untitled", ".ipynb"] : kind === "board" ? ["Untitled board", ".board.json"] : ["New folder", ""];
    const p = freePath(folder, base, ext, (x) => taken.has(x));
    if (!p) return say("No free name here");
    try {
      // (made by the person here, in the file browser's New: provenance "person", design/capabilities.md §6)
      const e = kind === "folder" ? await w.mkdir(p) : await w.createByPerson(p, mode ? { mode } : {});
      if (folder !== "/") { open.add(folder); saveOpen(); }
      await refresh();
      const opens = (now: Entry | null) => { if (now && kind !== "folder") host.open(now, "here"); };
      const r = tree.querySelector<HTMLElement>(`.frow[data-path="${CSS.escape(e.path)}"]`);
      if (r && can("rename")) startRename(r, e, opens);
      else opens(e);
    } catch (err) { fail(err); }
  }

  // (New ▸ File…: an empty file, "untitled.txt", its whole name selected to type over (any name, any extension), then
  //  opened where its kind opens: a .tex in the LaTeX editor, a .ipynb or .board.json is refused as a file (Notebook and
  //  Board make those), and anything else on the code page, as plain text when it isn't a language it knows)
  async function makeFile(folder: string) {
    // (the new row must be drawn for its name box: out of Trash's view, and the search cleared, first)
    if (trashView || query || search.value) { trashView = false; query = ""; search.value = ""; await refresh(); }
    const taken = new Set(entries.map((x) => x.path));
    const p = freePath(folder, "untitled", ".txt", (x) => taken.has(x));
    if (!p) return say("No free name here");
    try {
      const e = await w.createByPerson(p, { content: new Uint8Array(0) });
      // (the folder and every folder above it opened, so the new row is drawn even when its parent was collapsed: a
      //  folder reached by a search, then the search cleared)
      if (folder !== "/") { for (const a of [folder, ...ancestors(folder)]) open.add(a); saveOpen(); }
      await refresh();
      const opens = (now: Entry | null) => { if (now) openNewFile(now); };
      const r = tree.querySelector<HTMLElement>(`.frow[data-path="${CSS.escape(e.path)}"]`);
      if (r) startRename(r, e, opens, true);
      else opens(e);
    } catch (err) { fail(err); }
  }
  function openNewFile(e: Entry) {
    const g = globalThis as any;
    if (e.kind !== "file") return host.open(e, "here");
    if (typeof __SB_LATEX__ !== "undefined" && __SB_LATEX__ && /\.tex$/i.test(e.path) && g.__sbTex?.(e, false)) return;
    if (ws && g.__sbCode?.(e, false, true)) return;
    if (host.openFile?.(e, false, true)) return;
    // (no page hook took it: said, never opened as a document of another kind)
    say(`Made "${nameOf(e.path)}": open it from Files`);
  }

  async function upload(all: File[], folder: string) {
    // (as many new names as the folder has room for, counted before any file is read; a name already
    // there is written over and takes no room; the workspace checks again as it writes: LIMIT-0B0-1)
    const here = new Set(children(folder).map((e) => nameOf(e.path)));
    let room = Math.max(0, LIMITS.maxFolderEntries - here.size);
    const files: File[] = [], refused: string[] = [];
    for (const f of all) {
      if (here.has(f.name)) files.push(f);
      else if (room > 0) { room--; here.add(f.name); files.push(f); }
      else refused.push(f.name);
    }
    if (refused.length) say(`${folder === "/" ? "The top folder" : folder} is full (${LIMITS.maxFolderEntries} entries): not added: ${refused.slice(0, 5).join(", ")}${refused.length > 5 ? ` and ${refused.length - 5} more` : ""}`);
    if (!files.length) return;
    // (an upload's summary, its refusals in it, kept until closed)
    if (host.upload) return host.upload(files, folder).then((m) => { if (m) say(m, undefined, /not added/i.test(m)); refresh(); });
    for (const f of files) {
      if (f.size > LIMITS.maxFileBytes) { refused.push(f.name); continue; }
      try { await w.putFile(join(folder, f.name), new Uint8Array(await f.arrayBuffer())); } catch (err) { refused.push(f.name); fail(err); }
    }
    const added = files.length - refused.length + (all.length - files.length);
    say(`${added} file${added === 1 ? "" : "s"} added` + (refused.length ? `; not added: ${refused.slice(0, 5).join(", ")}` : ""));
    if (folder !== "/") { open.add(folder); saveOpen(); }
    refresh();
  }
  let pickFolder = "/";
  const pick = (folder: string) => { pickFolder = folder; picker.click(); };
  picker.onchange = () => { const fs = [...(picker.files ?? [])]; picker.value = ""; if (fs.length) upload(fs, pickFolder); };

  // (U4: of the rows being dragged, those that can move into `folder`: not one already there, not a folder into itself
  // or below itself, and not one inside another being moved (it goes with its folder))
  const movableOf = (d: string[], folder: string) => d.filter((p) => parentOf(p) !== folder && !within(folder, p) && !d.some((q) => q !== p && within(p, q)));
  const movable = (folder: string) => movableOf(dragging ?? [], folder);
  // (files dropped from outside: uploaded into the folder; rows of this list dropped: moved into it. `folder` is the
  // folder's path, or for the list itself where the drop lands: a file row's own folder, else the top folder)
  function dropTarget(el: HTMLElement, folder: string | ((ev: DragEvent) => string)) {
    const at = (ev: DragEvent) => (typeof folder === "string" ? folder : folder(ev));
    el.addEventListener("dragover", (ev) => {
      const types = ev.dataTransfer?.types ?? [];
      const rows = types.includes(MOVE_TYPE);
      if (!types.includes("Files") && !rows) return;
      ev.preventDefault();
      ev.stopPropagation();
      tree.querySelectorAll(".drop").forEach((x) => x.classList.remove("drop"));
      if (rows && !movable(at(ev)).length) { ev.dataTransfer!.dropEffect = "none"; return; }
      if (rows) ev.dataTransfer!.dropEffect = "move";
      el.classList.add("drop");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drop"));
    el.addEventListener("drop", (ev) => {
      if (ev.dataTransfer?.types.includes(MOVE_TYPE)) {
        ev.preventDefault();
        ev.stopPropagation();
        el.classList.remove("drop");
        const to = at(ev), paths = movable(to);
        dragging = null;
        if (paths.length) void moveInto(to, paths, draggingSeen);
        return;
      }
      if (!ev.dataTransfer?.files.length) return;
      if (!can("upload")) {
        ev.preventDefault();
        ev.stopPropagation();
        el.classList.remove("drop");
        return say("Files can't be uploaded into this project here yet: upload them in CoCalc");
      }
      ev.preventDefault();
      ev.stopPropagation();
      el.classList.remove("drop");
      upload([...ev.dataTransfer.files], at(ev));
    });
  }
  // (over another location's node or rows: they take nothing yet, so neither files nor this list's rows are dropped
  //  there (never moved or uploaded into this browser's own folders instead, nor left to the page). Said while the drag
  //  is over them, not on drop: refused (dropEffect "none"), a real drag gets no drop event. In the capture phase, and
  //  on every panel, so a read-only one refuses too)
  const refuse = (ev: DragEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = "none";
    tree.querySelectorAll(".drop").forEach((x) => x.classList.remove("drop"));
  };
  const refuseElsewhere = (ev: DragEvent) => {
    const id = (ev.target as Element | null)?.closest?.<HTMLElement>("[data-location]")?.dataset.location;
    if (!id) return;
    refuse(ev);
    const types = ev.dataTransfer?.types ?? [], dropped = ev.type === "drop";
    // (once while the drag is over one location, and again over another: the last one said is where it's let go)
    if ((types.includes("Files") || types.includes(MOVE_TYPE)) && refusedBy !== id) {
      refusedBy = id;
      // (a passing drag mustn't lose a warning kept until dismissed, or an Undo)
      sayOver(`${others.get(id)?.loc.label ?? "That location"} doesn't take files from here yet: nothing was moved or uploaded`);
      refusedToast = toast;
    }
    if (dropped) dragging = refusedBy = null;
  };
  tree.addEventListener("dragover", refuseElsewhere, true);
  tree.addEventListener("drop", refuseElsewhere, true);
  // (that toast shortens the list, so it may come up under the pointer: let go there is refused too, never the page's
  //  own drop, which would upload the file)
  const refuseOnToast = (ev: DragEvent) => {
    if (!toast || (toast !== refusedToast && refusedBy === null)) return;
    refuse(ev);
    if (ev.type === "drop") dragging = refusedBy = null;
  };
  toastEl.addEventListener("dragover", refuseOnToast);
  toastEl.addEventListener("drop", refuseOnToast);
  // (a drag from outside has no start or end event here, and Safari's dragenter doesn't say what was left: a new drag is
  //  one with no dragover anywhere on the page for a second (they come several times a second, even at rest). A row of
  //  this list has its dragstart)
  const dragSeen = (ev: DragEvent) => {
    if (ev.timeStamp - overAt > 1000 && !(dragging && ev.dataTransfer?.types.includes(MOVE_TYPE))) refusedBy = null;
    overAt = ev.timeStamp;
  };
  document.addEventListener("dragover", dragSeen, true);
  // (let go anywhere else after all: what was said no longer holds)
  const dropSeen = (ev: DragEvent) => {
    const el = ev.target as Element | null;
    if (toastEl.contains(el) || (tree.contains(el) && el?.closest?.("[data-location]"))) return;
    refusedBy = null;
    if (toast && toast === refusedToast) uncover();
  };
  document.addEventListener("drop", dropSeen, true);
  if (can("rename") || can("upload") || (remote && writable)) dropTarget(tree, (ev) => {
    const r = (ev.target as Element | null)?.closest?.<HTMLElement>(".frow[data-path]");
    return r ? parentOf(r.dataset.path!) : "/";
  });
  // (H3, William: a drag near the list's top or bottom edge, or past it over the panel, scrolls the list, so a
  // folder out of view can be reached; the browser sends a dragover every few tens of ms while the pointer rests)
  root.addEventListener("dragover", (ev) => {
    const r = tree.getBoundingClientRect(), edge = Math.min(48, r.height / 4);
    const d = ev.clientY < r.top + edge ? ev.clientY - (r.top + edge) : ev.clientY > r.bottom - edge ? ev.clientY - (r.bottom - edge) : 0;
    if (d) tree.scrollTop += Math.max(-24, Math.min(24, Math.round(d / 2)));
  }, true);
  // (U4: rows moved into a folder, one at a time, each the way Rename moves one: a document found by its id wherever it
  // is now, checked holding the lock, the page told so it retitles what it has open. A name already taken there, or a
  // move that fails, is said and the rest still move; Undo moves back what moved)
  async function moveInto(folder: string, paths: string[], seenAt: Entry[]) {
    const where = folder === "/" ? "the top folder" : `"${nameOf(folder)}"`;
    const moved: { from: string; to: string; e: Entry }[] = [], problems: string[] = [];
    const expect = (e: Entry) => ({ kind: e.kind, ref: e.ref, fid: e.fid, created: e.created });
    for (const p of paths) {
      const e = seenAt.find((x) => x.path === p);
      if (!e) { problems.push(`"${nameOf(p)}" is gone`); continue; }
      try {
        const from = (e.kind === "notebook" || e.kind === "board") && e.ref ? await w.pathOf(e.kind, e.ref) : e.path;
        if (!from) { problems.push(`"${nameOf(p)}" was moved or deleted meanwhile`); continue; }
        const to = join(folder, nameOf(from));
        if (await w.stat(to)) { problems.push(`${where} already has a "${nameOf(from)}"`); continue; }
        host.renaming?.(e);
        const got = await w.rename(from, to, { retitle: !host.retitles?.(e), expect: expect(e) });
        host.renamed?.(got, from);
        moved.push({ from, to: got.path, e: got });
      } catch (err) {
        problems.push(`"${nameOf(p)}": ${err instanceof WorkspaceError && err.code === "conflict" ? "moved or replaced meanwhile" : String((err as Error)?.message ?? err)}`);
      }
    }
    if (folder !== "/" && moved.length) { open.add(folder); saveOpen(); }
    for (const m of moved) selected.delete(m.from);
    await refresh();
    paintSel();
    const undo = async () => {
      for (const m of [...moved].reverse()) {
        // (as in a rename: the move back made whether or not the host has `renamed`)
        try { host.renaming?.(m.e); const back = await w.rename(m.to, m.from, { retitle: !host.retitles?.(m.e), expect: expect(m.e) }); host.renamed?.(back, m.to); }
        catch (err) { fail(err); break; }
      }
      await refresh();
    };
    const what = moved.length === 1 ? `"${nameOf(moved[0].from)}"` : `${moved.length} items`;
    if (problems.length) sayError(`${moved.length ? `Moved ${what} to ${where}; n` : "N"}ot moved: ${problems.join("; ")}`);
    else if (moved.length) say(`Moved ${what} to ${where}`, undo);
  }

  // (New, in File ▸ New's order and words: filemenu.ts NEW_ITEMS, U0)
  // (File…: any name and extension, a plain file, before Folder: William Dec 9, "no way to create an arbitrary file
  //  like test.py". Only the file panel's New has it so far; the editors' File ▸ New keep U0's list)
  newBtn.onclick = () => popup(newBtn, NEW_ITEMS.flatMap((id): Item[] => {
    // (on a project's files, only what its tree can make: a folder, M2)
    if (!(id === "newFolder" ? can("mkdir") : can("create"))) return [];
    const go = id === "newNotebook" ? () => make("/", "notebook") : id === "newBoard" ? () => make("/", "board") : id === "newFolder" ? () => make("/", "folder") : id === "newLatex" ? host.newLatex && (() => host.newLatex!("/")) : host.fromExample;
    return [...(id === "newFolder" && can("create") ? [[NEW_FILE, () => makeFile("/")] as Item] : []), ...(go ? [[fileLabel(id), go] as Item] : [])];
  }));
  upBtn.onclick = () => pick("/");
  // (Download everything: the Storage panel's export, offered here too, where a person looks for it)
  moreBtn.onclick = () => popup(moreBtn, [...(writable ? [[trashView ? "All files" : "Trash", () => { trashView = !trashView; refresh(); }] as [string, () => unknown]] : []), ...(ws ? [[sortBy() === "modified" ? "Sort by name" : "Sort by last modified", () => { setSortBy(sortBy() === "modified" ? "name" : "modified"); refresh(); }] as [string, () => unknown]] : []), ...(ws ? [["Storage…", () => storage()] as [string, () => unknown]] : []), ...(typeof __SB_SPACE__ !== "undefined" && __SB_SPACE__ && ws && spaceOffered() ? [["Open all files in 3D", () => void openIn3D(ws, "/").catch(fail)] as [string, () => unknown], ["3D view examples", () => void window.open("/space/", "_blank", "noopener")] as [string, () => unknown]] : []), ...(host.reveal ? [["Show in folder", () => reveal("/")] as [string, () => unknown]] : []), ...(host.exportUrl ? [["Download everything (.zip)…", () => storage(true)] as [string, () => unknown]] : [])]);
  // (the search drawn once typing pauses: LIMIT-0B0-2)
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  search.oninput = () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { searchTimer = null; query = search.value.trim(); render(); }, 150);
  };

  // (changes from this tab, other tabs and agents: shown, at most a few times a second)
  let pending: ReturnType<typeof setTimeout> | null = null;
  const unwatch = w.watch(() => { if (!pending) pending = setTimeout(() => { pending = null; refresh(); }, 150); });
  // (each minute while shown (the panel and every element around it visible, and the tab): the rows' times, and
  // last-modified times stamped without a change told (Workspace.touch).  One refresh at a time; a minute missed while
  // hidden is made up once, when the panel shows again)
  const shownNow = () => !document.hidden && root.isConnected && (typeof root.checkVisibility === "function" ? root.checkVisibility() : root.getClientRects().length > 0);
  let ticking: Promise<void> | null = null, missed = false, minutes = 0;
  const tick = (): boolean => {
    if (!shownNow()) { missed = true; return false; }
    missed = false;
    if (ticking) return false;
    minutes++;
    ticking = refresh().finally(() => { ticking = null; });
    return true;
  };
  // (a project's tree has its own change check, project-files.ts, its folders read again on a timer: no minute's too)
  const minute = ws ? setInterval(tick, 60_000) : undefined;
  const shownAgain = () => { if (missed && shownNow()) tick(); };
  const seen = typeof ResizeObserver === "function" ? new ResizeObserver(shownAgain) : null;
  seen?.observe(root);
  document.addEventListener("visibilitychange", shownAgain);
  // (sync, step 5: the foot's line, from the page's sync owner; the rows' icons on its transitions too, at most every
  // ROWICON.minGapMs)
  const owner = NO_SYNC || !ws ? null : SyncOwner.of(ws);
  let iconTimer: ReturnType<typeof setTimeout> | null = null;
  const unowner = owner ? owner.onChange(() => {
    showSync();
    if (!iconTimer) iconTimer = setTimeout(() => { iconTimer = null; paintIcons(); }, ROWICON.minGapMs);
  }) : () => {};
  // (this browser's workspace registered as the Files section's first location, once, by the first browser mounted on
  //  it; and the others followed: each read when it registers and when it says it changed, dropped when it goes)
  // (counted per workspace: it stays registered while any browser on it is mounted)
  const unregisterOwn = ws ? holdOwn(ws, host.heading ?? "This browser") : () => {};
  const ownId = remote ? null : "browser";
  // (a row of another location: its name; what's wrong with it, where something is, in words on the row and in its
  //  accessible name, not only a colour (a damaged file has no open action: the words say why it wouldn't open))
  // (where it is, in words: kept on this device, how much of it is here, a write on its way; nothing said, no badge)
  function rowState(e: LocationEntry): string {
    const words: string[] = [];
    if (e.pending) words.push(e.pending === "uploading" ? "uploading" : e.pending === "pending" ? "waiting to upload" : "upload failed");
    if (e.pinned) words.push(e.cached === "all" ? "kept on this device" : "kept on this device, not all here yet");
    else if (e.cached === "all") words.push("on this device");
    else if (e.cached === "partial") words.push("partly on this device");
    return words.join(" · ");
  }
  function locationRow(id: string, e: LocationEntry, pad: number, loc?: FileLocation, x?: OtherLocation): HTMLElement {
    const r = h("div", { className: "frow lrow", tabIndex: 0 });
    r.setAttribute("role", "treeitem");
    r.dataset.location = id;
    r.dataset.lpath = e.path;
    r.style.paddingLeft = pad + "px";
    const name = nameOf(e.path) + (e.kind === "folder" ? "/" : "");
    // (a folder of the tree (x given: not a Trash row): opens in place, its arrow saying which; a file: opened by the
    //  page where it can (host.openLocation), else no action, as before)
    if (x && e.kind === "folder") {
      const opened = x.open.has(e.path);
      r.setAttribute("aria-expanded", String(opened));
      // (its arrow drawn by the style (.lrow[aria-expanded]::before), so the row's text stays its name)
      const go = () => toggleLocFolder(id, e.path);
      r.onclick = (ev) => { if ((ev.target as HTMLElement).closest(".lkeep")) return; go(); };
      r.onkeydown = (ev) => { if (ev.target !== r) return; if (ev.key === "Enter" || ev.key === " " || (ev.key === "ArrowRight" && !opened) || (ev.key === "ArrowLeft" && opened)) { ev.preventDefault(); go(); } };
    } else if (x && e.kind === "file" && host.openLocation && loc && !e.error) {
      const openIt = (how: "here" | "tab") => host.openLocation!(loc, e, how);
      r.classList.add("lopen");
      r.onclick = (ev) => { if ((ev.target as HTMLElement).closest(".lkeep")) return; openIt(ev.ctrlKey || ev.metaKey ? "tab" : "here"); };
      r.onkeydown = (ev) => { if (ev.target !== r) return; if (ev.key === "Enter") { ev.preventDefault(); openIt(ev.ctrlKey || ev.metaKey ? "tab" : "here"); } };
    }
    r.append(h("span", { className: "n", textContent: name }));
    const state = rowState(e);
    if (state) r.append(h("span", { className: "lbadge", textContent: state, title: state }));
    if (e.error) {
      r.append(h("span", { className: "lerr", textContent: e.error }));
      r.title = e.error;
    }
    if (state || e.error) r.setAttribute("aria-label", [name, state, e.error].filter(Boolean).join(": "));
    // (Keep on this device, where the location can (caps.pin): a toggle; a refusal (this device full) said in the
    //  location's words; the row drawn again from the location's own answer, never assumed)
    if (x && loc?.caps.pin && loc.pin) {
      const pin = loc.pin.bind(loc), on = !!e.pinned;
      const k = h("button", { className: "lkeep", textContent: on ? "Kept" : "Keep", title: on ? "Stop keeping on this device" : "Keep on this device" }) as HTMLButtonElement;
      k.setAttribute("aria-pressed", String(on));
      // (a toggle's name stays the same; aria-pressed says whether it's on)
      k.setAttribute("aria-label", `Keep ${name} on this device`);
      // (one request at a time: marked busy, not disabled, so the focus stays on it while the location answers; kept
      //  with the location (x.pinning), so a toggle drawn again meanwhile is busy too, and gone when the location goes)
      if (x.pinning.has(e.path)) k.setAttribute("aria-disabled", "true");
      k.onclick = async (ev) => {
        ev.stopPropagation();
        if (x.pinning.has(e.path)) return;
        x.pinning.add(e.path);
        k.setAttribute("aria-disabled", "true");
        try { await pin(e.path, !on); }
        catch (err) { sayError(`${nameOf(e.path)}: ${String((err as Error)?.message ?? err)}`); }
        finally {
          x.pinning.delete(e.path);
          // (the toggle as drawn now, unless the location went meanwhile: one registered again has its own)
          if (others.get(id) === x) tree.querySelector(`.lrow[data-location="${CSS.escape(id)}"][data-lpath="${CSS.escape(e.path)}"] .lkeep`)?.removeAttribute("aria-disabled");
        }
        void loadLocation(id);
      };
      r.append(k);
    }
    return r;
  }
  /** A location's Trash row, where the location can restore (caps.restore): a Restore button, and Enter on the row;
   *  where it went said (or why it couldn't), and the Trash and the tree read again. */
  function restoreAction(id: string, r: HTMLElement, e: LocationEntry) {
    const x = others.get(id);
    if (!x?.loc.restore) return;
    const loc = x.loc, name = nameOf(e.path);
    let busy = false;
    const go = async () => {
      if (busy) return;
      busy = true;
      b.setAttribute("aria-disabled", "true");
      try { const back = await loc.restore!(e.path); say(`Restored ${name} to ${back.path}`); }
      catch (err) { sayError(`${name}: ${String((err as Error)?.message ?? err)}`); }
      finally { busy = false; b.removeAttribute("aria-disabled"); }
      void loadTrash(id);
      void loadLocation(id);
    };
    const b = h("button", { className: "lrestore", textContent: "Restore", title: `Put ${name} back where it was` }) as HTMLButtonElement;
    b.setAttribute("aria-label", `Restore ${name}`);
    b.onclick = (ev) => { ev.stopPropagation(); void go(); };
    r.onkeydown = (ev) => { if (ev.target !== r) return; if (ev.key === "Enter") { ev.preventDefault(); void go(); } };
    r.oncontextmenu = (ev) => { ev.preventDefault(); popup(r, [["Restore", () => void go()]]); };
    r.append(b);
  }
  async function loadTrash(id: string) {
    const x = others.get(id);
    if (!x || !x.trashOpen || !x.loc.trashDir) return;
    const n = ++x.trashAsked;
    try { const got = await x.loc.list(x.loc.trashDir); if (others.get(id) === x && n === x.trashAsked) { x.trash = got; x.trashError = undefined; } }
    catch (e) { if (others.get(id) === x && n === x.trashAsked) x.trashError = `${x.loc.label} Trash: ${String((e as Error)?.message ?? e)}`; }
    if (others.get(id) === x && n === x.trashAsked) render();
  }
  function toggleTrash(id: string) {
    const x = others.get(id);
    if (!x) return;
    x.trashOpen = !x.trashOpen;
    // (opened: read now, never an older listing shown as the Trash; closed: a read still on its way is dropped)
    x.trash = null; x.trashError = undefined; x.trashAsked++;
    render();
    void loadTrash(id);
  }
  async function loadLocFolder(id: string, dir: string) {
    const x = others.get(id);
    if (!x || !x.open.has(dir)) return;
    const n = (x.kidAsked.get(dir) ?? 0) + 1;
    x.kidAsked.set(dir, n);
    const mine = () => others.get(id) === x && x.kidAsked.get(dir) === n && x.open.has(dir);
    try { const got = await x.loc.list(dir); if (mine()) { x.kids.set(dir, x.loc.trashDir ? got.filter((e) => e.path !== x.loc.trashDir) : got); x.kidError.delete(dir); } }
    catch (e) { if (mine()) x.kidError.set(dir, `${nameOf(dir)}: ${String((e as Error)?.message ?? e)}`); }
    if (mine()) render();
  }
  function toggleLocFolder(id: string, dir: string) {
    const x = others.get(id);
    if (!x) return;
    // (closed: its listing and those of folders inside it let go, and a read still on its way dropped)
    if (x.open.has(dir)) {
      for (const p of [...x.open]) if (p === dir || p.startsWith(dir + "/")) { x.open.delete(p); x.kids.delete(p); x.kidError.delete(p); x.kidAsked.set(p, (x.kidAsked.get(p) ?? 0) + 1); }
    } else {
      x.open.add(dir); x.kids.set(dir, null); x.kidError.delete(dir);
      void loadLocFolder(id, dir);
    }
    render();
    tree.querySelector<HTMLElement>(`.lrow[data-location="${CSS.escape(id)}"][data-lpath="${CSS.escape(dir)}"]`)?.focus();
  }
  async function loadLocation(id: string) {
    const x = others.get(id);
    if (!x) return;
    // (each read numbered: only the newest asked is kept, so an older listing answering late never replaces it)
    const n = ++x.asked;
    // (its Trash folder, where it's one of its own paths, isn't listed among its files: it has its own row)
    try { const got = await x.loc.list("/"); if (others.get(id) === x && n === x.asked) { x.entries = x.loc.trashDir ? got.filter((e) => e.path !== x.loc.trashDir) : got; x.error = undefined; } }
    catch (e) { if (others.get(id) === x && n === x.asked) x.error = `${x.loc.label}: ${String((e as Error)?.message ?? e)}`; }
    if (n === x.asked) render();
  }
  function syncLocations() {
    const now = new Map(locations().filter((l) => l.id !== ownId && l.id !== "browser").map((l) => [l.id, l]));
    let changed = false;
    for (const [id, x] of others) if (now.get(id) !== x.loc) { x.off(); others.delete(id); changed = true; }
    for (const [id, loc] of now) if (!others.has(id)) {
      const x: OtherLocation = { loc, entries: null, off: () => {}, asked: 0, trashOpen: false, trash: null, trashAsked: 0, open: new Set(), kids: new Map(), kidError: new Map(), kidAsked: new Map(), pinning: new Set() };
      others.set(id, x);
      // (a change drawn at once (its status: a location gone offline or locked shows so, never its last entries),
      //  then read again)
      x.off = loc.onChange(() => { render(); void loadLocation(id); void loadTrash(id); for (const d of x.open) void loadLocFolder(id, d); });
      void loadLocation(id);
      changed = true;
    }
    // (drawn again only when the set changed: with none but this browser's, the panel draws exactly as before)
    if (changed) render();
  }
  const offLocations = onLocations(syncLocations);
  syncLocations();
  showSync();
  refresh();
  return {
    el: root,
    refresh,
    destroy() {
      offLocations(); for (const x of others.values()) x.off(); others.clear(); unregisterOwn();
      onStay.delete(stays); for (const t of RELEASES) removeEventListener(t, released, true);
      unwatch(); unowner(); clearInterval(minute); seen?.disconnect(); document.removeEventListener("visibilitychange", shownAgain); document.removeEventListener("dragover", dragSeen, true); document.removeEventListener("drop", dropSeen, true); if (iconTimer) clearTimeout(iconTimer);
      root.remove();
    },
    minute: tick,
    minutes: () => minutes,
    say: (text: string, sticky?: boolean) => say(text, undefined, !!sticky),
    exportAll: () => { if (host.exportUrl) void storage(true); else say("Export all isn't offered here"); },
    // (the Storage panel, with its sync section: the page's account menu, workspace/account.ts)
    storage: () => void storage(),
  };
}

// (Open in 3D: its chunk, sagebrush-space3d.js (./space3d.ts), fetched when it is chosen)
async function openIn3D(w: Workspace, path: string, notebook = false): Promise<void> {
  const m: typeof import("./space3d") = await import(new URL("/sagebrush-space3d.js", location.href).href);
  return notebook ? m.openNotebookIn3D(w, path) : m.openIn3D(w, path);
}
