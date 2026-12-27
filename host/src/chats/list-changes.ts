// The list of chats as it's told to the person's browsers. One that asks for it with `changes` gets it whole once, with its
// number `n`; after that only what changed: chat.changed {n: the number before and 1, chats: those new or changed, gone: ids}.
// One that finds a number missing asks for the whole again. A browser that doesn't ask so (an older page) gets the whole list
// at each change, as chat.list, as ever: with many chats and windows that was most of what the host did.
type Row = { id: string };
type Conn = { id: string; onClose(f: () => void): unknown };
/** Something for each browser's connection, by its id (transport.ts). */
type Each = (make: (conn: string) => { method: string; params: unknown } | null) => void;

export class ListChanges {
  private n = 0;
  private told = new Map<string, string>();
  private takes = new Set<string>();
  constructor(private list: () => Row[], private each: Each) {}

  /** Something in the list may have changed: everyone is told. */
  tell() { this.changed(this.list()); }

  /** The whole list, for one that asks for it. What's new in it is told to everyone first: were it only in this answer,
   *  one who has it wouldn't be told when it's undone. `takes`: the connection takes the changes from now on. */
  whole(conn: Conn | undefined, takes: boolean): { chats: Row[]; n?: number } {
    const chats = this.list();
    this.changed(chats);
    if (!takes || !conn) return { chats };
    if (!this.takes.has(conn.id)) { this.takes.add(conn.id); conn.onClose(() => this.takes.delete(conn.id)); }
    return { chats, n: this.n };
  }

  private changed(all: Row[]) {
    const now = new Map(all.map((c) => [c.id, JSON.stringify(c)])), chats = all.filter((c) => this.told.get(c.id) !== now.get(c.id)), gone = [...this.told.keys()].filter((id) => !now.has(id));
    if (!chats.length && !gone.length) return;
    this.told = now; this.n++;
    const some = { method: "chat.changed", params: { n: this.n, chats, gone } }, whole = { method: "chat.list", params: { chats: all } };
    this.each((conn) => (this.takes.has(conn) ? some : whole));
  }
}
