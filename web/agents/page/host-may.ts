// What the agent of a chat on a host may do there (host/src/agents/modes.ts), the page's side:
//   - its mode, chosen in the sheet the message box's + opens (page/plus-menu.ts hostSheet): its program's own modes, as
//     the host names them. The host keeps the choice, and its program is what holds to it.
//   - what it asks before doing, in a mode that asks: a card over its chat's message box, what it wants to do shown
//     whole, till the person answers. Everything on a card but its buttons is the agent's or its program's words: text,
//     never markup, and characters that can't be seen, or turn text around, are shown by their code.
import { type Approval, type HostChats, type Modes, type ShortApproval } from "../../workspace/hostlink/host-chats";
import { HIDDEN } from "../../workspace/hostlink/hidden";
import { focusBack } from "../../workspace/focus-back";
import { choiceList, type HostUse, hostSheet } from "./plus-menu";
import { fitLog } from "./render";
import { state } from "./session";
import { editor } from "./state";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
/** An agent's words with nothing hidden in them: every character that doesn't show, in any script or emoji too (a
 *  question, hostlink/hidden.ts, leaves those that belong there; here they may be run). */
const UNSEEN = new RegExp(`${HIDDEN}|\\p{Default_Ignorable_Code_Point}|[^\\P{C}\\n\\t]`, "gu");
export const bare = (s: string) => s.replace(UNSEEN, (c) => `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}⟩`);

/** The choices of each part of a mode ("workspace-write/on-request"), the default where nothing is chosen. */
const partsOf = (m: Modes, mode: string | undefined) => { const ids = mode?.split("/"); return m.parts.map((p, i) => (ids ? p.choices.find((c) => c.id === ids[i]) ?? null : p.choices[0])); };
/** Whether an agent on this mode never asks before it does something. */
export function neverAsks(modes: Modes | undefined, mode: string | undefined): boolean {
  const [permission, approval] = modes ? partsOf(modes, mode) : [];
  return permission?.id === "bypassPermissions" || permission?.id === "dontAsk" || approval?.id === "never";
}
/** The same choice the sheet shows, beside the model when this agent never asks. */
export function showNoAsk(line: HTMLElement, chat: string, never: boolean, use: () => HostUse | null) {
  const was = line.parentElement?.querySelector<HTMLButtonElement>(".no-ask");
  // (a phone's one row has only a dot on the model's sign for it: the sign's own name says it)
  const name = (line.getAttribute("aria-label") ?? "").replace(/\. Doesn't ask first$/, "");
  line.setAttribute("aria-label", never ? `${name}. Doesn't ask first` : name);
  if (!never) { was?.remove(); return; }
  const b = was ?? el("button", { type: "button", className: "no-ask", textContent: "Doesn't ask first", title: "What it may do" });
  b.setAttribute("aria-haspopup", "dialog");
  b.onclick = () => {
    const choices = use();
    if (choices) hostSheet(chat, choices, () => focusBack(() => (b.isConnected ? b : line), { preventScroll: true }));
  };
  // (before the model, whose line ends at the row's right: that stays where it is when this comes)
  if (!was) line.before(b);
}
/** The same in words. */
export const modeWords = (m: Modes, mode: string | undefined) => partsOf(m, mode).map((c, i) => (c ? (i ? `${m.parts[i].label.toLowerCase()} ${c.label.toLowerCase()}` : c.label) : "?")).join(", ");
/** The folder an agent on another mode than the default works in: the one chosen for the chat, else the host's (null:
 *  none there will do). `set`: null once it's kept ("": the host's again), else why it isn't. */
export type FolderUse = { now(): string | undefined; usual(): string | null; home: string; set(folder: string): Promise<string | null>; list(): Promise<string[]> };
type Kept = { no: string | null; said: boolean };
/** the sheet shown: drawn again when what it shows was changed elsewhere */
let again: (() => void) | null = null;
export function syncUse() { again?.(); }

/** What the + menu and its sheet need of a chat on a host. `set`: null once it's kept, else why it isn't; `from`: what the
 *  person was shown as they chose. `saving` is told of each change on its way (a message waits for it), and `before` is
 *  the one still on its way as the sheet opens. */
export function useOf(o: { modes: Modes; agent: string; mode(): string | undefined; set(mode: string, from: string): Promise<string | null>; saving(p: Promise<Kept>): void; before(): Promise<unknown> | undefined; folder?: FolderUse }): HostUse {
  const none = o.modes.parts.map((p) => p.choices[0].id).join("/");
  return {
    words: modeWords(o.modes, o.mode()),
    draw(into) {
      const said = el("p", { className: "use-note" });
      said.setAttribute("role", "status");
      const words = `From its next turn. ${o.agent} keeps to this itself: Sagebrush doesn't check it. A command you allow can do anything you can on that computer, and use Sagebrush's own tools.`;
      // (`kept`: what the person sees as the chat's; `now`: with what they choose)
      let kept = o.mode() ?? "", now: (string | undefined)[] = [], busy = false, wants: string | null = null;
      const lists = o.modes.parts.map((p, i) => choiceList({ name: `mode-${i}`, label: p.label, choices: p.choices.map((c) => ({ value: c.id, label: c.label, about: c.about })), set: (v) => { now[i] = v; void go(); } }));
      const place = o.folder ? folderRow(o.folder, (f) => keep(() => o.folder!.set(f))) : null;
      const show = () => { kept = o.mode() ?? ""; now = partsOf(o.modes, o.mode()).map((c) => c?.id); lists.forEach((l, i) => l.show(now[i] ?? null)); place?.show(!!kept); };
      const free = (on: boolean) => { for (const l of lists) l.el.disabled = !on; };
      // (one at a time, in the order chosen; what the host doesn't take is shown as it still is)
      const jobs: (() => Promise<string | null>)[] = [];
      const drain = async (after?: Promise<unknown>) => {
        busy = true;
        // (as high as it was, to the fraction, so nothing moves while it's kept)
        said.style.minHeight = `${said.getBoundingClientRect().height}px`;
        said.textContent = "Saving…";
        const p = (async () => {
          let no: string | null = null;
          await after?.catch(() => {});
          for (let j; (j = jobs.shift()); ) no = (await j().catch((e) => String(e?.message ?? e))) ?? no;
          return { no, said: said.isConnected };
        })();
        o.saving(p);
        const { no } = await p;
        busy = false;
        show();
        said.style.minHeight = "";
        said.textContent = no === null ? words : `Not changed: ${no}. This is how it is now.`;
      };
      const keep = (change: () => Promise<string | null>) => new Promise<string | null>((done) => {
        jobs.push(async () => { let no: string | null = null; try { no = await change(); } catch (e) { no = String((e as Error)?.message ?? e); } done(no); return no; });
        // (told of as it's chosen, also when it has to wait: a message sent now is for after it)
        if (!busy || was) { const after = was; was = undefined; void drain(after); }
      });
      const go = async () => {
        // (a part whose choice this page doesn't know: the other part alone can't be kept)
        if (now.some((x) => x === undefined)) return;
        const m = now.join("/");
        wants = m === none ? "" : m;
        // (only the last of several is asked for, and none after one the host didn't take)
        await keep(async () => {
          if (wants === null) return null;
          const w = wants, no = (wants = null, await o.set(w, kept));
          if (no === null) kept = w; else wants = null;
          return no;
        });
      };
      said.textContent = words;
      show();
      into.append(...lists.map((l) => l.el), ...(place ? [place.el] : []), said);
      const mine = () => { if (!busy && (o.mode() ?? "") !== kept) { show(); said.textContent = "It was changed in another browser. This is how it is now."; } else if (!busy) place?.show(!!kept); };
      // (one from this sheet as it was open before: shown once it's done, and a folder set meanwhile kept then)
      let was = o.before();
      if (was) { busy = true; free(false); said.textContent = "Saving…"; const on = () => { free(true); show(); if (was) { was = undefined; busy = false; said.textContent = words; } }; void was.then(on, on); }
      again = mine;
      return () => { if (again === mine) again = null; };
    },
  };
}

/** The sheet's folder: said, and another typed or picked from the home folder's. */
function folderRow(f: FolderUse, set: (folder: string) => Promise<string | null>) {
  const short = (p: string) => (f.home && p.startsWith(`${f.home}/`) ? `~${p.slice(f.home.length)}` : p);
  const at = el("span", { className: "use-at" }), change = el("button", { type: "button", className: "use-new", textContent: "Change…" });
  const input = el("input", { type: "text", spellcheck: false, autocapitalize: "off", autocomplete: "off", placeholder: "~/project" }), names = el("datalist", { id: "use-folders" });
  input.setAttribute("aria-label", "Its folder");
  input.setAttribute("list", names.id);
  const ok = el("button", { type: "submit", className: "use-new", textContent: "Set" }), no = el("button", { type: "button", className: "use-new", textContent: "Cancel" });
  const shown = el("div", { className: "use-row" }, at, change), form = el("form", { className: "use-row", hidden: true }, input, names, ok, no);
  const box = el("fieldset", { className: "use-pick use-folder", hidden: true }, el("legend", { textContent: "Its folder" }), shown, form, el("small", { textContent: "It starts there. Not the home folder itself, nor a hidden one." }));
  const edit = (on: boolean) => { shown.hidden = on; form.hidden = !on; (on ? input : change).focus(); };
  change.onclick = () => {
    input.value = short(f.now() ?? f.usual() ?? "");
    edit(true); input.select();
    void f.list().then((l) => names.replaceChildren(...l.map((x) => el("option", { value: `~/${x}` }))), () => {});
  };
  no.onclick = () => edit(false);
  // (Escape leaves the box, not the sheet)
  form.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); edit(false); } };
  form.onsubmit = async (e) => { e.preventDefault(); if (ok.disabled) return; ok.disabled = true; const why = await set(input.value.trim()); ok.disabled = false; if (why === null) edit(false); else input.focus(); };
  return { el: box, show(on: boolean) { box.hidden = !on; const p = f.now() ?? f.usual(); at.textContent = p === null ? "None there will do: choose one" : bare(short(p)); } };
}

/** What the cards need of the page's hosts (host-agents.ts). */
export interface Approver {
  /** a chat's host and agent in words, and its host's chats; null: not a chat on a host */
  of(chat: string): { host: string; agent: string; chats: HostChats } | null;
  waiting(chat: string): ShortApproval[];
  /** its host reached, now or in a moment; false: it can't be */
  ensure(chat: string): Promise<boolean>;
}
let A: Approver | null = null;
/** each card drawn, by its approval: which never changes */
const cards = new Map<string, { chat: string; el: HTMLElement }>();
const asking = new Set<string>();
let retry: ReturnType<typeof setTimeout> | undefined;
/** when a card last came, went or moved: a press meant for what was there before decides nothing */
let moved = 0;
const shift = () => { moved = Date.now(); };
const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(shift);

/** The cards of the chat shown, as its host lists what waits there. */
export function syncApprovals() {
  if (!A) return;
  const chat = state.current, at = A.of(chat), its = at ? A.waiting(chat) : [];
  for (const [k, c] of cards) if (c.chat !== chat || !its.some((a) => a.id === k)) cards.delete(k);
  if (at && its.some((a) => !cards.has(a.id)) && !asking.has(chat)) {
    asking.add(chat);
    void at.chats.approvals(chat).then((l) => {
      asking.delete(chat);
      if ("failed" in l) { retry ??= setTimeout(() => { retry = undefined; syncApprovals(); }, 5000); return; }
      if (state.current !== chat || !A?.of(chat)) return syncApprovals();
      // (only what still waits as listed: one answered elsewhere meanwhile isn't drawn)
      const waits = A.waiting(chat);
      let more = false;
      for (const a of l) if (!cards.has(a.id) && waits.some((w) => w.id === a.id)) { cards.set(a.id, { chat, el: card(chat, a) }); more = true; }
      if (more) syncApprovals();
    });
  }
  const l = its.flatMap((a) => cards.get(a.id)?.el ?? []);
  let box = document.getElementById("host-approvals");
  if (!l.length) { if (box) { box.remove(); sizes?.disconnect(); shift(); fitLog(); } return; }
  if (!box) { box = el("div", { id: "host-approvals", onscroll: shift }); box.setAttribute("aria-live", "polite"); document.querySelector(".composer-wrap")?.prepend(box); }
  if (box.children.length === l.length && l.every((x, i) => box!.children[i] === x)) return;
  // (the one with the keyboard on it answered: on to the next, or the message box)
  const had = box.contains(document.activeElement) ? document.activeElement : null;
  for (const x of [...box.children]) if (!l.includes(x as HTMLElement)) x.remove();
  l.forEach((x, i) => { if (box!.children[i] !== x) box!.insertBefore(x, box!.children[i] ?? null); });
  if (had && !had.isConnected) (box.querySelector("button") as HTMLElement | null)?.focus();
  sizes?.disconnect();
  for (const x of [box.parentElement, box, ...l]) if (x) sizes?.observe(x);
  shift();
  fitLog();
}

function card(chat: string, a: Approval): HTMLElement {
  const at = A!.of(chat)!, text = bare(a.text), lines = text.split("\n").length;
  const pre = el("pre", { textContent: text, tabIndex: 0 }), note = el("p", { className: "clq-note" });
  pre.setAttribute("aria-label", "What it wants to do");
  note.setAttribute("role", "status");
  const facts = [a.cwd ? `in ${bare(a.cwd)}` : "", lines > 8 || text.length > 600 ? `${lines} ${lines === 1 ? "line" : "lines"}, ${text.length} characters: scroll to read it all` : ""].filter(Boolean).join(" · ");
  const button = (label: string, answer: "once" | "chat" | "no", cls = "") => {
    const b = el("button", { type: "button", className: cls, textContent: label });
    b.onclick = async (e) => {
      // (the person's own press, meant for this card: not a script's, a double click's second, nor one on its way as the
      //  cards moved)
      if (!e.isTrusted || e.detail > 1 || Date.now() - moved < 400) return;
      const bs = [...c.querySelectorAll("button")], focused = document.activeElement === b;
      for (const x of bs) x.setAttribute("aria-disabled", "true");
      if (c.dataset.busy) return;
      c.dataset.busy = "1";
      note.textContent = "";
      const r = (await A!.ensure(chat)) ? await at.chats.decide(chat, a.id, answer) : { failed: `${at.host} can't be reached now` };
      delete c.dataset.busy;
      for (const x of bs) x.removeAttribute("aria-disabled");
      if ("failed" in r) { note.textContent = `Not answered: ${r.failed}`; return; }
      if (!r.done) note.textContent = "It no longer waits for this.";
      if (focused && !document.querySelector("#host-approvals button")) editor.focus();
    };
    return b;
  };
  const c = el("section", { className: "clq apq" },
    el("p", { className: "clq-ask", textContent: `${at.agent} asks to ${bare(a.what)} on ${at.host}` }),
    pre,
    ...(facts ? [el("p", { className: "clq-facts", textContent: facts })] : []),
    ...(a.why ? [el("p", { className: "clq-why", textContent: `It says: “${bare(a.why)}”` })] : []),
    ...(a.chat ? [el("p", { className: "clq-facts", textContent: `“Allow for this chat” covers: ${bare(a.chat)}` })] : []),
    note, el("div", { className: "clq-row" }, button("Deny", "no"), ...(a.chat ? [button("Allow for this chat", "chat")] : []), button("Allow once", "once", "primary")));
  c.dataset.approval = a.id;
  c.setAttribute("aria-label", `${at.agent} asks before it goes on`);
  return c;
}

const CSS = `
#host-approvals { max-width: 760px; margin: 0 auto; max-height: 50vh; overflow-y: auto; }
.apq pre { margin: 6px 0; padding: 8px 10px; max-height: 30vh; overflow: auto; background: var(--side); border-radius: 8px; font: 13px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
.apq .clq-facts { max-height: 4.6em; overflow-y: auto; }
.apq .clq-row { flex-wrap: wrap; }
@media (max-width: 640px) { .apq pre { max-height: 17vh; } #host-approvals { max-height: 56vh; } }
@media (pointer: coarse) { .apq .clq-row button { min-height: 42px; } }
/* (its answers stay in sight as a long one scrolls; on a short window, as over a phone's keyboard, the card gives way,
   never the message box under it) */
.apq .clq-row { position: sticky; bottom: 0; margin: 4px -12px -10px; padding: 6px 12px 10px; background: var(--card); border-radius: 0 0 10px 10px; }
@media (max-width: 640px) { .apq .clq-row { gap: 6px; } .apq .clq-row button { padding-left: 9px; padding-right: 9px; white-space: nowrap; } }
@media (max-height: 620px) {
  .composer-wrap:has(> #host-approvals) { flex: 0 1 auto; min-height: 0; display: flex; flex-direction: column; }
  .composer-wrap:has(> #host-approvals) > * { flex: none; width: 100%; }
  .composer-wrap:has(> #host-approvals) > #host-approvals { flex: 0 1 auto; min-height: 84px; }
  .composer-wrap:has(> #host-approvals) { padding-top: 0; padding-bottom: 8px; } .apq { padding-top: 6px; }
}
@media (max-height: 620px) and (pointer: coarse) { .composer-wrap:has(> #host-approvals) > #host-approvals { min-height: 120px; } }
/* (over a phone's keyboard the line of its model, and the room kept for that line, give way to what it asks) */
@media (max-height: 480px) { body:has(#host-approvals) #agent-opts { display: none !important; } }`;
export function mountApprovals(a: Approver) { A = a; document.head.append(el("style", { textContent: CSS })); }
