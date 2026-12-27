// A host's Claude Code and Codex sign-ins in its own window (host-page.ts), done through that host's own encrypted
// connection (host/src/verbs/accounts.ts). They live on that host only: the page is told no password, key or folder, and
// sends none.
//   - `rows`: a line for each program, always there and always as tall: who it's signed in as, and Sign in or Sign out;
//     with several, how many.
//   - `view`: the whole list, where each is signed in, signed out or removed, and one is added.
//   - Signing in is done in a terminal of that host's, running the program's own sign-in. The page asks for it by the
//     sign-in's agent and id (hooks.hostSignIn, the terminal's to set); without that part, it says so.
//   - Drawn again as the host says something changed (host-facts.ts), here or in another browser; the keyboard stays where
//     it was. A press goes with the sign-in it's for: one added since under the same name is another (`key`).
//   - What's said is said in the window: a toast would be behind it, as it's a modal dialog. A list that couldn't be asked
//     for, or that isn't answered yet, has a way to ask again; the keyboard stays on that till it's known what came of it.
import type { HostLink } from "./host-live";
import { factsOf, text, type Program, type SignIn } from "./host-facts";
import { signInName } from "../../workspace/agent-chat/use-box";
import { hostAgents } from "./state";
import { hooks } from "./hooks";
import { type Limits, limits } from "../usage/limits";

/** (signing out runs the program there) */
const CHANGE_MS = 45_000;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const NAMES = { claude: "Claude Code", codex: "Codex" } as const;

/** `open`: show the list (something is to be read there). */
export function signIns(link: HostLink, open: () => void): { rows: HTMLElement[]; view: HTMLElement; draw: () => void } {
  const record = link.record, host = record.name, facts = factsOf(link);
  const list = el("div", { className: "si-list" }), note = el("p", { className: "si-note" }), late = el("p", { className: "si-note" }), foot = el("div", { className: "si-foot" });
  const view = el("section", { className: "si" }, list, note, late, foot);
  for (const p of [note, late]) p.setAttribute("role", "status");
  let busy = false, adding = false;
  /** A sign-in's name in the list: the host's own, or the name the person gave it. */
  const nameOf = (s: SignIn) => (s.id === "default" ? `${host}'s own` : signInName(text(s.id, 64)));
  /** What came of something done here, till the next thing is done; `late`: the list couldn't be asked for again. */
  const say = (p: HTMLElement, t: string) => { if (p.textContent === t) return; p.textContent = t; if (t && p === note) p.scrollIntoView({ block: "nearest" }); };

  /** One change: asked, said if it wasn't done, and the list asked for again. */
  async function change(method: string, params: Record<string, unknown>, failed: string): Promise<Record<string, unknown> | null> {
    const c = link.client;
    if (busy) { say(note, `${host} is still at the last change: once more in a moment.`); return null; }
    if (!c) { say(note, `${failed}: ${host} is offline.`); return null; }
    say(note, "");
    busy = true; draw();
    const r = await c.call(method, params, CHANGE_MS);
    busy = false; draw();
    if (!r.result) say(note, `${failed}: ${facts.failed(r)}.`);
    void facts.changed();
    return (r.result as Record<string, unknown> | undefined) ?? null;
  }
  function signInTo(p: Program, id: string) {
    if (hooks.hostSignIn) { hooks.hostSignIn(record, { agent: p.agent, id }, () => void facts.changed()); return; }
    say(note, id === "default" ? `On ${host}, run ${p.agent === "claude" ? "claude auth login" : "codex login"} in a terminal.` : `Signing in to "${id}" needs a terminal on ${host}, which this page can't open yet.`);
    open();
  }
  const one = (p: Program, s: SignIn) => ({ agent: p.agent, id: s.id, ...(s.key ? { key: s.key } : {}) });
  function signOut(p: Program, s: SignIn) {
    const own = s.id === "default";
    if (!confirm(`Sign ${p.name}${own ? "" : ` "${nameOf(s)}"`} out on ${host}?${own ? ` This is ${host}'s own sign-in: ${p.name} there is signed out for you everywhere, not only for chats here.` : ""}`)) return;
    void change("accounts.signout", one(p, s), "Not signed out").then((r) => { if (!r) open(); });
  }
  function remove(p: Program, s: SignIn) {
    if (confirm(`Remove the ${p.name} sign-in "${nameOf(s)}" from ${host}? It's signed out there, and its folder deleted.`)) void change("accounts.remove", one(p, s), "Not removed").then((r) => { if (r?.folderLeft === true) say(note, `Removed, but its folder on ${host} couldn't be deleted: the host's log says which.`); });
  }
  const whoIs = (s: SignIn) => (s.asking ? "…" : s.unknown ? "couldn't be checked just now" : s.signedIn ? s.who || "signed in" : "not signed in");
  const press = (key: string, label: string, f: () => void, off = "") => { const b = el("button", { type: "button", textContent: label, disabled: busy || !link.client || !!off, title: off, onclick: f }); b.dataset.key = key; return b; };

  // ---- a line for each program: the same elements all the while, so nothing moves and no press is lost
  const lines = (["claude", "codex"] as const).map((agent) => {
    const who = el("span", { className: "hp-v" }), act = el("button", { type: "button", className: "hp-act" });
    let does = () => {};
    act.dataset.key = `row/${agent}`;
    act.onclick = () => does();
    const draw = () => {
      const p = facts.program(agent), n = p?.accounts.length ?? 0, s = n === 1 ? p!.accounts[0] : undefined, out = p?.accounts.filter((x) => !x.signedIn).length ?? 0;
      const t = !p ? (facts.old ? "shown once this host is updated" : facts.why || !link.client ? "not known" : "…") : p.asking ? "…" : !p.installed ? "not installed: its first chat installs it" : s ? whoIs(s) : `${n} sign-ins${out ? `, ${out === n ? "none" : `${n - out}`} signed in` : ""}`;
      if (who.textContent !== t) who.textContent = t;
      who.title = !p && facts.why ? facts.why : t.length > 14 ? t : "";
      who.classList.toggle("muted", !s?.signedIn && n < 2);
      const can = !!p?.installed && p.managed && !!s && !s.asking;
      act.classList.toggle("off", !can);
      act.disabled = !can || busy || !link.client;
      act.textContent = s?.signedIn ? "Sign out" : "Sign in";
      act.setAttribute("aria-label", `${act.textContent}: ${NAMES[agent]}`);
      does = () => { if (can) (s!.signedIn ? signOut : (x: Program) => signInTo(x, s!.id))(p!, s!); };
    };
    return { el: el("div", { className: "hp-row" }, el("span", { className: "hp-k", textContent: NAMES[agent] }), who, act), draw };
  });

  // ---- the whole list
  /** The line that adds one: which program, and a name for it. It stays as it is while the list is drawn again, but for
   *  the programs there are to choose from. */
  let form: { el: HTMLElement; offer: (can: Program[]) => void } | null = null;
  function addForm(): NonNullable<typeof form> {
    const sel = el("select"), name = el("input", { type: "text", maxLength: 30, placeholder: "a name, like work" });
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
      const p = facts.programs.find((x) => x.agent === sel.value);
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
  const byKey = (k: string) => [...view.querySelectorAll<HTMLElement>("[data-key]")].find((x) => x.dataset.key === k);

  const again = el("button", { type: "button", className: "si-again", textContent: "Try again", onclick: () => facts.again() });
  again.dataset.key = "again";

  let shown = "";
  /** how much of each is used, by its data-key: filled in place, so the buttons beside it stay as that changes */
  const uses = new Map<string, Limits>();
  function draw() {
    for (const l of lines) l.draw();
    view.classList.toggle("busy", busy);
    const programs = facts.programs, none = !programs.length;
    const at = view.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
    const back = () => { if (at && (document.activeElement as HTMLElement | null)?.dataset.key !== at) (byKey(at) ?? (byKey("add")?.matches(".off, :disabled") ? view.querySelector<HTMLElement>("[data-key]:not(:disabled, .off)") : byKey("add")))?.focus(); };
    const bad = !!link.client && !!facts.why;
    say(late, none || !bad ? "" : facts.trying ? "Asking…" : `This list may be out of date: ${facts.why}.`);
    // (under a list that's shown; without one it's where the list would be)
    if (!none && bad) { if (late.nextElementSibling !== again) late.after(again); } else if (late.nextElementSibling === again) again.remove();
    const can = programs.filter((p) => p.installed && p.managed);
    if (!can.length) adding = false;
    if (!adding) form = null;
    // (nothing of it is otherwise: the buttons stay the ones they are, one being pressed too)
    const now = () => JSON.stringify([programs.map((p) => ({ ...p, accounts: p.accounts.map((s) => ({ ...s, usage: !!s.usage })) })), busy, !!link.client, adding, !!form, facts.old, none && [facts.why, facts.trying]]);
    for (const p of programs) for (const s of p.accounts) if (s.usage) uses.get(`${p.agent}/${s.id}`)?.set(s.usage);
    if (now() === shown) return back();
    uses.clear();
    const rows: HTMLElement[] = none ? [el("p", { className: "muted", textContent: facts.old ? `Update the host on ${host} to see and change its sign-ins here.` : !link.client ? `Shown when ${host} is connected.` : !facts.why || facts.trying ? "Asking…" : facts.slow ? `${facts.why}.` : `Couldn't be shown: ${facts.why}.` }), ...(bad ? [again] : [])] : [];
    for (const p of programs) {
      const line = (who: (Node | string)[], first: boolean, ...acts: HTMLElement[]) => rows.push(el("div", { className: "si-row" }, el("span", { className: "si-agent", textContent: first ? p.name : "" }), el("span", { className: "si-who" }, ...who), el("span", { className: "si-acts" }, ...acts)));
      if (!p.installed) { line([el("span", { className: "muted", textContent: p.asking ? "…" : "not installed: its first chat installs it" })], true); continue; }
      p.accounts.forEach((s, i) => {
        const used = s.inUse ? "In use now: a chat is working on it" : "", key = `${p.agent}/${s.id}`;
        const chats = s.chats?.map((id) => hostAgents?.about(id)).filter((c) => c?.host === record.id).map((c) => c!.title).join(", ");
        line([nameOf(s), el("small", { className: "muted", textContent: `${whoIs(s)}${s.inUse ? chats ? ` · in use by ${chats}` : " · in use now" : ""}` })], !i, ...(p.managed && !s.asking ? [
          ...(s.unknown ? [press(`${key}/check`, "Check again", () => void facts.check())] : []),
          ...(s.removable ? [press(`${key}/remove`, "Remove…", () => remove(p, s), used)] : []),
          s.signedIn ? press(key, "Sign out…", () => signOut(p, s), used) : press(key, "Sign in…", () => signInTo(p, s.id)),
        ] : []));
        // (as tall whatever is known: nothing under it moves as the numbers come)
        if (s.usage && (s.signedIn || s.asking)) { const u = limits(s.usage); uses.set(key, u); rows[rows.length - 1].append(u.el); }
      });
    }
    list.replaceChildren(...rows);
    // (the line being typed in stays where it is)
    if (form) form.offer(can);
    else if (adding) { form = addForm(); form.offer(can); foot.replaceChildren(form.el); }
    else {
      const add = press("add", "Add a sign-in", () => { adding = true; say(note, ""); draw(); byKey("add-name")?.focus(); });
      add.disabled = !link.client; // (also while another change is under way: a line can be begun meanwhile)
      if (!can.length) add.classList.add("off");
      foot.replaceChildren(add);
    }
    shown = now();
    back();
  }
  return { rows: lines.map((l) => l.el), view, draw };
}
