// Search chats on the person's hosts (chat-search-ui.ts's places, page/search-turns.ts): each paired host is a place
// to search, by its own search of its logs (the host's xchat.search), asked over its one connection (host-live.ts); and a
// result opened at its message.
//   - A host that wasn't searched (not connected, too old, failed, too slow) says so in its line, never "0 results".
//   - One search at a time on each host: of those typed meanwhile, only the latest is asked, once it's done.
//   - What a host answers is checked, and is text only (the results' own drawing).
import { fieldsOf, matcher, snippet, type FieldRef, type SearchOptions } from "../../workspace/agent-chat/search";
import type { Thread } from "../../workspace/agent-chat/events";
import type { Reply } from "../../workspace/hostlink/host-client";
import { why } from "../../workspace/hostlink/host-chats";
import { HOSTS_CHANGED, type HostRecord } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY } from "../../workspace/hostlink/sign-out";
import type { ChatHit, FindBar, Found, OpenHit, SearchPlace } from "../chat-search-ui";
import { toast } from "./dom";
import { fileMode } from "./home";
import { linkOf, onOurs, openLink, ourHosts } from "./host-live";
import { current, state } from "./session";
import { hostAgents } from "./state";

/** the most results asked of a host, and the shortest and longest words it searches for (host/src/verbs/xchat.ts) */
const MAX = 200, SHORTEST = 2, LONGEST = 500;
const UNKNOWN_METHOD = -32601;
/** who said a text, as the host names them (host/src/xchat/xchat.ts) */
const PERSON = "the person", TOOL = "the agent's tool", HOST = "this host";
const CHAT_ID = /^[a-z2-7]{16}$/;
const ID = "host:";

const missed = (what: string): Found => ({ hits: [], status: `${what}: its chats weren't searched`, missed: true });

/** The person's hosts as places to search. */
export function hostPlaces(): SearchPlace[] {
  const hosts = ourHosts();
  // (not known yet whose they are, so none is asked: onHostPlaces tells when it is)
  if (!hosts) return [{ id: ID, name: "Your hosts", search: (_q, _o, tell) => tell({ hits: [], status: "aren't connected yet: their chats weren't searched", missed: true }) }];
  return hosts.sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ id: ID + r.id, name: r.name, scope: `On ${r.name}`, search: (q, o, tell) => search(r, q.trim(), o, tell) }));
}
/** `f` is called whenever those may be others: one paired or forgotten, here or in another tab, or a sign-out. */
export function onHostPlaces(f: () => void) {
  onOurs.add(f);
  addEventListener(HOSTS_CHANGED, f);
  addEventListener(HOSTS_FORGOTTEN, f);
  addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) f(); });
}

/** the hosts being asked, and the search each is to be asked next */
const asking = new Set<string>(), next = new Map<string, () => Promise<void>>();
async function inTurn(id: string, f: () => Promise<void>) {
  if (asking.has(id)) { next.set(id, f); return; }
  asking.add(id);
  try { for (let g: (() => Promise<void>) | undefined = f; g; g = next.get(id), next.delete(id)) await g(); } finally { asking.delete(id); }
}

function search(r: HostRecord, q: string, o: SearchOptions, tell: (f: Found) => void) {
  if (q.length < SHORTEST) { tell(missed(`needs at least ${SHORTEST} characters`)); return; }
  if (q.length > LONGEST) { tell(missed(`takes at most ${LONGEST} characters`)); return; }
  const link = linkOf(r), off = () => tell(missed("isn't connected"));
  // (said at once, while it's tried again: that can take a while)
  if (!link.client) off();
  void inTurn(r.id, async () => {
    try {
      if (!(await openLink(r, link)) || !link.client) { off(); return; }
      tell({ hits: [], status: "searching…" });
      const a = await link.client.call("xchat.search", { query: q, max: MAX });
      if (a.closed) off(); else tell(found(r, q, o, a));
    } catch { off(); }
  });
}

function found(r: HostRecord, q: string, o: SearchOptions, a: Reply): Found {
  if (a.timeout) return missed("didn't answer in time");
  if (a.error?.code === UNKNOWN_METHOD) return missed("has an older version of the host, without search");
  const x = a.result as { hits?: unknown; more?: unknown; timedOut?: unknown } | undefined;
  if (!Array.isArray(x?.hits)) return missed(`couldn't search (${String(a.error ? why(a) : "its answer can't be read").slice(0, 200)})`);
  const m = matcher(q, o)!, hits: ChatHit[] = [];
  let more = x.more === true;
  for (const h of x.hits.slice(0, MAX)) {
    if (!CHAT_ID.test(h?.conversation) || !Number.isSafeInteger(h.seq) || !Number.isFinite(h.t) || typeof h.who !== "string" || typeof h.snippet !== "string") continue;
    let at: [number, number] | null = null;
    m(h.snippet, (s, e) => { at = [s, e]; return false; });
    // (a host finds any case and parts of words, and gives a text's first match only: one that isn't as asked for is left
    //  out, and as another in that text may be, there may be more)
    if (!at && (o.matchCase || o.wholeWord)) { more = true; continue; }
    const [s, e] = at ?? [0, 0];
    hits.push({ chat: h.conversation, title: hostAgents?.titleOn(r.id, h.conversation) ?? "Chat", t: h.t, entry: `#${h.seq}`, kind: h.who === PERSON ? "user" : "turn", part: -1, field: h.who === TOOL ? "summary" : "text", snippet: snippet(h.snippet, s, e), n: 1, ...(h.who === HOST ? { by: r.name } : {}) });
  }
  const n = `${hits.length}${more ? "+" : ""} result${hits.length === 1 ? "" : "s"}`;
  return { hits, status: x.timedOut === true ? `${n} so far: not all of its chats were searched, it took too long` : n };
}

/** Where a host's result is in its chat as the page has it: the person's message of that very time, or, in the turn that
 *  ran then, the text with those words. */
function placeOf(t: Thread, h: OpenHit): FieldRef | null {
  const m = matcher(h.query.trim(), h)!, { hit } = h;
  const has = (s: string) => { let y = false; m(s, () => { y = true; return false; }); return y; };
  let turn: string | undefined;
  if (hit.kind === "turn") for (const e of t.entries) if (e.kind === "turn" && e.started <= hit.t) turn = e.turn_id;
  const all = [...fieldsOf(t)].filter((f) => (hit.kind === "user" ? f.kind === "user" && f.time === hit.t : f.kind === "turn" && f.entry === turn) && has(f.text));
  const words = hit.snippet.text.replace(/^…|…$/g, "").trim(), its = all.filter((f) => f.field === hit.field);
  const f = its.find((x) => x.text.replace(/\s+/g, " ").includes(words)) ?? its[0] ?? all[0];
  return f ? { entry: f.entry, part: f.part, field: f.field, key: f.key } : null;
}

let opened = 0;
/** A host's result: its chat shown, and once the host has given it, its message found in it (not if the person has gone
 *  on to something else by then). */
export async function openHostHit(h: OpenHit, find: FindBar) {
  const mine = ++opened;
  if (!hostAgents || ID + hostAgents.about(h.chat)?.host !== h.source) { toast("That chat isn't in that host's list of chats.", 4000); return; }
  await hostAgents.open(h.chat);
  let acted = false;
  const act = () => { acted = true; }, types = ["pointerdown", "keydown"];
  for (const x of types) addEventListener(x, act, true);
  await hostAgents.loaded(h.chat).catch(() => {});
  for (const x of types) removeEventListener(x, act, true);
  if (acted || mine !== opened || fileMode || state.current !== h.chat) return;
  const at = placeOf(current(), h);
  if (at) find.open(h.query.trim(), { matchCase: h.matchCase, wholeWord: h.wholeWord, target: at });
  else toast("That message isn't shown in the chat here.", 4000);
}
