// What an agent asked the person, and the answers (a chat on one of the person's hosts; page/host-agents.ts gives the
// questions and sends the answers): the drawer beside the chat's log, a box for each question.
//
// - Beside the log and the message box where there's room, between them where there isn't: never over the log, which
//   scrolls, is searched and copied as ever. It opens when the person asks for it, never by itself; hidden, what was
//   typed stays.
// - Each question has its own editor (the message box's: Markdown, math, files pasted, dropped or picked), its choices
//   as buttons, Send and Dismiss, and is sent alone. Other messages of the person's close no question.
// - What's typed is kept in this browser by question, over a reload too, until its agent has it. An answer that didn't go
//   stays, and goes again under the same id, so one the host has after all isn't taken twice; one that went, and whose
//   turn was stopped before the agent had it, is there again with its question.
// - A question closed elsewhere (another device, or the agent took it back) while words for it are here: they stay, to
//   be put in the message box or let go.
import { BlockEditor } from "../../board/blocks";
import { mountSmartPaste } from "../../workspace/agent-chat/smart-paste";
import { inShort, type Question, type ShortQuestion } from "../../workspace/hostlink/host-chats";
import { marked, markIn } from "../../workspace/hostlink/hidden";
import type { Pressed } from "../../workspace/hostlink/press";
import type { Stamp } from "../../workspace/hostlink/signed-words";
import { HOST_ANSWERS, notOthers, ownerNow, pairedAt, tabOwner, withWhose, wordsHiddenLong } from "../../workspace/hostlink/sign-out";
import { mountAttach } from "../attach";
import { $, toast } from "./dom";
import { addUnsent, onceStored } from "./drafts";
import { hooks } from "./hooks";
import { chipsIn } from "./addresses";
import { chatMd, md, renderedNode, typeset } from "./render";
import { letGo } from "./read-place";
import { revealEntry } from "./search-turns";
import { state } from "./session";
import { fileMode } from "./home";
import { offer } from "./notices";
import { KEEP_TYPED } from "./keep-typed";
import { editor as composer } from "./state";

/** What the drawer needs of a chat's host. */
export interface Asker {
  /** the chat's open questions as last heard, in short */
  waiting(chat: string): ShortQuestion[];
  /** …and whole, asked of the host */
  whole(chat: string): Promise<Question[] | { failed: string }>;
  /** `press`: what the page had as the answer was sent, and its signature (hostlink/press.ts) */
  answer(chat: string, question: string, text: string, id: string, press?: Pressed): Promise<{ state: string } | { failed: string; unsure?: true }>;
  press(chat: string, q: Question, text: string, id: string, signed?: Stamp): Pressed | undefined;
  dismiss(chat: string, question: string): Promise<{ failed: string; unsure?: true } | null>;
  attach(chat: string): ((name: string, bytes: Uint8Array) => Promise<string>) | null;
  attaching(chat: string, on: boolean): void;
  /** its agent and host in words, null for a chat no longer here */
  /** `agent`: the chat's title and its agent's name */
  who(chat: string): { agent: string; host: string } | null;
  /** the turn it was asked in, once the chat has been read */
  turn(chat: string, question: string): string | undefined;
  /** whether the chat has a message of this id; undefined: not known now (its host isn't reached, or is still being read) */
  has(chat: string, message: string): boolean | undefined;
  /** whether nothing runs or waits in the chat now, as its host says */
  idle(chat: string): boolean;
  /** draw what shows the questions elsewhere (the list, the bar over the message box) */
  redraw(): void;
}
let A: Asker | null = null;

/** Words for a question, kept: what it asked, in short, so they can still be shown once it's closed; `sent`: the answer
 *  as last tried, with its id (`went`: its host took it; `lost`: its agent never had it, and its question is open again). */
type Sent = { id: string; text: string; went?: true; lost?: true; /** its signature, the same whenever it goes */ signed?: Stamp };
type Kept = { text: string; picks: string[]; asked: string; at: number; sent?: Sent; of?: string };
const KEPT_MAX = 64 * 1024, KEPT_ALL = 512 * 1024, KEPT_MS = 60 * 86_400_000;
const keyOf = (chat: string, q: string) => `${chat}/${q}`;
// (read at every redraw: parsed again only once it has changed)
let keptRaw: string | null = null, keptOf: string | null = null, keptWas: Readonly<Record<string, Kept>> = {};
function kept(): Readonly<Record<string, Kept>> {
  let raw: string | null = null;
  try { raw = localStorage.getItem(HOST_ANSWERS); } catch {}
  const of = ownerNow();
  if (raw !== keptRaw || of !== keptOf) { keptRaw = raw; keptOf = of; keptWas = readKept(raw); }
  return keptWas;
}
/** One that isn't shown, and is kept: another account's, or one that doesn't say whose it is, from before the hosts were
 *  paired as they are. Under its question and whose it is, beside this account's own. */
const early = (x: any): boolean => typeof x?.of !== "string" && typeof x?.at === "number" && x.at < pairedAt();
const AS = "#", question = (k: string) => k.split(AS)[0];
function unshown(raw: string | null): Record<string, Kept> {
  const out: Record<string, Kept> = {};
  try {
    for (const [k, x] of Object.entries(JSON.parse(raw ?? "{}") as Record<string, any>)) {
      const key = `${question(k)}${AS}${x?.of ?? ""}`;
      if (early(x) || (typeof x?.at === "number" && !notOthers(x) && !wordsHiddenLong(x.at, String(x.of)))) if (!(out[key]?.at > x.at)) out[key] = x;
    }
  } catch {}
  return out;
}
function readKept(raw: string | null): Record<string, Kept> {
  const out: Record<string, Kept> = Object.create(null);
  try {
    const v = JSON.parse(raw ?? "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v as Record<string, any>)) {
      if (typeof x?.text !== "string" || typeof x.asked !== "string" || typeof x.at !== "number" || !notOthers(x) || early(x) || out[question(k)]?.at > x.at) continue;
      out[question(k)] = { ...(typeof x.of === "string" ? { of: x.of } : {}), text: x.text, asked: x.asked, at: x.at, picks: Array.isArray(x.picks) ? x.picks.filter((p: unknown): p is string => typeof p === "string") : [], ...(typeof x.sent?.id === "string" && typeof x.sent.text === "string" ? { sent: { id: x.sent.id, text: x.sent.text, ...(x.sent.went === true ? { went: true as const } : {}), ...(x.sent.lost === true ? { lost: true as const } : {}), ...(x.sent.signed && typeof x.sent.signed === "object" ? { signed: x.sent.signed } : {}) } } : {}) };
    }
  } catch {}
  return out;
}
/** One question's words into the record as it is now (another tab's others stay); null: gone. False: they didn't fit, or
 *  the storage refused them: what was there stays there, and these are in their box alone (which says so). */
function put(key: string, k: Kept | null): boolean {
  const all: Record<string, Kept> = { ...kept() };
  if (k && JSON.stringify(k).length > KEPT_MAX) return false;
  const rest = unshown(keptRaw), own = k && withWhose(k), of = tabOwner(), who = ownerNow();
  // (a page of the account before, still open: its words are that one's, beside those of the one here now)
  if (of && who !== null && of !== who) { const its = `${key}${AS}${of}`; if (own) rest[its] = own; else if (its in rest) delete rest[its]; else return true; }
  else if (own) all[key] = own; else if (key in all) delete all[key]; else return true;
  // (those nobody came back to in two months go)
  for (const x of Object.keys(all)) if (Date.now() - all[x].at > KEPT_MS) delete all[x];
  if (k && JSON.stringify(all).length > KEPT_ALL) return false;
  const l = { ...rest, ...all };
  try { if (Object.keys(l).length) localStorage.setItem(HOST_ANSWERS, JSON.stringify(l)); else localStorage.removeItem(HOST_ANSWERS); return true; } catch { return false; }
}

type Box = {
  key: string; chat: string; q: Question; whole: boolean; el: HTMLElement; editor: BlockEditor; picks: Set<string>;
  sent?: Sent; busy: boolean; closed: boolean; mine: boolean; note: string; timer: number;
  /** choices put back from what's kept: shown, though the question's own aren't known here (its host away, or it's closed) */
  extra: string[];
  /** the record as this box last wrote or read it */
  was: string;
  /** what it says couldn't be kept for a reload */
  unkept: boolean; /** …as it's too long, not for want of room */ long: boolean;
  /** the lines of files attached while it was on its way */
  late: string[];
  draw(): void; load(k: Kept | undefined): void; add(line: string): void;
};
const boxes = new Map<string, Box>();
/** the chats whose drawer the person opened, in this tab */
const opened = new Set<string>();
/** questions this tab closed, until the host's list has them closed too (it may be a moment behind) */
const done = new Map<string, number>();
const DONE_MS = 10_000;

/** The chat's questions still waiting for the person; `qs`: its host's list of them, if it's at hand. */
export function openOf(chat: string, qs: ShortQuestion[] = A?.waiting(chat) ?? []): ShortQuestion[] {
  if (!done.size) return qs;
  for (const [k, t] of done) if (k.startsWith(`${chat}/`) && (Date.now() - t >= DONE_MS || !qs.some((q) => keyOf(chat, q.id) === k))) done.delete(k);
  return qs.filter((q) => !done.has(keyOf(chat, q.id)));
}
function close(key: string) { done.set(key, Date.now()); setTimeout(() => A?.redraw(), DONE_MS + 50); }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
/** How long ago, in a few words. */
export function ago(at: number, now = Date.now()): string {
  const m = Math.floor(Math.max(0, now - at) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} days`;
}
/** Such a time, kept right while it's shown. */
export function agoNode(at: number): HTMLElement { const e = el("span", { className: "ask-ago", textContent: ago(at), title: new Date(at).toLocaleString() }); e.dataset.at = String(at); return e; }

/** The answer's text: what was chosen, then what was written. */
export function answerText(picks: string[], text: string): string {
  const p = picks.length > 1 ? picks.map((x) => `- ${x}`).join("\n") : picks[0] ?? "";
  return [p, text.trim()].filter(Boolean).join("\n\n");
}
/** what's chosen, in the order the choices have */
const picksOf = (b: Box) => { const o = (b.q.options ?? []).map((x) => x.label); return [...o.filter((l) => b.picks.has(l)), ...[...b.picks].filter((l) => !o.includes(l))]; };
const textOf = (b: Box) => answerText(picksOf(b), b.editor.value);
/** Whether these words, as they are, are an answer the chat has (undefined: not known now). One changed since it was
 *  sent isn't, nor one its agent never had. */
function arrived(chat: string, text: string, sent?: Sent): boolean | undefined {
  if (sent?.text !== text || sent.lost) return false;
  return sent.went || A!.has(chat, sent.id);
}
function keep(b: Box, now = false) {
  clearTimeout(b.timer);
  const write = () => {
    b.timer = 0;
    if (boxes.get(b.key) !== b) return;
    const k = textOf(b) ? { text: b.editor.value, picks: picksOf(b), asked: inShort(b.q), at: Date.now(), ...(b.sent ? { sent: b.sent } : {}) } : null, ok = put(b.key, k);
    if (ok) b.was = JSON.stringify(kept()[b.key] ?? null);
    const long = !ok && JSON.stringify(k).length > KEPT_MAX;
    if (b.unkept === ok || b.long !== long) { b.unkept = !ok; b.long = long; b.draw(); }
  };
  if (now) write(); else b.timer = window.setTimeout(write, 300);
}
/** A box goes, and what's kept for it; `box`: the box alone (its words are another tab's, or there are none, or its
 *  answer went: settle). A file attached meanwhile is on the host: its line goes to the message box. */
function drop(b: Box, box = false) {
  // (words taken out a moment ago: out of what's kept too)
  if (box && b.timer) keep(b, true);
  clearTimeout(b.timer); boxes.delete(b.key); b.el.remove();
  const words = b.late.splice(0);
  for (const l of words) toMessage(b.chat, l);
  if (!box) toBox(b, words.join("\n\n"));
}
/** the ones whose words were given to the message box, which hasn't stored them yet: they have no box of their own any more */
const moved = new Set<string>();
/** What was kept for it goes once the message box has stored what it was given of it (`text`); till then that is kept here. */
function toBox(b: Box, text: string) {
  const gone = () => { moved.delete(b.key); if (!boxes.has(b.key)) put(b.key, null); };
  if (!text || !A?.who(b.chat)) return gone();
  put(b.key, { text, picks: [], asked: inShort(b.q), at: Date.now() });
  moved.add(b.key);
  onceStored(`answer ${b.key}`, b.chat, text, gone);
}
function toMessage(chat: string, text: string) { if (!A?.who(chat)) return; addUnsent(chat, text); }
/** Whether the caret is nowhere else now: in this box, or on nothing (a button gone, a box out of use while it sends). */
const free = (b: Box) => !document.activeElement || document.activeElement === document.body || b.el.contains(document.activeElement);

function make(chat: string, q: Question, whole: boolean): Box {
  const key = keyOf(chat, q.id), was = kept()[key];
  const root = el("section", { className: "ask" }), ask = el("div", { className: "ask-q" }), meta = el("div", { className: "ask-meta" }), opts = el("div", { className: "ask-opts" });
  const row = el("div", { className: "ask-row" }), note = el("div", { className: "ask-note" }), at = el("div", { className: "ask-ed", tabIndex: 0 });
  note.setAttribute("role", "status");
  root.dataset.q = q.id;
  const box: HTMLElement = el("div", { className: "ask-box" }, at);
  const b: Box = { key, chat, q, whole, el: root, picks: new Set(was?.picks), sent: was?.sent, busy: false, closed: false, mine: false, note: "", timer: 0, was: JSON.stringify(was ?? null), extra: was?.picks ?? [], unkept: false, long: false, late: [], editor: null!, draw, load, add };
  let paste: { changed(): void } | null = null;
  b.editor = new BlockEditor(was?.text ?? "", {
    render: md, typeset: (e: Element) => typeset(e), placeholder: "Your answer…", keepEmpty: true,
    onChange: () => { b.mine = true; paste?.changed(); keep(b); buttons(); },
    onKey: (e: KeyboardEvent) => (e.key === "Enter" && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey ? (e.preventDefault(), void send(b), true) : false),
  });
  at.append(b.editor.el);
  // (reached with Tab as any box: the caret goes in its words; Shift+Tab leaves it)
  at.setAttribute("aria-label", "Your answer");
  at.addEventListener("focus", () => b.editor.focus());
  // (heard on the field itself: the editor takes it out of the page as it's left, before that could be heard here)
  at.addEventListener("focusin", (e) => { if (e.target === at) return; at.tabIndex = -1; e.target!.addEventListener("blur", () => { at.tabIndex = 0; }, { once: true }); });
  paste = mountSmartPaste(b.editor, box);
  // (a click beside the words is a click in the editor)
  box.addEventListener("mousedown", (e) => { if (e.target === box || e.target === at) { e.preventDefault(); b.editor.focus(); } });
  const files = mountAttach({
    composer: box, conversation: () => chat, create: null, agent: () => null, toast: (t) => toast(t, 6000),
    elsewhere: (c) => A?.attach(c) ?? null, attaching: (c, on) => A?.attaching(c, on),
    append(_c, line) {
      // (its question answered meanwhile: the file is on the host, its line goes to the message box)
      if (boxes.get(key) !== b) toMessage(chat, line);
      else if (b.busy) b.late.push(line);
      else b.add(line);
    },
  });
  function add(line: string) {
    // (being written in: after its words there, the caret where it was)
    const ta = b.editor.field;
    if (ta) {
      const s = ta.selectionStart, e = ta.selectionEnd;
      ta.value = ta.value.trim() ? `${ta.value.trimEnd()}\n\n${line}` : line;
      ta.dispatchEvent(new Event("input"));
      const end = ta.value.length;
      ta.setSelectionRange(Math.min(s, end), Math.min(e, end));
    } else { const v = b.editor.value.trimEnd(); b.editor.value = v ? `${v}\n\n${line}` : line; }
    b.mine = true; keep(b, true); buttons();
  }
  /** what another tab wrote for it, or that it took everything out */
  function load(k: Kept | undefined) {
    const typing = root.contains(document.activeElement);
    b.editor.value = k?.text ?? ""; b.picks = new Set(k?.picks); b.extra = k?.picks ?? []; b.sent = k?.sent; b.was = JSON.stringify(k ?? null); b.mine = false;
    draw(); picked(); buttons();
    if (typing) b.editor.focus();
  }
  const pick = el("input", { type: "file", multiple: true, hidden: true });
  pick.onchange = () => { const fs = [...(pick.files ?? [])]; pick.value = ""; if (fs.length) void files.add(fs); };
  const plus = el("button", { type: "button", className: "ask-add", textContent: "+", title: "Attach a file (or paste or drop one)", onclick: () => pick.click() });
  plus.setAttribute("aria-label", "Attach a file to this answer");
  const go = el("button", { type: "button", className: "primary ask-send", title: "Send this answer (Shift+Enter)", onclick: () => void send(b) });
  const no = el("button", { type: "button", className: "ask-dismiss", textContent: "Dismiss", title: "Close this question without an answer: the agent hears it with your next message", onclick: () => void dismiss(b) });
  const move = el("button", { type: "button", className: "ask-move", textContent: "Put it in the message box", onclick: () => { b.late.unshift(textOf(b)); drop(b); A?.redraw(); composer.focus(); } });
  const away = el("button", { type: "button", className: "ask-away", textContent: "Discard", onclick: () => { next(b, true); A?.redraw(); } });
  function buttons() {
    const t = textOf(b);
    go.textContent = b.busy ? "Sending…" : b.sent && b.sent.text === t ? "Send again" : "Send";
    go.disabled = b.busy || !t;
    no.disabled = b.busy;
  }
  let drawn = "";
  function draw() {
    const has = b.sent && A?.has(chat, b.sent.id), more = b.extra.filter((l) => !b.q.options?.some((o) => o.label === l));
    const now = JSON.stringify([b.q, b.closed, b.busy, b.note, b.unkept, b.long, b.whole, A?.turn(chat, b.q.id), has, b.sent?.lost, more]);
    if (now === drawn) return;
    const first = !drawn, asked = JSON.stringify([b.q, b.whole, more]);
    drawn = now;
    if (root.dataset.asked !== asked) {
      root.dataset.asked = asked;
      ask.innerHTML = `<div class="board-text">${chatMd(b.q.text)}</div>`;
      chipsIn(ask, chat);
      markIn(ask);
      if (b.q.title) ask.prepend(el("b", { className: "ask-title" }, ...marked(b.q.title)));
      typeset(ask);
      root.setAttribute("aria-label", `Question: ${inShort(b.q)}`);
      const its: NonNullable<Question["options"]> = [...(b.q.options ?? []), ...more.map((label) => ({ label }))];
      opts.replaceChildren(...its.map((o) => {
        const x = el("button", { type: "button", className: "ask-opt" }, el("b", {}, ...marked(o.label)), ...(o.description ? [el("span", {}, ...marked(o.description))] : []));
        x.onclick = () => {
          if (b.busy) return;
          const on = b.picks.has(o.label);
          // (its question not all here yet: how many may be chosen isn't known)
          if (!b.q.multiple && b.whole) b.picks.clear();
          if (on) b.picks.delete(o.label); else b.picks.add(o.label);
          b.mine = true; picked(); keep(b); buttons();
        };
        x.dataset.label = o.label;
        return x;
      }));
      opts.hidden = !its.length;
      opts.setAttribute("role", "group");
      opts.setAttribute("aria-label", b.q.multiple ? "Choices: any number" : "Choices: one");
      picked();
    }
    const turn = A?.turn(chat, b.q.id);
    meta.replaceChildren(...(b.q.at ? [agoNode(b.q.at)] : []), ...(b.q.multiple ? [el("span", { textContent: "choose any number" })] : []),
      ...(turn ? [el("button", { type: "button", className: "ask-where", textContent: "Show where it asked", onclick: () => where(turn) })] : []));
    root.classList.toggle("closed", b.closed);
    root.inert = b.busy;
    note.textContent = [b.closed ? (has && !b.sent!.lost ? "Your answer went as it was before you changed it. As it is now, it wasn't sent:" : "This question was answered or dismissed elsewhere, or the agent took it back. Your words for it weren't sent:") : b.note || (b.sent?.lost && !b.busy ? "Your answer didn't reach the agent: its turn was stopped first. Send it again, or change it." : ""),
      b.unkept ? (b.long ? "This answer is too long to be kept if you reload the page: send it, or attach its text as a file (+)." : "This answer isn't kept if you reload the page: this browser's storage is full. Send it, or copy it.") : ""].filter(Boolean).join(" ");
    note.hidden = !note.textContent;
    row.replaceChildren(...(b.closed ? [el("span", { className: "grow" }), away, move] : [plus, el("span", { className: "grow" }), no, go]));
    buttons();
    if (first) root.append(ask, meta, opts, box, note, row, pick);
  }
  function picked() { for (const x of opts.querySelectorAll<HTMLElement>(".ask-opt")) x.setAttribute("aria-pressed", String(b.picks.has(x.dataset.label!))); }
  draw();
  return b;
}

/** The log brought to the turn it was asked in (opened, in the Turns view), and that turn marked for a moment. */
function where(turn: string) {
  if (!renderedNode(turn)?.getClientRects().length) revealEntry(turn);
  const n = renderedNode(turn);
  if (!n?.getClientRects().length) { toast("That part of the chat isn't shown now.", 3000); return; }
  letGo();
  n.scrollIntoView({ block: n.getBoundingClientRect().height > $("#log").clientHeight ? "end" : "center" });
  n.classList.remove("ask-here"); n.style.animationDelay = ""; void n.offsetWidth; n.classList.add("ask-here");
  shown = { turn, at: performance.now() };
}
/** (the turn marked last: one that runs is drawn anew meanwhile, and stays marked for as long as it would have been) */
let shown = { turn: "", at: 0 };
function stillMarked(node: HTMLElement, turn: string) {
  const ms = Math.round(performance.now() - shown.at);
  if (turn === shown.turn && ms < 2000) { node.style.animationDelay = `-${ms}ms`; node.classList.add("ask-here"); }
}

const newId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
async function send(b: Box) {
  const text = textOf(b);
  if (!A || !text || b.busy || b.closed) return;
  if (b.sent?.text !== text) b.sent = { id: newId(), text };
  delete b.sent.lost;
  // (signed as what its card shows: one whose question isn't here whole goes without)
  const sent = b.sent, press = b.whole || sent.signed ? A.press(b.chat, b.q, text, sent.id, sent.signed) : undefined;
  // (its signature is kept with it before it goes, also one begun only as it goes: sent again, it has the same)
  if (press) press.signed = (s) => { if (b.sent === sent && !sent.signed) { sent.signed = s; if (b.busy) keep(b, true); } };
  // (kept with its id before it goes: after a reload in the middle, it's known if the host has it, and goes again as one)
  keep(b, true);
  const typing = b.el.contains(document.activeElement);
  b.busy = true; b.note = ""; b.draw();
  const r = await A.answer(b.chat, b.q.id, text, b.sent.id, press).catch((e): { failed: string; unsure?: true } => ({ failed: String((e as Error)?.message ?? e) }));
  b.busy = false;
  if (boxes.get(b.key) !== b) return;
  if ("failed" in r) { const back = typing && free(b); b.note = r.unsure ? `No answer from ${A.who(b.chat)?.host ?? "that computer"} yet: it may have arrived. Sent again, it still goes once.` : `Not sent: ${r.failed}. It's kept here.`; b.draw(); for (const l of b.late.splice(0)) b.add(l); if (back) b.editor.focus(); return; }
  // (closed: by another answer, unless this one had arrived before; sync tells them apart as the chat's events come)
  close(b.key);
  if (r.state !== "closed") { b.sent.went = true; keep(b, true); next(b, typing, true); toast("Answer sent"); } else { b.draw(); for (const l of b.late.splice(0)) b.add(l); }
  A.redraw();
}
async function dismiss(b: Box) {
  if (!A || b.busy) return;
  if (textOf(b) && !confirm("Dismiss this question? What you wrote for it goes too.")) return;
  const typing = b.el.contains(document.activeElement);
  b.busy = true; b.note = ""; b.draw();
  const e = await A.dismiss(b.chat, b.q.id).catch((x): { failed: string; unsure?: true } => ({ failed: String((x as Error)?.message ?? x) }));
  b.busy = false;
  if (boxes.get(b.key) !== b) return;
  if (e !== null) { const back = typing && free(b); b.note = e.unsure ? `No answer from ${A.who(b.chat)?.host ?? "that computer"} yet: it may be dismissed already.` : `Not dismissed: ${e.failed}.`; b.draw(); for (const l of b.late.splice(0)) b.add(l); if (back) b.editor.focus(); return; }
  close(b.key); next(b, typing); A.redraw();
}
/** A question done with: the caret, if it was there and hasn't been put elsewhere since, goes to the next one, or to the
 *  message box after the last. */
function next(b: Box, typing: boolean, box = false) {
  typing &&= free(b);
  const l = [...boxes.values()].filter((x) => x.chat === b.chat && !x.closed), i = l.indexOf(b), to = l[i + 1] ?? l[i - 1];
  drop(b, box);
  if (!typing || b.chat !== state.current) return;
  if (to) to.editor.focus(); else composer.focus();
}

let drawer: HTMLElement | null = null, list: HTMLElement, head: HTMLElement, shownFor = "";
const WIDTH = "sb-ask-width", W = { min: 300, def: 400, max: 720, chat: 380 };
let width = W.def;
function mount(): HTMLElement {
  if (drawer) return drawer;
  try { const v = Number(localStorage.getItem(WIDTH)); if (v >= W.min && v <= W.max) width = v; } catch {}
  head = el("b", { className: "ask-h" });
  list = el("div", { className: "ask-list" });
  const x = el("button", { type: "button", className: "icon ask-x", textContent: "✕", title: "Hide (what you wrote stays)", onclick: () => { hide(); composer.focus(); } });
  x.setAttribute("aria-label", "Hide the questions");
  const sash = el("div", { className: "ask-sash", tabIndex: 0, title: "Drag to resize; double-click for the usual width" });
  sash.setAttribute("role", "separator"); sash.setAttribute("aria-orientation", "vertical"); sash.setAttribute("aria-label", "The questions' width");
  const d = (drawer = el("aside", { id: "ask-drawer", hidden: true }, sash, el("div", { className: "ask-head" }, head, el("span", { className: "grow" }), x), list));
  d.setAttribute("aria-label", "The agent's questions");
  // (the Escape that hides it doesn't also stop the turn)
  d.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); hide(); composer.focus(); } });
  // (a press on a button takes no caret from the words being written: they would be drawn, perhaps at another height, and
  //  the button be gone from under the pointer before its release)
  d.addEventListener("mousedown", (e) => { if ((e.target as Element).closest?.("button")) e.preventDefault(); });
  const main = $("main");
  const keepWidth = () => { try { localStorage.setItem(WIDTH, String(Math.round(width))); } catch {} };
  sash.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault(); sash.setPointerCapture(e.pointerId); document.body.classList.add("sb-dragging");
    const right = main.getBoundingClientRect().right, moved = (m: PointerEvent) => { width = Math.min(W.max, Math.max(W.min, right - m.clientX)); place(); };
    const end = () => { sash.removeEventListener("pointermove", moved); sash.removeEventListener("lostpointercapture", end); document.body.classList.remove("sb-dragging"); keepWidth(); };
    sash.addEventListener("pointermove", moved); sash.addEventListener("lostpointercapture", end);
  });
  sash.addEventListener("dblclick", () => { width = W.def; place(); keepWidth(); });
  sash.addEventListener("keydown", (e) => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault(); width = Math.min(W.max, Math.max(W.min, width + (e.key === "ArrowLeft" ? 16 : -16))); place(); keepWidth(); });
  $(".composer-wrap").before(d);
  const see = new ResizeObserver(place);
  see.observe(main); see.observe($(".top"));
  return d;
}
/** Beside the log where the chat keeps a readable width, else between it and the message box. */
function place() {
  const main = $("main"), on = !!drawer && !drawer.hidden, r = main.getBoundingClientRect(), side = on && r.width >= W.min + W.chat;
  main.classList.toggle("asks-side", side);
  main.classList.toggle("asks-below", on && !side);
  if (!side) return;
  main.style.setProperty("--ask-w", `${Math.round(Math.min(width, r.width - W.chat))}px`);
  main.style.setProperty("--ask-top", `${Math.round($(".top").getBoundingClientRect().bottom - r.top)}px`);
}
/** What was typed or taken out a moment ago, kept now; and what this tab has words for, by chat and question. */
export function keepAnswers(): string[] {
  for (const b of boxes.values()) if (b.timer) keep(b, true);
  return [...boxes.values()].filter((b) => b.editor.value.trim()).map((b) => b.key);
}
/** The answers begun and not sent, by chat and question, every tab's: the person's own words in each, as they were typed ("": only choices). */
export function answersKept(): Map<string, string> {
  return new Map(Object.entries(kept()).filter(([, k]) => { const t = answerText(k.picks, k.text); return !!t && !(k.sent?.went && !k.sent.lost && k.sent.text === t); }).map(([key, k]) => [key, k.text.trim() && k.text]));
}
export function hide() {
  // (what was typed or taken out a moment ago is kept first: the bar goes by what's kept, and nothing may draw it again soon)
  for (const b of boxes.values()) if (b.timer) keep(b, true);
  opened.delete(shownFor || state.current); A?.redraw();
}

/** The questions of the chat shown, its drawer opened, at `question` if it's given. */
export function show(chat: string, question?: string) {
  if (!A || chat !== state.current || fileMode) return;
  opened.add(chat);
  A.redraw();
  const l = [...boxes.values()].filter((b) => b.chat === chat), b = l.find((x) => x.q.id === question) ?? l[0];
  if (!b) return;
  b.el.scrollIntoView({ block: "nearest" });
  // (on a touch screen the keyboard would cover what's being read)
  if (!matchMedia("(pointer: coarse)").matches) b.editor.focus();
}

/** chats whose questions are being asked for whole: till when not to ask again */
const asked = new Map<string, number>();
/** Words this browser has for the chat's questions that aren't open any more, and weren't sent. */
const orphans = (chat: string, open: ShortQuestion[], all = kept()): [string, Kept][] =>
  Object.entries(all).filter(([k, v]) => k.startsWith(`${chat}/`) && !open.some((q) => keyOf(chat, q.id) === k) && !done.has(k) && !moved.has(k) && arrived(chat, answerText(v.picks, v.text), v.sent) === false);

/** Whether something has been so for a few seconds (asked at each drawing): a chat's list, its events and the kept words
 *  don't change all at once. */
const STEADY_MS = 3000, since = new Map<string, number>();
function steady(what: string, so: boolean): boolean {
  const t = since.get(what);
  if (!so) { since.delete(what); return false; }
  if (t === undefined) { since.set(what, Date.now()); setTimeout(sync, STEADY_MS + 50); return false; }
  if (Date.now() - t < STEADY_MS) return false;
  since.delete(what);
  return true;
}
/** The answers the chat's host took, once nothing runs or waits there: their agent has them, and they go from what's kept;
 *  or its question is open again, as its turn was stopped first, and its box says so (it takes that from what's kept).
 *  Of every chat with words kept, the one shown or not: one left at once has its answers settled too. */
function settle(chat: string, open: ShortQuestion[]) {
  const idle = A!.idle(chat);
  for (const [k, v] of Object.entries(kept())) {
    if (!v.sent || v.sent.lost || !k.startsWith(`${chat}/`)) continue;
    const there = idle && !!A!.has(chat, v.sent.id), asks = open.some((q) => keyOf(chat, q.id) === k);
    if (steady(`lost ${k}`, there && asks && !boxes.get(k)?.busy)) put(k, { ...v, sent: { ...v.sent, lost: true } });
    if (steady(`had ${k}`, there && !asks && !boxes.has(k) && v.sent.text === answerText(v.picks, v.text))) put(k, null);
  }
}

/** Draw the drawer for the chat shown: called whenever the chat, its host's list or what's shown changes. */
export function sync() {
  if (!A) return;
  // (a drawer left open on questions since closed doesn't open on later ones)
  for (const c of opened) if (c !== state.current && !openOf(c).length) opened.delete(c);
  const chat = state.current, here = !fileMode && !!A.who(chat), open = here ? openOf(chat) : [];
  for (const c of new Set(Object.keys(kept()).map((k) => k.slice(0, k.lastIndexOf("/"))))) if (A.who(c)) settle(c, c === chat && here ? open : openOf(c));
  // (words for one that's closed: sent after all, they go; else they stay in a box of their own)
  if (here) for (const b of [...boxes.values()].filter((x) => x.chat === chat && !x.busy)) {
    const q = open.find((x) => x.id === b.q.id), k = kept()[b.key] as Kept | undefined;
    b.closed = !q;
    if (q && !b.whole && b.q.text !== q.text) b.q = q;
    // (what another tab wrote for it since, or took out, unless there are words here on their way to being kept)
    if (!b.timer && !b.unkept && JSON.stringify(k ?? null) !== b.was) b.load(k);
    if (!b.closed) continue;
    // (it went, or there's nothing in it, or what another tab let go since: the box alone, never what that tab keeps)
    if (arrived(chat, textOf(b), b.sent) || (!textOf(b) && !b.el.contains(document.activeElement)) || (!b.mine && !k)) drop(b, true);
  }
  const want = here && opened.has(chat), all = want ? kept() : {}, left = want ? orphans(chat, open, all) : [];
  if (!want || (!open.length && !left.length && ![...boxes.values()].some((b) => b.chat === chat))) {
    if (here && !open.length) opened.delete(chat);
    shownFor = "";
    if (drawer && !drawer.hidden) { drawer.hidden = true; place(); }
    return;
  }
  const d = mount();
  for (const q of open) if (!boxes.has(keyOf(chat, q.id))) boxes.set(keyOf(chat, q.id), make(chat, q, false));
  for (const [k, v] of left) if (!boxes.has(k)) { const b = make(chat, { id: k.slice(chat.length + 1), text: v.asked, at: 0 }, false); b.closed = true; boxes.set(k, b); }
  // (in the order asked, one closed in its place)
  const its = [...boxes.values()].filter((b) => b.chat === chat).sort((a, b) => Number(a.q.id.slice(1)) - Number(b.q.id.slice(1)));
  for (const b of its) b.draw();
  // (the boxes stay where they are unless their order changed: one moved would lose the caret)
  const els = its.map((b) => b.el);
  if (els.length !== list.children.length || els.some((e, i) => list.children[i] !== e)) {
    for (const e of [...list.children]) if (!els.includes(e as HTMLElement)) e.remove();
    els.forEach((e, i) => { if (list.children[i] !== e) list.insertBefore(e, list.children[i] ?? null); });
  }
  // (the line of the first question: under its box)
  const tell = offer(open[0] ? keyOf(chat, open[0].id) : ""), was = d.querySelector(".ask-desk");
  if (was && was !== tell) was.remove();
  if (tell && !tell.isConnected && !tell.hidden) d.append(tell);
  const who = A.who(chat)!, n = open.length;
  head.textContent = n ? `${who.agent} asks${n > 1 ? ` ${n} questions` : ""}` : "Not sent";
  if (d.hidden || shownFor !== chat) { d.hidden = false; shownFor = chat; place(); }
  void ask(chat, open);
}
/** The questions whole (the list has them cut), for the boxes that haven't them; again in a while if that failed. */
const ASK_MS = 3000;
async function ask(chat: string, open: ShortQuestion[]) {
  if ((asked.get(chat) ?? 0) > Date.now() || open.every((q) => boxes.get(keyOf(chat, q.id))?.whole)) return;
  asked.set(chat, Infinity);
  const r = await A!.whole(chat).catch((e) => ({ failed: String((e as Error)?.message ?? e) }));
  if (Array.isArray(r)) for (const q of r) { const b = boxes.get(keyOf(chat, q.id)); if (b && !b.whole) { b.q = q; b.whole = true; b.draw(); } }
  asked.set(chat, Date.now() + ASK_MS);
  setTimeout(sync, ASK_MS + 50);
}

/** The bar over the message box: that the agent asks, while the drawer isn't shown. */
export function bar(chat: string): { text: string; button: string } | null {
  if (!A || (opened.has(chat) && shownFor === chat)) return null;
  const open = openOf(chat), who = A.who(chat);
  if (!who) return null;
  if (open.length) return { text: `${who.agent} asks${open.length > 1 ? ` ${open.length} questions` : ""}: ${inShort(open[0])}`, button: "Answer" };
  return orphans(chat, open).length || [...boxes.values()].some((b) => b.chat === chat && b.closed && textOf(b)) ? { text: "An answer you wrote here wasn't sent: its question was answered or dismissed elsewhere, or the agent took it back.", button: "Show" } : null;
}

/** The words written for the chat's questions and not sent: in its boxes, and those kept that have none. */
export function answersIn(chat: string): string[] {
  const its = [...boxes.values()].filter((b) => b.chat === chat), of = (text: string, sent?: Sent) => (A && arrived(chat, text, sent) ? "" : text);
  return [...its.map((b) => of(textOf(b), b.sent)), ...Object.entries(kept()).filter(([k]) => k.startsWith(`${chat}/`) && !boxes.has(k) && !moved.has(k)).map(([, v]) => of(answerText(v.picks, v.text), v.sent))].filter(Boolean);
}
/** What's typed in its boxes a moment ago is written down now: the chat is about to go from this page. */
export function writeAnswers(chat: string) { for (const b of boxes.values()) if (b.chat === chat && b.timer) keep(b, true); }
/** A chat goes from this page: its boxes too. `forever`: what's kept as well. */
export function forgetAnswers(chat: string, forever = false) {
  for (const b of [...boxes.values()].filter((x) => x.chat === chat)) { clearTimeout(b.timer); b.late.length = 0; boxes.delete(b.key); b.el.remove(); }
  opened.delete(chat); asked.delete(chat);
  if (forever) for (const k of Object.keys(kept())) if (k.startsWith(`${chat}/`)) put(k, null);
}

export function mountQuestions(a: Asker) {
  hooks.entryNode.push((node, _, e) => { if (e.kind === "turn") stillMarked(node, e.turn_id); });
  A = a;
  setInterval(() => { for (const e of document.querySelectorAll<HTMLElement>(".ask-ago[data-at]")) { const t = ago(Number(e.dataset.at)); if (e.textContent !== t) e.textContent = t; } }, 30_000);
  // (another tab wrote for one, sent it or let it go)
  window.addEventListener("storage", (e) => { if (e.key === HOST_ANSWERS || e.key === null) A?.redraw(); });
  // (the page goes a moment after a key: that key's words too)
  for (const t of ["pagehide", KEEP_TYPED]) window.addEventListener(t, () => { for (const b of boxes.values()) if (b.timer) keep(b, true); });
}
