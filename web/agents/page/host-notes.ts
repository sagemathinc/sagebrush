// What goes into the messages to a computer's agents by itself, in its own window under Details (host-page.ts): whether notes
// from memory do, and a folder of shared pages there (host/src/memory/added.ts, memory.messages.*). The folder is shown as it
// would be given, by its real path, before it's used. What's shown is what the computer says, asked as Details is opened and
// again when it says that something changed; a path being typed is the person's: no answer replaces it.
import { callerOf, type HostLink } from "./host-live";
import { why } from "../../workspace/hostlink/host-chats";
import { NO_METHOD } from "../window/computers";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
type Setting = { notes: boolean; folder: string | null; broken?: boolean; trouble?: string; pages?: number; left?: string[] };
type Look = { folder: { path: string; ino: string; born: string }; text: string; pages: string[]; left: string[] };
const pagesIn = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`, texts = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
/** What an answer says, or null where it isn't one. */
function settingOf(x: unknown): Setting | null {
  const s = x as Record<string, unknown> | undefined;
  return !s || typeof s.notes !== "boolean" || s.folder !== null && typeof s.folder !== "string" ? null
    : { notes: s.notes, folder: s.folder, ...(s.broken === true ? { broken: true } : {}), ...(typeof s.trouble === "string" ? { trouble: s.trouble } : {}), ...(Number.isSafeInteger(s.pages) ? { pages: s.pages as number } : {}), left: texts(s.left) };
}
function lookOf(x: unknown): Look | null {
  const l = x as Record<string, unknown> | undefined, f = l?.folder as Record<string, unknown> | undefined;
  return !f || ![f.path, f.ino, f.born, l!.text].every((v) => typeof v === "string") ? null : { folder: { path: f.path as string, ino: f.ino as string, born: f.born as string }, text: l!.text as string, pages: texts(l!.pages), left: texts(l!.left) };
}

export function notesOf(link: HostLink) {
  const host = link.record.name, h = callerOf(link);
  const box = el("input", { type: "checkbox", disabled: true }), said = el("small", { className: "ha-note" }), state = el("small");
  const path = el("input", { type: "text", autocomplete: "off", spellcheck: false, placeholder: "~/pages", disabled: true });
  path.setAttribute("aria-label", `A folder on ${host} with shared pages`);
  said.setAttribute("role", "status");
  const press = (textContent: string, onclick: () => void) => el("button", { type: "button", textContent, onclick });
  const look = press("Look at it…", () => void see()), none = press("Stop using it", () => void send({ folder: null }, path)), use = press("Use this folder", () => { if (shown) void send({ folder: shown.folder }, none); }), no = press("Cancel", () => { shown = null; draw(); path.focus(); });
  const set = el("div", { className: "hp-wakes-set" }, path, look, none);
  const real = el("b"), about = el("small"), text = el("pre", { tabIndex: 0 }), before = el("div", { className: "hp-notes-look", hidden: true }, real, about, text,
    el("p", { textContent: `Every agent on ${host} with a shell can write into this folder, and its pages go to every agent there that isn't held to a folder of its own. Keep nothing in it that only some of them may see.` }), el("div", { className: "hp-wakes-set" }, use, no));
  text.setAttribute("aria-label", "What an agent would be given first");
  let now: Setting | null = null, shown: Look | null = null, busy = false, missed = false, why0 = "", asked = 0, gen = -1, open = false;

  function draw() {
    if (open && link.client && link.gen !== gen) void read();
    const on = !!now && !!link.client && !busy;
    box.disabled = !on; path.disabled = !now || !link.client; path.readOnly = busy;
    for (const b of [look, none, use, no]) b.disabled = !on;
    box.checked = !!now?.notes;
    const f = now?.folder ?? null;
    path.hidden = look.hidden = f !== null || !!shown; none.hidden = f === null; before.hidden = !shown; state.hidden = !!shown;
    state.textContent = !now ? (link.client ? why0 || "…" : `Shown when ${host} is connected.`)
      : now.broken ? `${host} can't read how you set these, so neither is on. Set them again here.`
      : f === null ? "None. Name a folder of Markdown pages there, one a subject: its index.md goes with an agent's first message, and a page's \"At a glance\" with a message about it."
      : now.trouble ? `${f} isn't used now: ${now.trouble}.`
      : `${f}${now.pages === undefined ? "" : `, ${pagesIn(now.pages)}`}${now.left?.length ? `. Not read: ${now.left.join("; ")}` : ""}`;
    if (shown) {
      real.textContent = shown.folder.path;
      about.textContent = `${pagesIn(shown.pages.length)} with an "At a glance"${shown.left.length ? `. Not read: ${shown.left.join("; ")}` : ""}. An agent's first message would bring:`;
      text.textContent = shown.text;
    }
  }
  async function read() {
    const c = link.client, mine = ++asked;
    open = true; gen = link.gen;
    if (!c) { why0 = ""; return draw(); }
    const r = await c.call("memory.messages.get", {});
    if (mine !== asked || link.client !== c) return;
    if (busy) { missed = true; return; }
    now = settingOf(r.result);
    why0 = now ? "" : r.error?.code === NO_METHOD ? `${host} runs an older Sagebrush, where this can't be set. Update it there.` : `Not read from ${host}: ${why(r)}.`;
    draw();
  }
  /** One call, nothing else pressed meanwhile; then what it's now, if it wasn't answered or something changed meanwhile. */
  async function one(run: () => ReturnType<typeof h.call>, done: (x: unknown) => boolean, bad: string) {
    busy = true; asked++; said.textContent = ""; draw();
    const r = await run();
    busy = false;
    const ok = !!r.result && done(r.result);
    if (!ok) said.textContent = `${bad}: ${why(r)}.`;
    draw();
    if (!ok || missed) { missed = false; await read(); }
    return ok;
  }
  async function see() {
    const folder = path.value.trim();
    if (!folder) { said.textContent = "Type the folder's path first, such as ~/pages."; path.focus(); return; }
    if (await one(() => h.call("memory.messages.look", { folder }), (x) => !!(shown = lookOf(x)), "That folder can't be used")) use.focus(); else path.focus();
  }
  async function send(p: { notes?: boolean; folder?: Look["folder"] | null }, next: HTMLElement) {
    if (await one(() => h.call("memory.messages.set", p), (x) => { const s = settingOf(x); if (s) { now = s; if (p.folder !== undefined) { shown = null; path.value = ""; } } return !!s; }, "Not saved")) next.focus(); else draw();
  }
  box.onchange = () => void send({ notes: box.checked }, box);
  path.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!look.disabled) void see(); } };
  return {
    el: el("dd", { className: "hp-wakes hp-notes" },
      el("label", { className: "clq-tick" }, box, el("span", {}, "Add notes from memory to their messages", el("small", { textContent: "Unticked, an agent finds notes only when it looks for them. What you confirmed or pinned stays in its instructions." }))),
      el("span", { textContent: "Shared pages" }), state, set, before, said),
    draw, read, box, path,
    told: (method: string) => { if (method !== "memory.messages" || !open) return; if (busy) missed = true; else void read(); },
  };
}
