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

/** In a downloaded file: a picture its policy refuses (at an http address, at one that leads to another site, or at one a
 * policy can't name) is a line in its place that says so, with its address as a link.  Any other that fails stays as the
 * browser shows it. */
export function explainRefusedPictures(root: HTMLElement): void {
  const explain = (i: unknown) => {
    if (!(i instanceof HTMLImageElement) || !has(i.src)) return;
    const line = document.createElement("span"), a = document.createElement("a");
    line.className = "board-refused";
    // (a note's own picture: in the room its shape has, as the note was measured)
    if (i.classList.contains("board-img")) { line.classList.add("board-img"); line.style.aspectRatio = i.style.aspectRatio; }
    Object.assign(a, { href: i.src, textContent: i.src, target: "_blank", rel: "noopener noreferrer" });
    line.append("This picture couldn't be loaded in this file. Open it: ", a);
    i.replaceWith(line);
  };
  root.addEventListener("error", (e) => explain(e.target), true);
  // (in Safari's engine, an http picture's failure can come before the event)
  then = () => { for (const i of root.querySelectorAll("img")) explain(i); };
}
