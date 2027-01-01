// The person's relay tokens in "Connect a computer" (./hosts.ts, which loads this module when it shows that part): one made with
// a press for the host about to be installed, and the ones they have, each with Revoke. Only on a site that serves the
// hosted relay itself (web/cloud/hostrelay, /api/relay/v1/tokens), and only for an account it admits.
//
// - A token is shown once, as its site only ever sends it once. It is in this module and the dialog, never in the
//   browser's storage or an address, and it goes with the dialog, or at a sign-out in any tab.
// - The line the person copies never has it: it asks for it in the terminal (install-line.ts, askToken), so it isn't in
//   the shell's history.
import { TOKEN_ONCE } from "./host-install";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { signedInAgain, signInAgainUrl } from "../../workspace/sign-in-again";

type Token = { id: string; label: string; created: number; last_used: number | null; last_host: string | null; revoked: number | null; /** 1: for one computer alone, the first that uses it; null: made before that was so */ one_host?: number | null; /** that computer's host id, once it has used it */ bound_host?: string | null };
const PATH = "/api/relay/v1/tokens";
const ask = (path: string, body?: object, anonymous = false) => fetch(path, { credentials: anonymous ? "omit" : "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
  ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });

/** Why this site's relay gives nobody here a token: "out", not signed in; "out-invitation", also by invitation; "invitation", the site lets in the accounts it has
 *  listed, and this isn't one; "closed", not open to this account, and no more said. */
export type NoTokens = "out" | "out-invitation" | "invitation" | "closed";
/** The account's live tokens, newest first, or why it has none; null: this site has no relay of its own, or can't say now. */
async function tokens(anonymous = false): Promise<Token[] | NoTokens | null> {
  try {
    const r = await ask(PATH, undefined, anonymous);
    if (!/^application\/json\b/.test(r.headers.get("content-type") ?? "")) return null;
    if (r.status === 401) return (await r.json().catch(() => null))?.invitation === true ? "out-invitation" : "out";
    if (r.status === 403) return (await r.json().catch(() => null))?.invitation === true ? "invitation" : "closed";
    const all = r.status === 200 ? (await r.json())?.tokens : null;
    return Array.isArray(all) ? all.filter((t: Token) => typeof t?.id === "string" && !t.revoked) : null;
  } catch { return null; }
}
// After sign-out only ask for the site's public invitation policy. A late
// account change must never put a list of tokens back into the dialog.
export async function signedOutRelay(): Promise<"out" | "out-invitation"> {
  return await tokens(true) === "out-invitation" ? "out-invitation" : "out";
}

/** Whether the relay is closed to who is signed in here for want of an invitation. */
export const notInvited = async () => (await tokens()) === "invitation";

const el = (name: string, cls: string, ...kids: (Node | string)[]) => { const e = document.createElement(name); e.className = cls; e.append(...kids); return e; };
const button = (cls: string, text: string, press: () => unknown) => { const b = Object.assign(el("button", cls, text) as HTMLButtonElement, { type: "button" }); b.onclick = () => void press(); return b; };
const hostOf = (t: Token) => t.bound_host ?? t.last_host;
const day = (s: number) => new Date(s * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
/** a new token's name, made for the person: "Dec 24, 9:10 PM" (plain spaces, whatever the browser puts there) */
const nameNow = () => new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
/** The site makes a token only after a sign-in of the last minutes: nothing is made yet, and the person confirms it in a tab of its own. */
const CONFIRM = "First confirm that it's you by signing in again (this opens a new tab). Then press Make a token again. ", CONFIRM_IT = "Confirm it's you";
const says = async (r: Response) => r.status === 401 ? "You're signed out. Sign in, then open this again."
  : r.status === 409 ? "You have as many tokens as an account can. Revoke one below first." : "That didn't work. Try again in a moment.";

/** The two parts for the dialog: `make`, a row that asks for a token and then shows it in the same place, and `list`, the
 *  person's tokens, folded; or why there are none for this person; null when the site doesn't say. `line`: the dialog shows the line that
 *  asks for the token; without it, where a host takes it is said. `close`: for when the dialog closes, or the person signs
 *  out (./hosts.ts): nothing of either part is kept, and an answer that comes later isn't shown. */
export async function relayTokens(line: boolean): Promise<{ make: HTMLElement; list: HTMLElement; close: () => void } | NoTokens | null> {
  const first = await tokens();
  if (!Array.isArray(first)) return first;
  const over = new AbortController();
  let all = first, closed = false, asked = 0, shown = "";
  // (revoked here: a list that was asked for before that doesn't bring them back)
  const ended = new Set<string>(), made = new Map<string, { row: HTMLElement; now: (t: Token) => void }>();
  const row = el("div", "sb-relay-row"), msg = el("p", "sb-relay-msg muted small", TOKEN_ONCE), make = el("div", "sb-relay-make", row, msg);
  msg.setAttribute("role", "status");
  const list = el("details", "sb-relay-tokens") as HTMLDetailsElement, count = el("summary", "small"), rows = el("div", "sb-relay-list");
  list.append(count, rows);

  const fresh = () => {
    shown = "";
    const b: HTMLButtonElement = button("", "Make a token", () => makeOne(b));
    row.replaceChildren(el("span", "", line ? "It asks for a relay token:" : "On your computer, put the relay token in SB_RELAY_TOKEN:"), b);
    msg.textContent = TOKEN_ONCE;
  };
  // (`say`: under the token, once it's there)
  const makeOne = async (b: HTMLButtonElement, say = TOKEN_ONCE) => {
    b.disabled = true;
    let id = "", token = "", why = "", confirm = false;
    // (two made in one minute: told apart)
    const now = nameNow();
    let label = now;
    for (let n = 2; all.some((t) => t.label === label); n++) label = `${now} (${n})`;
    try {
      const r = await ask(PATH, { label });
      if (r.status === 200) { const a = await r.json(); id = String(a.id ?? ""); token = String(a.token ?? ""); }
      else if (r.status === 401 && (await r.json().catch(() => null))?.error === "fresh_auth_required") confirm = true;
      else why = await says(r);
    } catch { /* (said below) */ }
    if (closed) return;
    b.disabled = false;
    if (confirm) {
      const a = Object.assign(document.createElement("a"), { href: signInAgainUrl(), target: "_blank", rel: "noopener", textContent: CONFIRM_IT });
      msg.replaceChildren(CONFIRM, a);
      a.focus();
      // (back from there: the button is what comes next. A press makes the token, never the sign-in by itself)
      a.onclick = () => void signedInAgain(over.signal).then(() => { if (!closed && msg.contains(a)) { msg.textContent = TOKEN_ONCE; b.focus(); } });
      return;
    }
    if (!token) { msg.textContent = why || "That didn't work. Try again in a moment."; return; }
    const code = el("code", "", token), copy = button("sb-copy", "Copy", async () => {
      try { await navigator.clipboard.writeText(token); copy.textContent = "Copied"; }
      catch { getSelection()?.selectAllChildren(code); copy.textContent = "Selected: copy it"; }
    });
    row.replaceChildren(code, copy);
    shown = id;
    msg.textContent = say;
    copy.focus();
    await again();
  };
  const show = () => {
    count.textContent = `Relay tokens (${all.length})`;
    // (its place kept while there are none, so the dialog doesn't grow as the first is made)
    list.style.visibility = all.length ? "" : "hidden";
    if (!all.length) list.open = false;
    // (a token's row stays the one it was, as it may be asking, or waiting for the site; what it says of its use is the list's)
    const at = document.activeElement;
    rows.replaceChildren(...all.map((t) => { const o = made.get(t.id) ?? one(t); made.set(t.id, o); o.now(t); return o.row; }));
    if (at instanceof HTMLElement && rows.contains(at)) at.focus();
  };
  const again = async () => {
    const n = ++asked, now = await tokens();
    if (closed || n !== asked || !Array.isArray(now)) return;
    all = now.filter((t) => !ended.has(t.id));
    show();
  };
  const one = (t: Token) => {
    let used = "", asking = false;
    const name = el("b", ""), about = el("small", "muted"), acts = el("span", "sb-relay-acts");
    const calm = () => { asking = false; about.textContent = used; acts.replaceChildren(replace, revoke); };
    const now = (x: Token) => {
      // (a host with two of them, as while one replaces the other: each with its own name too, to tell which to revoke)
      const at = hostOf(x), host = hostRecords().find((h) => h.id === at)?.name;
      name.textContent = !host ? x.label : all.some((o) => o.id !== x.id && hostOf(o) === at) ? `${host} (${x.label})` : host;
      // (one no computer has used is the first one's that does, whoever has it: not to be left lying about)
      used = (x.last_used ? `last used ${day(x.last_used)}` : at ? "used" : "not used yet") + (x.one_host === null ? ", works on any computer that has it" : "") + (x.last_used || at ? "" : ": use it or revoke it");
      if (!asking) about.textContent = used;
      // (one nobody has used is only revoked)
      replace.hidden = !x.last_used && !at;
    };
    // (a new one beside it: the old one works until the person revokes it, as they may be wrong about which computer it is)
    const replace: HTMLButtonElement = button("", "Replace", () => makeOne(replace, `Use it in place of the token “${name.textContent}”. That one works until you revoke it below.`));
    const revoke = button("", "Revoke", () => {
      asking = true;
      about.textContent = "Its connections end now.";
      const yes = button("", "Revoke it", () => end(yes, keep)), keep = button("", "Keep", () => { calm(); revoke.focus(); });
      acts.replaceChildren(yes, keep);
      yes.focus();
    });
    const end = async (...both: HTMLButtonElement[]) => {
      // (on its way: too late to keep it)
      for (const b of both) b.disabled = true;
      let ok = false;
      // (only the relay's own word for it, not some page's in its place; "no such token": revoked already, in another tab)
      try { const r = await ask(`${PATH}/revoke`, { id: t.id }), a = await r.json(); ok = r.status === 200 ? a?.ok === true : r.status === 404 && a?.error === "no such token"; } catch { /* (said below) */ }
      if (closed) return;
      if (!ok) { calm(); about.textContent = "That didn't work. Try again."; return; }
      ended.add(t.id); made.delete(t.id);
      all = all.filter((x) => x.id !== t.id);
      // (the one just made, still shown to be copied: it's no use to anybody now)
      if (shown === t.id) fresh();
      show();
      if (list.open) count.focus();
    };
    calm();
    return { row: el("div", "sb-relay-one", el("span", "", name, " ", about), acts), now };
  };
  fresh();
  show();
  return { make, list, close: () => {
    closed = true; over.abort(); all = []; made.clear();
    for (const x of [row, rows, make, list]) x.replaceChildren();
  } };
}
