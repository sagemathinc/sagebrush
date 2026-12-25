// The person's relay tokens in "Add a host" (./hosts.ts, which loads this module when it shows that part): one made with
// a press for the host about to be installed, and the ones they have, each with Revoke. Only on a site that serves the
// hosted relay itself (web/cloud/hostrelay, /api/relay/v1/tokens), and only for an account it admits.
//
// - A token is shown once, as its site only ever sends it once. It is in this module and the dialog, never in the
//   browser's storage or an address, and it goes with the dialog, or at a sign-out in any tab.
// - The line the person copies never has it: it asks for it in the terminal (install-line.ts, askToken), so it isn't in
//   the shell's history.
import { hostRecords } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, linkEpoch } from "../../workspace/hostlink/sign-out";

type Token = { id: string; label: string; created: number; last_used: number | null; last_host: string | null; revoked: number | null };
const PATH = "/api/relay/v1/tokens";
const ask = (path: string, body?: object) => fetch(path, { credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
  ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });

/** Why this site's relay gives nobody here a token: "out", not signed in; "closed", not open to this account. */
export type NoTokens = "out" | "closed";
/** The account's live tokens, newest first, or why it has none; null: this site has no relay of its own, or can't say now. */
async function tokens(): Promise<Token[] | NoTokens | null> {
  try {
    const r = await ask(PATH);
    if (!/^application\/json\b/.test(r.headers.get("content-type") ?? "")) return null;
    if (r.status === 401 || r.status === 403) return r.status === 401 ? "out" : "closed";
    const all = r.status === 200 ? (await r.json())?.tokens : null;
    return Array.isArray(all) ? all.filter((t: Token) => typeof t?.id === "string" && !t.revoked) : null;
  } catch { return null; }
}

const el = (name: string, cls: string, ...kids: (Node | string)[]) => { const e = document.createElement(name); e.className = cls; e.append(...kids); return e; };
const button = (cls: string, text: string, press: () => unknown) => { const b = Object.assign(el("button", cls, text) as HTMLButtonElement, { type: "button" }); b.onclick = () => void press(); return b; };
const day = (s: number) => new Date(s * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
/** a new token's name, made for the person: "Dec 24, 9:10 PM" (plain spaces, whatever the browser puts there) */
const nameNow = () => new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
const says = async (r: Response) => r.status === 401 ? "You're signed out. Sign in, then open this again."
  : r.status === 409 ? "You have as many tokens as an account can. Revoke one below first." : "That didn't work. Try again in a moment.";

/** The two parts for the dialog: `make`, a row that asks for a token and then shows it in the same place, and `list`, the
 *  person's tokens, folded; or why there are none for this person; null when the site doesn't say. `line`: the dialog shows the line that
 *  asks for the token; without it, where a host takes it is said. */
export async function relayTokens(line: boolean): Promise<{ make: HTMLElement; list: HTMLElement } | NoTokens | null> {
  // (asked again if who is signed in was settled, or changed, meanwhile: these are to be that person's)
  let at: number, first: Token[] | NoTokens | null;
  do { at = linkEpoch(); first = await tokens(); } while (linkEpoch() !== at);
  if (!Array.isArray(first)) return first;
  let all = first;
  const MORE = "A token is shown once. Make one for each host.";
  const row = el("div", "sb-relay-row"), msg = el("p", "sb-relay-msg muted small", MORE), make = el("div", "sb-relay-make", row, msg);
  msg.setAttribute("role", "status");
  const asks = () => el("span", "", line ? "It asks for a relay token:" : "A host needs a relay token, in SB_RELAY_TOKEN:");
  const list = el("details", "sb-relay-tokens") as HTMLDetailsElement, count = el("summary", "small"), rows = el("div", "sb-relay-list");
  list.append(count, rows);
  // (since `was`: a sign-out, somebody else signed in, or the dialog closed: an answer that comes now isn't shown)
  const gone = (was: number) => linkEpoch() !== was || !make.isConnected;

  const makeOne = async (b: HTMLButtonElement) => {
    const was = linkEpoch();
    b.disabled = true;
    let token = "", why = "";
    try {
      const r = await ask(PATH, { label: nameNow() });
      if (r.status === 200) token = String((await r.json()).token ?? ""); else why = await says(r);
    } catch { why = "That didn't work. Try again in a moment."; }
    if (gone(was)) return;
    b.disabled = false;
    if (!token) { msg.textContent = why || "That didn't work. Try again in a moment."; return; }
    const code = el("code", "", token), copy = button("sb-copy", "Copy", async () => {
      try { await navigator.clipboard.writeText(token); copy.textContent = "Copied"; }
      catch { getSelection()?.selectAllChildren(code); copy.textContent = "Selected: copy it"; }
    });
    row.replaceChildren(code, copy);
    msg.textContent = MORE;
    copy.focus();
    await again();
  };
  const show = () => {
    count.textContent = `Relay tokens (${all.length})`;
    // (its place kept while there are none, so the dialog doesn't grow as the first is made)
    list.style.visibility = all.length ? "" : "hidden";
    if (!all.length) list.open = false;
    rows.replaceChildren(...all.map(one));
  };
  const again = async () => { const was = linkEpoch(), now = await tokens(); if (Array.isArray(now) && !gone(was)) { all = now; show(); } };
  const one = (t: Token): HTMLElement => {
    const host = hostRecords().find((h) => h.id === t.last_host)?.name, used = t.last_used ? `last used ${day(t.last_used)}` : "not used yet";
    const about = el("small", "muted", used), acts = el("span", "sb-relay-acts");
    const calm = () => { about.textContent = used; acts.replaceChildren(revoke); };
    const revoke = button("", "Revoke", () => { about.textContent = "Its connections end now."; const yes = button("", "Revoke it", () => end(yes)); acts.replaceChildren(yes, button("", "Keep", () => { calm(); revoke.focus(); })); yes.focus(); });
    const end = async (yes: HTMLButtonElement) => {
      const was = linkEpoch();
      yes.disabled = true;
      let ok = false;
      // (404: revoked already, in another tab)
      try { ok = [200, 404].includes((await ask(`${PATH}/revoke`, { id: t.id })).status); } catch { /* (said below) */ }
      if (gone(was)) return;
      if (!ok) { calm(); about.textContent = "That didn't work. Try again."; return; }
      all = all.filter((x) => x.id !== t.id);
      show();
      if (list.open) count.focus();
    };
    calm();
    return el("div", "sb-relay-one", el("span", "", el("b", "", host ?? t.label), " ", about), acts);
  };
  const fresh = () => { const b: HTMLButtonElement = button("", "Make a token", () => makeOne(b)); row.replaceChildren(asks(), b); msg.textContent = MORE; };
  fresh();
  show();
  const forgotten = (e: Event) => {
    // (nothing of the last person's stays: a token just made, or their list.  "other": somebody is signed in, and these
    //  are to be theirs, so they're asked for anew)
    all = []; fresh(); show();
    if (make.isConnected && (e as CustomEvent).detail === "other") { void again(); return; }
    window.removeEventListener(HOSTS_FORGOTTEN, forgotten);
    make.replaceChildren(); list.replaceChildren();
  };
  window.addEventListener(HOSTS_FORGOTTEN, forgotten);
  return { make, list };
}
