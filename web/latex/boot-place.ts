// The LaTeX editor in the Agents page's pane, in a frame of this site's own: what a document there has around it
// (inPane), and a .tex of another place (a host, My files), read and written by the page around the frame (mountPlaceTex).
// Apart from boot.ts, the notebook page's, so that the editor's own page (frame.ts) has this and nothing of the workspace.
import { renderFileMenu, fileMenuKey } from "../workspace/filemenu";
import { render as markdown } from "../markdown";
import { loadRemotePicture } from "../safe-html";
import { siteHref } from "../docs-link";
import type { DraftStore } from "./autosave";
import { frameBridge, pageWorkspace, placeWorkspace, type PlaceBridge, type PlaceFrame, type PlaceHistory, type PlaceInfo } from "./place-ws";

// (the page module, from the site's root, where this page is: a variable, so the bundler leaves it to the browser)
export const PAGE = "/sagebrush-latex.js";

// (a comment's text as Markdown with math, as the notebook's text cells draw it (markdown.ts, already in this page's
//  script); KaTeX, the site's sagebrush-math.js, fetched the first time a comment has math. Another site's picture
//  only on a click: a comment may come from an agent. That click is taken here, in the capture phase, so it loads the
//  picture and goes no further: not to the comment's list item or bubble, which would open the thread instead)
const MATH = "/sagebrush-math.js";
let mathModule: Promise<{ typeset(el: Element): void }> | null = null;
export const commentMarkdown = (box: HTMLElement, text: string) => {
  box.innerHTML = markdown(text, { texParens: true, remote: "click" });
  box.addEventListener("click", loadRemotePicture, true);
  if (box.querySelector(".math")) (mathModule ??= import(MATH)).then((m) => m.typeset(box)).catch(() => {});
};

// (in the Agents page's pane, a frame as wide as the pane: the source and the preview side by side, with the edge between
//  them, down to 520 px, as the embeddable editor has them (component.ts), rather than one at a time below 700 px as on
//  a phone; its home link and the notebook page's Terminal button never shown there)
const EMBEDDED_CSS = `
.tex-page.tex-embedded .tex-home { display: none !important; }
.tex-place .sb-termbtn { display: none !important; }
@media (min-width: 521px) and (max-width: 700px) {
  .tex-page.tex-embedded .tex-view [data-view="both"] { display: inline-block; }
  .tex-page.tex-embedded[data-view="both"] .tex-main > .tex-left { display: block !important; flex: 1 1 50% !important; }
  .tex-page.tex-embedded[data-view="both"] .tex-main > .tex-right { display: block !important; flex: 1 1 0 !important; }
  .tex-page.tex-embedded[data-view="both"] .tex-main.sb-split > .tex-left { flex: 0 0 var(--tex-split, 50%) !important; }
  .tex-page.tex-embedded[data-view="both"] .tex-main > .sb-edge { display: block !important; }
}
`;
/** The Agents page's side of an embedded document (page.ts Host.pane): its layout, the view the address asks for (at full
 *  width, Home's, &view=both: both, as on its own page), and the pane's messages, only from the frame's own parent, of this
 *  very origin. It asks before it closes, {t: "may-close", id}, and the page's leave guard answers, its edit written or the
 *  person asked, {t: "may-close", id, ok}; {t: "stay"}: it stays after all (its file wasn't renamed), written in again.
 *  {t: "saved", id}: its last edit written, and whether the file has all of it, nobody asked and nothing held. */
export function inPane(leave?: string) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: EMBEDDED_CSS }));
  const view = new URLSearchParams(location.search).get("view");
  return {
    ...(view === "both" || view === "source" ? { view } : {}), ...(leave ? { leave } : {}),
    listen(leaveOk: () => Promise<boolean | null>, stay: () => void, on: AddEventListenerOptions, saved: () => Promise<boolean>) {
      addEventListener("message", (e: MessageEvent) => {
        if (e.source !== parent || e.origin !== location.origin) return;
        if (e.data?.t === "stay") return stay();
        const t = e.data?.t, f = t === "may-close" ? leaveOk : t === "saved" ? saved : null;
        if (!f) return;
        const id = String(e.data.id ?? "").slice(0, 64);
        void f().then((ok) => parent.postMessage({ t, id, ok }, location.origin));
      }, on);
    },
  };
}

/** `s`, which finds the drafts kept under the id `was` too. The version each names isn't one of the file's own numbers, so
 *  the editor asks before one is written (autosave.ts recover: made on another revision). */
const draftsAlsoOf = (s: DraftStore, was: string): DraftStore => ({
  put: (d) => s.put(d),
  drop: async (fid, w, upTo) => { await Promise.all([s.drop(fid, w, upTo), s.drop(was, w, upTo)]); },
  all: async (fid) => (await s.all(fid)).concat(await s.all(was)),
});

/** A file of another place in the editor, its workspace the page around this frame's (place-ws.ts): the same page as
 * /?tex=, embedded, with its File menu (Print or save as PDF, the .tex downloaded, its address, and the place's own). */
export async function mountPlaceTex(root: HTMLElement, fid: string, sandbox: { WorkerKernel: unknown; RunnerWorker: unknown } | { load(): Promise<unknown> } | null) {
  const bridge = frameBridge(parent, fid);
  // (the editor fetched while the page around says which file)
  const page = import(PAGE);
  page.catch(() => {});
  let info: PlaceInfo;
  try { info = await bridge.hello(); } catch (e) { root.textContent = "This file can't be opened here: " + String((e as Error)?.message ?? e); return; }
  // (the document's own id: the editor's drafts are found by it. `fid` is this frame's, for its messages)
  const doc = /^[0-9a-f]{16}$/.test(info.doc ?? "") ? info.doc! : fid, ws = placeWorkspace(bridge, doc, info);
  // (its File menu has the place's own actions; the notebook page's Terminal, on this browser's files, not here)
  root.classList.add("tex-place");
  // (a file of this browser's own: by its id there, wherever it is; drafts kept when it was known by its name (`doc`) are
  //  looked for too)
  const at = info.file, own = at && { ws: pageWorkspace(bridge), fid: at, named: { at: fid, fid: at }, runs: true, drafts: (s: DraftStore) => draftsAlsoOf(s, doc) };
  await (await page).mount(root, { ws, fid: doc, named: { at: fid, fid: doc }, back: () => {}, sandbox, site: siteHref(""), embed: true, embedMenu: true, pane: inPane(own ? undefined : "Your last changes aren't saved in the file. Leave it anyway? They will be lost."), noAgent: true, ...own, markdown: commentMarkdown,
    history: placeHistory(),
    fileMenu: (menu: HTMLElement, o: { print(): void; close(): void; text(): string | null }) => placeFileMenu(menu, o, bridge, info) });
}
/** What the page around has of the document's history. Who made a version is copied into an object of this page's: a history
 *  takes no other's (notebook/stores.js inertWalk), and the version with it would be lost. */
function placeHistory(): PlaceHistory {
  const h = (window.frameElement as PlaceFrame | null)?.placeHistory;
  if (!h) return { key: () => null };
  return { ...h, who: async (t) => structuredClone((await h.who?.(t)) ?? null), earlier: async (ms, after) => structuredClone((await h.earlier?.(ms, after)) ?? []), had: h.had ? async (after, since) => structuredClone(await h.had!(after, since)) : undefined };
}
/** The File menu of a place's .tex: the one File menu (filemenu.ts), with what applies to a file there. */
function placeFileMenu(menu: HTMLElement, o: { print(): void; close(): void; text(): string | null }, bridge: PlaceBridge, info: PlaceInfo) {
  renderFileMenu(menu, {
    attr: "data-f", latex: true, hideDisabled: true, chosen: o.close,
    keys: { print: "texprint" },
    downloads: [{ key: "texsrc", label: ".tex", title: "The document's source, as it is now" }],
    extra: [
      { after: "print", key: "copyaddr", label: "Copy address", title: info.address },
      ...info.acts.map((a) => ({ after: "print" as const, key: "act:" + a.key, label: a.label, title: a.title })),
    ],
  });
  // (what doesn't apply isn't there at all: its items, an empty group and its box, a rule left over)
  for (const x of menu.querySelectorAll<HTMLElement>("[hidden]:not(.fmgroup)")) if ((x as HTMLButtonElement).disabled || x.tagName === "HR" || x.dataset.group) x.remove();
  for (const g of menu.querySelectorAll<HTMLElement>(".fmgroup")) if (!(g.previousElementSibling as HTMLElement | null)?.dataset.group) g.remove();
  menu.addEventListener("click", (ev) => {
    const k = (ev.target as HTMLElement).closest("[data-f]")?.getAttribute("data-f");
    if (!k) return;
    o.close();
    if (k === "texprint") o.print();
    else if (k === "texsrc") {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([o.text() ?? ""], { type: "text/x-tex;charset=utf-8" })), download: (frameElement as HTMLElement | null)?.title || info.path.split("/").pop() || "document.tex" });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } else if (k === "copyaddr") bridge.act("copy");
    else if (k.startsWith("act:")) bridge.act(k.slice(4));
  });
  return (e: KeyboardEvent) => { const it = fileMenuKey(e); if (it === "print") { e.preventDefault(); o.print(); } };
}
