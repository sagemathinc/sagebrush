// Starts the second copy's copier (../records/keeper.ts), on a machine that does nothing else and where nothing listens:
//   bun second-copy.ts SETTINGS.json STATE-DIR
// SETTINGS.json: readable by the one user it runs as and nobody else, or it doesn't start.
//   {"site": "https://…", "fingerprint": "…", "recipient": "age1…", "word_key": "<PKCS #8, base64>",
//    "from": {"cloud": S3, "share": S3, "folders": S3, "nights": S3}, "to": {"files": S3, "records": S3}}
//   S3: {"endpoint", "bucket", "region", "accessKeyId", "secretAccessKey"}
// The keys: under "from", one that only reads; under "to", ones that list and write, and can't delete; "word_key" is for its word to
// the site alone.  None of them is ever written out, nor what a store answered.
// STATE-DIR: status.json after each round, and alarm.txt while there is something that a person must hear (one line each).
import * as age from "age-encryption";
import { createHash } from "node:crypto";
import { fstatSync, openSync, closeSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { copyDoor, siteBucket, siteNights } from "../records/doors.ts";
import { poster } from "../records/address.ts";
import { keep, Keeper, statusFrom } from "../records/keeper.ts";
import type { S3Config } from "./r2-s3.ts";

export interface Settings { site: string; fingerprint: string; recipient: string; word_key: string; from: Record<"cloud" | "share" | "folders" | "nights", S3Config>; to: Record<"files" | "records", S3Config> }
/** Says which setting is wrong, never its value */
export function settingsOf(text: string): Settings {
  let s: Settings;
  try { s = JSON.parse(text) as Settings; } catch { throw new Error("the settings aren't JSON"); }
  const only = (o: unknown, names: string[], what: string) => {
    if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error(`${what} is missing`);
    for (const n of names) if (!Object.hasOwn(o, n)) throw new Error(`${what} has no ${n}`);
    if (Object.keys(o).length !== names.length) throw new Error(`${what} has a name that isn't known`);
  };
  only(s, ["site", "fingerprint", "recipient", "word_key", "from", "to"], "the settings' file");
  only(s.from, ["cloud", "share", "folders", "nights"], "from"); only(s.to, ["files", "records"], "to");
  if (!/^https:\/\/[a-z0-9.-]+$/.test(s.site)) throw new Error("site isn't an https address without a path");
  if (!/^[0-9a-f]{64}$/.test(s.fingerprint)) throw new Error("fingerprint isn't one");
  if (!/^age1[0-9a-z]{58}$/.test(s.recipient)) throw new Error("recipient isn't an age key");
  if (typeof s.word_key !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(s.word_key)) throw new Error("word_key isn't base64");
  const all = [...Object.entries(s.from).map(([n, c]) => [`from.${n}`, c] as const), ...Object.entries(s.to).map(([n, c]) => [`to.${n}`, c] as const)];
  for (const [n, c] of all) {
    only(c, ["endpoint", "bucket", "region", "accessKeyId", "secretAccessKey"], n);
    if (!Object.values(c).every((v) => typeof v === "string" && v)) throw new Error(`${n} has an empty value`);
    // (this machine itself: for a trial)
    if (!/^(?:https:\/\/[a-z0-9.-]+|http:\/\/127\.0\.0\.1:\d+)$/.test(c.endpoint)) throw new Error(`${n}: endpoint isn't an https address without a path`);
  }
  // (one key for both sides could undo what the other holds; one store for two would mix them)
  for (const t of Object.values(s.to)) for (const f of Object.values(s.from)) if (t.accessKeyId === f.accessKeyId || (t.endpoint === f.endpoint && t.bucket === f.bucket)) throw new Error("a store or a key of the copy is one of the site's too");
  if (new Set(all.map(([, c]) => `${c.endpoint} ${c.bucket}`)).size !== all.length) throw new Error("two of the stores are the same one");
  return s;
}
/** The file, if it is a plain one of ours that nobody else can read */
export function ownFile(path: string): string {
  const f = openSync(path, "r");
  try {
    const st = fstatSync(f);
    if (!st.isFile() || st.uid !== process.getuid!() || (st.mode & 0o077) !== 0) throw new Error("the settings' file must be this user's own, and readable by nobody else (chmod 600)");
    return readFileSync(f, "utf8");
  } finally { closeSync(f); }
}
/** How the site stands: as somebody who isn't signed in sees it (web/cloud/shut.ts) */
export const lookAt = (site: string, fetchImpl: typeof fetch = fetch) => async (): Promise<string> => {
  try {
    const r = await fetchImpl(`${site}/api/share/me`, { headers: { accept: "application/json" }, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(15_000) }), t = await r.text();
    const j = ((): { error?: { code?: unknown } } | null => { try { return JSON.parse(t); } catch { return null; } })();
    return r.status === 503 && j?.error?.code === "shut" ? "shut" : j && (r.status === 200 || r.status === 401) ? "open" : `it answers ${r.status}`;
  } catch { return "no answer"; }
};
const encrypt = async (recipient: string, bytes: Uint8Array): Promise<Uint8Array> => { const e = new age.Encrypter(); e.addRecipient(recipient); return e.encrypt(bytes); };

export async function start(settings: string, dir: string, o: { stop?: () => boolean; sleep?: (ms: number) => Promise<void>; fetch?: typeof fetch; quiet?: number; began?: () => void } = {}): Promise<void> {
  const s = settingsOf(ownFile(settings)), at = join(dir, "status.json"), alarm = join(dir, "alarm.txt");
  if (!statSync(dir).isDirectory()) throw new Error("the second name isn't a folder");
  const write = (path: string, text: string) => { writeFileSync(`${path}.new`, text, { mode: 0o600 }); renameSync(`${path}.new`, path); };
  // (a store that doesn't answer is given up, tried again, and heard of)
  const limited = (c: S3Config): S3Config => ({ ...c, quiet: o.quiet ?? 60_000 });
  let before: string | null = null;
  try { before = readFileSync(at, "utf8"); } catch { /* (the first start) */ }
  const k = new Keeper({
    buckets: { cloud: siteBucket(limited(s.from.cloud)), share: siteBucket(limited(s.from.share)), folders: siteBucket(limited(s.from.folders)) }, nights: siteNights(limited(s.from.nights)),
    files: copyDoor(limited(s.to.files), false), records: copyDoor(limited(s.to.records), false),
    lock: { recipient: s.recipient, fingerprint: s.fingerprint, encrypt }, hash: { md5: (b) => createHash("md5").update(b).digest("hex") },
    look: lookAt(s.site, o.fetch), key: s.word_key, site: s.site, copied: poster(s.site, "copied", o.fetch), here: poster(s.site, "here", o.fetch),
  }, statusFrom(before, Date.now()));
  let last = "";
  o.began?.();
  await keep(k, {
    stop: o.stop ?? (() => false), sleep: o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    after: async () => {
      const said = k.alarms().map((x) => `${x}\n`).join("");
      write(at, JSON.stringify(k.status) + "\n");
      if (said) write(alarm, said); else rmSync(alarm, { force: true });
      // (into the machine's log only when it's another than before: numbers of minutes don't make it one)
      const form = said.replace(/\d+ (minutes|hours)/g, "");
      if (form !== last) { console.log(said ? `ALARM\n${said.trimEnd()}` : "no alarm any more"); last = form; }
    },
  });
}

if (import.meta.main) {
  const [settings, dir] = process.argv.slice(2);
  if (!settings || !dir) { console.error("usage: bun second-copy.ts SETTINGS.json STATE-DIR"); process.exit(2); }
  // (whatever it was at: the next start goes on from what the stores have)
  for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => process.exit(0));
  let what = "not started";
  start(settings, dir, { began: () => { what = "stopped"; } }).catch((e) => { console.error(`${what}: ${(e as Error).message}`); process.exit(1); });
}
