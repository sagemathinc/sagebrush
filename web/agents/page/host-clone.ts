// Cloning an agent on one of the person's hosts (host/src/verbs/clone.ts), the page's side:
//   - an agent asked for a clone: a card over its chat's message box till the person decides. The host says every fact
//     on it; the agent's own words are quoted, apart. One line of facts; what would reach beyond the agent that asks
//     (a tag it hasn't, the end of another agent's chat, a clone that may do more than it may) stands under it, not
//     ticked, and goes in only if the person ticks it (with the last, there's no approving without); the rest is behind Details. Approving names the request's sha256 as the host gave it with what's shown:
//     anything different since, and the host makes nothing. Whom its tags reach isn't part of that, so the request is
//     asked for once more as the person presses: if it isn't what the card shows, it's shown anew, and nothing is approved.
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
    id: v.id, sha: v.sha, reason: typeof v.reason === "string" ? v.reason.replace(/[^\P{C}\n]/gu, " ").trim().slice(0, 1000) : "", expires: Number(v.expires) || 0, requester,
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
/** the cards drawn, by request: what's ticked on one stays while it's the same request */
const cards = new Map<string, { host: string; chat: string; as: string; el: HTMLElement }>();
/** when a card last came, went or was drawn anew: a press meant for what was there before decides nothing */
let moved = 0;
const shift = () => { moved = Date.now(); };
/** (they move too as one of them opens or closes, or the message box under them grows) */
const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(shift);
/** why the host refused, by request: said on its card, and on the one drawn in its place */
const refusals = new Map<string, string>();
const refusal = (id: string, why: string) => { refusals.set(id, why); const n = cards.get(id)?.el.querySelector(".clq-note"); if (n) n.textContent = why; };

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
  return () => { link.notify.delete(told); link.state.delete(opened); hosts.delete(id); clearTimeout(h.retry); h.n++; for (const [k, c] of cards) if (c.host === id) { c.el.remove(); cards.delete(k); refusals.delete(k); } draw(); };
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
  for (const [id, h] of hosts) for (const w of h.waiting) {
    if (w.chat !== chat || !isIts(id, chat)) continue;
    if (again || !h.tried.has(w.id)) void get(id, h, w);
    const q = h.whole.get(w.id);
    if (!q) continue;
    const as = JSON.stringify(q), had = cards.get(w.id);
    if (had?.as !== as) cards.set(w.id, { host: id, chat, as, el: card(id, h, w, q) });
    l.push(cards.get(w.id)!.el);
  }
  for (const [k, c] of cards) if (![...hosts.values()].some((h) => h.waiting.some((w) => w.id === k))) { cards.delete(k); refusals.delete(k); }
  let box = document.getElementById("host-clones");
  if (!l.length) { if (box) { box.remove(); sizes?.disconnect(); shift(); } return; }
  if (!box) { box = el("div", { id: "host-clones", onscroll: shift }); document.querySelector(".composer-wrap")?.prepend(box); }
  if (box.children.length === l.length && l.every((x, i) => box!.children[i] === x)) return;
  box.replaceChildren(...l);
  sizes?.disconnect();
  for (const x of [box.parentElement, box, ...l]) if (x) sizes?.observe(x);
  shift();
}

function card(id: string, h: Its, w: Waiting, q: Request): HTMLElement {
  const s = q.source, own = s.conversation === q.requester.conversation, host = A?.of(w.chat)?.record.name ?? "its computer";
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
  const rows: [string, Said][] = [
    ["Asked by", [`${called(q.requester)}${q.requester.handle ? `, "${q.requester.title}"` : ""}, ${inWords(q.requester.tags) || "tags none"}; ${does(q.requester)}, in `, place(q.requester.folder)]],
    ["Clones", `${called(s)}${s.handle ? `, "${s.title}"` : ""}, ${inWords(s.tags) || "tags none"}`],
    ["Agent", AGENT_NAMES[s.agent]], ["Model", s.model ? `${model}${model !== s.model ? ` (${s.model})` : ""}` : model ? `${model} (its default)` : "its default"], ["Thinking", s.effort || (runs?.effort ? `${runs.effort} (its default)` : "its default")], ...(s.open ? [] : [["May do", s.mode ? `${A?.mode(id, s.agent, s.mode) || "a mode this page doesn't know"} (${s.mode})` : "everything, without asking"] as [string, string]]), ...(s.held ? [["Held back", "moved to another program, it asks there first"] as [string, string]] : []), ["Folder", s.folder && [place(s.folder)]],
    ...(s.open ? Object.entries(s.open).map(([k, v]) => [`Open model: ${text(k, 40)}`, text(typeof v === "string" ? v : JSON.stringify(v), FACT_MAX)] as [string, string]) : []),
    ...q.wider.filter((t) => names(t).length > 12).map((t) => [isProject(t) ? tagTick(t) : `Has ${tagged(t)}`, names(t).join(", ")] as [string, string]),
    ["Its handle", q.handle ? `@${q.handle}` : "none"],
    ["Sensors", q.sensors === null ? "not asked for" : q.sensors.length ? q.sensors.map((x) => `${x.title} (${x.kind}, ${x.sha.slice(0, 12)})`).join("\n") : "it has none"],
    ["Not copied", "messages, watches, open questions"],
    ...q.more,
    ["Good until", q.expires ? new Date(q.expires).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : ""], ["Request", `${q.id}, ${q.sha.slice(0, 16)}`],
  ];
  const note = el("p", { className: "clq-note", textContent: refusals.get(q.id) ?? "" });
  note.setAttribute("role", "status");
  const yes = el("button", { type: "button", className: "primary", textContent: "Approve" }), no = el("button", { type: "button", textContent: "Decline" });
  const ready = () => { yes.disabled = !!free && !free.box.checked; };
  if (free) free.box.onchange = ready;
  ready();
  const decide = async (e: MouseEvent, method: "clone.approve" | "clone.decline") => {
    // (the person's own press, and one meant for this card: not a script's, not a double click's second, nor one that
    //  was on its way as the cards changed places)
    if (!e.isTrusted || e.detail > 1 || Date.now() - moved < 400) return;
    const approve = method === "clone.approve", busy = (on: boolean) => { for (const x of [yes, no, ...c.querySelectorAll("input")]) x.disabled = on; if (!on) ready(); };
    busy(true); refusals.delete(q.id); note.textContent = "";
    let r = await call(h, approve ? "clone.get" : method, { id: q.id }), sent = !approve;
    if (approve && r.result) {
      const v = (r.result as { request?: unknown }).request, now = requestOf(v);
      // (another reaches a tag of it now, say: the card anew, nothing wider ticked. Decided since: the host says how)
      if (now ? JSON.stringify(now) !== JSON.stringify(q) : isObj(v) && v.state === "waiting") {
        busy(false);
        if (now) h.whole.set(q.id, now);
        draw(!now);
        return refusal(q.id, "Not approved: it changed since it was shown here. Look again.");
      }
      sent = true;
      r = await call(h, method, { id: q.id, sha: q.sha, tags: [...tags, ...wide].filter((x) => x.box.checked).map((x) => x.t), summary: !!sum?.box.checked, sensors: !!sens?.box.checked, ...(free ? { freer: free.box.checked } : {}) });
    }
    busy(false);
    const failed = r.result ? "" : `Not ${approve ? "approved" : "declined"}: ${r.timeout ? `${host} didn't answer in time${sent ? ", so it may be: look at its chats" : ""}` : text(why(r), 300)}.`;
    const m = r.result as { conversation?: unknown; handle?: unknown; sensorsLeft?: unknown } | undefined;
    if (approve && typeof m?.conversation === "string") toast(`Cloned${m.handle ? `: @${text(m.handle, 40)}` : ""}. It waits in the list for its first message.${Number(m.sensorsLeft) ? ` ${m.sensorsLeft} of its sensors couldn't be copied.` : ""}`, 6000);
    await load(id, h);
    if (!failed) return;
    // (said on the card while it's there, else where it can be seen)
    if (h.waiting.some((x) => x.id === q.id)) { refusal(q.id, failed); } else toast(failed, 8000);
  };
  yes.onclick = (e) => void decide(e, "clone.approve"); no.onclick = (e) => void decide(e, "clone.decline");
  const dl = el("dl", {}, ...rows.filter(([, v]) => v).flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", {}, ...[v].flat())]));
  const c = el("section", { className: "clq" },
    el("p", { className: "clq-ask", textContent: `${called(q.requester)} asks to clone ${own ? "itself" : called(s)}${q.handle ? ` as @${q.handle}` : ""}` }),
    el("p", { className: "clq-why", textContent: `“${q.reason}”` }),
    el("p", { className: "clq-facts" }, ...facts.flatMap((x, i) => (i ? [" · ", x] : [x]))),
    ...(free ? [free.row] : []), ...wide.map((x) => x.row), ...(sum && !own ? [sum.row] : []),
    // (open where there's something this page has no words for)
    el("details", { open: q.more.length > 0 }, el("summary", { textContent: "Details" }), ...tags.map((x) => x.row), ...(sum && own ? [sum.row] : []), ...(sens ? [sens.row] : []), dl),
    note, el("div", { className: "clq-row" }, no, yes));
  c.dataset.clone = q.id;
  c.setAttribute("aria-label", "An agent asks for a clone");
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
