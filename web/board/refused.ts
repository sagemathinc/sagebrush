// What a downloaded board's page policy (../csp-policy.mts boardFilePolicy) doesn't let it load: said by the browser in an
// event, with the address as the page asked for it (before any redirect).  Only so is it told from what merely fails.

const refused = new Set<string>();
/** An address as the event gives it: no fragment, no user name or password. */
const bare = (url: string) => {
  try { const u = new URL(url, document.baseURI); u.hash = u.username = u.password = ""; return u.href; } catch { return url; }
};
const has = (url: string) => refused.has(bare(url));

let then: (() => void) | null = null;
globalThis.document?.addEventListener("securitypolicyviolation", (e) => {
  refused.add(bare(e.blockedURI));
  then?.();
});

/** Whether the page's policy refused a request for `url` that has just failed (the event can come after the failure). */
export async function refusedByPolicy(url: string): Promise<boolean> {
  for (let i = 0; i < 5 && !has(url); i++) await new Promise((r) => setTimeout(r, 20));
  return has(url);
}

/** Said on the document once pictures have become lines, for their notes to be laid out again (mount.ts). */
export const REFUSED_SHOWN = "sb-refused-shown";
let explaining = false;
const SCROLLS = ".board-refused.board-img, .board-item";

/** In a downloaded file: each picture in `el` that its policy refuses (at an http address, at one that leads to a site
 * the policy doesn't name, or at one a policy can't name) is a line in its place that says so, with its address as a
 * link; one still to be asked for (safe-html.ts remotePicture) too, once that is known.  Any other that fails stays as
 * the browser shows it.  Whether there was one. */
export function explainRefused(el: ParentNode): boolean {
  let any = false;
  if (!explaining || !refused.size) return any;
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
    any = true;
  }
  return any;
}

/** A downloaded file's page does so from here on, for the pictures in `root`. */
export function explainRefusedPictures(root: HTMLElement): void {
  explaining = true;
  const explain = () => { if (explainRefused(root)) document.dispatchEvent(new Event(REFUSED_SHOWN)); };
  root.addEventListener("error", (e) => { if (e.target instanceof HTMLImageElement && has(e.target.src)) explain(); }, true);
  // (in Safari's engine, an http picture's failure can come before the event)
  then = explain;
  // (a note of a height of its own, too low for the line: it scrolls, the board staying where it is)
  root.addEventListener("wheel", (e) => {
    for (let s = (e.target as Element).closest?.(SCROLLS); s && !e.ctrlKey; s = s.parentElement?.closest(SCROLLS) ?? null) {
      if (s.scrollHeight > s.clientHeight + 1 && getComputedStyle(s).overflowY === "auto") { e.stopPropagation(); return; }
    }
  }, { capture: true, passive: true });
}
