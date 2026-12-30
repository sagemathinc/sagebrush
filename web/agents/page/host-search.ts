// The person's hosts as places to search (the next UI's Search chats, ../chat-search-ui.ts): what this browser keeps of
// their chats, searched at once as they type, whether the host can be reached or not; then the host's own search
// (chat.search, host/src/chats/search-index.ts), which has all of them. A chat open here is searched as
// it is now; the others' kept copies (hostlink/chat-cache.ts) are read into memory once, as the search box opens, only
// their texts, a tool's output cut to BODY_MAX, KEEP_MAX characters in all, the chats seen last first; and let go a while
// after it closes. A host is asked one search at a time: of those typed meanwhile, only the latest. What it answers is
// checked: nothing but results, of a bounded number and size, gets into the list. A chat's name is looked for in the page's
// own list of the host's chats, so one is found by it with the host away, or too old to be asked.
import { fieldsOf, matcher, type SearchField, type SearchOptions } from "../../workspace/agent-chat/search";
import { madeTitles, titlesFrom } from "../../workspace/agent-chat/title";
import type { Thread } from "../../workspace/agent-chat/events";
import type { chatCache } from "../../workspace/hostlink/chat-cache";
import type { Reply } from "../../workspace/hostlink/host-client";
import { nameBeside, nameNews, nameUsed } from "../../workspace/agent-name";
import { byRank, nameField, searchFields, titleField, type ChatHit, type SearchPlace } from "../chat-search-ui";

export const BODY_MAX = 4_000, KEEP_MAX = 60_000_000;
const LET_GO_MS = 120_000;

/** One host as the page has it (host-agents.ts). */
export type HostToSearch = {
  id: string;
  name: string;
  /** its chats, the latest first; a new one the person has named, and not written in, too */
  chats: { id: string; title: string; updated: number; handle?: string; tags?: readonly string[] }[];
  /** a chat open here, with something in it */
  open(chat: string): Thread | undefined;
  /** it couldn't be reached when last tried */
  away(): boolean;
  /** its connection, opened if it isn't: false when it can't be */
  connect(): Promise<boolean>;
  call(method: string, params: unknown, ms?: number): Promise<Reply>;
};
/** the host's codes for a method it doesn't have */
const UNKNOWN_METHOD = -32601;
/** how many messages of a chat are read to tell whether its title was made of one, and how long that may take */
const TOLD_MAX = 3, TOLD_MS = 5_000;
/** the most results of one answer, and the longest snippet and id in one (host/src/chats/search-index.ts gives less) */
const HITS_MAX = 300, SNIPPET_MAX = 1000, ID_MAX = 300;
const CHAT_ID = /^[a-z2-7]{16}$/, isId = (x: unknown): x is string => typeof x === "string" && x.length <= ID_MAX;
/** One hit as the host gave it, or null for what isn't one. */
function hitOf(h: any, title: (chat: string) => string): ChatHit | null {
  const s = h?.snippet;
  if (!isId(h?.conversation) || !CHAT_ID.test(h.conversation) || !isId(h.entry) || !Number.isSafeInteger(h.seq) || h.seq < 1 || !Number.isFinite(h.t) || !["text", "summary", "body"].includes(h.field) || !Number.isSafeInteger(h.n) || h.n < 1
    || typeof s?.text !== "string" || s.text.length > SNIPPET_MAX || !Number.isSafeInteger(s.start) || !Number.isSafeInteger(s.end) || s.start < 0 || s.end < s.start || s.end > s.text.length) return null;
  return { chat: h.conversation, title: title(h.conversation), t: h.t, entry: h.entry, kind: h.kind === "user" ? "user" : "turn", field: h.field, key: isId(h.key) ? h.key : "", ...(Number.isSafeInteger(h.piece) && h.piece > 0 ? { piece: h.piece } : {}), seq: h.seq, snippet: { text: s.text, start: s.start, end: s.end }, n: h.n, ...(h.more ? { more: true as const } : {}) };
}

type Texts = { at: number; fields: SearchField[]; /** the titles its messages may have given it */ made: string[]; size: number };
const short = (f: SearchField): SearchField => (f.field === "body" && f.text.length > BODY_MAX ? { ...f, text: f.text.slice(0, BODY_MAX) } : f);

export function hostSearch(cache: Pick<ReturnType<typeof chatCache>, "list" | "get">) {
  /** the kept chats' texts, by host and chat */
  const kept = new Map<string, Texts>();
  let reading: Promise<void> | null = null, read = false, letGo: ReturnType<typeof setTimeout> | undefined, turn = 0;
  /** the hosts being asked, and the search each is to be asked next */
  const asking = new Set<string>(), next = new Map<string, (go: boolean) => void>();
  /** Its turn to ask a host: false when a later search took it. */
  const itsTurn = (host: string) => new Promise<boolean>((go) => { if (asking.has(host)) { next.get(host)?.(false); next.set(host, go); } else { asking.add(host); go(true); } });
  const askedIt = (host: string) => { const n = next.get(host); next.delete(host); if (n) n(true); else asking.delete(host); };
  const key = (host: string, chat: string) => `${host}\n${chat}`;

  /** Every kept chat's texts read, the last seen first, a chat at a time (the page goes on between them); those read
   *  before and not written since stay. */
  async function readAll(hosts: () => HostToSearch[]) {
    const mine = turn, rows = (await cache.list()).sort((a, b) => b.at - a.at), now = new Set(rows.map((r) => key(r.host, r.chat)));
    for (const k of [...kept.keys()]) if (!now.has(k)) kept.delete(k);
    // (no more than KEEP_MAX at any time: those seen longest ago make room, and one that doesn't fit ends it, unless it
    //  alone is too much)
    let size = 0, all = held(), full = false;
    const leave = (k: string) => { all -= kept.get(k)?.size ?? 0; kept.delete(k); };
    for (const [i, r] of rows.entries()) {
      const k = key(r.host, r.chat), had = kept.get(k);
      if (full) { leave(k); continue; }
      // (one open here is searched as it is)
      const open = !!hosts().find((h) => h.id === r.host)?.open(r.chat);
      if (had && (open || had.at === r.at)) { size += had.size; continue; }
      if (open) continue;
      const c = await cache.get(r.host, r.chat);
      // (let go meanwhile, or the hosts were forgotten)
      if (turn !== mine) return;
      leave(k);
      if (!c) continue;
      const fields = [...fieldsOf(c.thread)].map(short), n = fields.reduce((s, f) => s + f.text.length, 0);
      if (size + n > KEEP_MAX) { full = n <= KEEP_MAX; continue; }
      for (let j = rows.length - 1; j > i && all + n > KEEP_MAX; j--) leave(key(rows[j].host, rows[j].chat));
      kept.set(k, { at: r.at, fields, made: madeTitles(c.thread), size: n });
      size += n; all += n;
      await new Promise((f) => setTimeout(f));
    }
    read = true;
  }
  const held = () => [...kept.values()].reduce((s, t) => s + t.size, 0);
  /** the titles that messages found by a host would give their chats, by host and chat; and which were read for it */
  const told = new Map<string, Set<string>>(), looked = new Set<string>();
  const drop = () => { turn++; kept.clear(); told.clear(); looked.clear(); reading = null; read = false; };

  /** A host's chats by name. One made of what was said in it only repeats a message: it's left out where that's known, from
   *  the messages here or those its host found (tell). */
  const byName = (h: HostToSearch, c: HostToSearch["chats"][number], found: (name: string) => boolean) => {
    // (its agent's name, which is found, says the same)
    if (used(c) && !nameBeside(c.title, c.handle!) && found(c.handle!)) return [];
    const t = h.open(c.id), k = key(h.id, c.id), made = t ? madeTitles(t) : kept.get(k)?.made;
    return c.title && !made?.includes(c.title) && !(!t && told.get(k)?.has(c.title)) ? [titleField(c.title)] : [];
  };
  /** whether its agent's name for messages is one that somebody may use: all of those are searched, */
  const used = (c: HostToSearch["chats"][number]) => nameUsed(c.title, c.handle ?? "", !!c.tags?.length);
  /** …and those that aren't just the title are shown beside it, as in the list */
  const nameIn = (c: HostToSearch["chats"][number]) => (c.handle && nameNews(c.title, c.handle, !!c.tags?.length) ? c.handle : "");
  const finds = (query: string, o: SearchOptions) => { const m = matcher(query, o); return (name: string) => { let is = false; m?.(`@${name}`, () => { is = true; return false; }); return is; }; };
  /** The chats found by those names, the nearest first, and all of them before anything else: what's listed ends somewhere. */
  const called = (chats: HostToSearch["chats"], query: string, found: (name: string) => boolean) => {
    const nearer = byRank(query);
    return chats.filter((c) => used(c) && found(c.handle!)).sort((a, b) => nearer(a.handle!, b.handle!)).map((c) => ({ id: c.id, title: c.title || "New chat", fields: [nameField(c.handle!)] }));
  };
  const names = (h: HostToSearch, query: string, o: SearchOptions, only?: Set<string>) => {
    const chats = only ? h.chats.filter((c) => only.has(c.id)) : h.chats, found = finds(query, o);
    return searchFields([...called(chats, query, found), ...chats.map((c) => ({ id: c.id, title: c.title, fields: byName(h, c, found) }))], query, o, only ? Infinity : undefined);
  };
  /** Of the chats found both by name and by the person's messages, and not here: whether one of those gave it its name. Only
   *  the message itself is read, once. */
  async function tell(h: HostToSearch, named: ChatHit[], hits: ChatHit[]) {
    const mine = turn, titles = new Set(named.filter((x) => x.field === "title").map((x) => x.chat)), first = new Map<string, ChatHit[]>();
    for (const x of hits) if (x.kind === "user" && x.field === "text" && titles.has(x.chat) && !h.open(x.chat) && !kept.has(key(h.id, x.chat))) first.set(x.chat, [...(first.get(x.chat) ?? []), x]);
    await Promise.all([...first].flatMap(([chat, l]) => l.sort((a, b) => a.seq! - b.seq!).slice(0, TOLD_MAX).map(async ({ seq }) => {
      const k = key(h.id, chat), at = `${k}\n${seq}`;
      if (looked.has(at)) return;
      const r = await h.call("chat.events", { conversation: chat, after: seq! - 1, max: 1 }, TOLD_MS), e = (r.result as { events?: { seq?: unknown; method?: unknown; params?: { text?: unknown } }[] } | undefined)?.events?.[0];
      if (turn !== mine || e?.seq !== seq || e?.method !== "chat.message" || typeof e.params?.text !== "string") return;
      looked.add(at);
      told.set(k, new Set([...(told.get(k) ?? []), ...titlesFrom(e.params.text)]));
    })));
  }

  return {
    places(hosts: () => HostToSearch[]): SearchPlace[] {
      clearTimeout(letGo);
      // (a host's chats as they are now, not as the search began)
      const now = (h: HostToSearch) => hosts().find((x) => x.id === h.id) ?? h;
      return hosts().map((h) => ({
        id: h.id,
        name: h.name,
        here: (query, o) => searchFields((function* () {
          const found = finds(query, o);
          yield* called(now(h).chats, query, found);
          for (const c of [...now(h).chats].sort((a, b) => b.updated - a.updated)) {
            const t = h.open(c.id);
            yield { id: c.id, title: c.title || "New chat", fields: (function* () { yield* t ? fieldsOf(t) : kept.get(key(h.id, c.id))?.fields ?? []; yield* byName(h, c, found); })() };
          }
        })(), query, o),
        names: (query, o, only) => names(now(h), query, o, only),
        called: () => new Map(now(h).chats.flatMap((c) => (nameIn(c) ? [[c.id, `@${nameIn(c)}`] as const] : []))),
        titles: () => new Map(now(h).chats.map((c) => [c.id, c.title || "New chat"])),
        ready() {
          if (read) return null;
          return (reading ??= readAll(hosts).finally(() => { reading = null; }));
        },
        away: h.away,
        async ask(query, o, current = () => true) {
          if (query.length > 500) return { none: "long" };
          if (!(await h.connect())) return { none: "off" };
          // The connection opening can itself start a fresh search. Send the words only once.
          if (!current() || !(await itsTurn(h.id))) return { none: "failed" };
          if (!current()) { askedIt(h.id); return { none: "failed" }; }
          const r = await h.call("chat.search", { query, matchCase: !!o.matchCase, wholeWord: !!o.wholeWord }, 15_000).finally(() => askedIt(h.id));
          if (r.closed) return { none: "off" };
          if (r.timeout) return { none: "slow" };
          if (r.error) return r.error.code === UNKNOWN_METHOD ? { none: "old" } : { none: "failed", why: String(r.error.message).slice(0, 200) };
          const a = r.result as { hits?: unknown; wakePieces?: unknown; cut?: unknown; more?: unknown; reading?: { done?: unknown; total?: unknown }; unread?: unknown } | undefined;
          if (!Array.isArray(a?.hits)) return { none: "failed" };
          // (its chats as they're named now, also those this browser had no list of before it was connected)
          const titles = new Map(now(h).chats.map((c) => [c.id, c.title]));
          const hits = a.hits.slice(0, HITS_MAX).map((x) => hitOf(x, (c) => titles.get(c) || "Chat")).filter((x) => x !== null);
          if (a.wakePieces !== true) for (const hit of hits) hit.beforeWakes = true;
          await tell(now(h), names(now(h), query, o).hits, hits);
          const done = Number(a.reading?.done), total = Number(a.reading?.total);
          return {
            hits, more: a.more === true,
            cut: new Set(Array.isArray(a.cut) ? a.cut.slice(0, HITS_MAX).filter(isId) : []),
            ...(a.reading ? { reading: total > 0 ? Math.min(1, done / total) : 0 } : {}), ...(Array.isArray(a.unread) && a.unread.length ? { unread: a.unread.length } : {}),
          };
        },
      }));
    },
    /** The box closed: what was read stays a while, for the next search, and is read again only where it changed. */
    closed() { read = false; clearTimeout(letGo); letGo = setTimeout(drop, LET_GO_MS); },
    /** The hosts were forgotten, or one was: nothing of theirs stays. */
    drop,
    /** (tests) the characters kept */
    size: held,
  };
}
