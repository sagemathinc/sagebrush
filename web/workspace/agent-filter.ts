// The agents a few typed letters find, the nearest first: "26" is claude-26 before one whose title has a 26 in it. By an
// agent's name for messages, its title, its tags, and where it is (its project, its host, "this browser"). Each word typed
// has to be found somewhere. For the box above the chat list (../agents/chat-search-ui.ts).
export type Findable = { id: string; /** its name for messages, without the @; "": none */ name: string; title: string; tags?: readonly string[]; where: string; /** when something last happened in it */ last: number };

const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const parts = (s: string) => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** How near `w` is to one: 0 its name, up to 8; null: it's nowhere. */
function near(x: Findable, w: string): number | null {
  const name = plain(x.name), title = plain(x.title);
  if (name === w || title === w) return 0;
  // (its number, or its last word: claude-26 before fleet-26-plans)
  if (parts(name).at(-1) === w) return 1;
  if (parts(name).includes(w)) return 2;
  if (name.startsWith(w)) return 3;
  if (parts(title).includes(w)) return 4;
  if (name.includes(w)) return 5;
  if (parts(title).some((p) => p.startsWith(w))) return 6;
  if (title.includes(w)) return 7;
  return [...(x.tags ?? []), x.where].some((s) => plain(s).includes(w)) ? 8 : null;
}
export function filterAgents<T extends Findable>(all: readonly T[], typed: string): T[] {
  const words = plain(typed).split(/\s+/).map((w) => w.replace(/^[@#]/, "")).filter(Boolean);
  if (!words.length) return [];
  return all.flatMap((x) => { const n = words.map((w) => near(x, w)); return n.includes(null) ? [] : [{ x, n: (n as number[]).reduce((a, b) => a + b, 0) }]; })
    .sort((a, b) => a.n - b.n || b.x.last - a.x.last || a.x.name.localeCompare(b.x.name, "en", { numeric: true })).map((r) => r.x);
}
