// Clone an agent (William, Dec 19: "clone an agent (new chat log, but same context and configuration of agent)"): a
// chat's ⋯ ▸ Clone… makes a new chat, its log empty, where the chat is (the same host, or this browser), with the same
// agent and configuration: the agent (Claude, Codex, or an open model) with its model and thinking settings, its handle
// (a new one, derived: handles are unique) and tags (and so its memory scopes), and the files open beside it. Not
// carried: the log and its turns, the agent's session, sensors and watches (unless "also copy its sensors", each then
// waiting for the person's approval again), questions waiting. "Start with a summary of this chat" (off by default):
// the chat's last few exchanges, given to the clone with its first message (the preamble a switch of agents uses).
// A host's chat is cloned by its host (chat.clone, autohost src/main.ts cloneChat); a browser's here. Plain DOM.
import { sinceClear, type Artifact, type Thread, type Turn, type UserEntry } from "../workspace/agent-chat/events";
import { messageKey } from "../workspace/agent-chat/preface";
import { focusBack } from "../workspace/focus-back";
import { CLOSE_MENUS } from "./page/close-menus";

/** `tags`, `coordinator`: the authority the person left ticked (all of the source's, by default) */
export type CloneOpts = { summary: number; sensors: boolean; handle?: string; title: string; tags?: string[]; coordinator?: boolean };
type HostChat = { hostId: string; host: string };
export type CloneDeps = {
  /** the chat's host, if it's a host's chat */
  hostOf(t: Thread): HostChat | null;
  /** what answers in the chat, in words ("Claude on lite", "Qwen3.5-9B (OpenRouter)", "Claude in your browser") */
  agentWords(t: Thread): string;
  /** the chat's model and thinking level, in words, if it has them */
  settingsWords(t: Thread): string;
  /** a handle derived for a clone (the host decides; this is what it will most likely give) */
  nextHandle(h: string): string;
  /** how many sensors the chat has on its host, if known (a host's chat offers to copy them) */
  sensorsOf(t: Thread): number | null;
  /** a host chat's authority: its tags (and so its memory scopes) and the coordinator role */
  authorityOf?(t: Thread): { tags: string[]; coordinator: boolean } | null;
  /** make it: on its host (chat.clone) or here; the new chat's id, or why not */
  make(t: Thread, o: CloneOpts): Promise<{ id: string; handle?: string; sensors?: number } | { error: string }>;
  /** whether the clone's agent can be given a summary of this chat (absent: it can) */
  summarizes?(t: Thread): boolean;
  toast(text: string, ms?: number): void;
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids.filter((k): k is Node | string => k !== null)); return e; }
let styled = false;
/** A dialog over the page (the clone's and the clear's), its box to be put in it: the keyboard stays in it, and Escape or
 *  a press outside the box closes it. */
export function dialogOver(label: string, close: () => void): HTMLDialogElement {
  style();
  const dlg = el("dialog", { className: "cl-dlg", tabIndex: -1 });
  dlg.setAttribute("aria-label", label);
  dlg.onpointerdown = (e) => { if (e.target === dlg) close(); };
  dlg.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } });
  // (Escape with the keyboard outside the page's own parts; or closed by the page, as when the person signs out)
  for (const type of ["cancel", "close"]) dlg.addEventListener(type, close);
  return dlg;
}
function style() {
  if (styled) return; styled = true;
  document.head.append(el("style", { textContent: `
  .cl-dlg { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; border: 0; padding: 0; box-sizing: border-box; outline: none; background: rgba(0,0,0,.35); z-index: 2100; display: flex; align-items: center; justify-content: center; font: 14px system-ui, sans-serif; }
  body dialog.cl-dlg:modal::backdrop { background: transparent; }
  .cl-box { max-height: calc(100dvh - 24px); overflow: auto; background: var(--card, #fff); color: var(--ink, #111); border-radius: 14px; box-shadow: 0 12px 40px #0004; width: min(520px, calc(100vw - 24px)); padding: 16px 18px 12px; box-sizing: border-box; }
  .cl-box h2 { margin: 0 0 4px; font-size: 18px; }
  .cl-box p { margin: 0 0 10px; color: var(--muted, #666); font-size: 13px; }
  .cl-box dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0 0 12px; font-size: 13px; }
  .cl-box dt { color: var(--muted, #666); }
  .cl-box dd { margin: 0; overflow-wrap: anywhere; }
  .cl-box dd input { font: inherit; padding: 3px 6px; border: 1px solid var(--line, #ccc); border-radius: 6px; width: 16em; max-width: 100%; background: var(--bg, #fff); color: inherit; }
  .cl-box label.cl-opt { display: flex; gap: 8px; align-items: flex-start; margin: 6px 0; font-size: 13px; }
  .cl-box label.cl-opt input[type=number] { width: 3.5em; font: inherit; padding: 1px 4px; }
  .cl-box .cl-err { color: #a33; font-size: 13px; min-height: 1em; margin: 6px 0 0; }
  .cl-foot { display: flex; gap: 8px; justify-content: flex-end; margin-top: 12px; }
  .cl-foot button { padding: 6px 14px; border-radius: 8px; border: 1px solid var(--line, #ccc); background: var(--card, #fff); color: inherit; font: inherit; cursor: pointer; }
  .cl-foot button.primary { background: var(--accent2, #4a6b49); border-color: var(--accent2, #4a6b49); color: #fff; }
  ` }));
}

/** The files open beside a chat (its tabs, not closed), for a clone: the same tabs, as the person had them. */
export function openFilesOf(t: Thread): Artifact[] {
  const closed = new Set(t.closed ?? []);
  return t.artifacts.filter((a) => !closed.has(a.id)).map((a) => ({ ...JSON.parse(JSON.stringify(a)), turn_id: "" }));
}

/** What a chat's agent knows of it: what came since its context was cleared, but for a sensor's sessions of their own. */
const knownOf = (t: Thread) => sinceClear(t.entries).filter((e) => !(e.kind === "turn" && e.fresh));
/** A chat's last `n` exchanges, as Markdown: the person's messages and the agent's words; never a note, nor a message
 *  still waiting in the queue (neither was sent), nor anything from before the last "Context cleared" line. */
export function lastExchanges(t: Thread, n: number): string {
  // (a turn goes with the message it says it answers, one queued behind others too; one that says none, with the last. In
  //  the order they were answered: a message sent before one that waited is answered before it.
  //  A message may stand below its first turn here, stopped before others ran and tried again after them (sinceClear).
  //  One steered into a turn begins an exchange of its own there, with what the agent said from then on; it's in the
  //  exchange it came into where that can't be told apart: nothing was said yet, or a message goes on past it)
  type Ex = { said: string[]; order: number };
  const es = knownOf(t), ex: Ex[] = [], of = new Map<string, Ex>();
  const said = new Map(es.flatMap((e) => (e.kind === "user" && e.mode !== "note" && e.mode !== "queued" && e.text.trim() ? [[messageKey(e.id), e as UserEntry & { from?: { handle: string } }] as const] : [])));
  const words1 = (e: UserEntry & { from?: { handle: string } }) => `**${e.from ? `@${e.from.handle}` : e.theirs ? "Someone else" : "Person"}:** ${e.text}`;
  const steered = new Set(es.flatMap((e) => (e.kind === "turn" ? e.parts.flatMap((p) => (p.kind === "steer" ? [messageKey(p.id)] : [])) : [])));
  const begin = (k: string, order: number): Ex | undefined => {
    const e = said.get(k);
    if (!e || of.has(k)) return of.get(k);
    const x: Ex = { said: [words1(e)], order };
    ex.push(x);
    of.set(k, x);
    return x;
  };
  let i = 0;
  for (const e of es) {
    i++;
    if (e.kind === "user") { if (!steered.has(messageKey(e.id))) begin(messageKey(e.id), i); continue; }
    // (a turn that ended without a word, in an error say, was its message's all the same)
    let x = begin(messageKey(e.answers ?? ""), i);
    // (each message's text, whole: one that went on after a steer is in two parts)
    const words = new Map<string, string>();
    if (x) x.order = i;
    const put = () => {
      const text = [...words.values()].join("\n\n").trim();
      words.clear();
      if (!text) return;
      x ??= ex.at(-1) ?? (ex[0] = { said: [], order: i });
      x.said.push(`**Agent:** ${text}`);
      x.order = i;
    };
    e.parts.forEach((p, at) => {
      if (p.kind === "message") words.set(p.id, (words.get(p.id) ?? "") + p.text);
      if (p.kind !== "steer") return;
      const k = messageKey(p.id), its = said.get(k), over = e.parts.slice(at + 1).some((q) => q.kind === "message" && words.has(q.id));
      if (x && its && !of.has(k) && (over || ![...words.values()].some((w) => w.trim()))) { x.said.push(words1(its)); of.set(k, x); return; }
      put();
      const s = begin(k, ++i);
      if (s) { s.order = i; x = s; }
    });
    put();
  }
  ex.sort((a, b) => a.order - b.order);
  const s = ex.slice(-Math.max(1, n)).map((x) => x.said.join("\n\n")).join("\n\n");
  return s.length > 24_000 ? "(earlier parts left out)\n\n" + s.slice(-24_000) : s;
}
/** The clone's preamble, from its source's last exchanges (never its title, which can be a note's first line). */
export const clonePreamble = (t: Thread, n: number) => { const x = lastExchanges(t, n); return x.trim() ? `You are a clone of another chat's agent: a new chat with the same settings, which starts fresh. That chat's last ${n === 1 ? "exchange" : `${n} exchanges`}, as Markdown, so you know where it was:\n\n${x}` : ""; };

/** The Clone… dialog for chat `t`: what the clone gets, its options; resolves with the new chat's id, or null. */
export function cloneDialog(t: Thread, d: CloneDeps): Promise<string | null> {
  return new Promise((done) => {
    const from = document.activeElement as HTMLElement | null;
    const none = () => close(null);
    let closed = false;
    const close = (v: string | null) => {
      if (closed) return;
      closed = true;
      removeEventListener(CLOSE_MENUS, none);
      // The page may have closed and removed the dialog already.
      if (dlg.isConnected) { dlg.remove(); focusBack(() => from, { preventScroll: true }); }
      done(v);
    };
    const dlg = dialogOver("Clone this agent", none);
    const h = d.hostOf(t), tt = t as Thread & { handle?: string; tags?: string[] };
    const files = openFilesOf(t);
    const title = el("input", { type: "text", value: `${t.title} (clone)`.slice(0, 120), className: "cl-title" });
    title.setAttribute("aria-label", "The clone's name");
    const handle = tt.handle ? el("input", { type: "text", value: d.nextHandle(tt.handle), className: "cl-handle", spellcheck: false }) : null;
    handle?.setAttribute("aria-label", "The clone's handle");
    const rows: [string, Node | string][] = [
      ["Name", title],
      ["Agent", `${d.agentWords(t)}${d.settingsWords(t) ? ` · ${d.settingsWords(t)}` : ""}`],
      ["Where", h ? `On ${h.host} (its working folder there)` : "In this browser"],
      ...(handle ? [["Handle", el("span", {}, "@", handle, el("small", { textContent: ` (this one is @${tt.handle}: handles are unique)` }))] as [string, Node]] : []),
      ...(files.length ? [["Open files", files.map((a) => a.title).slice(0, 6).join(", ") + (files.length > 6 ? `, and ${files.length - 6} more` : "")]] as [string, string][] : []),
    ];
    // (the same authority as the source, all of it ticked: one click clones it; unticking is possible, never needed)
    const au = h ? d.authorityOf?.(t) ?? { tags: tt.tags ?? [], coordinator: false } : null;
    const tagTicks = (au?.tags ?? []).map((g) => { const c = el("input", { type: "checkbox", checked: true, className: "cl-tag" }); c.dataset.tag = g; return c; });
    const coordTick = au?.coordinator ? el("input", { type: "checkbox", checked: true, className: "cl-coord" }) : null;
    const scopesLine = el("span", { className: "cl-scopes" });
    const paintScopes = () => { const on = tagTicks.filter((c) => c.checked).map((c) => c.dataset.tag!); scopesLine.textContent = ` · memory: host${on.map((g) => `, group:${g}`).join("")}`; };
    for (const c of tagTicks) c.onchange = paintScopes;
    paintScopes();
    if (au) rows.push(["Authority", el("span", { className: "cl-auth" }, `Same authority as ${tt.handle ? `@${tt.handle}` : `"${t.title}"`}: tags `, ...(tagTicks.length ? tagTicks.flatMap((c, i) => [...(i ? [", "] : []), el("label", { className: "cl-tick" }, c, document.createTextNode(c.dataset.tag!))]) : ["none"]), scopesLine, ...(coordTick ? [" · ", el("label", { className: "cl-tick" }, coordTick, "coordinator")] : []))]);
    const dl = el("dl");
    for (const [k, v] of rows) dl.append(el("dt", { textContent: k }), el("dd", {}, v));
    const turns = knownOf(t).filter((e) => e.kind === "turn").length;
    const sum = el("input", { type: "checkbox", className: "cl-summary" }), n = el("input", { type: "number", min: "1", max: "20", value: "3", className: "cl-n" });
    n.setAttribute("aria-label", "How many exchanges");
    const sumRow = el("label", { className: "cl-opt" }, sum, el("span", {}, "Start with a summary of this chat: its last ", n, " exchanges."));
    if (!turns) { sum.disabled = true; sumRow.title = t.entries.some((e) => e.kind === "turn") ? "This chat has no exchanges since its context was cleared" : "This chat has no exchanges yet"; }
    else if (d.summarizes && !d.summarizes(t)) { sum.disabled = true; sumRow.title = "This chat's agent can't be given a summary from here: the clone starts fresh"; }
    const nSensors = d.sensorsOf(t);
    const sens = el("input", { type: "checkbox", className: "cl-sensors" });
    // (off by default: two agents watching the same thing double the wakes)
    const sensRow = h && nSensors !== 0 ? el("label", { className: "cl-opt" }, sens, el("span", { textContent: `Also copy its ${nSensors ? `${nSensors} ` : ""}sensors (they'll ask for approval: one Approve all on the clone)` })) : null;
    const err = el("p", { className: "cl-err" });
    const ok = el("button", { type: "button", className: "primary cl-go", textContent: "Clone" }), cancel = el("button", { type: "button", textContent: "Cancel" });
    cancel.onclick = () => close(null);
    ok.onclick = async () => {
      const last = n.valueAsNumber;
      if (sum.checked && !(Number.isInteger(last) && last >= 1 && last <= 20)) { err.textContent = "The summary takes a whole number of exchanges, from 1 to 20."; n.focus(); return; }
      ok.disabled = true; err.textContent = "";
      const hv = handle?.value.trim().replace(/^@/, "").toLowerCase();
      const r = await d.make(t, { summary: sum.checked ? last : 0, sensors: !!sensRow && sens.checked, ...(hv ? { handle: hv } : {}), title: title.value.trim() || `${t.title} (clone)`, ...(au ? { tags: tagTicks.filter((c) => c.checked).map((c) => c.dataset.tag!), coordinator: !!coordTick?.checked } : {}) })
        .catch((e) => ({ error: String((e as Error)?.message ?? e) }));
      if ("error" in r) { err.textContent = `Not cloned: ${r.error}`; ok.disabled = false; return; }
      d.toast(`Cloned: a new chat${r.handle ? ` (@${r.handle})` : ""}${r.sensors ? `, its ${r.sensors} sensor${r.sensors === 1 ? "" : "s"} waiting for your approval` : ""}`, 5000);
      close(r.id);
    };
    const box = el("div", { className: "cl-box" },
      el("h2", { textContent: "Clone this agent" }),
      el("p", { textContent: "A new, empty chat with the same agent and settings." }),
      dl, sumRow, sensRow,
      err, el("div", { className: "cl-foot" }, cancel, ok));
    dlg.append(box);
    dlg.addEventListener("keydown", (e) => {
      if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const last = ok.disabled ? cancel : ok;
        if (e.target === (e.shiftKey ? title : last)) { e.preventDefault(); (e.shiftKey ? last : title).focus(); }
      } else if (e.key === "Enter" && !e.isComposing && !e.repeat && e.target instanceof HTMLInputElement && !ok.disabled) { e.preventDefault(); ok.click(); }
    });
    document.body.append(dlg);
    dlg.showModal();
    addEventListener(CLOSE_MENUS, none);
    ok.focus();
  });
}
