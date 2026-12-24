// The dialog that asks a person to confirm it's them (request.ts asks for it), and request.ts's dependencies in a page.
//
// The sign-in opens in a window of its own, from the button's own click, so popup blockers allow it.  The window tells
// this page by the channel when it is done; a person who comes back to this page is asked about too (a site with its own
// passwords sends no message, and a message can be lost).  A closed window tells nothing: across origins it reads as
// closed while it is still open.  Where no window opens, "Continue in this tab" signs in here and comes back to this page,
// where the action wasn't done: the person chooses it again.
import { CHANNEL, newId, requester, type Deps, type Dialog, type Refusal, type SessionNow } from "./request";

/** How long a confirmed sign-in may count (web/cloud/auth/fresh-grant.ts FRESH_CHOICES); "" is the default. */
export const DURATIONS = [["", "15 minutes"], ["8h", "8 hours"], ["24h", "24 hours"], ["72h", "72 hours"]] as const;

/** The window's page (with the dialog's id), or this tab's (with the page to come back to). */
export function confirmUrl(fresh: string, to: { popup: string } | { back: string }): string {
  const q = new URLSearchParams({ reauth: "1" });
  if (fresh) q.set("fresh", fresh);
  if ("popup" in to) q.set("popup", to.popup);
  else q.set("return", to.back);
  return `/auth/login?${q}`;
}

/** /api/share/session's answer, or null when it isn't one. */
export function sessionOf(v: unknown): SessionNow | null {
  const s = v as { account_id?: unknown; account?: unknown; confirmed_ago_ms?: unknown; fresh_left_ms?: unknown } | null;
  if (typeof s !== "object" || s === null || typeof s.account_id !== "string" || typeof s.account !== "string" || typeof s.fresh_left_ms !== "number") return null;
  const ago = s.confirmed_ago_ms;
  if (ago !== null && typeof ago !== "number") return null;
  return { accounts: [s.account_id, s.account], confirmedAgoMs: ago as number | null, freshLeftMs: s.fresh_left_ms };
}

/** The fleet service's session (GET /api/fleet/v1/session) as SessionNow. Its last half minute doesn't count: what is
 * signed with it still has to reach the service in time. */
export function fleetSessionNow(s: { account: string; reauthMs: number | null; nowMs: number; freshMs: number }): SessionNow {
  const ago = s.reauthMs === null ? null : Math.max(0, s.nowMs - s.reauthMs);
  return { accounts: [s.account], confirmedAgoMs: ago, freshLeftMs: ago === null ? 0 : Math.max(0, s.freshMs - 30_000 - ago) };
}

/** What a page may set: where its session is read, and the durations it offers. */
export interface PageOptions { session?: Deps["session"]; durations?: readonly (readonly [string, string])[] }

/** The dialog on the page `w`. */
export function openDialog(w: Window, q: { id: string; refusal: Refusal; closed: () => void; recheck: () => void }, durations: PageOptions["durations"] = DURATIONS): Dialog {
  const doc = w.document;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (text) e.textContent = text;
    return e;
  };
  const d = el("dialog"), title = el("h2", "Confirm it's you"), status = el("p");
  title.id = "sb-fresh-title";
  d.setAttribute("aria-labelledby", title.id);
  d.style.maxWidth = "26rem";
  status.setAttribute("role", "status");
  const go = el("button", "Sign in again"), cancel = el("button", "Cancel"), here = el("a", "Continue in this tab");
  go.type = cancel.type = "button";
  // (an action with a shorter limit of its own takes no longer one)
  const pick = el("select"), label = el("label", "Don't ask again for "), long = !q.refusal.own_limit;
  for (const [v, t] of durations) {
    const o = el("option", t);
    o.value = v;
    pick.append(o);
  }
  label.append(pick);
  const fresh = () => (long ? pick.value : "");
  const back = () => (here.href = confirmUrl(fresh(), { back: w.location.pathname + w.location.search + w.location.hash }));
  pick.addEventListener("change", back);
  back();
  go.addEventListener("click", () => {
    const win = w.open(confirmUrl(fresh(), { popup: q.id }), "_blank", "popup,width=520,height=720");
    // (the sign-in's pages get no handle on this one)
    if (win) try { win.opener = null; } catch { /* (it has none) */ }
    status.textContent = win ? "Finish signing in in the new window. This page then carries on by itself." : "Your browser didn't open a window. Use \"Continue in this tab\", then choose the action again: it hasn't been done.";
  });
  cancel.addEventListener("click", () => q.closed());
  // (Escape)
  d.addEventListener("cancel", (e) => { e.preventDefault(); q.closed(); });
  const buttons = el("p");
  buttons.append(go, " ", cancel);
  const other = el("p");
  other.append(here);
  d.append(title, el("p", "This action needs a recent sign-in. Sign in again with the same account; nothing has been done yet."));
  if (long) d.append(label, el("p", "Longer than 15 minutes needs a passkey or Google sign-in."));
  d.append(buttons, status, other);
  const seen = () => { if (doc.visibilityState !== "hidden") q.recheck(); };
  w.addEventListener("focus", seen);
  doc.addEventListener("visibilitychange", seen);
  doc.body.append(d);
  d.showModal();
  go.focus();
  return {
    close() {
      w.removeEventListener("focus", seen);
      doc.removeEventListener("visibilitychange", seen);
      d.close();
      d.remove();
    },
  };
}

/** request.ts's dependencies in the page `w`. */
export const pageDeps = (w: Window & typeof globalThis, fetcher: Deps["fetch"] = (u, i) => w.fetch(u, i), opts: PageOptions = {}): Deps => ({
  fetch: fetcher,
  session: opts.session ?? (async () => {
    const r = await fetcher("/api/share/session", { credentials: "same-origin", cache: "no-store" });
    return r.ok ? sessionOf(await r.json()) : null;
  }),
  open: (q) => openDialog(w, q, opts.durations),
  listen(on) {
    const c = new w.BroadcastChannel(CHANNEL);
    c.onmessage = (e: MessageEvent) => on(e.data);
    return () => c.close();
  },
  newId,
});
/** sbRequest for the page `w`. */
export const pageRequester = (w: Window & typeof globalThis, fetcher?: Deps["fetch"], opts?: PageOptions) => requester(pageDeps(w, fetcher, opts));
