// Your shares (File ▸ Your shares…, and the Share dialog's footer): the dialog, in a chunk of its own
// (/sagebrush-share-mine.js), loaded only when it is chosen.  It lists the signed-in person's shares (GET
// /api/share/mine, newest first), each with Copy link, Open and Delete; Delete asks first, in the dialog, then
// DELETE /api/share/collections/<id> discards the share for good.  A share with no version yet (an older page's
// empty one) has no page, so it isn't listed.  Of a private one the server knows neither title nor key: both are in the browser that
// made it (link-keys.ts), and anywhere else it can only be deleted.
import { dayOf, recordGone, shareStatus, signInUrl } from "./upload";
import { withKey } from "./link-key";
import { linkKeys, type LinkRow } from "./link-keys";
import { when, linkWithCopy } from "./versions";

/** Board's lines. */
export const MINE = {
  title: "Your shares",
  empty: "You haven't shared anything yet.",
  none: "You have no shares now.",
  signIn: "Sign in to see your shares.",
  off: "Sharing isn't available on this site.",
  unreachable: "Couldn't reach the server to check your sign-in. Try again in a moment.",
  cantLoad: "Couldn't load your shares. Try again in a moment.",
  deleteFailed: "Couldn't delete it. Try again in a moment.",
  confirm: (title: string) => `Delete “${title}”? Its links stop working for everyone, and this can't be undone. Copies people already made stay theirs.`,
  private: "Private link",
  notFound: "Not found on Sagebrush's server now. Its key is kept in this browser.",
  forget: "Forget this key",
  forgetAsk: (title: string) => `Forget the key of “${title}”? If the link is found again, you can't open, copy or update it from here.`,
  forgetFailed: "Couldn't forget it. Try again in a moment.",
  keyless: "Its key isn't in this browser, so it can't be opened or copied here.",
  works: "The link still works for whoever has it.",
  // (once the plan has ended: private-link rows only)
  until: (day: string) => `Opens for others until ${day}`,
  onlyYou: "Only you can open it now",
};

type Share = { id: string; title: string; created: number; updated: number; latest: string | null; kind?: string; /** of a private one: whether others can open it now */ opens?: boolean };

const STYLE = `#sbminedlg{border:1px solid var(--line);border-radius:10px;background:var(--cell);color:var(--fg);padding:14px 16px;width:min(620px,94vw)}
#sbminedlg::backdrop{background:rgba(0,0,0,.35)}#sbminedlg .note{color:var(--muted);font-size:13px;margin:2px 0 8px}
#sbminedlg .rows{max-height:50vh;overflow:auto;margin:6px 0;font-size:13px}
#sbminedlg .row{display:flex;gap:8px;align-items:center;padding:5px 0;border-top:1px solid var(--line)}
#sbminedlg .row .what{flex:1;min-width:0}#sbminedlg .row .what b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sbminedlg .row .when{color:var(--muted);font-size:12px}#sbminedlg .row .ask{flex:1}
#sbminedlg .vers{margin:0 0 6px 14px;font-size:12.5px}#sbminedlg .vers div{padding:2px 0}#sbminedlg .vers .n{display:inline-block;min-width:220px;color:var(--muted)}`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
// (the date as the share page writes it: YYYY-MM-DD)
const day = (s: number) => new Date(s * 1000).toISOString().slice(0, 10);

/** Opens the dialog; resolves when it is closed.  (tests: window.sagebrush.mineDialog is the open one) */
export async function openYourShares(): Promise<void> {
  if (!document.getElementById("sbminestyle")) document.head.append(el("style", { id: "sbminestyle", textContent: STYLE }));
  document.getElementById("sbminedlg")?.remove();
  const close = el("button", { type: "button", textContent: "✕", ariaLabel: "Close" });
  const status = el("p", { className: "note", role: "status" });
  const list = el("div", { className: "rows" });
  const dlg = el("dialog", { id: "sbminedlg" }, el("div", { style: "display:flex;justify-content:space-between;align-items:center" } as any, el("b", { textContent: MINE.title }), close), status, list);
  dlg.setAttribute("aria-label", MINE.title);
  document.body.append(dlg);
  close.onclick = () => dlg.close();
  const closed = new Promise<void>((r) => dlg.addEventListener("close", () => { dlg.remove(); r(); }));
  dlg.showModal();
  (window as any).sagebrush && ((window as any).sagebrush.mineDialog = dlg);

  status.textContent = "Checking your sign-in…";
  const s = await shareStatus();
  if (!s.enabled || !s.me) {
    status.textContent = s.enabled ? MINE.signIn : s.error ? MINE.unreachable : MINE.off;
    if (s.enabled) dlg.append(el("a", { className: "btn", href: signInUrl(location.pathname + location.search), textContent: "Sign in" }));
    return closed;
  }
  let shares: Share[], keys: LinkRow[] = [], lacks: LinkRow[] = [];
  const me = s.me.account_id, ends = s.me.private_links_end;
  try {
    // (read before the list is asked for: a link made meanwhile isn't taken for one that is gone. A browser that can't say
    //  which it has: as with none)
    keys = await linkKeys.all(me).catch(() => []);
    const r = await fetch("/api/share/mine", { credentials: "same-origin" });
    const j = r.ok ? await r.json() : null;
    if (!Array.isArray(j?.collections)) throw new Error("not a list");
    shares = j.collections.filter((c: any) => c && typeof c.id === "string" && c.latest);
    lacks = keys.filter((k) => k.id && !j.collections.some((c: any) => c?.id === k.id));
  } catch {
    status.textContent = MINE.cantLoad;
    return closed;
  }
  status.textContent = shares.length ? "" : MINE.empty;
  for (const c of shares) list.append(row(c));
  // (a link that the server doesn't find: ended from another device, or the server was put back to an older copy, and nobody can
  //  bring a key back. So the key stays, and the link is said to be not found)
  void (async () => {
    for (const k of lacks) if (await recordGone(k.id!)) {
      const name = k.title || MINE.private, r = el("div", { className: "row" }), what = el("div", { className: "what" }, el("b", { textContent: name }), el("div", { className: "when", textContent: MINE.notFound }));
      const forget = el("button", { type: "button", textContent: MINE.forget }), shown = () => r.replaceChildren(what, forget);
      r.dataset.id = k.id!;
      // (only the person's own word throws a key away here, asked first: nobody can bring one back)
      forget.onclick = () => {
        const yes = el("button", { type: "button", textContent: "Forget it" }), no = el("button", { type: "button", textContent: "Keep it" });
        r.replaceChildren(el("span", { className: "ask", textContent: MINE.forgetAsk(name) }), yes, no);
        no.onclick = shown;
        yes.onclick = async () => {
          yes.disabled = no.disabled = true;
          try { await linkKeys.drop(k.account, k.attempt); } catch { shown(); status.textContent = MINE.forgetFailed; return; }
          r.remove();
          status.textContent = list.childElementCount ? "" : MINE.none;
        };
      };
      shown();
      list.append(r);
      if (status.textContent === MINE.empty || status.textContent === MINE.none) status.textContent = "";
    }
  })().catch(() => {});

  function row(c: Share) {
    const secret = c.kind === "private", mine = secret ? keys.find((k) => k.id === c.id) : undefined;
    const at = (path: string) => { const u = new URL(path, location.href).href; return mine ? withKey(u, mine.key) : u; };
    const url = at(`/s/${c.id}`), name = secret ? mine?.title || MINE.private : c.title || c.id;
    const r = el("div", { className: "row" });
    r.dataset.id = c.id;
    const what = el("div", { className: "what" }, el("b", { textContent: name, ...(secret ? {} : { title: url }) }), el("span", { className: "when", textContent: `${secret && mine ? `${MINE.private} · ` : ""}${c.created === c.updated ? "published" : "updated"} ${day(c.updated)}${!secret ? "" : c.opens === false ? ` · ${MINE.onlyYou}` : c.opens && ends ? ` · ${MINE.until(dayOf(ends.at))}` : ""}` }), ...(secret && !mine ? [el("div", { className: "when", textContent: MINE.keyless + (c.opens ? ` ${MINE.works}` : "") })] : []));
    const copy = el("button", { type: "button", textContent: "Copy link" });
    copy.onclick = () => void navigator.clipboard?.writeText(url).then(() => { copy.textContent = "Copied"; }, () => {});
    const open = el("button", { type: "button", textContent: "Open", title: "Open in a new tab" });
    open.onclick = () => void window.open(url, "_blank", "noopener");
    const del = el("button", { type: "button", textContent: "Delete" });
    // (its versions, newest first, each with its own frozen link; the share's link above is always the latest)
    const vers = el("button", { type: "button", textContent: "Versions", ariaExpanded: "false" } as any);
    let sub: HTMLElement | null = null;
    vers.onclick = async () => {
      if (sub) { sub.remove(); sub = null; vers.ariaExpanded = "false"; return; }
      sub = el("div", { className: "vers", textContent: "Loading…" });
      r.after(sub);
      vers.ariaExpanded = "true";
      const me = sub;
      const j = await fetch(`/api/share/collections/${encodeURIComponent(c.id)}/versions`, { credentials: "same-origin" }).then((x) => (x.ok ? x.json() : null), () => null);
      if (sub !== me) return;
      const vs: { hash: string; created: number }[] = Array.isArray(j?.versions) ? j.versions : [];
      if (!vs.length) { me.textContent = "Couldn't load its versions. Try again in a moment."; return; }
      me.replaceChildren(...vs.map((v, i) => ({ v, n: i + 1 })).reverse().map(({ v, n }) =>
        el("div", {}, el("span", { className: "n", textContent: `Version ${n}${v.hash === c.latest ? " (latest)" : ""} · ${when(v.created * 1000)}` }), " ", linkWithCopy(at(`/s/${c.id}@${v.hash.slice(0, 16)}`), "Open"))));
    };
    const shown = () => { r.replaceChildren(what, ...(secret && !mine ? [] : [vers, copy, open]), del); };
    // (asked first, in the dialog; the share discarded only once the server says so, else the row stays)
    del.onclick = () => {
      const yes = el("button", { type: "button", textContent: "Delete" }), no = el("button", { type: "button", textContent: "Keep it" });
      r.replaceChildren(el("span", { className: "ask", textContent: MINE.confirm(name) }), yes, no);
      no.onclick = shown;
      yes.onclick = async () => {
        yes.disabled = no.disabled = true;
        let ok = false;
        try {
          ok = (await fetch(`/api/share/collections/${encodeURIComponent(c.id)}`, { method: "DELETE", credentials: "same-origin" })).ok;
        } catch {}
        if (ok) {
          r.remove();
          sub?.remove();
          if (mine) void linkKeys.drop(mine.account, mine.attempt).catch(() => {});
          // (an earlier failure's line goes; after the last one, board's line for none left)
          status.textContent = list.childElementCount ? "" : MINE.none;
        } else {
          shown();
          status.textContent = MINE.deleteFailed;
        }
      };
    };
    shown();
    return r;
  }
  return closed;
}
