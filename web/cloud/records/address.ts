// Where the second copy's words reach the site, and how the copier sends them:
//   POST /api/copy/v1/copied   a night's word on volumes of My files (word.ts)      -> {answers: [...], hold: true or false}
//   POST /api/copy/v1/here     its word on one saved folder (folder.ts)             -> {here: true or false}
// The body is the signed word; nothing else is asked of who sends it, no cookie and no session.  The signature is checked before
// anything else is, the word is for this site and ten minutes old at most, and the same one sent twice changes nothing more.
// A word only ends a wait: no deletion begins by it.
//
// COPY_KEY: the public half of the copier's key pair (32 bytes in base64), which is for this alone; two with a space between while
// one takes the other's place.  Not set, or written wrong: there's no such address (404).

import { NightError } from "./night.ts";
import { hearFolder, type Heard } from "./folder.ts";
import { AGAIN_MS, copyKeys, copyStands, FAULTS, HEARD, put, SAID } from "./stands.ts";
import { hear, type Told } from "./word.ts";
export { copyKeys, copyStands };
import type { Db } from "./signed.ts";

export interface CopyEnv {
  COPY_KEY?: string; SITE_ORIGIN?: string; SITE_SHUT?: string; SHARE_DB?: unknown;
  SYNC_VOLUME?: { idFromName(name: string): unknown; get(id: never): unknown };
  /** how a person is told that something is wrong with the second copy: Cloudflare's send_email binding, and the two addresses.  Without all three only the
   * site's own job fails, and its admin page says it */
  COPY_MAIL?: { send(m: { from: string; to: string; subject: string; text: string }): Promise<unknown> }; COPY_MAIL_FROM?: string; COPY_MAIL_TO?: string;
}
const PATH = "/api/copy/v1/", MOST = { copied: 1 << 20, here: 4096 } as const;

const say = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
/** The body, or null: longer than it may be.  Never more of it is read */
async function body(r: Request, most: number): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = [], from = r.body?.getReader();
  let n = 0;
  for (; from; ) {
    const { done, value } = await from.read();
    if (done) break;
    if ((n += value.length) > most) { await from.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The site's trigger for copyScheduled alone; without it the look is with the daily jobs */
export const COPY_CRON = "41 * * * *";
function teller(env: CopyEnv): ((what: string) => Promise<unknown>) | undefined {
  const { COPY_MAIL: by, COPY_MAIL_FROM: from, COPY_MAIL_TO: to } = env, site = env.SITE_ORIGIN ?? "";
  return by && from && to ? (what) => by.send({ from, to, subject: `${site}: the second copy needs a look`, text: `At ${site}, ${what}.\n\nThe copy that is there stays as it is; nothing is deleted by this. Look at ${site.replace(/\/+$/, "")}/admin/health, and at the machine that the copier runs on.\n` }) : undefined;
}
/** The site's own look, as a copier that stopped can't say so: an error, and a person is told (`tell`; at most once a day), once no night's word
 * has come for more than 26 hours, counted from the first look if none ever came, or when the last one named faults.  Nothing where there
 * is no copier, or the site is shut */
export async function copyScheduled(env: CopyEnv, now = Date.now(), tell = teller(env)): Promise<void> {
  const v = (env.SITE_SHUT ?? "").trim(), db = env.SHARE_DB as Db;
  if (v !== "" && v !== "0") return;
  const s = await copyStands(env, now);
  if (!s) return;
  if (s.heard === null) await db.prepare(put(HEARD, now)).first();
  if (!s.bad) return;
  console.log(JSON.stringify({ code: "copy_bad", hours: s.hours, faults: s.faults }));
  const last = Number(((await db.prepare(`SELECT v FROM meta WHERE k = '${SAID}'`).first()) as { v: string } | null)?.v);
  // (written down once it went: one that couldn't be sent is sent at the next look)
  if (tell && !(last <= now && now - last < AGAIN_MS)) { await tell(s.bad); await db.prepare(put(SAID, now)).first(); }
  throw new Error(s.bad);
}

/** null: it's no request of this.  `here`: whether that folder is held with this very HEAD, by this very hold, written down in the same step with what was read (hostdrive/server.ts).
 * `holds`: whether deletions are held back, as the site's records were put back from an earlier time; not given, or no answer: yes, and the copy hides nothing */
export async function handleCopy(request: Request, env: CopyEnv, o: { here?: (folder: string, head: string, read: Heard) => Promise<boolean>; holds?: () => Promise<boolean>; now?: () => Date } = {}): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(PATH)) return null;
  const what = pathname.slice(PATH.length), keys = copyKeys(env.COPY_KEY), site = (env.SITE_ORIGIN ?? "").replace(/\/+$/, "");
  if ((what !== "copied" && what !== "here") || !keys.length || !site || !env.SHARE_DB || (what === "copied" ? !env.SYNC_VOLUME : !o.here)) return say(404, { error: { code: "missing" } });
  if (request.method !== "POST") return say(405, { error: { code: "method" } });
  const word = await body(request, MOST[what]).catch(() => null);
  if (!word) return say(413, { error: { code: "large" } });
  const v = (env.SITE_SHUT ?? "").trim(), with_ = { keys, site, now: o.now ?? (() => new Date()), shut: async () => v !== "" && v !== "0" };
  try {
    if (what === "here") return say(200, { here: await hearFolder({ ...with_, here: o.here! }, word) });
    const ns = env.SYNC_VOLUME!, db = env.SHARE_DB as Db, a = await hear({ ...with_, db, volume: (vid) => ns.get(ns.idFromName(`vol:${vid}`) as never) as Told }, word);
    await db.prepare(put(FAULTS, a.faults)).first();
    await db.prepare(put(HEARD, with_.now().getTime())).first();
    return say(200, { answers: a.answers, hold: (await o.holds?.().catch(() => true)) !== false });
  } catch (e) {
    // (why goes to nobody who only guesses: the copier's own log says what it sent)
    return e instanceof NightError ? say(403, { error: { code: "refused" } }) : say(503, { error: { code: "later" } });
  }
}

/** The copier's side: a word to one of the two, and what the site answered.  Anything but a good answer in time is an error */
export const poster = (site: string, what: "copied" | "here", fetchImpl: typeof fetch = fetch) => async (word: Uint8Array): Promise<unknown> => {
  const r = await fetchImpl(`${site}${PATH}${what}`, { method: "POST", body: word as Uint8Array<ArrayBuffer>, headers: { "content-type": "application/octet-stream" }, redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (r.status !== 200) { await r.body?.cancel(); throw new NightError(`the site answered ${r.status} to the copier's word`); }
  const b = await body(new Request(site, { method: "POST", body: r.body, duplex: "half" } as RequestInit), 1 << 20);
  if (!b) throw new Error("the site's answer is too long");
  const a = JSON.parse(new TextDecoder().decode(b)) as { here?: unknown };
  return what === "here" ? a?.here : a;
};
