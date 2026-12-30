// Where two of an account's browsers leave each other the messages of a comparison by six digits (web/workspace/e2e/
// compare.mjs): a table of its own beside the enrollment mailbox (e2e-chain.ts), which never holds or lists one of these.
//
// - One is opened by a device that is current in the key chain, a browser or an app, with its signature; answered by another
//   such, with its own; and closed by the first, whose nonce has to be the one it committed to. Three messages, each written
//   once, in order.
// - Every message is for the key chain as it stands: once that moves on, the comparison is over, and isn't listed.
// - It ends 10 minutes after it began, or when either side ends it. Its row stays a day more, so its id isn't used again.
// - At most two at once in an account, and one for each device: a new one of its own ends the one before.
// - Nothing comes of it here: no entry in the chain, no key.
import { SyncError } from "../sync-protocol/protocol.ts";
import { COMPARE_KINDS, compareCommit, compareHash, compareSigned, readCompare } from "../workspace/e2e/compare.mjs";
import { unb64, verifyStrict } from "../workspace/e2e/core/sealed-prims.mjs";

type Row = Record<string, unknown>;
type Sql = { exec(q: string, ...bind: unknown[]): { toArray(): unknown[] } };
/** What of the verified key chain is looked at. */
export type CompareChain = { seq: number; head: string; generation: string; devices: ReadonlyMap<string, unknown> };
type Device = { removed: number | null; kind: string; sign: Uint8Array };

export const COMPARE_LIMITS = Object.freeze({ live: 2, ms: 10 * 60_000, keptMs: 24 * 3600_000 });
const TABLE = "e2e_compare";
export const COMPARE_SCHEMA = `CREATE TABLE IF NOT EXISTS ${TABLE} (session TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind = 'digits'), device TEXT NOT NULL, head TEXT NOT NULL, until INTEGER NOT NULL, over INTEGER NOT NULL DEFAULT 0, m1 TEXT NOT NULL, m2 TEXT, m3 TEXT)`;
const ID = /^[a-z2-7]{25}[aeimquy4]$/;
const invalid = (why: string): never => { throw new SyncError("invalid", why); };
const id = (s: unknown): string => (typeof s === "string" && ID.test(s) ? s : invalid("not a session id"));
const step = (n: unknown): 1 | 2 | 3 => (n === 1 || n === 2 || n === 3 ? n : invalid("a comparison has three messages"));

export class CompareStore {
  /** `moved`: throws the refusal of a write for a key chain that has moved on; `used`: whether an id is an enrollment's */
  constructor(private sql: Sql, private transaction: <T>(f: () => T) => T, private ctx: { aud: string; account: string },
    private chain: { state: () => Promise<CompareChain | null>; seq: () => number; moved: () => never; used: (session: string) => boolean }) {}

  private there(): boolean { return this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", TABLE).toArray().length > 0; }
  private row(session: string): Row | undefined { return this.sql.exec(`SELECT * FROM ${TABLE} WHERE session = ?`, session).toArray()[0] as Row | undefined; }

  /** One message: checked whole against the key chain as it stands, then written, if nothing has changed meanwhile. */
  async post(session: unknown, n: unknown, text: unknown, now = Date.now()): Promise<{ expires: number }> {
    const s = id(session), at = step(n);
    let m: Record<string, any>;
    try { m = readCompare(at, text); } catch { return invalid("not a message of a comparison"); }
    if (m.session !== s) invalid("a message of another session");
    const st = await this.chain.state();
    if (!st) throw new SyncError("missing", "this account has no key chain");
    if (at !== 3) {
      if (m.aud !== this.ctx.aud || m.account !== this.ctx.account) invalid("a message for another account");
      if (m.generation !== st.generation || m.head !== st.head) this.chain.moved();
      const d = st.devices.get(m.device) as Device | undefined;
      if (!d || d.removed !== null || !COMPARE_KINDS.includes(d.kind) || !(await verifyStrict(d.sign, compareSigned(m), unb64(m.sig, 64)))) throw new SyncError("forbidden", "not signed by one of this account's browsers");
    }
    const had = at === 1 || !this.there() ? undefined : this.row(s);
    if (at !== 1 && !had) throw new SyncError("missing", "no such comparison");
    if (at === 2 && (m.device === had!.device || m.first !== (await compareHash(JSON.parse(had!.m1 as string))))) invalid("not an answer to that message");
    if (at === 3 && (await compareCommit(s, had!.device, unb64(m.nonce, 32))) !== JSON.parse(had!.m1 as string).commit) invalid("not what was committed to");
    return this.transaction(() => {
      // (a device removed since the check, or any other change of the chain)
      if (this.chain.seq() !== st.seq) this.chain.moved();
      this.sql.exec(COMPARE_SCHEMA);
      this.sql.exec(`DELETE FROM ${TABLE} WHERE until <= ?`, now - COMPARE_LIMITS.keptMs);
      const r = this.row(s);
      if (at === 1) {
        if (r || this.chain.used(s)) throw new SyncError("exists", "that session was opened already");
        this.sql.exec(`UPDATE ${TABLE} SET over = 1 WHERE device = ? AND over = 0`, m.device);
        if (this.live(st.head, now) >= COMPARE_LIMITS.live) throw new SyncError("limit", "too many comparisons at once", { max: COMPARE_LIMITS.live });
        const until = now + COMPARE_LIMITS.ms;
        this.sql.exec(`INSERT INTO ${TABLE} (session, kind, device, head, until, m1) VALUES (?, 'digits', ?, ?, ?, ?)`, s, m.device, st.head, until, text);
        return { expires: until };
      }
      if (!r || r.over || Number(r.until) <= now) throw new SyncError("missing", "that comparison is over");
      if (r.head !== st.head) this.chain.moved();
      if (r[`m${at}`] !== null) throw new SyncError("exists", "that message was posted already");
      if (at === 3 && r.m2 === null) throw new SyncError("order", "the message before hasn't been posted");
      this.sql.exec(`UPDATE ${TABLE} SET m${at} = ? WHERE session = ?`, text, s);
      return { expires: Number(r.until) };
    });
  }
  private live(head: string, now: number): number {
    return Number((this.sql.exec(`SELECT COUNT(*) AS n FROM ${TABLE} WHERE over = 0 AND until > ? AND head = ?`, now, head).toArray()[0] as Row).n);
  }

  /** A message, or null: not there yet. Throws `missing` for a comparison that is over, or never was. */
  read(session: unknown, n: unknown, now = Date.now()): { msg: string; expires: number } | null {
    const s = id(session), at = step(n), r = this.there() ? this.row(s) : undefined;
    if (!r || r.over || Number(r.until) <= now) throw new SyncError("missing", "that comparison is over");
    return r[`m${at}`] === null ? null : { msg: r[`m${at}`] as string, expires: Number(r.until) };
  }

  /** The comparisons that wait for an answer, the newest last, each with the device that shows the digits. */
  waiting(head: string | null, now = Date.now()): { session: string; device: string; expires: number }[] {
    if (head === null || !this.there()) return [];
    const rows = this.sql.exec(`SELECT session, device, until FROM ${TABLE} WHERE over = 0 AND m2 IS NULL AND until > ? AND head = ? ORDER BY until, session`, now, head).toArray() as Row[];
    return rows.map((r) => ({ session: r.session as string, device: r.device as string, expires: Number(r.until) }));
  }

  /** End one, from any of the person's sessions. */
  end(session: unknown): { ended: true } {
    const s = id(session);
    if (this.there()) this.sql.exec(`UPDATE ${TABLE} SET over = 1 WHERE session = ?`, s);
    return { ended: true };
  }
}
