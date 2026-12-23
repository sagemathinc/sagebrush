// The DEV delete probe: on real R2, what the tests' stand-in can't show about a cloud volume's deletes (r2-delete.mjs,
// volume.ts's purge): that R2 accepts the delete-only credential, refuses it for another volume and for a read, a write
// and a listing, and that a purge leaves the volume beside it as it was.
//
// DEV only.  This module is imported by web/cloud/site/src/dev.ts (the dev entry) and web/cloud/sync/test-entry.ts, and
// by no other entry (web/cloud/site/test-no-probe-in-prod.mjs, which also holds DEV's binding to DEV's bucket); each call
// checks the site's name first, and a run, before any delete, that its binding is the bucket its signed requests name.
//
// - The route, POST /api/cloud/dev/delete-probe, answers 404 with an empty body to anything but a well-formed request with
//   DEV's token, as the size probe's does (dev-probe.ts): exactly {op, run, token, version}, the token compared in constant time.
//   version is the deployment the caller expects: run and check refuse any other before they touch anything.
// - It works on two volumes of its own, A (deleted) and B (its neighbour), of an owner of its own.  Their ids are hashes
//   of the run id under this probe's label, never taken from the request, so it can name no person's volume.  It
//   deletes only what a run made: a delete it signs names keys listed after the run wrote them, and before a purge
//   every object in the volume is checked to be the run's, by its bytes (one that isn't: nothing is purged).
// - An answer has statuses, R2's error codes and counts: no key, no volume id, no credential.
//
//   run      makes A and B, and goes through the steps below; it stops at the first that fails, and then empties both.
//            Refused if either exists.  One that passes leaves B, for check, and beside it a note of the pass: the
//            deployment it was on, and digests of B's inventory and of its HEAD (bytes, etag, upload time).
//   check    70 minutes to 40 hours later: the run passed (its note), nothing of A came back, B is still what the note
//            says, and A's purge says "deleted"; then it empties B.  (Too early, it leaves B for the next check.  Not
//            later: the bucket expires staging, B's too, at 2 days.)  Any other check, passed or not, is the run's last:
//            it marks the note "ended" before it empties B, and one that finds something wrong before it deletes anything.
//            (One whose answer is lost can't be repeated either: that takes a new run.)
//   cleanup  marks the note "ended", then empties both, whatever state a run left them in; to be repeated until it answers
//            ok (again 70 minutes).
//
// A volume with a HEAD the run didn't write is left alone, all of it, and the answer says so.
//
// A run killed on the way leaves at most its two volumes, 14 small objects of made-up data each (the staged ones expire
// at 2 days); the two volume objects keep a few rows for good, saying "deleted" once both are emptied.  And the runner has written down the run id that cleanup needs.
//
// It calls the volume's purge itself: the registry's alarm and an account's purge are not exercised.
import { same } from "../../sync-protocol/protocol.ts";
import type { Namespace } from "../../sync/env.ts";
import { boundedText } from "./dev-probe.ts";
import { deleteCredential, r2Config, readCredential } from "./r2-auth.mjs";
import { sendDelete, signedSend } from "./r2-delete.mjs";
import { keys, type CloudBucket, type Head, type SyncVolume } from "./volume.ts";

export const DELETE_PROBE_PATH = "/api/cloud/dev/delete-probe";
const LABEL = "cloud-delete-probe";
/** The one site and the one bucket it works on (and a test's own machine). */
const HOSTS = new Set(["dev.sagebrush.space", "127.0.0.1"]), BUCKET = "sagebrush-cloud-dev";
const VERSION = /^[0-9A-Za-z-]{0,64}$/;
const RUN = /^[0-9a-f]{16}$/;
const OPS = new Set(["run", "check", "cleanup"]);
/** A HEAD the run wrote was uploaded within this of the time it says (the volume's clock against R2's, and its PUT) */
const CLOCK_MS = 60_000;

export interface DeleteProbeEnv {
  SHARE_DEV?: string;
  CLOUD_VOLUMES?: string;
  DEV_AUTH_TOKEN?: string;
  CLOUD_BUCKET?: CloudBucket;
  SYNC_VOLUME?: Namespace<SyncVolume>;
  SYNC_PREAUTH?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  CF_VERSION_METADATA?: { id: string };
}
/** (said of a volume left as it is: the runner looks for these words) */
const NOT_OURS = "left as it is: something in it isn't the run's";
type Step = { what: string; ok: boolean; status?: number; code?: string; count?: number };

const enc = new TextEncoder();
const sha = async (b: string | ArrayBuffer | Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", typeof b === "string" ? enc.encode(b) : (b as ArrayBuffer)));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const label = (run: string, what: string) => `${LABEL}\n${run}\n${what}`;
/** The run's volume `which`: its id, as volume.ts writes them (26 lower-case base32 characters). */
export async function probeVid(run: string, which: "A" | "B"): Promise<string> {
  return Array.from((await sha(label(run, which))).slice(0, 26), (x) => "abcdefghijklmnopqrstuvwxyz234567"[x & 31]).join("");
}
export const probeOwner = async (run: string): Promise<string> => hex(await sha(label(run, "owner")));

/** The objects a run puts in volume `which`, by role: their bytes, from the run id alone, and their names. */
async function contents(run: string, which: "A" | "B") {
  const one = async (role: string) => {
    const bytes = enc.encode(label(run, `${which} ${role}`));
    return { bytes, name: hex(await sha(bytes)) };
  };
  return { config: await one("config"), key: await one("key"), snapshot: await one("snapshot"), index: await one("index"), pack: await one("pack"), extra: await one("extra"), left: await one("left"), spare: await one("spare") };
}
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

/** Every object of a volume, stored and staged: key, size, etag, upload time, the SHA-256 of its bytes, and HEAD's text;
 *  all from one read of the object (one that went since the listing is "gone"). */
type Item = { key: string; size: number; etag: string; at: number; sha: string; text?: string };
async function inventory(b: CloudBucket, vid: string): Promise<Item[]> {
  const out: Item[] = [];
  for (const prefix of [`v/${vid}/`, `up/${vid}/`])
    for (let cursor: string | undefined; ; ) {
      const page = await b.list({ prefix, cursor, limit: 1000 });
      for (const o of page.objects) {
        const got = await b.get(o.key), { size, etag, uploaded } = got ?? o, bytes = await got?.arrayBuffer();
        out.push({ key: o.key, size, etag, at: uploaded.getTime(), sha: bytes ? hex(await sha(bytes)) : "gone", ...(bytes && o.key === keys.head(vid) ? { text: new TextDecoder().decode(bytes) } : {}) });
      }
      if (!page.truncated) break;
      cursor = page.cursor;
    }
  return out.sort((x, y) => (x.key < y.key ? -1 : 1));
}

/** R2's answer: its status, its error code if it sent one, and each key it names an error for.  (Codes only: its messages
 *  could name keys) */
async function answer(r: Response): Promise<{ status: number; code?: string; perKey: Map<string, string> }> {
  const text = await r.text(), code = (s: string) => /<Code>([A-Za-z]{1,40})<\/Code>/.exec(s)?.[1] ?? "unknown";
  const perKey = new Map<string, string>();
  for (const [, e] of text.matchAll(/<Error>(.*?)<\/Error>/gs)) {
    const k = /<Key>([^<]*)<\/Key>/.exec(e)?.[1];
    if (k !== undefined && r.status === 200) perKey.set(k, code(e));
  }
  return { status: r.status, ...(r.status >= 300 ? { code: code(text) } : {}), perKey };
}
/** Whether that answer refuses `key` for want of permission: the whole request, or that key (S3 may say 200 and name it).
 *  Any other error, a bad signature's or an expired credential's, is not a refusal. */
const refused = (a: Awaited<ReturnType<typeof answer>>, key: string) => (a.status === 403 ? a.code === "AccessDenied" : a.status === 200 && a.perKey.get(key) === "AccessDenied");

class Stop extends Error {}

/** The note a run leaves in B's staging when it passed: the deployment it was on, and the digests of B's inventory and of
 *  its HEAD's entry there.  "ended" once a check has had its last word or a cleanup begun: the digests stay, the pass doesn't. */
type Note = { state: "passed" | "ended"; version: string; inventory: string; head: string };
const noteKey = (vid: string) => `up/${vid}/passed`;
const digest = async (x: unknown) => hex(await sha(JSON.stringify(x)));
const writeNote = async (b: CloudBucket, run: string, n: Note) => void (await b.put(noteKey(await probeVid(run, "B")), [label(run, "note"), n.state, n.version, n.inventory, n.head].join("\n")));
/** (null: no note, or not this run's) */
async function readNote(b: CloudBucket, run: string): Promise<Note | null> {
  const r = await b.get(noteKey(await probeVid(run, "B"))), text = r ? await r.text() : "", head = label(run, "note\n");
  const m = text.startsWith(head) ? /^(passed|ended)\n([0-9A-Za-z-]{1,64})\n([0-9a-f]{64})\n([0-9a-f]{64})$/.exec(text.slice(head.length)) : null;
  return m && { state: m[1] as Note["state"], version: m[2], inventory: m[3], head: m[4] };
}
/** No check of this run passes from here on.  Throws if that couldn't be written: nothing may be deleted then. */
async function endRun(b: CloudBucket, run: string): Promise<void> {
  const n = await readNote(b, run);
  if (n?.state === "passed") await writeNote(b, run, { ...n, state: "ended" });
}
const headEntry = (inv: Item[]) => inv.find((x) => x.text !== undefined);
/** Whether `x` is the HEAD the run itself wrote in `which`, as created (generation 0) or committed (1): every field, and
 *  uploaded when it says; and for B, once a run has passed, the very upload its note has. */
async function headOurs(b: CloudBucket, run: string, which: "A" | "B", x: Item): Promise<boolean> {
  const o = await contents(run, which), note = which === "B" ? await readNote(b, run) : null;
  let h: Partial<Head> | null = null;
  try {
    h = JSON.parse(x.text!);
  } catch {}
  const at = h?.time_ms;
  if (typeof at !== "number" || !(Math.abs(x.at - at) <= CLOCK_MS)) return false;
  const as = (c: Pick<Head, "snapshot" | "generation" | "declared_bytes" | "index">): string => JSON.stringify({ v: 1, snapshot: c.snapshot, generation: c.generation, device: LABEL, time_ms: at, declared_bytes: c.declared_bytes, index: c.index, locator: null, sealed_meta: label(run, which) });
  const written = [as({ snapshot: null, generation: 0, declared_bytes: 0, index: [] }), as({ snapshot: o.snapshot.name, generation: 1, declared_bytes: 1, index: [o.index.name] })];
  return written.includes(x.text!) && (!note || note.head === (await digest(x)));
}
/** Whether everything in the run's volume `which` is what a run writes, by its bytes (HEAD's by headOurs). */
async function onlyOurs(b: CloudBucket, run: string, which: "A" | "B"): Promise<boolean> {
  const vid = await probeVid(run, which), names = new Set([...Object.values(await contents(run, "A")), ...Object.values(await contents(run, "B"))].map((x) => x.name));
  for (const x of await inventory(b, vid)) {
    const ours = x.key === keys.head(vid) ? x.text !== undefined && (await headOurs(b, run, which, x)) : names.has(x.sha) || (which === "B" && x.key === noteKey(vid) && (await readNote(b, run)) !== null);
    if (!ours) return false;
  }
  return true;
}
/** The volume's own purge of `which`, called only if everything there is the run's; then what is still listed. */
async function purgeOurs(env: DeleteProbeEnv, run: string, which: "A" | "B"): Promise<{ state: "deleted" | "deleting" | "stuck" | "refused" | "not ours"; status?: number; left: number }> {
  const b = env.CLOUD_BUCKET!, ns = env.SYNC_VOLUME!, vid = await probeVid(run, which);
  if (!(await onlyOurs(b, run, which))) return { state: "not ours", left: (await inventory(b, vid)).length };
  const p = await ns.get(ns.idFromName("vol:" + vid)).purge({ vid, owner: await probeOwner(run) }), left = (await inventory(b, vid)).length;
  if ("error" in p) return { state: "refused", status: p.error.status, left };
  return p.ok.state === "deleting" ? { state: p.ok.stuck ? "stuck" : "deleting", status: p.ok.status, left } : { state: "deleted", left };
}
/** Empties `which`, as a step: nothing left listed ("deleted" comes later, from cleanup). */
async function empty(env: DeleteProbeEnv, run: string, which: "A" | "B", what: string, steps: Step[]): Promise<void> {
  try {
    const r = await purgeOurs(env, run, which);
    steps.push({ what: r.state === "not ours" ? `${what} (${NOT_OURS})` : what, ok: r.left === 0 && (r.state === "deleting" || r.state === "deleted"), count: r.left, status: r.status });
  } catch {
    steps.push({ what, ok: false });
  }
}

/** The run: every step in order, the first failure ending it; then what it made is emptied. */
async function probeRun(env: DeleteProbeEnv, run: string, steps: Step[]): Promise<void> {
  const began = { made: false };
  try {
    await runSteps(env, run, steps, began);
  } catch (e) {
    if (!(e instanceof Stop)) steps.push({ what: "no step threw", ok: false });
    // (volumes that were there before this run aren't its own to empty)
    if (began.made) for (const which of ["A", "B"] as const) await empty(env, run, which, `after the failure, ${which} is emptied`, steps);
  }
}
async function runSteps(env: DeleteProbeEnv, run: string, steps: Step[], began: { made: boolean }): Promise<void> {
  const step = (what: string, ok: boolean, more: Omit<Step, "what" | "ok"> = {}) => {
    steps.push({ what, ok, ...more });
    if (!ok) throw new Stop();
  };
  // (the feature's switch; check and cleanup work without it)
  step("cloud volumes are on", env.CLOUD_VOLUMES === "1");
  const c = r2Config(env);
  if ("missing" in c) return; // (handleDeleteProbe checked)
  const b = env.CLOUD_BUCKET!, ns = env.SYNC_VOLUME!, owner = await probeOwner(run), who = { owner, device: LABEL };
  const [A, B] = [await probeVid(run, "A"), await probeVid(run, "B")];
  const vol = (vid: string) => ns.get(ns.idFromName("vol:" + vid));
  const there = async (key: string) => (await b.head(key)) !== null;
  for (const vid of [A, B]) {
    const h = await vol(vid).head({ owner });
    step("neither volume exists yet", "error" in h && h.error.status === 404 && (await inventory(b, vid)).length === 0);
  }

  began.made = true;

  // ---- both volumes, made and committed as a device's are; then one more push, staged and never committed
  const [inA, inB] = [await contents(run, "A"), await contents(run, "B")];
  const pushes: Record<string, string> = {}, reader = await readCredential(c.ok, A);
  const send = async (cr: typeof reader, q: Parameters<typeof signedSend>[2]) => answer(await signedSend(c.ok, cr, q));
  for (const [vid, o] of [[A, inA], [B, inB]] as const) {
    const made = await vol(vid).create({ ...who, vid, sealed_meta: label(run, vid === A ? "A" : "B"), config: b64(o.config.bytes), key_commitment: LABEL, key: b64(o.key.bytes) });
    step("a volume is made", "ok" in made);
    if (vid === A) {
      // (the binding wrote it, a signed request naming DEV's bucket reads it: they are one bucket)
      const r = await send(reader, { method: "GET", key: keys.config(A) });
      step("the bucket is DEV's: A's read credential reads what was written", r.status === 200, { status: r.status, code: r.code });
    }
    const push = async (staged: { bytes: Uint8Array; name: string }[]) => {
      const p = await vol(vid).push({ ...who, base_generation: 0 });
      if ("error" in p) return null;
      for (const x of staged) await b.put(keys.staging(vid, p.ok.push_id) + x.name, x.bytes, { sha256: x.name });
      return p.ok.push_id;
    };
    const rest = await push([o.left, o.spare]), first = await push([o.snapshot, o.index, o.pack, o.extra]);
    const done = first && (await vol(vid).commit({ ...who, push_id: first, base_generation: 0, snapshot: o.snapshot.name, index: [o.index.name], packs: [o.pack.name, o.extra.name], locator: null, declared_bytes: 1 }));
    step("it takes a commit", !!rest && !!done && "ok" in done);
    pushes[vid] = rest!;
  }
  const before = await inventory(b, B);
  step("the neighbour is whole", await whole(b, run, before), { count: before.length });

  // ---- one delete credential, A's, for all that follows: it works first, and still works last, so a refusal between is
  // R2's word on the request, not on a bad signature or an expired credential
  const now = Date.now(), cred = await deleteCredential(c.ok, A, now);
  const made = new Set([...before, ...(await inventory(b, A))].map((x) => x.key));
  const del = async (ks: string[]) => {
    // (every key is one the run made, listed above; anything else is a bug here, and nothing is sent)
    if (!ks.length || !ks.every((k) => made.has(k))) throw new Error("a key the run didn't make");
    return answer(await sendDelete(c.ok, cred, ks));
  };
  const mine = { left: keys.staging(A, pushes[A]) + inA.left.name, spare: keys.staging(A, pushes[A]) + inA.spare.name, extra: keys.data(A, inA.extra.name) };
  const theirs = { stored: keys.data(B, inB.pack.name), staged: keys.staging(B, pushes[B]) + inB.left.name };
  let r = await del([mine.left]);
  step("A's credential deletes an object of A's", r.status === 200 && r.perKey.size === 0 && !(await there(mine.left)), { status: r.status, code: r.code });
  for (const [what, key] of Object.entries(theirs)) {
    r = await del([key]);
    step(`and is refused a ${what} object of B's`, refused(r, key) && (await there(key)), { status: r.status, code: r.code ?? r.perKey.get(key) });
  }
  // (R2 may refuse a mixed request whole, or do A's part: B's object stays either way)
  r = await del([mine.extra, theirs.stored]);
  step("and in one request with an object of A's", refused(r, theirs.stored) && (await there(theirs.stored)), { status: r.status, code: r.code ?? r.perKey.get(theirs.stored), count: (await there(mine.extra)) ? 0 : 1 });

  // ---- deletes only: reading, writing and listing A itself are refused (the read credential's own request worked, above)
  const config = keys.config(A), put = keys.staging(A, pushes[A]) + inB.spare.name;
  r = await send(reader, { method: "GET", key: keys.config(B) });
  step("A's read credential is refused B", r.status === 403 && r.code === "AccessDenied", { status: r.status, code: r.code });
  r = await send(cred, { method: "GET", key: config });
  step("the delete credential is refused a read", r.status === 403 && r.code === "AccessDenied", { status: r.status, code: r.code });
  r = await send(cred, { method: "PUT", key: put, body: inB.spare.bytes });
  step("and a write", r.status === 403 && r.code === "AccessDenied" && !(await there(put)), { status: r.status, code: r.code });
  r = await send(cred, { method: "GET", query: `list-type=2&prefix=${encodeURIComponent(`v/${A}/`)}` });
  step("and a listing", r.status === 403 && r.code === "AccessDenied", { status: r.status, code: r.code });
  r = await del([mine.spare]);
  step("and it still deletes an object of A's", r.status === 200 && r.perKey.size === 0 && !(await there(mine.spare)), { status: r.status, code: r.code });

  // ---- the purge itself, and B after it
  const p = await purgeOurs(env, run, "A");
  step("everything in A is the run's own", p.state !== "not ours");
  step("A's purge deletes, and waits for a last upload", p.state === "deleting", { status: p.status });
  step("nothing of A is listed", p.left === 0, { count: p.left });
  const after = await inventory(b, B);
  step("B is as it was: every key, byte, etag and upload time", JSON.stringify(after) === JSON.stringify(before), { count: after.length });
  const note: Note = { state: "passed", version: env.CF_VERSION_METADATA!.id, inventory: await digest(before), head: await digest(headEntry(before)) };
  await writeNote(b, run, note);
  step("the pass is noted, for check", JSON.stringify(await readNote(b, run)) === JSON.stringify(note));
}

/** Whether B's inventory is exactly what a run put there; and, given the note, the very uploads the run ended with. */
async function whole(b: CloudBucket, run: string, inv: Item[], note?: Note | null): Promise<boolean> {
  const o = await contents(run, "B"), vid = await probeVid(run, "B");
  inv = inv.filter((x) => x.key !== noteKey(vid)); // (the note itself: read by readNote)
  const head = headEntry(inv);
  if (!head || !(await headOurs(b, run, "B", head)) || (note && note.inventory !== (await digest(inv)))) return false;
  // (each object: its place without the volume's id and the push's, and its bytes; HEAD's are checked above)
  const got = inv.map((x) => { const [top, , ...rest] = x.key.split("/"); return top === "up" ? `up ${rest[1]} ${x.sha}` : rest[0] === "HEAD" ? "HEAD" : `${rest.join("/")} ${x.sha}`; }).sort();
  const n = (x: { name: string }, dir: string) => `${dir}${x.name} ${x.name}`;
  const want = ["HEAD", `config ${o.config.name}`, n(o.key, "keys/"), n(o.snapshot, "snapshots/"), n(o.index, "index/"), ...[o.pack, o.extra].map((x) => n(x, `data/${x.name.slice(0, 2)}/`)), ...[o.snapshot, o.index, o.pack, o.extra, o.left, o.spare].map((x) => `up ${x.name} ${x.name}`)].sort();
  return JSON.stringify(got) === JSON.stringify(want);
}

/** The deployment the run passed on, if it did; and whether B was left for another check. */
type Checked = { ran?: string | null; again?: boolean };
async function probeCheck(env: DeleteProbeEnv, run: string, steps: Step[], out: Checked): Promise<void> {
  const b = env.CLOUD_BUCKET!, ns = env.SYNC_VOLUME!, owner = await probeOwner(run), [A, B] = [await probeVid(run, "A"), await probeVid(run, "B")];
  const stub = ns.get(ns.idFromName("vol:" + A));
  // (only a volume whose purge has begun: check never starts one)
  const h = await stub.head({ owner });
  if (!("error" in h && h.error.code === "deleted")) return void steps.push({ what: "A's purge had begun", ok: false, ...("error" in h ? { status: h.error.status } : {}) });
  // ---- everything that is there to see, before anything is deleted
  const note = await readNote(b, run), good = () => steps.every((s) => s.ok);
  out.ran = note?.state === "passed" ? note.version : null;
  steps.push({ what: "the run passed, by its own note, and no check or cleanup has ended it", ok: out.ran !== null });
  const back = (await inventory(b, A)).length;
  steps.push({ what: "nothing of A has come back", ok: back === 0, count: back });
  const inv = await inventory(b, B);
  steps.push({ what: "B is as the run left it: every key, byte, etag and upload time", ok: await whole(b, run, inv, note), count: inv.length });
  // (a failure is written down before the purges below delete what showed it.  If that can't be written, this throws, and
  // what showed it is still there for the next check)
  if (!good()) await endRun(b, run);
  const p = await purgeOurs(env, run, "A");
  // (only too early: B stays for the next check.  Otherwise this check was the last word, passed or not)
  const early = good() && p.state === "deleting" && p.left === 0;
  steps.push({ what: "A's purge says deleted", ok: p.state === "deleted", status: p.status });
  steps.push({ what: "nothing of A is listed", ok: p.left === 0, count: p.left });
  if (early) return void (out.again = true);
  // (passed or not, and before B goes: if emptying B fails, this check has failed, and a repeat must not pass)
  await endRun(b, run);
  await empty(env, run, "B", "B is emptied, its check done", steps);
}

async function probeCleanup(env: DeleteProbeEnv, run: string, steps: Step[]): Promise<void> {
  // (first of all: it deletes what a check would have seen)
  await endRun(env.CLOUD_BUCKET!, run);
  for (const which of ["A", "B"] as const) {
    const what = `${which} is deleted, with nothing left`;
    // (one that throws doesn't keep the other from its cleanup)
    try {
      const r = await purgeOurs(env, run, which);
      steps.push({ what: r.state === "not ours" ? `${what} (${NOT_OURS})` : what, ok: r.state === "deleted" && r.left === 0, count: r.left, status: r.status });
    } catch {
      steps.push({ what, ok: false });
    }
  }
}

/** The probe's route: null for any other path; 404 with an empty body for anything not allowed. */
export async function handleDeleteProbe(req: Request, env: DeleteProbeEnv): Promise<Response | null> {
  if (new URL(req.url).pathname !== DELETE_PROBE_PATH) return null;
  const no = () => new Response(null, { status: 404 });
  if (env.SHARE_DEV !== "1" || !env.DEV_AUTH_TOKEN || !env.CLOUD_BUCKET || !env.SYNC_VOLUME || !env.SYNC_PREAUTH || req.method !== "POST") return no();
  if (!(await env.SYNC_PREAUTH.limit({ key: req.headers.get("cf-connecting-ip") ?? "unknown" })).success) return no();
  const text = await boundedText(req, 1024);
  let x: Record<string, unknown> | null = null;
  try {
    x = JSON.parse(text ?? "");
  } catch {}
  if (!x || typeof x !== "object" || Array.isArray(x) || Object.keys(x).sort().join(",") !== "op,run,token,version") return no();
  const { op, run, token, version } = x;
  if (typeof op !== "string" || !OPS.has(op) || typeof run !== "string" || !RUN.test(run) || typeof version !== "string" || !VERSION.test(version) || typeof token !== "string" || !same(token, env.DEV_AUTH_TOKEN)) return no();
  const steps: Step[] = [], c = r2Config(env), out: Checked = {}, live = env.CF_VERSION_METADATA?.id ?? null;
  // (the binding's own bucket name can't be read here: a run compares the two before any delete)
  if ("missing" in c) steps.push({ what: `direct storage access is configured (${c.missing})`, ok: false });
  else steps.push({ what: "this is DEV: its site, and the bucket its signed requests name", ok: HOSTS.has(new URL(req.url).hostname) && c.ok.bucket === BUCKET });
  // (another deployment than the caller's: nothing is made, and a check leaves B for the next.  A cleanup works on any)
  if (steps[0].ok && op !== "cleanup") {
    steps.push({ what: "this is the deployment expected", ok: live !== null && version === live });
    if (op === "check" && !steps[1].ok) out.again = true;
  }
  if (steps.every((s) => s.ok))
    try {
      await (op === "run" ? probeRun(env, run, steps) : op === "check" ? probeCheck(env, run, steps, out) : probeCleanup(env, run, steps));
    } catch {
      // (what was thrown isn't answered: it could name a key)
      steps.push({ what: "no step threw", ok: false });
    }
  return Response.json({ op, run, version: live, ...out, pass: steps.length > 0 && steps.every((s) => s.ok), steps }, { headers: { "x-content-type-options": "nosniff" } });
}
