// An agent's name for messages: what other agents write to (@relay-tests). Every agent has one from the moment it's made,
// from its chat's title; the person can give it another. The same on a host (host/src/messages/messages.ts), which makes
// them, and in the page, which says whether a title and a name are the same to a person.

/** The words of a title that a name can have. */
const wordsOf = (title: string) => title.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").split(/[^a-z0-9]+/).filter(Boolean);
/** what would be read as someone else, or as everyone; and what a chat is called before it has a title */
const NOT = new Set(["all", "everyone", "everybody", "host", "project", "global", "person", "the-person", "human", "user", "you", "new-chat"]);

/** A chat's title as a name: "Relay tests" is relay-tests, a long one its first words. "": it has none that would do. */
export function nameFrom(title: string): string {
  let s = "";
  for (const w of wordsOf(title)) { if (s && s.length + w.length > 23) break; s += (s ? "-" : "") + w.slice(0, 24); }
  return s.length < 3 || NOT.has(s) ? "" : s;
}
/** Whether a name is said beside the title: not where they are one to a person, who knows the other from the one. */
export const nameBeside = (title: string, name: string) => !!name && wordsOf(title).join("-") !== name;
/** Whether its name is news to a person who sees the title. `written`: others can write to it (it's in a project, or has a
 *  tag). Without that, one its host made of the title, or for want of one, isn't: nobody uses it yet, and it still changes. */
export const nameNews = (title: string, name: string, written: boolean) => nameBeside(title, name) && nameUsed(title, name, written);
export const nameUsed = (title: string, name: string, written: boolean) => !!name && (written || (nameFrom(title) !== name && !/^agent-\d+$/.test(name)));
/** How near a name is to what was typed, with an @ or without: 3 just that, 2 begins so, 1 has it. */
export const nameRank = (name: string, query: string) => { const q = query.trim().replace(/^@/, "").toLowerCase(), n = name.toLowerCase(); return n === q ? 3 : n.startsWith(q) ? 2 : 1; };
export const byRank = (query: string) => (a: string, b: string) => nameRank(b, query) - nameRank(a, query) || a.localeCompare(b, "en", { numeric: true });
/** `base`, or with the first number that makes it free: relay-tests, relay-tests-2. Without a base: agent-1. */
export function freeName(base: string, free: (name: string) => boolean): string {
  if (base && free(base)) return base;
  for (let n = base ? 2 : 1; ; n++) { const h = `${base || "agent"}-${n}`; if (free(h)) return h; }
}
