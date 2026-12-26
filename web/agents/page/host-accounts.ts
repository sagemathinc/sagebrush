// A host's Claude Code and Codex sign-ins, in its own page (host-agents.ts panel): which are signed in and who as, and to
// add one, sign one out or remove one, through that host's own encrypted connection (host/src/verbs/accounts.ts). They
// live on that computer only: the page is told no password, key or folder, and sends none.
//   - Signing in is done in a terminal of that host's, running the program's own sign-in. The page asks for it by the
//     sign-in's agent and id (hooks.hostSignIn, the terminal's to set); without that part, it says so.
//   - Drawn again as the host says something changed, here or in another browser, and as its chats begin and end work (a
//     sign-in in use can't be signed out); the keyboard stays where it was. A menu goes with the sign-in it's for: one
//     added since under the same name is another (`key`), here and to the host.
//   - What's said is said in this part of the page: a toast would be behind the host's page, which is a modal dialog.
//   - One question at a time on a connection: what changes there meanwhile (a turn begins or ends) is asked once that one is
//     answered, so on a slow line too an answer is always shown. No answer for long, or one with no sign-in in it to show,
//     is said, with a way to ask again; and stays said, whatever is asked meanwhile, till a better answer comes.
//   - A host from before these verbs: said, with what to do about it; the rest of its page is as it was.
import type { HostClient, Reply } from "../../workspace/hostlink/host-client";
import type { HostRecord } from "../../workspace/hostlink/hosts";
import { hooks } from "./hooks";

type SignIn = { id: string; key: string; signedIn: boolean; /** its program couldn't say */ unknown: boolean; who: string; removable: boolean; inUse: boolean };
type Program = { agent: "claude" | "codex"; name: string; installed: boolean; managed: boolean; accounts: SignIn[] };
const UNKNOWN_METHOD = -32601;
/** (the host asks each program, which may take a while) */
const ASK_MS = 45_000;
/** No answer for this long: said, with a way to ask again (one that comes after all is shown). */
const LATE_MS = 20_000;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\p{C}/gu, "").trim().slice(0, max) : "");
/** The host's answer, taken only as far as it has the shape expected. */
export function programsOf(v: unknown): Program[] {
  const list = (v as { agents?: unknown } | null | undefined)?.agents;
  return (Array.isArray(list) ? list : []).filter((a) => a && (a.agent === "claude" || a.agent === "codex")).map((a) => ({
    agent: a.agent, name: a.agent === "claude" ? "Claude Code" : "Codex", installed: a.installed === true, managed: a.managed === true,
    accounts: (Array.isArray(a.accounts) ? a.accounts : []).slice(0, 64).filter((s: any) => s && typeof s.id === "string" && s.id)
      .map((s: any) => ({ id: s.id, key: typeof s.key === "string" ? s.key : "", signedIn: s.signedIn === true, unknown: s.unknown === true && s.signedIn !== true, who: text(s.who, 120), removable: s.removable === true && s.id !== "default", inUse: s.inUse === true }))
      .sort((a: SignIn, b: SignIn) => Number(b.id === "default") - Number(a.id === "default")),
  }));
}
/** A sign-in's name in the list: the computer's own, or the name the person gave it. */
const nameOf = (s: SignIn) => (s.id === "default" ? "the computer's own" : text(s.id, 64));

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/** The Sign-ins part of a host's page. `refresh` asks the host again (it connected); `told` is given its notifications. */
export function signIns(o: { record: HostRecord; client: () => HostClient | null }): { el: HTMLElement; refresh: () => void; told: (method: string, params?: unknown) => void } {
  const host = o.record.name, list = el("div", { className: "si-list" }), note = el("p", { className: "si-note" }), late = el("p", { className: "si-note" });
  const box = el("section", { className: "si" }, el("h4", { textContent: "Sign-ins" }), list, note, late);
  for (const p of [note, late]) p.setAttribute("role", "status");
  let programs: Program[] = [], asked = 0, /** answers to those asked before this one aren't shown any more */ from = 0, under: { c: HostClient; more: boolean } | null = null, /** nothing came of it so far, and that's said */ none = false, wait = 0, retried = false, busy = false, adding = false, timer = 0, running: string | null = null; // (null: no list of its chats heard yet)
  /** the open menu: whose it is, and how to close it */
  let shown: { row: string; key: string; signedIn: boolean; unknown: boolean; close: (back: boolean) => void } | null = null;
  // (pressed again before anything came of it: that one is still being asked)
  const again = el("button", { type: "button", textContent: "Try again", onclick: () => { if (retried) return; none = false; if (programs.length) say(late, "Asking…"); void load(true); retried = wait !== 0; } });
  again.dataset.key = "again";
  /** Said in the list's place. (Pressed, Try again stays where it is, with the keyboard, till it's known what came of it.) */
  const words = (t: string, more = list.contains(again)) => {
    if (more && list.contains(again)) again.previousElementSibling!.textContent = t;
    else list.replaceChildren(el("p", { className: "muted small", textContent: t }), ...(more ? [again] : []));
  };
  /** What came of something done here, till the next thing is done; `late`: the list couldn't be asked for again. */
  const say = (p: HTMLElement, t: string) => { p.textContent = t; if (t) p.scrollIntoView({ block: "nearest" }); };
  /** Said under a list that's shown: why it may not be so any more ("": it is). */
  const old = (t: string) => {
    say(late, t && `This list may be out of date: ${t}.`);
    if (t) { if (late.nextElementSibling !== again) late.after(again); return; }
    if (late.nextElementSibling !== again) return;
    const on = document.activeElement === again;
    again.remove();
    if (on) (byKey("add") ?? list.querySelector<HTMLElement>("[data-key]"))?.focus();
  };
  const why = (r: Reply) => (r.error ? text(r.error.message, 300) || "the host refused" : r.timeout ? `${host} didn't answer in time` : `${host} isn't connected`);

  /** One change: asked, said if it wasn't done, and the list asked for again. */
  async function change(method: string, params: Record<string, unknown>, failed: string): Promise<Record<string, unknown> | null> {
    const c = o.client();
    if (busy) { say(note, `${host} is still at the last change: once more in a moment.`); return null; }
    if (!c) { say(note, `${failed}: ${host} isn't connected.`); return null; }
    say(note, "");
    busy = true; box.classList.add("busy");
    const r = await c.call(method, params, ASK_MS);
    busy = false; box.classList.remove("busy");
    // (what was asked before this was done is from before it)
    from = asked + 1;
    if (!r.result) say(note, `${failed}: ${why(r)}.`);
    void load(true);
    return (r.result as Record<string, unknown> | undefined) ?? null;
  }
  function signInTo(p: Program, id: string) {
    if (hooks.hostSignIn) { hooks.hostSignIn(o.record, { agent: p.agent, id }, () => { from = asked + 1; void load(true); }); return; }
    say(note, id === "default" ? `On ${host}, run ${p.agent === "claude" ? "claude auth login" : "codex login"} in a terminal.` : `Signing in to "${id}" needs a terminal on ${host}, which this page can't open yet.`);
  }

  function menu(p: Program, s: SignIn, at: HTMLButtonElement) {
    const row = at.dataset.key!, again = shown?.row === row;
    shown?.close(false);
    if (again) return;
    const m = el("div", { className: "tmenu" });
    m.setAttribute("role", "menu");
    // (its button may have been drawn anew since)
    const button = () => byKey(row);
    const close = (back: boolean) => { shown = null; m.remove(); button()?.setAttribute("aria-expanded", "false"); removeEventListener("pointerdown", away, true); if (back) (button() ?? byKey("add"))?.focus(); };
    const away = (e: Event) => { if (!m.contains(e.target as Node) && e.target !== button()) close(false); };
    shown = { row, key: s.key, signedIn: s.signedIn, unknown: s.unknown, close };
    const item = (label: string, f: () => void, danger = false) => { const b = el("button", { type: "button", textContent: label, className: danger ? "danger" : "" }); b.setAttribute("role", "menuitem"); b.onclick = () => { close(true); f(); }; m.append(b); };
    const one = { agent: p.agent, id: s.id, ...(s.key ? { key: s.key } : {}) };
    const own = s.id === "default", name = own ? "" : ` "${nameOf(s)}"`;
    if (s.unknown) item("Check again", () => void load());
    if (!s.signedIn) item("Sign in…", () => signInTo(p, s.id));
    else item("Sign out…", () => {
      if (confirm(`Sign ${p.name}${name} out on ${host}?${own ? ` It's the computer's own sign-in: ${p.name} there is signed out for you everywhere, not only for chats here.` : ""}`)) void change("accounts.signout", one, "Not signed out");
    });
    if (s.removable) item("Remove…", () => { if (confirm(`Remove the ${p.name} sign-in${name} from ${host}? It's signed out there, and its folder deleted.`)) void change("accounts.remove", one, "Not removed").then((r) => { if (r?.folderLeft === true) say(note, `Removed, but its folder on ${host} couldn't be deleted: the host's log says which.`); }); }, true);
    m.addEventListener("keydown", (e) => {
      const bs = [...m.querySelectorAll("button")], i = bs.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus(); }
      // (Escape closes the menu, not the host's page under it)
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
    });
    // (in the host's page, which is a modal dialog: anything outside it can't be pressed)
    box.append(m);
    const r = at.getBoundingClientRect();
    Object.assign(m.style, { left: `${Math.round(Math.max(4, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 6)))}px`, top: `${Math.round(Math.max(4, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 6)))}px` });
    at.setAttribute("aria-expanded", "true");
    m.querySelector("button")?.focus({ preventScroll: true });
    addEventListener("pointerdown", away, true);
  }

  /** The line that adds one: which program, and a name for it. It stays as it is while the list is drawn again, but for
   *  the programs there are to choose from. */
  let form: { el: HTMLElement; offer: (can: Program[]) => void } | null = null;
  function addForm(): NonNullable<typeof form> {
    const sel = el("select"), name = el("input", { type: "text", maxLength: 30, placeholder: "work" });
    sel.setAttribute("aria-label", "Program"); sel.dataset.key = "add-program"; name.setAttribute("aria-label", "A name for this sign-in"); name.dataset.key = "add-name";
    const f = el("form", { className: "si-add" }, sel, name, el("button", { type: "submit", textContent: "Add" }), el("button", { type: "button", textContent: "Cancel", onclick: () => { adding = false; draw(); byKey("add")?.focus(); } }));
    const offer = (can: Program[]) => {
      if (can.map((p) => p.agent).join() === [...sel.options].map((x) => x.value).join()) return;
      const was = sel.value;
      sel.replaceChildren(...can.map((p) => el("option", { value: p.agent, textContent: p.name })));
      if (can.some((p) => p.agent === was)) sel.value = was;
    };
    const mine = { el: f, offer };
    f.onsubmit = (e) => {
      e.preventDefault();
      const p = programs.find((x) => x.agent === sel.value);
      if (!p) return;
      const was = name.value;
      void change("accounts.add", { agent: p.agent, name: was }, "Not added").then((r) => {
        // (cancelled meanwhile, and perhaps another begun, or another typed here since: that one is left alone, and this
        //  is in the list)
        if (typeof r?.id !== "string" || form !== mine || name.value !== was || sel.value !== p.agent) return;
        adding = false; draw(); byKey("add")?.focus();
        signInTo(p, r.id);
      });
    };
    return mine;
  }
  const byKey = (k: string) => [...box.querySelectorAll<HTMLElement>("[data-key]")].find((x) => x.dataset.key === k);

  function draw() {
    const at = box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
    const rows: HTMLElement[] = [];
    for (const p of programs) {
      if (!p.installed) { rows.push(el("div", { className: "si-row" }, el("span", { className: "si-agent", textContent: p.name }), el("span", { className: "si-who muted", textContent: "not installed yet: the first chat with it installs it" }))); continue; }
      p.accounts.forEach((s, i) => {
        const more = el("button", { type: "button", className: "si-more", textContent: "⋯" });
        more.dataset.key = `${p.agent}/${s.id}`;
        more.setAttribute("aria-label", `${p.name}, ${nameOf(s)}: more`); more.setAttribute("aria-haspopup", "menu"); more.setAttribute("aria-expanded", "false");
        more.onclick = () => menu(p, s, more);
        rows.push(el("div", { className: "si-row" },
          el("span", { className: "si-agent", textContent: i ? "" : p.name }),
          el("span", { className: "si-who" }, nameOf(s), el("span", { className: "muted", textContent: ` · ${s.signedIn ? s.who || "signed in" : s.unknown ? "couldn't be checked just now" : "not signed in"}${s.inUse ? " · in use now" : ""}` })),
          ...(p.managed ? [more] : [])));
      });
    }
    const can = programs.filter((p) => p.installed && p.managed);
    if (!can.length) adding = false;
    if (!adding) form = null;
    // (the line being typed in stays where it is, the list around it drawn again)
    if (form) { form.offer(can); for (const c of [...list.children]) if (c !== form.el) c.remove(); form.el.before(...rows); }
    else {
      if (adding) { form = addForm(); form.offer(can); rows.push(form.el); }
      else if (can.length) {
        const add = el("button", { type: "button", className: "si-new", textContent: "Add a sign-in", onclick: () => { adding = true; say(note, ""); draw(); byKey("add-name")?.focus(); } });
        add.dataset.key = "add";
        rows.push(add);
      }
      list.replaceChildren(...rows);
    }
    if (at && (document.activeElement as HTMLElement | null)?.dataset.key !== at) (byKey(at) ?? byKey("add"))?.focus();
    // (a menu for a sign-in that's gone, or isn't what it was: gone too)
    if (shown) {
      const [agent, id] = [shown.row.slice(0, shown.row.indexOf("/")), shown.row.slice(shown.row.indexOf("/") + 1)];
      const p = programs.find((x) => x.agent === agent), s = p?.managed && p.installed ? p.accounts.find((x) => x.id === id) : undefined;
      if (s && s.key === shown.key && s.signedIn === shown.signedIn && s.unknown === shown.unknown) byKey(shown.row)?.setAttribute("aria-expanded", "true");
      else shown.close(!!box.querySelector(".tmenu")?.contains(document.activeElement));
    }
  }

  /** Ask the host: after the question under way; `now`: beside it. */
  async function load(now = false) {
    const c = o.client();
    if (!now && c && under?.c === c) { under.more = true; return; }
    const n = ++asked;
    if (now) still();
    if (!c) { still(); none = false; if (!programs.length) words(`Shown when ${host} is connected.`, false); else if (late.textContent) old(`${host} isn't connected`); return; }
    const me = (under = { c, more: false });
    if (!programs.length && !none) words("Asking…");
    wait ||= window.setTimeout(() => {
      still();
      if (!box.isConnected) return;
      if (programs.length) old(`${host} hasn't answered yet`); else if (!none) { none = true; words(`${host} hasn't answered yet.`, true); }
    }, LATE_MS);
    await asks(c, n);
    if (under === me) { under = null; if (me.more && box.isConnected) void load(); }
  }
  async function asks(c: HostClient, n: number) {
    const r = await c.call("accounts.list", {}, ASK_MS);
    if (n < from || !box.isConnected) return;
    const got = r.result ? programsOf(r.result) : [];
    if (r.result || r.error?.code === UNKNOWN_METHOD) {
      from = n; still();
      // (a line for one of them at least)
      if (got.some((p) => !p.installed || p.accounts.length)) { none = false; programs = got; draw(); old(""); return; }
      old(""); shown?.close(false); programs = []; adding = false; form = null; none = true;
      if (r.result) words(`Couldn't be shown: ${host} answered in a way this page doesn't know.`, true); else words(`Update the host on ${host} to see and change its sign-ins here.`, false);
      return;
    }
    // (asked again since: that one may be answered)
    if (n !== asked) return;
    still();
    if (programs.length) old(why(r)); else { none = true; words(`Couldn't be shown: ${why(r)}.`, true); }
  }
  const still = () => { clearTimeout(wait); wait = 0; retried = false; };
  /** Which chats work now (a chat's start and end change what's in use): asked again only when that changes. */
  function chatsNow(p: unknown) {
    const chats = (p as { chats?: unknown } | null)?.chats, now = Array.isArray(chats) ? chats.filter((x) => x?.running === true).map((x) => x.id).sort().join() : running;
    if (now === running) return;
    running = now;
    soon();
  }
  /** A turn began or ended: the next one of the same chat, a message that waited, may run on another sign-in, with the chat
   *  at work throughout. */
  function turnNow(p: unknown) {
    const e = (p as { event?: { method?: unknown; params?: { event?: { type?: unknown } } } } | null)?.event, type = e?.method === "turn.event" ? e.params?.event?.type : null;
    if (type === "turn_started" || type === "turn_finished") soon();
  }
  const soon = () => { clearTimeout(timer); timer = window.setTimeout(() => { if (box.isConnected) void load(); }, 300); };
  return { el: box, refresh: () => { none = false; void load(true); }, told: (m, p) => { if (m === "chat.list") chatsNow(p); else if (m === "chat.event") turnNow(p); else if (m === "accounts.changed" && !busy) void load(); } };
}
