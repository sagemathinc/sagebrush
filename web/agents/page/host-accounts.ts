// A host's Claude Code and Codex sign-ins, in its own page (host-agents.ts panel): which are signed in and who as, and to
// add one, sign one out or remove one, through that host's own encrypted connection (host/src/verbs/accounts.ts). They
// live on that computer only: the page is told no password, key or folder, and sends none.
//   - Signing in is done in a terminal of that host's, running the program's own sign-in. The page asks for it by the
//     sign-in's agent and id (hooks.hostSignIn, the terminal's to set); without that part, it says so.
//   - Drawn again as the host says something changed, here or in another browser; the keyboard stays where it was.
//   - A host from before these verbs: said, with what to do about it; the rest of its page is as it was.
import type { HostClient, Reply } from "../../workspace/hostlink/host-client";
import type { HostRecord } from "../../workspace/hostlink/hosts";
import { toast } from "./dom";
import { hooks } from "./hooks";

type SignIn = { id: string; signedIn: boolean; who: string; removable: boolean; inUse: boolean };
type Program = { agent: "claude" | "codex"; name: string; installed: boolean; managed: boolean; accounts: SignIn[] };
const UNKNOWN_METHOD = -32601;
/** (the host asks each program, which may take a while) */
const ASK_MS = 45_000;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\p{C}/gu, "").trim().slice(0, max) : "");
/** The host's answer, taken only as far as it has the shape expected. */
export function programsOf(v: unknown): Program[] {
  const list = (v as { agents?: unknown } | null | undefined)?.agents;
  return (Array.isArray(list) ? list : []).filter((a) => a && (a.agent === "claude" || a.agent === "codex")).map((a) => ({
    agent: a.agent, name: a.agent === "claude" ? "Claude Code" : "Codex", installed: a.installed === true, managed: a.managed === true,
    accounts: (Array.isArray(a.accounts) ? a.accounts : []).slice(0, 64).filter((s: any) => s && typeof s.id === "string" && s.id)
      .map((s: any) => ({ id: s.id, signedIn: s.signedIn === true, who: text(s.who, 120), removable: s.removable === true, inUse: s.inUse === true })),
  }));
}
/** A sign-in's name in the list: the computer's own, or the name the person gave it. */
const nameOf = (s: SignIn) => (s.id === "default" ? "the computer's own" : text(s.id, 64));

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/** The Sign-ins part of a host's page. `refresh` asks the host again (it connected); `told` is given its notifications. */
export function signIns(o: { record: HostRecord; client: () => HostClient | null }): { el: HTMLElement; refresh: () => void; told: (method: string) => void } {
  const host = o.record.name, list = el("div", { className: "si-list" }), box = el("section", { className: "si" }, el("h4", { textContent: "Sign-ins" }), list);
  let programs: Program[] = [], asked = 0, busy = false, adding = false;
  const say = (words: string) => { list.replaceChildren(el("p", { className: "muted small", textContent: words })); };
  const why = (r: Reply) => (r.error ? text(r.error.message, 300) || "the host refused" : r.timeout ? `${host} didn't answer in time` : `${host} isn't connected`);

  /** One change: asked, said if it wasn't done, and the list asked for again. */
  async function change(method: string, params: Record<string, unknown>, failed: string): Promise<Record<string, unknown> | null> {
    const c = o.client();
    if (!c || busy) { if (!c) toast(`${failed}: ${host} isn't connected.`, 5000); return null; }
    busy = true; box.classList.add("busy");
    const r = await c.call(method, params, ASK_MS);
    busy = false; box.classList.remove("busy");
    if (!r.result) toast(`${failed}: ${why(r)}.`, 7000);
    void load();
    return (r.result as Record<string, unknown> | undefined) ?? null;
  }
  function signInTo(p: Program, id: string) {
    if (hooks.hostSignIn) { hooks.hostSignIn(o.record, { agent: p.agent, id }, () => void load()); return; }
    toast(id === "default" ? `On ${host}, run ${p.agent === "claude" ? "claude auth login" : "codex login"} in a terminal.` : `Signing in to "${id}" needs a terminal on ${host}, which this page can't open yet.`, 8000);
  }

  function menu(p: Program, s: SignIn, at: HTMLButtonElement) {
    const was = box.querySelector(".tmenu");
    was?.remove();
    if (was && at.getAttribute("aria-expanded") === "true") { at.setAttribute("aria-expanded", "false"); return; }
    const m = el("div", { className: "tmenu" });
    m.setAttribute("role", "menu");
    const close = (back: boolean) => { m.remove(); at.setAttribute("aria-expanded", "false"); removeEventListener("pointerdown", away, true); if (back) at.focus(); };
    const away = (e: Event) => { if (!m.contains(e.target as Node) && e.target !== at) close(false); };
    const item = (label: string, f: () => void, danger = false) => { const b = el("button", { type: "button", textContent: label, className: danger ? "danger" : "" }); b.setAttribute("role", "menuitem"); b.onclick = () => { close(true); f(); }; m.append(b); };
    const own = s.id === "default", name = own ? "" : ` "${nameOf(s)}"`;
    if (!s.signedIn) item("Sign in…", () => signInTo(p, s.id));
    else item("Sign out…", () => {
      if (confirm(`Sign ${p.name}${name} out on ${host}?${own ? ` It's the computer's own sign-in: ${p.name} there is signed out for you everywhere, not only for chats here.` : ""}`)) void change("accounts.signout", { agent: p.agent, id: s.id }, "Not signed out");
    });
    if (s.removable) item("Remove…", () => { if (confirm(`Remove the ${p.name} sign-in${name} from ${host}? It's signed out there, and its folder deleted.`)) void change("accounts.remove", { agent: p.agent, id: s.id }, "Not removed"); }, true);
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

  /** The line that adds one: which program, and a name for it. */
  function addForm(can: Program[]): HTMLElement {
    const sel = el("select", {}, ...can.map((p) => el("option", { value: p.agent, textContent: p.name }))), name = el("input", { type: "text", maxLength: 30, placeholder: "work" });
    sel.setAttribute("aria-label", "Program"); name.setAttribute("aria-label", "A name for this sign-in"); name.dataset.key = "add-name";
    const f = el("form", { className: "si-add" }, sel, name, el("button", { type: "submit", textContent: "Add" }), el("button", { type: "button", textContent: "Cancel", onclick: () => { adding = false; draw(); box.querySelector<HTMLElement>('[data-key="add"]')?.focus(); } }));
    f.onsubmit = (e) => {
      e.preventDefault();
      const p = can.find((x) => x.agent === sel.value) ?? can[0], agent = p.agent;
      void change("accounts.add", { agent, name: name.value }, "Not added").then((r) => {
        if (typeof r?.id !== "string") return;
        adding = false; draw();
        signInTo(p, r.id);
      });
    };
    return f;
  }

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
          el("span", { className: "si-who" }, nameOf(s), el("span", { className: "muted", textContent: ` · ${s.signedIn ? s.who || "signed in" : "not signed in"}${s.inUse ? " · in use now" : ""}` })),
          ...(p.managed ? [more] : [])));
      });
    }
    const can = programs.filter((p) => p.installed && p.managed);
    if (!can.length) adding = false;
    // (the line being typed in stays as it is while the list around it is drawn again)
    const typing = adding ? box.querySelector<HTMLElement>(".si-add") : null;
    if (typing) { for (const c of [...list.children]) if (c !== typing) c.remove(); typing.before(...rows); return; }
    if (can.length) {
      const add = el("button", { type: "button", className: "si-new", textContent: "Add a sign-in", onclick: () => { adding = true; draw(); box.querySelector<HTMLElement>('[data-key="add-name"]')?.focus(); } });
      add.dataset.key = "add";
      rows.push(adding ? addForm(can) : add);
    }
    list.replaceChildren(...rows);
    if (at) [...box.querySelectorAll<HTMLElement>("[data-key]")].find((x) => x.dataset.key === at)?.focus();
  }

  async function load() {
    const c = o.client(), n = ++asked;
    if (!c) { if (!programs.length) say(`Shown when ${host} is connected.`); return; }
    if (!programs.length) say("Asking…");
    const r = await c.call("accounts.list", {}, ASK_MS);
    if (n !== asked || !box.isConnected) return;
    if (r.result) { programs = programsOf(r.result); draw(); return; }
    if (r.error?.code === UNKNOWN_METHOD) { programs = []; say(`Update the host on ${host} to see and change its sign-ins here.`); return; }
    if (!programs.length) say(`Couldn't be shown: ${why(r)}.`);
  }
  return { el: box, refresh: () => void load(), told: (m) => { if (m === "accounts.changed" && !busy) void load(); } };
}
