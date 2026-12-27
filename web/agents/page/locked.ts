// What Files (page/side.ts) says where the files would be, while they're an account's My files and it isn't signed in here
// (workspace/signed-in.ts).
import { signInUrl } from "../../share-client/upload";
import { filesLocked, signedInHere } from "../../workspace/signed-in";
import { toast } from "./dom";

/** page/older-files.ts, a file of its own (web/build.ts). */
export const loadOlder = () => import(new URL("./older-files.js", import.meta.url).href) as Promise<typeof import("./older-files")>;

/** `open`: opens the files, once their account is signed in again. (A page that has read that itself loads again; this one may
 *  have heard of it from another tab alone) */
export function lockedWords(open: () => void): HTMLElement {
  const box = Object.assign(document.createElement("div"), { className: "files-locked" }), p = document.createElement("p");
  box.append(p);
  if (!filesLocked()) { p.append(Object.assign(document.createElement("button"), { textContent: "Open your files", onclick: open })); return box; }
  // (once it's on the page)
  setTimeout(() => void loadOlder().then((m) => m.listApart(box, toast)).catch((e) => console.warn("made while signed out:", e)));
  if (signedInHere()) { p.textContent = "The files in this browser are another account's."; return box; }
  const a = Object.assign(document.createElement("a"), { textContent: "Sign in", href: signInUrl(location.pathname + location.search + location.hash) });
  // (as the account's own Sign in: what isn't saved yet is saved first)
  a.onclick = (e) => {
    const own = document.querySelector<HTMLElement>("#acctslot a.sbacct-in");
    if (own && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); own.click(); }
  };
  p.append(a, " to see your files.");
  return box;
}
