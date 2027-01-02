// The Agents page's next UI (?ui=next, page landing N6b): file addresses in chat. An address (browser:/…, cloud:/…,
// <machine>:~/…) in a message, the person's or an agent's, or in a tool's row, is a chip (chips.ts), and a click (or
// Enter) on it opens that file beside the chat, as the Files tree opens it; in the composer an address is marked as
// it's typed and a chip once written; @ in the composer opens the files menu (at-menu.ts). The places are the
// registered Files locations (locations.ts) and the address is production's (web/workspace/address.ts: the host's
// parser): an address whose place isn't one of them stays plain text. It registers itself through page/hooks.ts; in
// the classic UI nothing here runs.
import { placeNeeds } from "./host-live";
import { addressable, addressOf, BROWSER_PLACE, CLOUD_PLACE, format, homeOf, HOME_MOVED, HomeUnknown, isHomePath, names, ofSameHome, OutsideHome, placeNames, resolve, resolveSoon, tryParse, type Address } from "../../workspace/address";
import { parseKnown } from "../../workspace/address-text";
import { locations, onLocations, type FileLocation, type LocationEntry } from "../../workspace/locations";
import { markdownLink } from "../../safe-markup";
import { changeRecent, noteRecent, recentFiles } from "../../workspace/files-tree";
import { highlightMarkdown } from "../../notebook/highlight.js";
import { chipFor, chipWords, pathIn, chipify, chipHtml, chipQuoted, folderText, installChipCopy, markAddresses, paintChips, type ChipPlaces } from "../chips";
import { mountAtMenu, type AtFile } from "../at-menu";
import { CLOSE_MENUS, toast } from "./dom";
import { filesTree } from "./files";
import { paneOf } from "./home";
import { hooks } from "./hooks";
import { openLocationFile, restoreHostTabs } from "./location-file";
import { hereName, onMyFiles } from "./my-files";
import { mdMine } from "./render";
import { closedOf } from "./pane";
import { openFromSide, sideShows } from "./side";
import { openInto, stillThere } from "./tabs";
import { current } from "./session";
import { wantLines } from "./to-line";
import { hostAgents, workspace } from "./state";
import { uiNext } from "./ui-flag";

/** The locations an address's place names, reachable by address. */
const locsOf = (place: string): FileLocation[] => addressable(locations()).ok.filter((x) => x.loc.place!.name === place).map((x) => x.loc);
/** The places two locations claim: neither is reachable by address until one is renamed. */
const clashes = () => addressable(locations()).clashes;
/** Whether an address opens here (or would, its place back online): not one two locations claim. */
const opens = (a: Address) => names(a);
export const chipPlaces: ChipPlaces = {
  known: (p) => placeNames().includes(p),
  state: (a) => (!opens(a) && clashes().some((c) => c.name === a.place) ? "ambiguous"
    : a.place === CLOUD_PLACE || a.place === BROWSER_PLACE ? null : locsOf(a.place).some((l) => l.status() === "online") ? "live" : "offline"),
  // (so its file's whole path is shown, and copied, as ~/… too)
  home: (p, path) => homeOf(path, locsOf(p)[0]?.homes?.() ?? []),
  label: (p) => (p === CLOUD_PLACE ? "Cloud" : p === BROWSER_PLACE ? hereName() : locsOf(p)[0]?.label ?? p),
};

/** The composer's blocks, drawn: Markdown with its addresses as chips. */
export const composerRender = (src: string) => chipHtml(mdMine(src), chipPlaces);
/** The composer's field, highlighted as it's typed: Markdown's, with each address marked. */
export const composerHighlight = (src: string) => markAddresses(highlightMarkdown(src, false), chipPlaces);

/** Open the file at an address beside the chat (or in Home's tabs, where they're shown), as the Files tree opens it:
 *  This browser's as the Files section does (a notebook as a notebook, …), another place's as the pane's location
 *  file; into the chat it was clicked in, though another may be shown by the time its folder answers. What can't be
 *  opened is said, never guessed: an address of no place here, a place offline, a folder. */
export async function openAddress(text: string): Promise<void> {
  const a = tryParse(text);
  if (!a) return;
  const into = openInto();
  let r: ReturnType<typeof resolve>;
  const refused = (e: unknown) => {
    if (e instanceof HomeUnknown && e.loc.status() !== "online") { void e.loc.reach?.(); toast(placeNeeds(e.loc.id) || `${e.loc.label} is offline: its files open when it's back`, 4000); return; }
    toast(e instanceof OutsideHome ? `Can't open it: ${e.message}` : `Can't open ${text}: ${(e as Error).message}`, 5000);
  };
  try { r = await resolveSoon(a); } catch (e) { return refused(e); }
  const { loc, path, shown } = r, there = () => { if (r.a.lines) wantLines(into.id, loc.id, path, r.a.lines); };
  // (among the recent files by its own address, whichever of its lines was asked for)
  const note = () => noteRecent(addressOf(loc, path) ?? shown);
  const away = loc.status() !== "online";
  if (away) void loc.reach?.();
  // (offline: from its saved copy, or a file this browser keeps from that)
  if (away && !loc.copied?.() && !(await loc.recent?.(path).catch(() => null))) { toast(placeNeeds(loc.id) || `${loc.label} is ${loc.status() === "locked" ? "locked" : "offline"}: its files open when it's back`, 4000); return; }
  // (a place's own root, or a home folder: no folder lists it)
  if (path === "/" || path === "~") { toast(`${shown} is a folder`, 3000); return; }
  if (loc.kind === "browser") {
    const ws = workspace;
    if (!ws) { toast("This browser's workspace isn't open yet", 4000); return; }
    const e = await ws.stat(path).catch(() => null);
    if (!e) { toast(`${shown} isn't there`, 4000); return; }
    if (e.kind === "folder") { toast(`${shown} is a folder`, 3000); return; }
    if (!stillThere(into)) return;
    note();
    // (a picture, a PDF, any other file: as a place's file, as the Files tree opens it)
    if (sideShows(e)) await openFromSide(e, "here", {}, into);
    else await openLocationFile(loc, { path, kind: "file", size: 0, mtime_ms: 0, version: "" }, undefined, {}, into);
    return there();
  }
  // (another place's: its entry as its folder lists it, so a folder isn't opened as a file; where the listing can't be
  //  had, the file is opened as one and its view says what it finds; but not where the place's home folder is another
  //  one: a tab or a recent file of it, kept by its path from the home folder, would be another file after the reload)
  const parent = path.replace(/\/[^/]*$/, "") || (path.startsWith("~") ? "~" : "/");
  let entry: LocationEntry | null | undefined;
  const moved = (e: unknown) => { if ((e as { code?: unknown } | null)?.code === HOME_MOVED) throw e; return undefined; };
  try {
    if (!away) entry = await ofSameHome(r, loc.list(parent, path).then((es) => es.find((x) => x.path === path) ?? null, moved));
    // (offline: its saved copy is asked only that; a file this browser keeps may not be in it)
    else if (loc.copied?.()) await loc.list(parent, path).catch(moved);
  } catch (e) { return refused(e); }
  if (entry === null) { toast(`${shown} isn't there`, 4000); return; }
  if (entry?.kind === "folder") { toast(`${shown} is a folder`, 3000); return; }
  if (!stillThere(into)) return;
  note();
  await openLocationFile(loc, entry ?? { path, kind: "file", size: 0, mtime_ms: 0, version: "" }, undefined, {}, into);
  there();
}

/** A file attached to a chat on a host: its line in the message has the path as the agent there reads it. It's a chip
 *  too, of that host's address. */
function attached(root: ParentNode, chat: string) {
  if (!hostAgents?.has(chat)) return;
  for (const code of root.querySelectorAll<HTMLElement>(".user code")) {
    if (code.closest("pre, a, .sb-chip") || !/(^|\n)File: $/.test(code.previousSibling?.nodeValue ?? "")) continue;
    const s = code.textContent ?? "", text = hostAgents.attachedAt(chat, s), addr = text ? tryParse(text) : null;
    if (text && addr && opens(addr)) code.replaceWith(chipFor(addr, chipPlaces, text));
  }
}

/** A link to a file in what's said in a chat (chips.ts fileLinkHtml): a chip, as an address written there is, and a click
 *  opens it as one. A path with no place is of the computer the chat is on. Any other stays words: never a link to the site. */
function fileLinks(root: ParentNode, chat: string) {
  const on = hostAgents?.about(chat)?.host, place = on ? locations().find((x) => x.id === `machine:${on}`)?.place?.name : undefined;
  for (const s of root.querySelectorAll<HTMLElement>(".file-at[data-path]")) {
    const path = pathIn(s.dataset.path!), words = s.textContent ?? "", bare = !!path && /^[~/]/.test(path);
    const a = path && (!bare || place) ? parseKnown(bare ? `${place}:${path}` : path, chipPlaces.known) : null;
    if (a && opens(a)) { s.replaceWith(chipFor(a, chipPlaces, undefined, chipWords(words, a.path.split("/").pop()!))); continue; }
    // (an agent of this browser's own: a page of this site, as ever)
    const page = hostAgents?.has(chat) || (path && !path.startsWith("/")) ? null : markdownLink(s.dataset.path!);
    if (page) s.replaceWith(Object.assign(document.createElement("a"), { href: page, textContent: words }));
    else if (path) s.title = path; // (its place may come)
    else s.replaceWith(words);
  }
}
/** The addresses and the links to files in what's said in a chat, as chips. */
export function chipsIn(root: ParentNode, chat: string) { attached(root, chat); fileLinks(root, chat); chipify(root, chipPlaces); }

/** A file's address and its parsed form, if it has one here that opens it. */
function atFile(loc: FileLocation | undefined, path: string, dir: boolean, why?: AtFile["why"]): AtFile | null {
  if (!loc) return null;
  const text = addressOf(loc, path), addr = text ? tryParse(text) : null;
  return text && addr && opens(addr) ? { addr, text, dir, ...(why ? { why } : {}) } : null;
}
/** What's open beside the chat (or in Home's tabs), in the tabs' order, as the prototype lists them. */
function openHere(): AtFile[] {
  const pane = paneOf(), closed = closedOf(pane);
  return pane.artifacts.flatMap((x) => (!x.path || closed.has(x.id) ? [] : [atFile(locById(x.location ?? "browser"), x.path, false, "open")])).filter((f): f is AtFile => !!f);
}
/** The files the @ menu lists first that aren't there any more (renamed or deleted elsewhere), as their places last said. */
let gone = new Set<string>();
/** A recent file's address as it's written now. Up to version 47 a host's file was kept as "lab:/x" for the x in its home
 *  folder, which is "lab:~/x"; and one opened at a line by that line's address. null: it can't be told yet which was meant. */
function known(t: string): string | null {
  const l = tryParse(t);
  if (l?.lines) t = format({ place: l.place, path: l.path });
  const a = tryParse(t), loc = a && !isHomePath(a.path) ? locsOf(a.place).find((l) => l.homes) : undefined;
  if (!a || !loc) return t;
  if (!loc.homes!().length) return null;
  try { return resolve(a).shown; } catch (e) { return e instanceof OutsideHome ? addressOf(loc, a.path) : t; }
}
const asNow = (t: string) => known(t) ?? t;
/** The open and recent files looked for, where their place can say; the recent ones that are gone dropped. */
async function checkFirst() {
  await Promise.all(locations().map((l) => l.homes && l.status() === "online" ? l.homesSoon?.() : null));
  changeRecent(asNow);
  const by = new Map<FileLocation, { t: string; path: string }[]>();
  for (const t of new Set([...openHere().map((f) => f.text), ...recentFiles()])) {
    const a = tryParse(t);
    if (!a) continue;
    try { const { loc, path } = resolve(a); if (loc.status() === "online") by.set(loc, [...(by.get(loc) ?? []), { t, path }]); } catch {}
  }
  const away = new Set<string>();
  await Promise.all([...by].map(async ([loc, xs]) => {
    const v = await loc.versions(xs.map((x) => x.path)).catch(() => null);
    if (v && v.length === xs.length) xs.forEach((x, i) => { if ("missing" in v[i]) away.add(x.t); });
  }));
  gone = away;
  if (gone.size) changeRecent((t) => (gone.has(t) ? null : t));
}
const locById = (id: string) => locations().find((l) => l.id === id);

function start() {
  // (a chip in chat: its file opened; not in the composer, where a click is to write)
  // (by the event's path: the composer's own click handler has put its field in the chip's place by now)
  const chipOf = (e: Event) => { const c = (e.target as Element | null)?.closest?.<HTMLElement>(".sb-chip"); return c && !e.composedPath().some((x) => x instanceof Element && x.id === "editor") ? c : null; };
  // (the address as it was written: shown as ~/… since, it would name another file once its machine has another home folder)
  const askedBy = (c: HTMLElement) => c.dataset.written ?? c.dataset.addr ?? "";
  document.addEventListener("click", (e) => { const c = chipOf(e); if (!c) return; e.preventDefault(); void openAddress(askedBy(c)); });
  document.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; const c = chipOf(e); if (!c) return; e.preventDefault(); void openAddress(askedBy(c)); });
  // (a picture an agent drew, in the chat)
  document.addEventListener("click", (e) => {
    const path = (e.target as Element | null)?.closest?.<HTMLElement>("#log [data-picture]")?.dataset.picture, chat = current().id;
    const at = path && (hostAgents?.attach(chat) ? hostAgents.attachedAt(chat, path) : `browser:${path}`);
    if (at) void openAddress(at);
  });
  installChipCopy();
  // (a place registered, gone or changed state: the chat's addresses made chips where they now can be, and every chip's
  //  badge repainted, at the next frame; only when the places or their states did change, not on each file's)
  let frame = 0, was = "";
  const watched = new Map<FileLocation, () => void>();
  const repaint = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      for (const l of locations()) if (l.homes?.().length === 0 && l.status() === "online") void l.homesSoon?.().then((h) => { if (h.length) repaint(); });
      const now = JSON.stringify([placeNames().map((p) => [p, locsOf(p).map((l) => [l.status(), l.homes?.()])]), clashes()]);
      if (now === was) return;
      was = now;
      for (const l of locations()) if (l.homes) restoreHostTabs(l);
      const log = document.getElementById("log");
      if (log) { for (const m of log.querySelectorAll(".marker")) chipQuoted(m, chipPlaces); chipsIn(log, current().id); }
      for (const q of document.querySelectorAll("#ask-drawer .board-text")) chipsIn(q, current().id);
      paintChips(document, chipPlaces);
    });
  };
  let atMenu: ReturnType<typeof mountAtMenu> | null = null;
  const watch = () => {
    // (a place two locations claim now: none of its files stays in the @ menu)
    atMenu?.placesChanged((f) => opens(f.addr));
    const now = new Set(locations());
    for (const [l, off] of watched) if (!now.has(l)) (off(), watched.delete(l));
    for (const l of now) if (!watched.has(l)) watched.set(l, l.onChange(() => { atMenu?.filesChanged(); repaint(); }));
    repaint();
  };
  onLocations(watch);
  // (what Files calls this browser's files changes as My files comes on, or goes)
  let called = hereName();
  onMyFiles(() => { if (called !== (called = hereName())) paintChips(document, chipPlaces); });
  watch();
  // (a file or folder renamed or moved here: the @ menu and the recent files have its new address at once)
  hooks.fileMoved.push((from, to) => {
    const f = (t: string, dir: boolean): AtFile | null => {
      const a = tryParse(t);
      let r: ReturnType<typeof resolve> | null = null;
      try { r = a && resolve(a); } catch {}
      if (!r || r.loc.id !== from.place || !(r.path === from.path || r.path.startsWith(from.path + "/"))) return null;
      return atFile(locById(to.place), to.path + r.path.slice(from.path.length), dir);
    };
    changeRecent((t) => { const now = asNow(t); return f(now, false)?.text ?? now; });
    atMenu?.filesChanged((x) => ({ ...x, ...f(x.text, x.dir) }));
  });
  // (@ in the composer: the files menu)
  const box = document.getElementById("editor");
  if (box) atMenu = mountAtMenu(box, {
    agents: () => hostAgents?.agentsFor(current().id) ?? [],
    first: () => {
      const out = openHere().filter((f) => !gone.has(f.text));
      for (const t of new Set(recentFiles().map(known))) {
        const addr = t === null ? null : tryParse(t);
        if (t && addr && opens(addr) && !gone.has(t)) out.push({ addr, text: t, dir: false, why: "recent" });
      }
      return out;
    },
    all: async () => {
      await checkFirst();
      const tree = filesTree();
      if (!tree) return [];
      const found = await tree.search("");
      const out: AtFile[] = [];
      for (const { addr, kind } of found) {
        const loc = locById(addr.place);
        // (not what's in a place's Trash)
        if (loc?.trashDir && (addr.path === loc.trashDir || addr.path.startsWith(loc.trashDir + "/"))) continue;
        const f = atFile(loc, addr.path, kind === "dir");
        if (f) out.push(f);
      }
      return out;
    },
    live: () => [...new Set(locations().filter((l) => l.place && l.status() === "online").map((l) => chipPlaces.label(l.place!.name)))],
    label: chipPlaces.label,
    folder: (a: Address) => folderText(a, chipPlaces),
  });
  addEventListener(CLOSE_MENUS, () => atMenu?.shut());
}
if (uiNext()) {
  hooks.composerExtras.push(start);
  // (each entry of the chat as it's drawn: its addresses made chips, the person's message, the agent's text and its tool
  //  rows alike)
  hooks.entryNode.push((node, t) => {
    for (const m of node.matches(".marker") ? [node] : node.querySelectorAll(".marker")) chipQuoted(m, chipPlaces);
    chipsIn(node, t.id);
  });
}
