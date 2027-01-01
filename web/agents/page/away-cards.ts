// An agent asked to put folders of its computer away, or to bring one back (host/src/drive/away-asks.ts): a card over its chat's message box
// till the person decides, and after a yes how each folder fares. The computer says every fact on it; the agent's own words are quoted,
// apart. What needs a yes of its own is ticked by the person alone, and what may be left out isn't ticked beforehand. The yes names the
// request's sha256 as it was shown; it's asked for once more as the person presses, and if it's another by then, it's shown anew and nothing
// is approved. A computer that can't do this refuses every one of these verbs: then there's no card.
import type { HostRecord } from "../../workspace/hostlink/hosts";
import { toast } from "./dom";
import { factsNode, openRun } from "./put-away";
import { type AwayFolder, count, leftSays, type Look, type Run, runSays, SAVED_ASK, SEEING } from "./put-away-says";
import { mayRead } from "./away-browser";
import type { HostLink } from "./host-live";
import { hooks } from "./hooks";
import { state } from "./session";
import { button, el } from "./view-bits";
import { sizeText } from "../../workspace/files-tree";

type Facts = Omit<Look, "id" | "stops"> & { look: string };
type Part = { folder: string; run?: string; state?: string; waits?: string; why?: string; where?: string; at?: number; left?: Run["left"] };
export interface Asked {
  id: string; at: number; by: { conversation: string; title: string; handle: string | null }; why: string; state: string; sha?: string;
  put?: { paths: string[]; facts?: Facts[] }; room?: { folder: string; needs: number; free: number | null }[];
  back?: AwayFolder & { to: string; want?: string }; parts?: Part[]; seen?: { folder: string; files: number; bytes: number };
}
const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
/** A request with all that a person has to see; null: this page can't show it, so nobody says yes to it here. */
export function askedOf(v: unknown): Asked | null {
  if (!isObj(v) || typeof v.id !== "string" || !isObj(v.by) || typeof v.by.conversation !== "string" || typeof v.state !== "string" || typeof v.why !== "string" || isObj(v.put) === isObj(v.back)) return null;
  if (v.back && !["name", "computer", "to"].every((k) => typeof v.back[k] === "string" && v.back[k])) return null;
  if (v.state === "waiting" && v.put && !(Array.isArray(v.put.facts) && v.put.facts.length && v.put.facts.every((f: unknown) => isObj(f) && typeof f.folder === "string" && typeof f.look === "string" && [f.files, f.bytes].every(Number.isFinite) && [f.asks, f.again].every(Array.isArray) && isObj(f.out)))) return null;
  return v as unknown as Asked;
}

type Its = { record: HostRecord; link: HostLink; list: Asked[]; n: number };
const hosts = new Map<string, Its>(), cards = new Map<string, { as: string; el: HTMLElement }>(), notes = new Map<string, string>();
let isIts: (host: string, chat: string) => boolean = () => false, redraw = () => {};
/** when a card last came, went or was drawn anew: a press meant for what was there before decides nothing */
let moved = 0;
/** what the person has read of what became of one, and put aside */
const READ = "sagebrush-away-cards-read";
const read = (): string[] => { try { const l = JSON.parse(localStorage.getItem(READ) ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; } };
const asOf = (r: Asked) => `${r.id} ${(r.parts ?? []).map((p) => `${p.state}${p.waits ?? ""}`).join()}`;
/** One whose folders are on their way, or ended in a way that the person hasn't put aside yet. */
const follows = (r: Asked) => (r.state === "approved" || r.state === "starting") && !!r.parts?.length && !read().includes(asOf(r));
const shows = (r: Asked) => r.state === "looking" || r.state === "waiting" || follows(r);
const what = (r: Asked) => (r.back ? "asks to open a closed folder" : `asks to close ${count(r.put!.paths.length, "folder")}`);

/** What waits for the person in a chat, for the chat list. */
export const awayWaiting = (chat: string): { text: string; at: number }[] => [...hosts].flatMap(([id, h]) => h.list.filter((r) => r.state === "waiting" && r.by.conversation === chat && isIts(id, chat)).map((r) => ({ text: r.back ? "Open a closed folder" : `Close ${count(r.put!.paths.length, "folder")}`, at: r.at })));

const ask = async (h: Its, m: string, p: unknown): Promise<{ ok?: any; no?: string; silent?: true }> => {
  if (!h.link.client) return { silent: true };
  const r = await h.link.client.call(m, p, 30_000);
  return r.result !== undefined ? { ok: r.result } : r.error ? { no: String(r.error.message ?? "").slice(0, 300) } : { silent: true };
};
async function load(id: string, h: Its): Promise<void> {
  const n = ++h.n, r = await ask(h, "away.requests", {});
  if (n !== h.n || hosts.get(id) !== h || r.silent) return;
  const l: unknown[] = Array.isArray(r.ok?.requests) ? r.ok.requests : [];
  const all = l.map(askedOf).filter((x): x is Asked => !!x && shows(x)).slice(0, 100);
  // (one that waits, whole: with the sha that says yes to just that)
  const whole = await Promise.all(all.map(async (x) => (x.state !== "waiting" ? x : askedOf((await ask(h, "away.request", { id: x.id })).ok?.request))));
  if (n !== h.n || hosts.get(id) !== h) return;
  h.list = whole.filter((x): x is Asked => !!x && shows(x));
  redraw(); draw();
}
/** A computer that the page has: asked what waits there as it connects, and whenever it says that something changed. */
export function awayHost(record: HostRecord, link: HostLink): () => void {
  const h: Its = { record, link, list: [], n: 0 }, id = record.id;
  const told = (m: string) => { if (m === "away.changed") void load(id, h); }, opened = () => { if (link.client) void load(id, h); };
  hosts.set(id, h); link.notify.add(told); link.state.add(opened); opened();
  return () => { link.notify.delete(told); link.state.delete(opened); hosts.delete(id); h.n++; draw(); };
}

function draw() {
  const chat = state.current, l: HTMLElement[] = [], now = new Set<string>();
  for (const [id, h] of hosts) for (const r of h.list) {
    if (r.by.conversation !== chat || !isIts(id, chat)) continue;
    const key = `${id} ${r.id}`, as = JSON.stringify(r);
    now.add(key);
    if (cards.get(key)?.as !== as) cards.set(key, { as, el: card(id, h, r, key) });
    l.push(cards.get(key)!.el);
  }
  for (const k of [...cards.keys()]) if (!now.has(k)) { cards.delete(k); notes.delete(k); }
  let box = document.getElementById("host-aways");
  if (!l.length) { if (box) { box.remove(); moved = Date.now(); } return; }
  if (!box) { box = el("div", { id: "host-aways", onscroll: () => { moved = Date.now(); } }); document.querySelector(".composer-wrap")?.prepend(box); }
  if (box.children.length === l.length && l.every((x, i) => box!.children[i] === x)) return;
  box.replaceChildren(...l); moved = Date.now();
}

function card(id: string, h: Its, r: Asked, key: string): HTMLElement {
  const who = r.by.handle ? `@${r.by.handle}` : `"${r.by.title || "New chat"}"`, p = (textContent: string, className = "") => el("p", { textContent, className });
  const note = el("p", { className: "clq-note", role: "status", textContent: notes.get(key) ?? "" }), row = el("div", { className: "clq-row" });
  const c = el("section", { className: "clq", ariaLabel: "An agent asks about folders" }, p(`${who} ${what(r)}`, "clq-ask"), ...(r.why ? [el("p", { className: "clq-why", textContent: `“${r.why}”` })] : []));
  c.dataset.away = r.id;
  const fail = (t: string) => { notes.set(key, t); note.textContent = t; };
  /** the person's own press, meant for this card: not a script's, a double click's second, or one on its way as the cards changed places */
  const press = (label: string, run: () => Promise<void>, primary = false) => {
    const b = button(label, () => {}, primary);
    b.onclick = async (e) => {
      if (!e.isTrusted || e.detail > 1 || Date.now() - moved < 400) return;
      const all = [...c.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input")], was = all.map((x) => x.disabled);
      for (const x of all) x.disabled = true;
      fail("");
      try { await run(); } finally { all.forEach((x, i) => { x.disabled = was[i]; }); }
    };
    return b;
  };
  const decline = () => press("Decline", async () => { const a = await ask(h, "away.decline", { id: r.id }); if (!a.ok) fail(a.no ? `Not declined: ${a.no}` : `${h.record.name} didn't answer. Try again.`); await load(id, h); });
  if (r.state === "looking") {
    c.append(...(r.put ? r.put.paths.map((x) => p(x)) : []), p(r.seen ? `Looking at ${r.seen.folder}… ${count(r.seen.files, "file")}, ${sizeText(r.seen.bytes)}.` : "Looking at what's in it…"), note, row);
    row.append(decline());
    return c;
  }
  if (r.state !== "waiting") {
    // (what became of each)
    for (const x of r.parts!) {
      const says = !x.state || x.state === "unknown" ? ["It isn't known whether it began. Look at the folder on that computer."] : x.state === "stays" && !x.run ? ["It wasn't begun."] : x.state === "saved" ? [SAVED_ASK, ...leftSays(x as unknown as Run)] : runSays({ run: x.run ?? "", kind: r.back ? "back" : "away", folder: x.folder, at: x.at ?? r.at, state: x.state, waits: x.waits, where: x.where, left: x.left } as Run);
      c.append(el("div", { className: "sb-away-part" }, el("b", { textContent: r.back ? r.back.name : x.folder }), ...says.map((t) => p(t)), ...(x.why ? [p(x.why, "muted")] : []), ...(x.run ? [button(SEEING, () => openRun(h.record, x.run!, r.back ? "back" : "away"))] : [])));
    }
    row.append(button("Put this aside", () => { try { localStorage.setItem(READ, JSON.stringify([...read(), asOf(r)].slice(-200))); } catch {} void load(id, h); }));
    c.append(note, row);
    return c;
  }
  const yes = press(r.back ? "Open it" : r.put!.paths.length > 1 ? "Close the folders" : "Close the folder", async () => {
    // (asked for once more: what's said yes to is what the person sees)
    const again = await ask(h, "away.request", { id: r.id }), now = askedOf(again.ok?.request);
    if (again.silent) return fail(`${h.record.name} didn't answer. Nothing was approved.`);
    if (!now || now.sha !== r.sha || !r.sha) { fail("Not approved: it changed since it was shown here. Look again."); return load(id, h); }
    const folders = chosen();
    if (folders === null) return;
    const a = await ask(h, "away.approve", { id: r.id, sha: r.sha, ...(r.put ? { folders } : {}) });
    if (!a.ok) fail(a.no ? `Not approved: ${a.no}` : `${h.record.name} didn't answer, so it may have begun: look at the folder there.`); else {
      notes.delete(key);
      // (the yes to bringing it back is the yes to reading it, for that one folder)
      const run = r.back && (a.ok.parts as Part[] | undefined)?.[0]?.run;
      if (r.back && run) mayRead(id, run, r.back.folder, r.back.name);
    }
    await load(id, h);
    if (!a.ok && !document.contains(c) && !cards.has(key)) toast(notes.get(key) ?? "", 8000);
  }, true);
  const ready = () => { yes.disabled = chosen() === null; };
  let chosen: () => { folder: string; leave: string[]; agreed: string[] }[] | null = () => [];
  if (r.back) {
    const b = r.back;
    c.append(p(`${b.name}, closed on ${b.computer}: ${count(b.files, "file")}, ${sizeText(b.bytes)}.`), p(`Into this folder on ${h.record.name}: ${b.to}`), ...(b.want && b.want !== b.version ? [p("It's another version than the one that is held.")] : []),
      p(`${who} will be able to read what's in it, and so will every other agent that may read that folder. The copy in Cloud stays.`));
  } else {
    const parts = r.put!.facts!.map((f) => {
      const room = r.room?.find((x) => x.folder === f.folder), facts = factsNode({ ...f, id: f.look, stops: [], ...(room ? { needs: room.needs, free: room.free } : {}) }, () => ready());
      const on = el("input", { type: "checkbox", checked: true, onchange: () => { facts.node.hidden = !on.checked; ready(); } });
      c.append(el("div", { className: "sb-away-part" }, r.put!.facts!.length > 1 ? el("label", { className: "sb-away-tick" }, on, el("b", { textContent: f.folder })) : el("b", { textContent: f.folder }), facts.node));
      return { folder: f.folder, on, facts, room };
    });
    // (they can only narrow it: fewer folders. None is a Decline)
    const together = p(""), its = () => parts.filter((x) => x.on.checked);
    c.append(together);
    /** what the ticked ones need, where it's more than is free: "" while there's room, or nobody can tell */
    const short = () => {
      const rooms = its().flatMap((x) => (x.room && typeof x.room.free === "number" ? [x.room as { needs: number; free: number }] : [])), needs = rooms.reduce((n, x) => n + x.needs, 0), free = Math.min(...rooms.map((x) => x.free));
      return rooms.length && needs > free ? `Together they need ${sizeText(needs)} in Cloud, and only ${sizeText(free)} is free.` : "";
    };
    chosen = () => { const no = short(); together.textContent = its().length > 1 ? no : ""; if (no) return null; const l = its().map((x) => { const y = x.facts.chosen(); return y && { folder: x.folder, ...y }; }); return l.length && l.every((x) => x) ? (l as { folder: string; leave: string[]; agreed: string[] }[]) : null; };
  }
  row.append(decline(), yes); c.append(note, row);
  ready();
  return c;
}

/** `its`: whether a chat is one of that computer's; `again`: draws the chat list, which says what waits. */
export function mountAways(its: (host: string, chat: string) => boolean, again: () => void) { isIts = its; redraw = again; hooks.threadRender.push(draw); }
