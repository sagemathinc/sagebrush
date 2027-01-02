// A file's new bytes that come in pieces, each a call of its own (verbs/fs.ts: fs.part, then fs.write with `save`), so
// that a connection's other calls go between them. They're only kept here, in memory, until the write that names them
// takes them: nothing of them is on the disk before.
//   - One save at a time on a connection; the connection's end forgets it, and so does IDLE_MS without a new piece.
//   - A piece must begin where the last one ended. One that doesn't, or a write whose size or SHA-256 isn't that of what
//     came, ends the save (reason `parts`): the client sends the whole in one call.
//   - All connections together hold at most `total` bytes, counted as they arrive; past it, `busy`.
import { createHash } from "node:crypto";
import { ERR } from "../protocol.ts";
import { VerbError } from "../verbs.ts";

type Save = { name: string; parts: Uint8Array[]; have: number; idle?: ReturnType<typeof setTimeout> };

export class Pieces {
  private saves = new Map<string, Save>();
  private held = 0;
  /** `max`: a save's bytes at most */
  constructor(private max: number, private total = 32 << 20, private idleMs = 120_000) {}

  /** the bytes held, of all connections */
  get bytes() { return this.held; }

  /** One more piece of the save `name` on the connection `conn`: how many bytes there are now. */
  add(conn: string, name: string, at: number, data: Uint8Array): number {
    let s = this.saves.get(conn);
    if (s && s.name !== name) throw refusal("busy", "another save is under way on this connection");
    if (at !== (s?.have ?? 0)) { this.drop(conn); throw refusal("parts", "a piece is missing: send the whole file"); }
    if (at + data.length > this.max) { this.drop(conn); throw new VerbError(ERR.BAD_PARAMS, `at most ${this.max >> 20} MB a write`); }
    if (this.held + data.length > this.total) { this.drop(conn); throw refusal("busy", "too many saves are under way: send the whole file"); }
    if (!s) this.saves.set(conn, (s = { name, parts: [], have: 0 }));
    s.parts.push(data);
    s.have += data.length;
    this.held += data.length;
    clearTimeout(s.idle);
    s.idle = setTimeout(() => this.drop(conn, name), this.idleMs);
    s.idle.unref?.();
    return s.have;
  }

  /** The bytes of the save `name`, which is over with this, whether they are what the client meant or not. */
  take(conn: string, name: string, size: number, sha256: string): Uint8Array {
    const s = this.saves.get(conn);
    if (s?.name !== name) throw refusal("parts", "this host has nothing of that save: send the whole file");
    this.drop(conn);
    if (s.have === size) {
      const all = Buffer.concat(s.parts, size);
      if (createHash("sha256").update(all).digest("hex") === sha256) return all;
    }
    throw refusal("parts", "what arrived isn't what was meant: send the whole file");
  }

  /** Forgets the connection's save (only if it is `name`, when that's given): whether there was one. */
  drop(conn: string, name?: string): boolean {
    const s = this.saves.get(conn);
    if (!s || (name !== undefined && s.name !== name)) return false;
    clearTimeout(s.idle);
    this.saves.delete(conn);
    this.held -= s.have;
    return true;
  }

  stop() { for (const c of [...this.saves.keys()]) this.drop(c); }
}

const refusal = (reason: "parts" | "busy", message: string) => new VerbError(ERR.FILE, message, { reason });
