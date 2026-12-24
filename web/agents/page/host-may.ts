// What the agent of a chat on a host may do there (host/src/agents/modes.ts), the page's side:
//   - its mode, chosen in the sheet the message box's + opens (page/plus-menu.ts hostSheet): its program's own modes, as
//     the host names them. The host keeps the choice, and its program is what holds to it.
//   - what it asks before doing, in a mode that asks: a card over its chat's message box, what it wants to do shown
//     whole, till the person answers. Everything on a card but its buttons is the agent's or its program's words: text,
//     never markup, and characters that can't be seen, or turn text around, are shown by their code.
import { type Approval, type HostChats, type Modes, type ShortApproval } from "../../workspace/hostlink/host-chats";
import { choiceList, type HostUse } from "./plus-menu";
import { state } from "./session";
import { editor } from "./state";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
/** An agent's words with nothing hidden in them. */
export const bare = (s: string) => s.replace(/[^\P{C}\n\t]|[\u2028\u2029\u115f\u1160\u3164\uffa0]/gu, (c) => `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}⟩`);

/** The choices of each part of a mode ("workspace-write/on-request"), the default where nothing is chosen. */
const partsOf = (m: Modes, mode: string | undefined) => { const ids = mode?.split("/"); return m.parts.map((p, i) => (ids ? p.choices.find((c) => c.id === ids[i]) ?? null : p.choices[0])); };
/** What the + menu and its sheet need of a chat on a host. `set`: null once it's kept, else why it isn't. */
export function useOf(o: { modes: Modes; agent: string; mode(): string | undefined; set(mode: string): Promise<string | null> }): HostUse {
  const none = o.modes.parts.map((p) => p.choices[0].id).join("/");
  return {
    words: partsOf(o.modes, o.mode()).map((c, i) => (c ? (i ? `${o.modes.parts[i].label.toLowerCase()} ${c.label.toLowerCase()}` : c.label) : "?")).join(", "),
    draw(into) {
      const said = el("p", { className: "use-note" });
      said.setAttribute("role", "status");
      const words = `From its next turn. ${o.agent} keeps to this itself: the host doesn't check it. A command you allow can do anything you can on that host, and use the host's own tools.`;
      let now = partsOf(o.modes, o.mode()).map((c) => c?.id), busy = false, wants: string | null = null;
      const lists = o.modes.parts.map((p, i) => choiceList({ name: `mode-${i}`, label: p.label, choices: p.choices.map((c) => ({ value: c.id, label: c.label, about: c.about })), set: (v) => { now[i] = v; void go(); } }));
      const show = () => lists.forEach((l, i) => l.show(now[i] ?? null));
      // (one at a time, the last one chosen last; one the host didn't take is shown as it still is)
      const go = async () => {
        // (a part whose choice this page doesn't know: the other part alone can't be kept)
        if (now.some((x) => x === undefined)) return;
        const m = now.join("/");
        wants = m === none ? "" : m;
        if (busy) return;
        busy = true;
        said.textContent = "Saving…";
        let no: string | null = null;
        while (wants !== null) { const w: string = wants; wants = null; no = await o.set(w).catch((e) => String(e?.message ?? e)); }
        busy = false;
        said.textContent = no === null ? words : `Not changed: ${no}`;
        if (no !== null) { now = partsOf(o.modes, o.mode()).map((c) => c?.id); show(); }
      };
      said.textContent = words;
      show();
      into.append(...lists.map((l) => l.el), said);
      return () => {};
    },
  };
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
  if (!l.length) { if (box) { box.remove(); sizes?.disconnect(); shift(); } return; }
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
}

function card(chat: string, a: Approval): HTMLElement {
  const at = A!.of(chat)!, text = bare(a.text), lines = text.split("\n").length;
  const pre = el("pre", { textContent: text, tabIndex: 0 }), note = el("p", { className: "apq-note" });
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
  const c = el("section", { className: "apq" },
    el("p", { className: "apq-ask", textContent: `${at.agent} asks to ${bare(a.what)} on ${at.host}` }),
    pre,
    ...(facts ? [el("p", { className: "apq-facts", textContent: facts })] : []),
    ...(a.why ? [el("p", { className: "apq-why", textContent: `It says: “${bare(a.why)}”` })] : []),
    ...(a.chat ? [el("p", { className: "apq-facts", textContent: `“Allow for this chat” covers: ${bare(a.chat)}` })] : []),
    note, el("div", { className: "apq-row" }, button("Deny", "no"), ...(a.chat ? [button("Allow for this chat", "chat")] : []), button("Allow once", "once", "primary")));
  c.dataset.approval = a.id;
  c.setAttribute("aria-label", `${at.agent} asks before it goes on`);
  return c;
}

const CSS = `
.apq { margin: 0 0 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); font-size: 14px; overflow-wrap: anywhere; }
.apq p { margin: 0 0 4px; }
.apq .apq-ask { font-weight: 600; }
.apq .apq-why { white-space: pre-line; max-height: 6em; overflow-y: auto; }
.apq .apq-facts { color: var(--muted); font-size: 13px; }
.apq .apq-note:not(:empty) { color: var(--bad); font-size: 13px; }
.apq .apq-row { display: flex; gap: 8px; justify-content: flex-end; }
.apq .apq-row button { font: inherit; font-size: 13px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: inherit; padding: 5px 14px; cursor: pointer; }
.apq .apq-row button.primary { background: var(--accent2); border-color: var(--accent2); color: #fff; }
#host-approvals { max-width: 760px; margin: 0 auto; max-height: 50vh; overflow-y: auto; }
.apq pre { margin: 6px 0; padding: 8px 10px; max-height: 30vh; overflow: auto; background: var(--side); border-radius: 8px; font: 13px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
.apq .apq-facts { max-height: 4.6em; overflow-y: auto; }
.apq .apq-row { flex-wrap: wrap; }
@media (max-width: 640px) { .apq pre { max-height: 17vh; } #host-approvals { max-height: 56vh; } }
@media (pointer: coarse) { .apq .apq-row button { min-height: 42px; } }`;
export function mountApprovals(a: Approver) { A = a; document.head.append(el("style", { textContent: CSS })); }
