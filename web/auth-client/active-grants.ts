// "Security actions allowed", in the account dialog (web/workspace/account.ts): the browsers where this account's
// confirmed sign-in still counts, each with End now, and End all (web/cloud/auth/active-grants.ts answers).  Ending one
// signs nobody out: the next sensitive action there asks for a sign-in again.
import { ACCOUNT_HEADER } from "./request";

export interface Grant { id: string; current: boolean; keys: boolean; browser: string; factor: string; startedAgoMs: number; leftMs: number }
export interface Grants { accountId: string; grants: Grant[]; more: boolean }

/** /api/share/fresh's answer, or null when it isn't one. */
export function grantsOf(v: unknown): Grants | null {
  const a = v as { account_id?: unknown; grants?: unknown; more?: unknown } | null;
  if (typeof a !== "object" || a === null || typeof a.account_id !== "string" || !Array.isArray(a.grants)) return null;
  const grants: Grant[] = [];
  for (const g of a.grants as Record<string, unknown>[]) {
    if (typeof g?.id !== "string" || typeof g.started_ago_ms !== "number" || typeof g.left_ms !== "number") return null;
    grants.push({ id: g.id, current: g.current === true, keys: g.keys === true, browser: String(g.browser ?? ""), factor: String(g.factor ?? ""), startedAgoMs: g.started_ago_ms, leftMs: g.left_ms });
  }
  return { accountId: a.account_id, grants, more: a.more === true };
}

/** A length of time in whole minutes, or in hours and minutes. */
export function span(ms: number): string {
  const m = Math.floor(ms / 60_000), h = Math.floor(m / 60);
  return m < 1 ? "less than a minute" : h < 1 ? `${m} min` : m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
const FACTORS: Record<string, string> = { passkey: "passkey", google: "Google", password: "password", magic: "email code", sso: "single sign-on" };

/** The section for the account `id` (the one the dialog shows), filled in once the site has answered; it stays hidden on a
 * site that has no such list.  While it is on the page, its times go on, and a grant whose time is up leaves it. */
export function activeGrants(doc: Document, id: string, fetcher: typeof fetch = (u, i) => fetch(u, i)): HTMLElement {
  const box = doc.createElement("div");
  box.className = "sbacct-sec sbacct-fresh";
  box.hidden = true;
  if (!id) return box;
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
  const buttons = (disabled: boolean) => { for (const b of box.querySelectorAll("button")) b.disabled = disabled; };
  /** the rows shown, each with what brings its times up to date; when the list was read; whether there are more */
  let rows: { g: Grant; li: HTMLElement; tell: (since: number) => void }[] = [], readAt = 0, more = false, timer: ReturnType<typeof setInterval> | undefined;

  const end = async (what: { id: string } | { current: true } | { all: true }, ended: (g: Grant) => boolean, done: string) => {
    buttons(true);
    status.textContent = "";
    let said = "That didn't work. Try again.";
    try {
      const r = await fetcher("/api/share/fresh/end", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", [ACCOUNT_HEADER]: id }, body: JSON.stringify(what) });
      if (r.ok) {
        said = done;
        // (it leaves the list on the site's word: the list may not be read again just now)
        if ("all" in what) { more = false; list.replaceChildren(); }
        keep((g) => !ended(g));
      } else if (r.status === 409 || r.status === 401) said = "";
    } catch { /* (said as it is) */ }
    // (read again whatever was answered: a lost answer may have ended it)
    const read1 = await read();
    buttons(false);
    if (read1 !== "other") status.textContent = said || "You're signed in differently now. Reload this page, then try again.";
    title.focus();
  };
  /** What the list as a whole says: with no row, one, or several. */
  const frame = () => {
    about.textContent = rows.length
      ? "You confirmed your sign-in in these places, so most sensitive actions there don't ask again until the time is up. Ending one doesn't sign you out."
      : "None. The next sensitive action will ask you to sign in again.";
    if (rows.length < 2 && !more) all.replaceChildren();
    else if (!all.firstChild) {
      const ask = button("End all", () => {
        const yes = button("End all", () => void end({ all: true }, () => true, "All ended."));
        all.replaceChildren("End all of them, on every device? ", yes, " ", button("Keep", () => { all.replaceChildren(ask); ask.focus(); }));
        yes.focus();
      });
      all.append(ask);
    }
  };
  /** Only the rows `f` holds for stay; the others' buttons go, and the focus with them to the title. */
  const keep = (f: (g: Grant) => boolean) => {
    const gone = rows.filter((r) => !f(r.g));
    if (!gone.length) return;
    const focused = box.contains(doc.activeElement);
    rows = rows.filter((r) => f(r.g));
    for (const r of gone) r.li.remove();
    frame();
    if (focused && !box.contains(doc.activeElement)) title.focus();
  };
  const tick = () => {
    if (!box.isConnected) return clearInterval(timer);
    const since = Date.now() - readAt;
    keep((g) => g.leftMs > since);
    for (const r of rows) r.tell(since);
  };
  const draw = (a: Grants) => {
    more = a.more;
    readAt = Date.now();
    rows = a.grants.map((g) => {
      const li = el("li"), text = el("span"), times = doc.createTextNode(""), by = FACTORS[g.factor];
      const where = `${g.browser || "A browser"}${g.keys ? ", keys page" : ""}`;
      text.append(el("b", where + (g.current ? " (this browser)" : "")), el("br"), times);
      li.append(text, button("End now", () => void end(g.current ? { current: true } : { id: g.id }, (x) => x.id === g.id, "Ended."), `End now: ${where}`));
      const tell = (since: number) => {
        const t = `Confirmed ${span(g.startedAgoMs + since)} ago${by ? ` (${by})` : ""}, ${span(g.leftMs - since)} left`;
        if (times.data !== t) times.data = t;
      };
      tell(0);
      return { g, li, tell };
    });
    list.replaceChildren(...rows.map((r) => r.li), ...(more ? [el("li", "…and more.")] : []));
    all.replaceChildren();
    frame();
    clearInterval(timer);
    timer = setInterval(tick, 1000);
  };
  /** The list read and drawn; "other" when another account is signed in now, whose list this dialog never shows. */
  const read = async (): Promise<"drawn" | "other" | null> => {
    try {
      const r = await fetcher("/api/share/fresh", { credentials: "same-origin", cache: "no-store" });
      const a = r.ok ? grantsOf(await r.json()) : null;
      if (!a) return null;
      box.hidden = false;
      if (a.accountId === id) { draw(a); return "drawn"; }
      clearInterval(timer);
      rows = [];
      for (const e of [list, all]) e.replaceChildren();
      about.textContent = "";
      status.textContent = "Another account is signed in now. Reload this page to see its list.";
      return "other";
    } catch { return null; }
  };
  void read();
  return box;
}
