// The LaTeX editor in the Agents page's pane, in a frame of this site's own: what a document there has around it
// (inPane), and a .tex of another place (a host, My files), read and written by the page around the frame (mountPlaceTex).
// Apart from boot.ts, the notebook page's, so that the editor's own page (frame.ts) has this and nothing of the workspace.
import { renderFileMenu, fileMenuKey } from "../workspace/filemenu";
import { render as markdown } from "../markdown";
import { loadRemotePicture } from "../safe-html";
import { siteHref } from "../docs-link";
import { frameBridge, placeWorkspace, type PlaceBridge, type PlaceInfo } from "./place-ws";

// (the page module, from the site's root, where this page is: a variable, so the bundler leaves it to the browser)
export const PAGE = "/sagebrush-latex.js";
// (…and what keeps what is typed there: kept.ts, a chunk of its own, for the editor never opens without it)
const KEPT = "/sagebrush-latex-kept.js";
export const loadEditor = () => { const p = Promise.all([import(PAGE), import(KEPT) as Promise<typeof import("./kept")>]); p.catch(() => {}); return p; };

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
/** The Agents page's side of an embedded document (page.ts Host.pane): its layout, and the pane's messages, only
 *  from the frame's own parent, of this very origin. It asks before it closes, {t: "may-close", id}, and the page's leave guard answers, its edit written or the
 *  person asked, {t: "may-close", id, ok}; {t: "stay"}: it stays after all (its file wasn't renamed), written in again. */
export function inPane(leave?: string) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: EMBEDDED_CSS }));
  return {
    ...(leave ? { leave } : {}),
    listen(leaveOk: () => Promise<boolean | null>, stay: () => void, on: AddEventListenerOptions) {
      addEventListener("message", (e: MessageEvent) => {
        if (e.source !== parent || e.origin !== location.origin) return;
        if (e.data?.t === "stay") return stay();
        if (e.data?.t !== "may-close") return;
        const id = String(e.data.id ?? "").slice(0, 64);
        void leaveOk().then((ok) => parent.postMessage({ t: "may-close", id, ok }, location.origin));
      }, on);
    },
  };
}

/** To the page around: the document is there, or why it isn't is said here, so its "Opening…" goes (place-board.ts openingOver). */
export const shownInPane = () => parent.postMessage({ sagebrush: "shown", version: 1 }, location.origin);

/** A file of another place in the editor, its workspace the page around this frame's (place-ws.ts): the same page as
 * /?tex=, embedded, with its File menu (Print or save as PDF, the .tex downloaded, its address, and the place's own). */
export async function mountPlaceTex(root: HTMLElement, fid: string, sandbox: { WorkerKernel: unknown; RunnerWorker: unknown } | { load(): Promise<unknown> } | null) {
  const bridge = frameBridge(parent, fid);
  // (the editor fetched while the page around says which file)
  const page = loadEditor();
  let info: PlaceInfo;
  try { info = await bridge.hello(); } catch (e) { root.textContent = "This file can't be opened here: " + String((e as Error)?.message ?? e); shownInPane(); return; }
  const doc = /^[0-9a-f]{16}$/.test(info.doc ?? "") ? info.doc! : fid;
  // (its File menu has the place's own actions; the notebook page's Terminal, on this browser's files, not here)
  root.classList.add("tex-place");
  let editor, kept;
  try { [editor, kept] = await page; } catch {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: "Try again", onclick: () => location.reload() });
    root.className = "tex-no";
    root.append(Object.assign(document.createElement("p"), { textContent: navigator.onLine ? "Couldn't load the LaTeX editor." : "No network: the LaTeX editor can't be loaded. It opens once you're online." }), b);
    addEventListener("online", () => location.reload());
    shownInPane();
    return;
  }
  const its = kept.keptTex(placeWorkspace(bridge, doc, info), doc, { place: info.place, label: info.label, path: info.path, fid: info.file, where: (f) => bridge.where(f) });
  void editor.mount(root, { ...its, fid: doc, back: () => {}, sandbox, site: siteHref(""), embed: true, embedMenu: true, pane: inPane("Your last changes aren't saved in the file. Leave it anyway? They're kept in this browser, and back when you open it here again."), noAgent: true, markdown: commentMarkdown, history: Object.fromEntries((["key", "who", "earlier", "saved"] as const).map((k) => [k, (arg?: any) => bridge.history(k, arg)])) as any,
    fileMenu: (menu: HTMLElement, o: { print(): void; close(): void; text(): string | null }) => placeFileMenu(menu, o, bridge, info) }).finally(shownInPane);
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
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([o.text() ?? ""], { type: "text/x-tex;charset=utf-8" })), download: info.path.split("/").pop() || "document.tex" });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } else if (k === "copyaddr") bridge.act("copy");
    else if (k.startsWith("act:")) bridge.act(k.slice(4));
  });
  return (e: KeyboardEvent) => { const it = fileMenuKey(e); if (it === "print") { e.preventDefault(); o.print(); } };
}
