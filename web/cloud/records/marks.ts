// What the nightly records hold: every table of the site's databases and of its accounts' own objects, marked as kept or
// as left out, and why.  A table without a mark is refused (unmarked), here and when a night is written: a new table is
// decided by a person, never kept or lost by default.  Nothing uses this yet but its test.

/** true: kept.  Text: left out, because.  An object: kept, but for these columns (or, of a meta table, these keys) */
export type Mark = true | string | { without: Record<string, string> } | { withoutKeys: Record<string, string> };
export type Marks = Record<string, Mark>;

const SIGN_IN = "sign-ins end with a restore: everyone signs in again";
const MOMENT = "holds for minutes only";
const AGAIN = "made again when it's needed";
const WAY_IN = "lets a computer in: people connect theirs again after a restore, and nothing that was ended comes back";

/** The share database (share/migrations, cloud/share/migrations) */
export const SHARE: Marks = {
  accounts: true, identities: true, identity_email_clock: true, account_limits: true, tombstones: true,
  collections: true, versions: true, version_blobs: true, holdings: true, upload_receipts: true, budget_claims: true,
  // (what was still to be deleted when the records were made: else those files stay for ever)
  r2_deletes: true, purges: true,
  sync_accounts: true, sync_admin_requests: true,
  grants: true, grant_audit: true, grant_classes: true, grant_emails: true, grant_instructors: true, grant_class_events: true,
  admin_views: true, admin_view_targets: true,
  activity_days: true, activity_country_days: true, remote_usage: true, relay_usage: true,
  // (whose customer at Stripe is whose, the trials that were used, what must still end there and what is owed back; what has
  // changed there since the records were made is asked of Stripe once the site is open)
  billing_accounts: true, billing_trial_cards: true, billing_checkouts: true, billing_ends: true, billing_over: true, billing_owed: true,
  client_floor: true, site_deploys: true, change_notes: true, meta: true,
  host_drives: { without: { grant_hash: WAY_IN, restore_hash: WAY_IN, restore_until: WAY_IN } }, host_drives_gone: true,
  copy_heads: "each night writes its own anew, and what the second copy said before a restore counts for nothing",
  sessions: SIGN_IN, ended_sessions: SIGN_IN, auth_states: SIGN_IN, pending_exchanges: SIGN_IN,
  revoke_outbox: "names the sign-in provider's sessions, which no restored site takes up again",
  admin_grants: SIGN_IN, admin_form_tokens: MOMENT, grant_admin_hits: MOMENT,
  relay_tokens: WAY_IN, relay_token_hosts: WAY_IN, remotes: WAY_IN, remote_devices: MOMENT, remote_wrong: MOMENT,
  reservations: "uploads that were still going on", limits_cache: AGAIN, guard: "always empty",
};

/** The fleet database (cloud/fleet/migrations) */
export const FLEET: Marks = {
  fleet_accounts: true, fleet_agents: true, fleet_hosts: true, fleet_chain_entries: true, fleet_chain_hashes: true,
  fleet_grants: true, fleet_transfers: true, fleet_transfer_results: true, fleet_retired_agents: true, fleet_fence_acks: true,
  fleet_revocations: true, fleet_host_certs: true, fleet_host_self_revocations: true, fleet_host_queue: true, fleet_host_liveness: true,
  // (each lets a computer in once: kept, so that it is still used up)
  fleet_pair_attestations: true, fleet_pairing_approvals: true, fleet_pairings: { without: { code_hash: MOMENT } },
  lease_clock: true, lease_pending: true, lease_nonce_floor: true,
  fleet_bucket_hits: MOMENT, fleet_request_nonces: MOMENT, fleet_pairing_nonces: MOMENT, lease_nonces: MOMENT,
  fleet_grant_decisions: "never outlives the batch that writes it", fleet_host_candidates: "each computer says its newest again",
};

const GONE_ACCESS = "of access that no longer exists; the object removes it itself";
/** An account's sync object, "acct:" (sync/account.ts, ../sync/e2e-chain.ts) */
export const ACCOUNT: Marks = {
  // (whose sign-in a browser had last, and which one began a checkpoint that is under way: a restore
  // writes null there, or RESTORE_WRITES)
  devices: { without: { session_hash: SIGN_IN } }, ck_holds: { without: { session: SIGN_IN } },
  meta: true, ops: true, refused: true, index_refs: true, log_digests: true, docs: true, holdings: true, files: true, plain_docs: true,
  pins: true, batch_holds: true, outbox: true,
  // (the keys, each wrapped for the account's devices and its recovery code: without these no file opens)
  e2e_chain: true, e2e_keyrings: true, e2e_wrappers: true, e2e_head: true, e2e_checkpoint: true, e2e_volume_wraps: true, e2e_volume_before: true,
  e2e_times: true, e2e_volumes_gone: true, e2e_record: true, e2e_code_asks: true,
  e2e_mailbox: MOMENT, e2e_cli_used: MOMENT, e2e_cli_joins: MOMENT,
  revoked_sessions: SIGN_IN, tickets: MOMENT, ticket_docs: MOMENT, doc_sockets: MOMENT, fences_due: SIGN_IN, forwards: MOMENT, cloud_feeds: MOMENT,
  reservations: "uploads that were still going on", finalized: "a day's answers, to a page that asks twice", reads: "one day's count",
  grants: GONE_ACCESS, access_log: GONE_ACCESS, agent_rates: GONE_ACCESS, ix_entries: GONE_ACCESS, ix_cursors: GONE_ACCESS,
};

/** A volume's object, "vol:", and an account's list of its volumes, "own:" (sync/volume.ts, feed.ts, cloud-limits.ts) */
export const VOLUME: Marks = {
  // (meta: a volume's HEAD, and its "deleting" and "closed": without them a deleted volume would come back)
  meta: true, volumes: true, jobs: true, pushes: true, push_sets: true,
  // (what it uses, and what pushes under way may still add)
  volume_use: true, uses: true, push_held: true, push_may: true, push_sent: true,
  feed: MOMENT, feed_ended: SIGN_IN,
};

/** A document of the older notebook sync, "doc:" (sync/doc.ts) */
export const DOCUMENT: Marks = {
  meta: { withoutKeys: { ck_key: "signs the document's own tokens: a new one is made when it's needed" } },
  acl: true, batches: true, clients: true, ranges: true, releases: true, snapshots: true, ck_debt: true,
  // (a document that was being brought to a newer form has both)
  clients_v3: true, ranges_v3: true,
  fenced: MOMENT, session_fences: SIGN_IN,
};

/** Kept, but a restore must end what it lets a computer or a person do before the site is opened: as what was ended after the
 * records were made isn't in them.  The rows stay, so that no number is used twice.  The test asks for a row of each as soon as something reads a night to restore it */
export const RESTORE_ENDS: Record<string, string> = {
  fleet_grants: "what a computer may do: its person gives it again",
};

/** What a restore writes into a column that was left out and can't be null (every other gets null): SQL over the row's kept
 * columns.  A value no session's hash can equal (that is 64 hex digits), and another one in each row */
export const RESTORE_WRITES: Record<string, Record<string, string>> = {
  ck_holds: { session: "'restored:' || hold" },
};

/** What a restore sets in the share database, whatever the night has, once its rows are back and before the site is opened:
 * new shares wait to be looked at.  Else what waited, because that was turned on after the night, would be shown.  A person turns it off */
export const RESTORE_SETS = ["INSERT INTO meta (k, v) VALUES ('share_approval', 'on') ON CONFLICT(k) DO UPDATE SET v = 'on'"];

/** Every place the site's Workers keep something, by its production name in their settings (an object by the Worker whose class it is): its rows are in the nightly
 * records (by these marks), its files are copied as files, or text: left out, because.  One that isn't here is refused by
 * the test, so that none is switched on and forgotten */
export const STORES: Record<string, { rows: Marks } | { files: string } | string> = {
  "d1 sagebrush-share": { rows: SHARE }, "d1 sagebrush-fleet": { rows: FLEET },
  "durableObject sagebrush-site/SyncAccount": { rows: ACCOUNT }, "durableObject sagebrush-site/SyncVolume": { rows: VOLUME }, "durableObject sagebrush-site/SyncDoc": { rows: DOCUMENT },
  "r2 sagebrush-share": { files: "what people shared, and what the older notebook sync keeps" },
  "r2 sagebrush-cloud": { files: "My files, each volume sealed by its person's browsers" },
  "r2 sagebrush-folder-store": { files: "folders saved from people's own computers, each sealed there" },
  "durableObject sagebrush-folder-store/VolumeLedger": "what each folder takes up, counted again from its bucket; the site sets its limit there anew (putback.ts)",
  "d1 sagebrush-support": "counts of requests, an hour's for two days and a day's for thirty",
  "durableObject sagebrush-site/RemoteRelay": WAY_IN, "durableObject sagebrush-site/RemoteAccount": WAY_IN,
  "durableObject sagebrush-site/HostRelay": "what its connections carry, while they are open",
  "r2 sagebrush-releases": { files: "our published programs, all but dev/ (releases.ts): some can't be built again" },
  "r2 sagebrush-records": "the records themselves: the copier takes them to the second copy (copier.ts)",
  "r2 sagebrush-linux": "our own programs, nobody's data", "r2 sagebrush-preview": "our own pages before they're merged, nobody's data",
};

/** The tables that are SQLite's, Cloudflare's or the runtime's own */
const OWN = /^(sqlite_|_cf_|_portable_|d1_migrations$|portable_migrations$)/;
/** Of these tables, those without a mark */
export const unmarked = (tables: Iterable<string>, marks: Marks): string[] => [...tables].filter((t) => !OWN.test(t) && !Object.hasOwn(marks, t));

type Value = null | number | string | ArrayBuffer | Uint8Array;
type Row = Record<string, unknown>;
/** Runs one query that only reads, and gives its rows */
export type Ask = (sql: string) => Row[];

const quoted = (s: string) => `"${s.replaceAll('"', '""')}"`;
/** A value as JSON has it: bytes as {"b64": …}.  A number that JSON would change is refused, never rounded */
export function plain(v: Value): unknown {
  if (v === null || typeof v === "string") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v))) throw new Error("a number that can't be written exactly");
    return v;
  }
  const b = v instanceof Uint8Array ? v : new Uint8Array(v);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return { b64: btoa(s) };
}

/**
 * The records of one database or object, a line of JSON each: for each kept table {"table", "columns", "sql"}, its rows
 * as arrays, and {"end", "rows"}; last of all {"whole": the kept tables' names}.  Refuses before the first line if a table has no mark, or a mark names a column that
 * isn't there.  It never pauses: whoever reads it to its end at once has one moment.
 */
export function* lines(ask: Ask, marks: Marks): Generator<string> {
  const tables = ask("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name") as { name: string; sql: string }[];
  const missing = unmarked(tables.map((t) => t.name), marks);
  if (missing.length) throw new Error(`no mark for ${missing.join(", ")}: is it kept, or left out? (web/cloud/records/marks.ts)`);
  const kept = tables.filter((t) => !OWN.test(t.name) && typeof marks[t.name] !== "string").map((t) => {
    const mark = marks[t.name] as Exclude<Mark, string>, without = mark !== true && "without" in mark ? mark.without : {};
    // (of xinfo's columns, the computed ones are left to the table itself)
    const all = ask(`SELECT name, hidden FROM pragma_table_xinfo('${t.name.replaceAll("'", "''")}')`) as { name: string; hidden: number }[];
    for (const c of Object.keys(without)) if (!all.some((a) => a.name === c)) throw new Error(`${t.name} has no column ${c}`);
    const columns = all.filter((c) => c.hidden === 0 && !Object.hasOwn(without, c.name)).map((c) => c.name);
    return { ...t, columns, keys: mark !== true && "withoutKeys" in mark ? Object.keys(mark.withoutKeys) : [] };
  });
  for (const t of kept) {
    yield JSON.stringify({ table: t.name, columns: t.columns, sql: t.sql });
    const where = t.keys.length ? ` WHERE k NOT IN (${t.keys.map((k) => `'${k.replaceAll("'", "''")}'`).join(", ")})` : "";
    let n = 0;
    for (const r of ask(`SELECT ${t.columns.map(quoted).join(", ")} FROM ${quoted(t.name)}${where}`)) {
      n++;
      yield JSON.stringify(t.columns.map((c) => plain(r[c] as Value)));
    }
    yield JSON.stringify({ end: t.name, rows: n });
  }
  yield JSON.stringify({ whole: kept.map((t) => t.name) });
}

/** The same lines, followed as they pass: whether each table and the whole are complete.  Its errors quote nothing */
export class Whole {
  readonly tables: Record<string, number> = Object.create(null);
  private table: { name: string; columns: string[]; rows: number } | null = null;
  done = false;
  /** Of a row: its table and values by column; else null */
  take(line: string): { table: string; row: Row } | null {
    let l: unknown;
    try { l = JSON.parse(line); } catch { l = null; }
    const o = l as Record<string, unknown>, t = this.table;
    if (this.done || line.includes("\n") || !l || typeof l !== "object") throw new Error("not a line of the records");
    if (Array.isArray(l)) {
      if (!t || l.length !== t.columns.length) throw new Error("a row of no table, or of another form");
      t.rows++;
      const row = l as unknown[];
      return { table: t.name, row: Object.fromEntries(t.columns.map((c, i) => [c, row[i]])) };
    }
    if (typeof o.table === "string" && Array.isArray(o.columns) && !t && !(o.table in this.tables)) this.table = { name: o.table, columns: o.columns as string[], rows: 0 };
    else if (typeof o.end === "string" && t?.name === o.end && t.rows === o.rows) { this.tables[t.name] = t.rows; this.table = null; }
    else if (Array.isArray(o.whole) && !t && JSON.stringify(o.whole) === JSON.stringify(Object.keys(this.tables))) this.done = true;
    else throw new Error("a table that isn't whole");
    return null;
  }
  /** At the end: every table's name and count of rows, those without any too */
  end(): Record<string, number> {
    if (!this.done) throw new Error("the lines end too soon");
    return { ...this.tables };
  }
}
