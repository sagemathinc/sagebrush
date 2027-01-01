// The Agents page's lines to run on a computer (workspace/hostlink/install-line.ts): adding a host (page/hosts.ts), and
// updating one that can't be updated from here (page/host-update.ts).
import { maySite, releaseFolder } from "../../workspace/hostlink/install-line";

declare const __SB_HOST_RELEASE__: readonly string[] | undefined;
/** The folder this site's hosts are installed from; null: this build names none for this page, or the page is at an
 *  address no host's pairing link may open. */
export const RELEASE: string | null = typeof location === "undefined" || !maySite(location.origin) ? null : releaseFolder(typeof __SB_HOST_RELEASE__ === "undefined" ? [] : __SB_HOST_RELEASE__, location);

/** A line to run in a terminal, with Copy. */
export function commandLine(line: string): HTMLElement {
  const p = Object.assign(document.createElement("p"), { className: "sb-hosts-cmd" }), code = Object.assign(document.createElement("code"), { textContent: line });
  const copy = Object.assign(document.createElement("button"), { type: "button", className: "sb-copy", textContent: "Copy" });
  copy.onclick = async () => {
    // (no clipboard here (a page not over https, or refused): the command selected, for the person to copy)
    try { await navigator.clipboard.writeText(line); copy.textContent = "Copied"; }
    catch { getSelection()?.selectAllChildren(code); copy.textContent = "Selected: copy it"; }
  };
  p.append(code, " ", copy);
  return p;
}

/** Under a token's row, always (./relay-tokens.ts). */
export const TOKEN_ONCE = "A token is shown once. Make one for each computer. Whoever has it can see the names of your browsers.";
/** The room of the token's row and the list of tokens, as ./relay-tokens.ts lays them out, for while that is loaded. */
export function tokenRoom(): { make: HTMLElement; list: HTMLElement } {
  const el = (name: string, cls: string, ...kids: (Node | string)[]) => { const e = document.createElement(name); e.className = cls; e.append(...kids); return e; };
  return { make: el("div", "sb-relay-make", el("div", "sb-relay-row"), el("p", "sb-relay-msg muted small", TOKEN_ONCE)), list: el("details", "sb-relay-tokens", el("summary", "small", "Relay tokens")) };
}
