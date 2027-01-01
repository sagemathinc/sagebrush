// Cloning an agent on one of the person's hosts (host/src/verbs/clone.ts), the page's side:
//   - an agent asked for a clone: a card over its chat's message box till the person decides. The host says every fact
//     on it; the agent's own words are quoted, apart. One line of facts; what would reach beyond the agent that asks
//     (a tag it hasn't, the end of another agent's chat, a clone that may do more than it may) stands under it, not
//     ticked, and goes in only if the person ticks it (with the last, there's no approving without); the rest is behind Details. Approving names the request's sha256 as the host gave it with what's shown:
//     anything different since, and the host makes nothing. Whom its tags reach isn't part of that, so the request is
//     asked for once more as the person presses: if it isn't what the card shows, it's shown anew, and nothing is approved.
//     Several of one agent that ask for the same, but for name and reason, and for nothing beyond it, are one card, with
//     every name and reason on it: one press approves those ticked, each by its own id and sha256 as shown, once all of
//     them were in sight. One that comes later makes the card anew, and its button waits a moment.
//   - the person's own: Clone… in the ⋯ menu of a chat on a host.
// Shown only where the host has cloning on. Off, or a host from before it: no card, no menu item, and nothing else of
// the page changes.
import { calledTag } from "../project-names";
import { AGENT_NAMES, why, type AgentKind } from "../../workspace/hostlink/host-chats";
import type { HostRecord } from "../../workspace/hostlink/hosts";
import type { Reply } from "../../workspace/hostlink/host-client";
import { headFor } from "../dialog-head";
import { aboutChat } from "./chat-about";
import { toast } from "./dom";
import { hooks } from "./hooks";
import type { HostLink } from "./host-live";
import { stateMark } from "./host-state";
import { state } from "./session";

/** What this needs of the page's hosts (host-agents.ts). */
export interface Cloner {
  /** a chat's host, and its name there (null: not a chat on a host, or not made there yet) */
  of(chat: string): { record: HostRecord; link: HostLink; title: string; agent: AgentKind } | null;
  /** what a chat with these choices runs on there, by name ("": not known) */
  runs(host: string, agent: AgentKind, model?: string, effort?: string): { model: string; effort: string };
  /** a mode's name there, as its program has it ("": not known) */
  mode(host: string, agent: AgentKind, id: string): string;
  /** a clone is asked for there: what shows it once it's made, if the person is still where they were then */
  making(host: string): (chat: string) => void;
  dialog(cls: string, title: string): HTMLDialogElement;
  /** draw the chat list again */
  redraw(): void;
}
type Party = { conversation: string; title: string; handle: string; tags: string[] };
/** (`mode` "": it does everything without asking) */
type May = { agent: AgentKind; mode: string; held: boolean; folder: string };
type Request = {
  id: string; sha: string; reason: string; expires: number; requester: Party & May;
  source: Party & May & { model: string; effort: string; open: Record<string, unknown> | null };
  /** the clone may do more than the agent that asks */
  freer: boolean;
  handle: string; tags: string[]; wider: string[]; summary: boolean; sensors: { title: string; kind: string; sha: string }[] | null;
  /** whom each tag lets the clone write to now */
  reaches: Record<string, string[]>;
  /** what this page has no words of its own for: shown as it is, so that nothing is approved unseen */
  more: [string, string][];
};
type Waiting = { id: string; chat: string; at: number; text: string };
type Its = { link: HostLink; on: boolean; waiting: Waiting[]; whole: Map<string, Request>; asking: Map<string, boolean>; tried: Set<string>; n: number; retry?: ReturnType<typeof setTimeout> };

const CALL_MS = 30_000, UNKNOWN_METHOD = -32601;
/** the most of one fact that's shown: a request with a longer one isn't shown, rather than shown cut */
const FACT_MAX = 4000;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\p{C}+/gu, " ").trim().slice(0, max) : "");
/** What shows as nothing, or as a plain space, and isn't one: other white space, controls and the like, what Unicode says
 *  to draw as nothing (Hangul's fillers, variation selectors), and the blanks, fillers and joiners of single scripts */
const UNSEEN = /[^\S ]|[\p{C}\p{Default_Ignorable_Code_Point}\u2800\u2D7F\u{1107F}\u{13441}\u{13442}\u{16FE4}\u{1D159}]/u, HARD = new RegExp(`^ | $| {2}|"|${UNSEEN.source}`, "u");
/** A folder's name so that no two look the same for what can't be seen in them: with anything like that in it, in quotes
 *  and escaped. So is an accent of its own where the letter has it built in too (two folders on Linux): what's shown is
 *  always in the composed form (NFC), and what isn't in the name is escaped. (Different letters that look alike, a Latin
 *  and a Cyrillic a, are shown as they are. Cut past FACT_MAX: such a request isn't shown) */
const folderName = (v: unknown) => {
  const f = typeof v === "string" ? v : "";
  if (!HARD.test(f) && f.normalize() === f) return f;
  let s = '"';
  for (const c of f) {
    if (s.length > FACT_MAX) break;
    const as = s + (/["\\]/.test(c) ? `\\${c}` : c);
    s = UNSEEN.test(c) || as.normalize() !== as ? `${s}\\u{${c.codePointAt(0)!.toString(16)}}` : as;
  }
  return `${s}"`;
};
/** An agent's words with what can't be seen in them made visible: said as the character's number */
const plain = (v: string) => v.replace(/\r\n?/g, "\n").trim().replace(new RegExp(UNSEEN.source, "gu"), (c) => (c === "\n" ? c : `\\u{${c.codePointAt(0)!.toString(16)}}`));
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
/** A tag as the person knows it: a project by its name. */
const isProject = (t: string) => calledTag(t) !== t, tagged = (t: string) => (isProject(t) ? `the project ${calledTag(t)}` : `the tag ${t}`), tagTick = (t: string) => (isProject(t) ? `In ${tagged(t)}` : `Tag ${t}`);
const inWords = (l: string[]) => { const p = l.filter(isProject).map(calledTag), t = l.filter((x) => !isProject(x)); return [p.length && `in ${p.join(", ")}`, t.length && `tags ${t.join(", ")}`].filter(Boolean).join(", "); };
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const left = (o: Record<string, unknown>, known: string[], under = ""): [string, string][] => Object.keys(o).filter((k) => !known.includes(k)).map((k) => [text(under + k, 200), text(JSON.stringify(o[k]), FACT_MAX + 1)]);
/** The host's whole request; null if it hasn't what a person must see to decide. */
export function requestOf(v: unknown): Request | null {
  if (!isObj(v) || v.state !== "waiting" || typeof v.id !== "string" || !/^[0-9a-f]{64}$/.test(String(v.sha)) || !isObj(v.facts)) return null;
  const f = v.facts, party = (p: Record<string, any>): Party => ({ conversation: String(p.conversation), title: text(p.title, 200), handle: text(p.handle, 40), tags: list(p.tags) });
  if (!isObj(f.requester) || !isObj(f.source) || !Array.isArray(f.tags) || ![f.requester, f.source].every((x) => Object.hasOwn(AGENT_NAMES, String(x.agent))) || typeof f.freer !== "boolean" || (f.sensors !== null && !(Array.isArray(f.sensors) && f.sensors.every(isObj)))) return null;
  const may = (p: Record<string, any>): May => ({ agent: p.agent, mode: text(p.mode, 64), held: p.held === true, folder: folderName(p.folder) });
  const requester = { ...party(f.requester), ...may(f.requester) }, tags = list(f.tags), P = ["conversation", "title", "handle", "tags", "agent", "mode", "held", "folder"];
  const open = isObj(f.source.open) ? f.source.open : null, sensors = f.sensors as Record<string, unknown>[] | null;
  const more = [...left(f, ["requester", "source", "freer", "handle", "tags", "summary", "sensors"]), ...left(f.source, [...P, "model", "effort", "open"], "clones: "), ...left(f.requester, P, "asked by: "),
    ...(sensors ?? []).flatMap((x) => left(x, ["title", "kind", "sha"], `sensor ${text(x.title, 100)}: `))];
  if ([...more, ...left(open ?? {}, [])].some(([, x]) => x.length > FACT_MAX) || [f.requester, f.source].some((x) => folderName(x.folder).length > FACT_MAX)) return null;
  return {
    id: v.id, sha: v.sha, reason: typeof v.reason === "string" ? plain(v.reason.length > 1000 ? `${v.reason.slice(0, 1000)}…` : v.reason) : "", expires: Number(v.expires) || 0, requester,
    source: { ...party(f.source), ...may(f.source), model: text(f.source.model, 100), effort: text(f.source.effort, 40), open }, freer: f.freer,
    // (by both: what the host marked, and what the tags themselves say)
    handle: text(f.handle, 40), tags, wider: tags.filter((t) => list(v.wider).includes(t) || !requester.tags.includes(t)), summary: f.summary === true,
    sensors: sensors && sensors.map((s) => ({ title: text(s.title, 100), kind: text(s.kind, 30), sha: text(s.sha, 64) })),
    reaches: isObj(v.reaches) ? Object.fromEntries(Object.entries(v.reaches).map(([k, x]) => [k, list(x).map((h) => text(h, 40)).sort()])) : {},
    more,
  };
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const called = (p: Party) => (p.handle ? `@${p.handle}` : `"${p.title || "New chat"}"`);
/** Hebrew, Arabic and the other scripts written from right to left (the blocks Unicode's bidi rules keep for them) */
const RTL = "\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFF\\u{10800}-\\u{10FFF}\\u{1E800}-\\u{1EFFF}", RTL_WORD = `(?=[${RTL}])\\p{L}(?:(?=[${RTL}])\\p{L}|\\p{M})*`;
const RTL_RUN = new RegExp(`(${RTL_WORD}(?: ${RTL_WORD})*|(?!\\p{M})[${RTL}]\\p{M}*)`, "u");
/** A folder's name drawn in the order it's written: a browser moves digits and signs beside such a word to its other side,
 *  so that an alef and a 1 look the same whichever is first. Each run of those words stands on its own, so nothing beside
 *  it moves; the words are drawn as ever, and what's copied is the name, with nothing added */
const place = (name: string) => el("bdi", { dir: "ltr" }, ...name.split(RTL_RUN).map((x, i) => (i % 2 ? el("bdi", {}, x) : x)));
type Said = string | (Node | string)[];
const tick = (label: string, checked: boolean, about: Said = "") => { const box = el("input", { type: "checkbox", checked }); return { box, row: el("label", { className: "clq-tick" }, box, el("span", {}, label, ...(about ? [el("small", {}, ...[about].flat())] : []))) }; };

let A: Cloner | null = null;
const hosts = new Map<string, Its>();
type Card = { host: string; chat: string; ids: string[]; as: string; el: HTMLElement };
/** the cards drawn, by their requests: what's ticked on one stays while they're the same */
const cards = new Map<string, Card>();
/** those of several being decided: each stays as it is till all of its requests have their answer */
const held = new Set<Card>();
/** when a card last came, went or was drawn anew: a press meant for what was there before decides nothing */
let moved = 0;
const shift = () => { moved = Date.now(); };
/** (they move too as one of them opens or closes, or the message box under them grows) */
const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(shift);
/** why the host refused, by request: said on its card, and on the one drawn in its place */
const refusals = new Map<string, string>();
const refusal = (id: string, why: string) => { refusals.set(id, why); for (const c of cards.values()) if (c.ids.includes(id)) c.el.dispatchEvent(new Event("refused")); };

/** what the person took a tick off, by request (its id and its sum): off on every card drawn for it after, too */
const offs = new Map<string, Set<string>>();
const offKey = (q: Request) => `${q.id} ${q.sha}`;
const setOff = (qs: Request[], what: string, off: boolean) => { for (const q of qs) { const k = offKey(q), l = offs.get(k) ?? new Set(); if (off) l.add(what); else l.delete(what); if (l.size) offs.set(k, l); else offs.delete(k); } };
/** A box that comes ticked, unless the person took that tick off for one of these: then for all of them, a new one among them. */
const keepsOff = (box: HTMLInputElement, qs: Request[], what: string) => {
  if (!box.checked) return;
  if (qs.some((q) => offs.get(offKey(q))?.has(what))) { box.checked = false; setOff(qs, what, true); }
  box.addEventListener("change", () => setOff(qs, what, !box.checked));
};

/** A host's requests are only ever for its own chats, whatever it says. */
const isIts = (host: string, chat: string) => A?.of(chat)?.record.id === host;
/** What the person can decide in a chat, for the chat list. */
export const clonesWaiting = (chat: string): { text: string; at: number }[] => [...hosts].flatMap(([id, h]) => h.waiting.filter((w) => w.chat === chat && isIts(id, chat)).map((w) => ({ text: w.text, at: w.at })));

/** A host the page has: asked what waits there as it connects and whenever it says something changed. */
export function cloneHost(id: string, link: HostLink): () => void {
  const h: Its = { link, on: false, waiting: [], whole: new Map(), asking: new Map(), tried: new Set(), n: 0 };
  const told = (m: string) => { if (m === "clone.changed") void load(id, h); }, opened = () => { if (link.client) void load(id, h); else draw(); };
  hosts.set(id, h);
  link.notify.add(told); link.state.add(opened);
  opened();
  return () => { link.notify.delete(told); link.state.delete(opened); hosts.delete(id); clearTimeout(h.retry); h.n++; for (const c of held) if (c.host === id) held.delete(c); for (const [k, c] of cards) if (c.host === id) { c.el.remove(); cards.delete(k); for (const x of c.ids) refusals.delete(x); } draw(); };
}
const call = (h: Its, m: string, p: unknown): Promise<Reply> => (h.link.client ? h.link.client.call(m, p, CALL_MS) : Promise.resolve({ closed: { code: 1006, reason: h.link.down ?? "not connected" } }));

async function load(id: string, h: Its) {
  const n = ++h.n, r = await call(h, "clone.list", {});
  if (n !== h.n || hosts.get(id) !== h) return;
  // (refused: off there, or a host from before it. No answer: as it was, and asked again as it connects)
  if (r.error) { h.on = false; h.waiting = []; }
  else if (r.result) {
    const l = (r.result as { requests?: unknown }).requests;
    h.on = Array.isArray(l);
    h.waiting = (Array.isArray(l) ? l : []).filter((x) => isObj(x) && x.state === "waiting" && typeof x.id === "string" && isObj(x.facts?.requester) && isObj(x.facts?.source)).slice(0, 200)
      .map((x) => { const s = x.facts.source, q = x.facts.requester; return { id: x.id, chat: String(q.conversation), at: Number(x.at) || 0, text: `Clone ${s.conversation === q.conversation ? "itself" : called({ ...s, title: text(s.title, 60), handle: text(s.handle, 40) } as Party)}${x.facts.handle ? ` as @${text(x.facts.handle, 40)}` : ""}?` }; });
  } else return;
  for (const k of [...h.whole.keys()]) if (!h.waiting.some((w) => w.id === k)) h.whole.delete(k);
  A?.redraw();
  draw(true);
}
/** One request whole, for its card. Asked once, and again only as something changes: one asked for again while it's on
 *  its way goes once more after. With no answer, a little later: once for the host, however many had none. */
async function get(id: string, h: Its, w: Waiting): Promise<void> {
  if (h.asking.has(w.id)) { h.asking.set(w.id, true); return; }
  h.asking.set(w.id, false); h.tried.add(w.id);
  const r = await call(h, "clone.get", { id: w.id }), once = h.asking.get(w.id);
  h.asking.delete(w.id);
  if (hosts.get(id) !== h || !h.waiting.some((x) => x.id === w.id)) return;
  if (once) return get(id, h, w);
  if (!r.result) { if (h.link.client) h.retry ??= setTimeout(() => { h.retry = undefined; if (hosts.get(id) === h && h.link.client) void load(id, h); }, 10_000); return; }
  const v = (r.result as { request?: unknown } | undefined)?.request, q = requestOf(v);
  if (q) h.whole.set(w.id, q);
  // (decided or void meanwhile: the host says so to every client too)
  else if (isObj(v) && v.state !== "waiting") h.waiting = h.waiting.filter((x) => x.id !== w.id);
  else { toast(`A clone request on ${A?.of(w.chat)?.record.name ?? "its computer"} can't be shown by this page: reload the page.`, 8000); h.waiting = h.waiting.filter((x) => x.id !== w.id); }
  if (!q) A?.redraw();
  draw();
}

let shownFor = "";
/** The cards of the chat shown. `again`: ask for each once more (something changed, or the chat was just shown). */
function draw(again = false) {
  const chat = state.current, l: HTMLElement[] = [];
  if (chat !== shownFor) { shownFor = chat; again = true; }
  const own = [...held].filter((c) => c.chat === chat);
  l.push(...own.map((c) => c.el));
  for (const [id, h] of hosts) {
    // (those that ask for the same stand together, where the first of them came)
    const alike = new Map<string, Request[]>();
    for (const w of h.waiting) {
      if (w.chat !== chat || !isIts(id, chat)) continue;
      if (again || !h.tried.has(w.id)) void get(id, h, w);
      const q = h.whole.get(w.id);
      if (!q || own.some((c) => c.ids.includes(w.id))) continue;
      const k = sameAs(q) ?? w.id;
      alike.set(k, [...(alike.get(k) ?? []), q]);
    }
    for (const qs of alike.values()) {
      const ids = qs.map((q) => q.id), k = ids.join(" "), as = JSON.stringify(qs);
      if (cards.get(k)?.as !== as) { const c: Card = { host: id, chat, ids, as, el: null! }; c.el = card(id, h, c, qs); cards.set(k, c); }
      l.push(cards.get(k)!.el);
    }
  }
  const waits = new Set([...hosts.values()].flatMap((h) => h.waiting.map((w) => w.id)));
  for (const [k, c] of cards) if (!held.has(c) && !c.ids.every((x) => waits.has(x))) cards.delete(k);
  for (const x of refusals.keys()) if (!waits.has(x)) refusals.delete(x);
  let box = document.getElementById("host-clones");
  if (!l.length) { if (box) { box.remove(); sizes?.disconnect(); shift(); } return; }
  if (!box) { box = el("div", { id: "host-clones", onscroll: shift }); document.querySelector(".composer-wrap")?.prepend(box); }
  if (box.children.length === l.length && l.every((x, i) => box!.children[i] === x)) return;
  box.replaceChildren(...l);
  sizes?.disconnect();
  for (const x of [box.parentElement, box, ...l]) if (x) sizes?.observe(x);
  shift();
}

const itself = (q: Request) => q.source.conversation === q.requester.conversation;
/** What a request asks for but for its name, its reason and its time: those with the same may be decided together. Null for
 *  one with something the person must tick, or see, for itself. */
const sameAs = ({ id: _i, sha: _s, reason: _r, handle: _h, expires: _e, ...q }: Request): string | null => (q.freer || q.wider.length || q.more.length || (q.summary && q.source.conversation !== q.requester.conversation) ? null : JSON.stringify(q));
const nameOf = (q: Request) => (q.handle ? `@${q.handle}` : "without a name");

/** The card of one request, or of several that ask for the same (sameAs). */
function card(id: string, h: Its, me: Card, qs: Request[]): HTMLElement {
  const q = qs[0], many = qs.length > 1, s = q.source, own = itself(q), host = A?.of(me.chat)?.record.name ?? "its computer";
  const runs = A?.runs(id, s.agent, s.model || undefined, s.effort || undefined), model = runs?.model || s.model || "", tools = s.open ? list(s.open.tools) : [];
  const near = q.tags.filter((t) => !q.wider.includes(t));
  // (none: said in words, or it would look like nothing to say)
  const does = (x: May) => (!x.mode ? "does everything without asking" : `may do: ${A?.mode(id, x.agent, x.mode) || x.mode}`);
  const its = s.open ? (tools.length ? `may use ${tools.join(", ")}` : "no tools") : does(s);
  const facts = [`${AGENT_NAMES[s.agent]}${model ? `, ${model}` : ""}`, its, s.folder && place(s.folder), near.length ? inWords(near) : q.wider.length ? "" : "no tags"].filter(Boolean);
  const names = (t: string) => (q.reaches[t] ?? []).map((x) => `@${x}`);
  // (what goes beyond the agent that asks: said in full, and not ticked)
  const wide = q.wider.map((t) => { const to = names(t); return { t, ...tick(`Also ${tagged(t)}`, false, `${called(q.requester)} ${isProject(t) ? "isn't in it" : "hasn't it"}. The clone could write to ${to.length ? to.slice(0, 12).join(", ") + (to.length > 12 ? ` and ${to.length - 12} more (all in Details),` : "") + " and " : ""}any agent given it later, and read and write the memory of ${calledTag(t)}.`) }; });
  const free = q.freer ? tick(`It may do more than ${called(q.requester)}`, false, [`The clone: ${its}, in `, place(s.folder), `. ${called(q.requester)}: ${does(q.requester)}, in `, place(q.requester.folder), ". Without this it can't be approved."]) : null;
  const sum = q.summary ? tick(own ? "Start it with the end of this chat" : `Also give it the end of the chat ${called(s)}`, own, own ? "" : `${called(q.requester)} asked for this. It could ask the clone about it.`) : null;
  const tags = near.map((t) => ({ t, ...tick(tagTick(t), true, names(t).length ? `writes to ${names(t).join(", ")}` : "") }));
  const sens = q.sensors?.length ? tick(`Copy its ${q.sensors.length === 1 ? "sensor" : `${q.sensors.length} sensors`}`, true, "Each asks for your approval again.") : null;
  for (const x of tags) keepsOff(x.box, qs, `tag ${x.t}`);
  if (sum) keepsOff(sum.box, qs, "summary");
  if (sens) keepsOff(sens.box, qs, "sensors");
  const rows: [string, Said][] = [
    ["Asked by", [`${called(q.requester)}${q.requester.handle ? `, "${q.requester.title}"` : ""}, ${inWords(q.requester.tags) || "tags none"}; ${does(q.requester)}, in `, place(q.requester.folder)]],
    ["Clones", `${called(s)}${s.handle ? `, "${s.title}"` : ""}, ${inWords(s.tags) || "tags none"}`],
    ["Agent", AGENT_NAMES[s.agent]], ["Model", s.model ? `${model}${model !== s.model ? ` (${s.model})` : ""}` : model ? `${model} (its default)` : "its default"], ["Thinking", s.effort || (runs?.effort ? `${runs.effort} (its default)` : "its default")], ...(s.open ? [] : [["May do", s.mode ? `${A?.mode(id, s.agent, s.mode) || "a mode this page doesn't know"} (${s.mode})` : "everything, without asking"] as [string, string]]), ...(s.held ? [["Held back", "moved to another program, it asks there first"] as [string, string]] : []), ["Folder", s.folder && [place(s.folder)]],
    ...(s.open ? Object.entries(s.open).map(([k, v]) => [`Open model: ${text(k, 40)}`, text(typeof v === "string" ? v : JSON.stringify(v), FACT_MAX)] as [string, string]) : []),
    ...q.wider.filter((t) => names(t).length > 12).map((t) => [isProject(t) ? tagTick(t) : `Has ${tagged(t)}`, names(t).join(", ")] as [string, string]),
    ...(many ? [] : [["Its handle", q.handle ? `@${q.handle}` : "none"] as [string, string]]),
    ["Sensors", q.sensors === null ? "not asked for" : q.sensors.length ? q.sensors.map((x) => `${x.title} (${x.kind}, ${x.sha.slice(0, 12)})`).join("\n") : "it has none"],
    ["Not copied", "messages, watches, open questions"],
    ...q.more,
    ["Good until", qs.every((x) => x.expires) ? new Date(Math.min(...qs.map((x) => x.expires))).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : ""], [many ? "Requests" : "Request", qs.map((x) => `${x.id}, ${x.sha.slice(0, 16)}`).join("\n")],
  ];
  const each = many ? qs.map((x) => {
    const box = el("input", { type: "checkbox", checked: true }), out = el("button", { type: "button", className: "clq-out", textContent: "×", title: `Decline this one: ${nameOf(x)}` });
    keepsOff(box, [x], "it");
    out.setAttribute("aria-label", out.title);
    return { q: x, box, out, row: el("div", { className: "clq-one" }, el("label", {}, box, el("span", {}, el("b", { textContent: nameOf(x) }), " ", el("bdi", { textContent: x.reason }))), out) };
  }) : [];
  // (no Approve before the last one was in sight: all of them at once, or scrolled to; and a card just drawn waits a moment)
  const rest = el("div", { className: "clq-scroll" }, ...each.map((x) => x.row)), born = performance.now();
  let whole = !many;
  const look = () => { const e = each.at(-1)?.row; if (whole || !e?.isConnected || !rest.clientHeight || e.getBoundingClientRect().bottom > rest.getBoundingClientRect().bottom + 2) return; whole = true; ready(); };
  const note = el("p", { className: "clq-note" });
  note.setAttribute("role", "status");
  const yes = el("button", { type: "button", className: "primary", textContent: "Approve" }), no = el("button", { type: "button", textContent: "Decline" });
  let busied = false;
  const ready = () => {
    yes.disabled = !!free && !free.box.checked;
    if (!many) return;
    const n = each.filter((x) => x.box.checked).length, which = n === qs.length ? `all ${n}` : String(n);
    yes.textContent = `Approve ${which}`; no.textContent = `Decline ${which}`;
    if (!whole) yes.textContent = "Show the rest";
    yes.disabled = no.disabled = !n || busied || performance.now() - born < 1000;
  };
  for (const x of [...(free ? [free] : []), ...each]) x.box.onchange = ready;
  ready();
  if (many) { setTimeout(ready, 1050); rest.onscroll = look; if (typeof ResizeObserver !== "undefined") new ResizeObserver(look).observe(rest); }
  const why0 = () => { note.textContent = qs.filter((x) => refusals.has(x.id)).map((x) => (many ? `${nameOf(x)}: ` : "") + refusals.get(x.id)).join("\n"); };
  why0();
  const decide = async (e: MouseEvent, method: "clone.approve" | "clone.decline", only?: Request) => {
    // (the person's own press, and one meant for this card: not a script's, not a double click's second, nor one that
    //  was on its way as the cards changed places)
    if (!e.isTrusted || e.detail > 1 || Date.now() - moved < 400) return;
    const approve = method === "clone.approve", those = only ? [only] : many ? each.filter((x) => x.box.checked).map((x) => x.q) : [q];
    if (approve && !whole) { rest.scrollBy({ top: Math.max(40, rest.clientHeight - 40) }); return; }
    const busy = (on: boolean) => { busied = on; for (const x of [yes, no, ...each.map((x) => x.out), ...c.querySelectorAll("input")]) x.disabled = on; if (!on) ready(); };
    busy(true); for (const x of those) refusals.delete(x.id); why0();
    if (many) held.add(me);
    // (a clone made by this press can be written to by the next one, by the tags they share: known here, no news)
    const made: { handle: string; sensorsLeft: number }[] = [], news = (x: Request) => JSON.stringify({ ...x, reaches: Object.fromEntries(Object.entries(x.reaches).map(([t, l]) => [t, l.filter((n) => !made.some((m) => m.handle === n))])) });
    const failed: [string, string][] = [];
    for (const [i, x] of those.entries()) {
      let r = await call(h, approve ? "clone.get" : method, { id: x.id }), sent = !approve;
      if (approve && r.result) {
        const v = (r.result as { request?: unknown }).request, now = requestOf(v);
        // (another reaches a tag of it now, say: the card anew, nothing wider ticked. Decided since: the host says how)
        if (now ? news(now) !== JSON.stringify(x) : isObj(v) && v.state === "waiting") {
          if (now) h.whole.set(x.id, now);
          failed.push([x.id, "Not approved: it changed since it was shown here. Look again."]);
          if (many) continue;
          busy(false); draw(!now);
          return refusal(...failed[0]);
        }
        sent = true;
        r = await call(h, method, { id: x.id, sha: x.sha, tags: [...tags, ...wide].filter((x) => x.box.checked).map((x) => x.t), summary: !!sum?.box.checked, sensors: !!sens?.box.checked, ...(free ? { freer: free.box.checked } : {}) });
      }
      const m = r.result as { conversation?: unknown; handle?: unknown; sensorsLeft?: unknown } | undefined;
      if (approve && typeof m?.conversation === "string") made.push({ handle: text(m.handle, 40), sensorsLeft: Number(m.sensorsLeft) || 0 });
      if (r.result) continue;
      failed.push([x.id, `Not ${approve ? "approved" : "declined"}: ${r.timeout ? `${host} didn't answer in time${sent ? ", so it may be: look at its chats" : ""}` : text(why(r), 300)}.${!r.error && i < those.length - 1 ? ` ${those.length - 1 - i} more not sent.` : ""}`]);
      // (no answer: the others aren't sent after it)
      if (!r.error) break;
    }
    if (!many) busy(false);
    const left = made.reduce((n, x) => n + x.sensorsLeft, 0), called1 = made.filter((x) => x.handle).map((x) => `@${x.handle}`).join(", ");
    if (made.length) toast(`${many ? `${made.length}${made.length < those.length ? ` of ${those.length}` : ""} cloned` : "Cloned"}${called1 && `: ${called1}`}. ${made.length > 1 ? "They wait" : "It waits"} in the list for ${made.length > 1 ? "their" : "its"} first message.${left ? ` ${left} of ${made.length > 1 ? "their" : "its"} sensors couldn't be copied.` : ""}`, 6000);
    await load(id, h);
    // (drawn anew from what waits now, not before that's known)
    if (held.delete(me)) { cards.delete(me.ids.join(" ")); draw(); }
    // (said on the card while it's there, else where it can be seen)
    for (const [x, why] of failed) if (h.waiting.some((w) => w.id === x)) refusal(x, why); else toast(why, 8000);
  };
  yes.onclick = (e) => void decide(e, "clone.approve"); no.onclick = (e) => void decide(e, "clone.decline");
  for (const x of each) x.out.onclick = (e) => void decide(e, "clone.decline", x.q);
  const dl = el("dl", {}, ...rows.filter(([, v]) => v).flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", {}, ...[v].flat())]));
  // (open where there's something this page has no words for)
  const details = el("details", { open: q.more.length > 0 }, el("summary", { textContent: "Details" }), ...tags.map((x) => x.row), ...(sum && own ? [sum.row] : []), ...(sens ? [sens.row] : []), dl);
  if (many) rest.append(details);
  const c = el("section", { className: many ? "clq clq-many" : "clq" },
    el("p", { className: "clq-ask", textContent: many ? `${called(q.requester)} asks for ${qs.length} clones of ${own ? "itself" : called(s)}` : `${called(q.requester)} asks to clone ${own ? "itself" : called(s)}${q.handle ? ` as @${q.handle}` : ""}` }),
    ...(many ? [] : [el("p", { className: "clq-why", textContent: `“${q.reason}”` })]),
    el("p", { className: "clq-facts" }, ...facts.flatMap((x, i) => (i ? [" · ", x] : [x]))),
    ...(free ? [free.row] : []), ...wide.map((x) => x.row), ...(sum && !own ? [sum.row] : []),
    many ? rest : details,
    note, el("div", { className: "clq-row" }, no, yes));
  c.addEventListener("refused", why0);
  c.dataset.clone = qs.map((x) => x.id).join(" ");
  c.setAttribute("aria-label", many ? "An agent asks for several clones" : "An agent asks for a clone");
  return c;
}

/** The person's own clone of a chat on a host. */
async function clone(chat: string) {
  const p = A?.of(chat), h = p && hosts.get(p.record.id);
  if (!A || !p || !h) return;
  const host = p.record.name;
  const d = A.dialog("host-chat-dlg", "Clone"), body = el("div", { className: "hcs" });
  headFor(d.querySelector("h3")!, "Clone", aboutChat(chat));
  const field = (label: string, x: HTMLInputElement) => el("label", { className: "hcs-row" }, el("span", { textContent: label }), x);
  const name = el("input", { type: "text", maxLength: 200, placeholder: `${p.title} (clone)` }), handle = el("input", { type: "text", maxLength: 41, placeholder: "the next free one", spellcheck: false });
  const sum = tick("Start it with the end of this chat", false, "Its last three exchanges, given with the first message."), sens = tick("Copy its sensors, if it has any", false, "Each asks for your approval again.");
  const note = el("p", { className: "clq-note" }), go = el("button", { type: "button", className: "primary", textContent: "Clone", disabled: true });
  note.setAttribute("role", "status");
  let tags: { t: string; box: HTMLInputElement; row: HTMLElement }[] = [];
  body.append(field("Title", name), sum.row, sens.row);
  d.append(el("p", { className: "muted" }, `A new chat on ${host} (`, stateMark(h.link), ") with the same agent, model and folder, and none of the messages."), body, note, el("div", { className: "row" }, el("button", { type: "button", textContent: "Cancel", onclick: () => d.close() }), go));
  d.showModal();
  name.focus();
  const said = (r: Reply) => (r.error?.code === UNKNOWN_METHOD ? `update Sagebrush on ${host} to clone agents there` : r.timeout ? `${host} didn't answer in time, so it may be there: look at its chats` : text(why(r), 300));
  // (its handle and tags, which a clone gets too: they say whom it may write to)
  const a = await call(h, "messages.list", {});
  if (!d.isConnected) return;
  if (!a.result) { note.textContent = `Its tags couldn't be read: ${said(a)}.`; return; }
  const mine = (Array.isArray((a.result as any).agents) ? (a.result as any).agents : []).find((x: any) => x?.conversation === chat);
  if (mine) {
    tags = list(mine.tags).map((t) => ({ t, ...tick(tagTick(t), true) }));
    name.closest("label")!.after(field("Name for messages", handle), ...tags.map((x) => x.row));
  }
  go.disabled = false;
  // (its tags always named: with none shown, none, though it was given some meanwhile)
  go.onclick = async () => {
    go.disabled = true; note.textContent = "";
    const made = A?.making(p.record.id);
    const r = await call(h, "clone.make", { from: chat, ...(name.value.trim() ? { title: name.value.trim() } : {}), ...(mine && handle.value.trim() ? { handle: handle.value.trim() } : {}), tags: tags.filter((x) => x.box.checked).map((x) => x.t), summary: sum.box.checked, sensors: sens.box.checked });
    go.disabled = false;
    const m = r.result as { conversation?: unknown; sensorsLeft?: unknown } | undefined;
    if (typeof m?.conversation !== "string") { note.textContent = `Not cloned: ${said(r)}.`; return; }
    if (Number(m.sensorsLeft)) toast(`${m.sensorsLeft} of its sensors couldn't be copied.`, 6000);
    if (d.isConnected) { d.close(); made?.(m.conversation); }
  };
}

export function mountClones(a: Cloner) {
  A = a;
  hooks.threadRender.push(() => draw());
  addEventListener("resize", shift);
  hooks.sideMenuItems.push({ label: "Clone…", host: true, shows: (t) => { const p = A!.of(t.id), h = p && hosts.get(p.record.id); return !!h?.on && !!h.link.client; }, run: (t) => void clone(t.id) });
}
