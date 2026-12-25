// What a downloaded board's page policy (../csp-policy.mts boardFilePolicy) doesn't let it load: said by the browser in an
// event, with the address as the page asked for it (before any redirect).  Only so is it told from what merely fails.

const refused = new Set<string>();
/** An address as the event gives it: no fragment, no user name or password. */
const bare = (url: string) => {
  try { const u = new URL(url, document.baseURI); u.hash = u.username = u.password = ""; return u.href; } catch { return url; }
};
const has = (url: string) => refused.has(bare(url));

/** Said on the document when a picture's address is first refused: what shows it is laid out again (mount.ts). */
export const PICTURE_REFUSED = "sb-picture-refused";
let explain: (() => void) | null = null;
globalThis.document?.addEventListener("securitypolicyviolation", (e) => {
  const url = bare(e.blockedURI), first = !refused.has(url);
  refused.add(url);
  explain?.();
  if (explain && first && e.effectiveDirective === "img-src") document.dispatchEvent(new Event(PICTURE_REFUSED));
});

/** Whether the page's policy refused a request for `url` that has just failed (the event can come after the failure). */
export async function refusedByPolicy(url: string): Promise<boolean> {
  for (let i = 0; i < 5 && !has(url); i++) await new Promise((r) => setTimeout(r, 20));
  return has(url);
}

/** In a downloaded file: each picture in `el` whose address its policy is known to have refused is a line in its place
 * that says so, with the address as a link; one still to be asked for (safe-html.ts remotePicture) too.  Any other that
 * fails stays as the browser shows it.  The board does so for each item as it is made, measured or put on the page
 * (board.ts), so an item shows the same whenever it is drawn. */
export function explainRefused(el: ParentNode): void {
  if (!explain || !refused.size) return;
  for (const i of el.querySelectorAll<HTMLElement>("img, button.remote-picture")) {
    const src = i instanceof HTMLImageElement ? i.src : i.dataset.loadSrc ?? "";
    if (!has(src)) continue;
    const line = document.createElement("span"), a = document.createElement("a");
    line.className = "board-refused";
    // (a note's own picture: in the room its shape has, as the note was measured)
    if (i.classList.contains("board-img")) { line.classList.add("board-img"); line.style.aspectRatio = i.style.aspectRatio; }
    Object.assign(a, { href: src, textContent: src, target: "_blank", rel: "noopener noreferrer" });
    line.append("This picture couldn't be loaded in this file. Open it: ", a);
    i.replaceWith(line);
  }
}

/** A downloaded file's page does so from here on, for the pictures in `root` too. */
export function explainRefusedPictures(root: HTMLElement): void {
  // (at the event, and at a failure: in Safari's engine, an http picture's can come before the event)
  explain = () => explainRefused(root);
  root.addEventListener("error", (e) => { if (e.target instanceof HTMLImageElement) explain?.(); }, true);
  // (a note of a height of its own, too low for its lines: the wheel moves it to them, then the board; no scrollbar, which
  // would take room from the text of a note that fits)
  root.addEventListener("wheel", (e) => {
    if (e.ctrlKey) return;
    const t = e.target as Element, item = t.closest?.(".board-item");
    if (!item?.querySelector(".board-refused")) return;
    for (const x of [t.closest(".board-refused.board-img"), item]) {
      if (!x || x.scrollHeight <= x.clientHeight + 1) continue;
      const was = x.scrollTop;
      x.scrollTop += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      if (x.scrollTop !== was) { e.preventDefault(); e.stopPropagation(); return; }
    }
  }, { capture: true, passive: false });
}
