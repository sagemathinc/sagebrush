// "Security actions allowed", in the account dialog (web/workspace/account.ts): the browsers where this account's
// confirmed sign-in still counts, each with End now, and End all (web/cloud/auth/active-grants.ts answers).  Ending one
// signs nobody out: the next sensitive action there asks for a sign-in again.
import { ACCOUNT_HEADER } from "./request";

export interface Grant { id: string; current: boolean; keys: boolean; browser: string; factor: string; startedAgoMs: number; leftMs: number }
export interface Grants { account: string; grants: Grant[]; more: boolean }

/** /api/share/fresh's answer, or null when it isn't one. */
export function grantsOf(v: unknown): Grants | null {
  const a = v as { account?: unknown; grants?: unknown; more?: unknown } | null;
  if (typeof a !== "object" || a === null || typeof a.account !== "string" || !Array.isArray(a.grants)) return null;
  const grants: Grant[] = [];
  for (const g of a.grants as Record<string, unknown>[]) {
    if (typeof g?.id !== "string" || typeof g.started_ago_ms !== "number" || typeof g.left_ms !== "number") return null;
    grants.push({ id: g.id, current: g.current === true, keys: g.keys === true, browser: String(g.browser ?? ""), factor: String(g.factor ?? ""), startedAgoMs: g.started_ago_ms, leftMs: g.left_ms });
  }
  return { account: a.account, grants, more: a.more === true };
}

/** A browser by its user agent, for people: "Firefox on Linux". */
export function browserOf(ua: string): string {
  const b = /Edg(A|iOS)?\//.test(ua) ? "Edge" : /(Firefox|FxiOS)\//.test(ua) ? "Firefox" : /(Chrome|CriOS)\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "A browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
}
/** A length of time in whole minutes, or in hours and minutes. */
export function span(ms: number): string {
  const m = Math.floor(ms / 60_000), h = Math.floor(m / 60);
  return m < 1 ? "less than a minute" : h < 1 ? `${m} min` : m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
const FACTORS: Record<string, string> = { passkey: "passkey", google: "Google", password: "password", magic: "email code", sso: "single sign-on" };

/** The section, filled in once the site has answered; it stays hidden on a site that has no such list. */
export function activeGrants(doc: Document, fetcher: typeof fetch = (u, i) => fetch(u, i)): HTMLElement {
  const box = doc.createElement("div");
  box.className = "sbacct-sec sbacct-fresh";
  box.hidden = true;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (text) e.textContent = text;
    return e;
  };
  const title = el("h3", "Security actions allowed"), about = el("p"), list = el("ul"), all = el("p"), status = el("p");
  title.tabIndex = -1;
  status.setAttribute("role", "status");
  box.append(title, about, list, all, status);
  const button = (text: string, run: () => void, label = "") => {
    const b = el("button", text);
    b.type = "button";
    if (label) b.setAttribute("aria-label", label);
    b.onclick = run;
    return b;
  };
  let account = "";
  const end = async (what: { id: string } | { current: true } | { all: true }, done: string) => {
    for (const b of box.querySelectorAll("button")) b.disabled = true;
    status.textContent = "";
    let said = "That didn't work. Try again.";
    try {
      const r = await fetcher("/api/share/fresh/end", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", [ACCOUNT_HEADER]: account }, body: JSON.stringify(what) });
      if (r.ok) said = done;
      else if (r.status === 409 || r.status === 401) said = "You're signed in differently now. Reload this page, then try again.";
    } catch { /* (said as it is) */ }
    // (read again whatever was answered: a lost answer may have ended it.  Never listed as another account's)
    if (!(await read())) for (const b of box.querySelectorAll("button")) b.disabled = false;
    status.textContent = said;
    title.focus();
  };
  const draw = (a: Grants) => {
    about.textContent = a.grants.length
      ? "You confirmed your sign-in in these places, so most sensitive actions there don't ask again until the time is up. Ending one doesn't sign you out."
      : "None. The next sensitive action will ask you to sign in again.";
    list.replaceChildren(...a.grants.map((g) => {
      const li = el("li"), where = `${browserOf(g.browser)}${g.keys ? ", keys page" : ""}`, by = FACTORS[g.factor];
      const text = el("span");
      text.append(el("b", where + (g.current ? " (this browser)" : "")), el("br"), `Confirmed ${span(g.startedAgoMs)} ago${by ? ` (${by})` : ""}, ${span(g.leftMs)} left`);
      li.append(text, button("End now", () => void end(g.current ? { current: true } : { id: g.id }, "Ended."), `End now: ${where}`));
      return li;
    }));
    if (a.more) list.append(el("li", "…and more."));
    const ask = button("End all", () => {
      const yes = button("End all", () => void end({ all: true }, "All ended."));
      all.replaceChildren("End all of them, on every device? ", yes, " ", button("Keep", () => { all.replaceChildren(ask); ask.focus(); }));
      yes.focus();
    });
    all.replaceChildren(...(a.grants.length > 1 ? [ask] : []));
  };
  /** Whether the list was read and drawn. */
  const read = async (): Promise<boolean> => {
    try {
      const r = await fetcher("/api/share/fresh", { credentials: "same-origin", cache: "no-store" });
      const a = r.ok ? grantsOf(await r.json()) : null;
      if (!a || (account && a.account !== account)) return false;
      account = a.account;
      draw(a);
      box.hidden = false;
      return true;
    } catch { return false; }
  };
  void read();
  return box;
}
