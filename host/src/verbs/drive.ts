// The drive.* verbs: this host's folder saved to the person's cloud (drive/drive.ts, host/docs/drive.md). For the
// person's own paired clients; a peer host may call none of them, and no agent has a tool for them.
//   drive.status {} → {on, state, why?, folder?, site?, volume?, saved?, progress?, git?, skip?, rate?}
//   drive.look {folder, git?, skip?} → {folder, files, bytes, folders, left, stopped}   (reads no file, sends nothing)
//   drive.reach {site} → {reached}   (whether this host reaches that site: asked before anything else)
//   drive.on {folder, site, volume, grant, git?, skip?, rate?, seal?}, drive.set {paused?, git?, skip?, rate?},
//   drive.save {emptied?}, drive.off {} → the status
//   drive.sealed {volume, grant?} → the status   (what opens that copy is kept for the account: with `seal`, nothing is saved before, and no
//     access is asked for; `grant`: a newer one, in place of drive.on's)
//   drive.gone {keep, n} or {keep: false, kept: true} → the status   (what's gone from the folder and still in the copy, `away`
//     in the status: it stays there, or goes; `n` as in the status)
//   drive.made {path, keep} → the status   (a folder that looks like something a program makes again, `made` in the status: saved like
//     any other, or left out; null: the person's word on it is taken back)
//   drive.access {} → {site, volume, password, folder, home, generation, at?}   (what a browser needs to read the copy)
//   drive.restore {folder, site, volume, grant, password, generation?, at?, snapshot?, older?, rate?} → the status, whose `restore` says how it
//     goes; drive.restoreStop {}   (a saved copy put back into a folder here, replacing nothing); drive.restoreGently {}   (from now on it
//     gives way to others on the line)
//   drive.roomAsked {} → the status   (the disk has little room, `room` in the status: the person was asked, and said "Not now")
//   drive.changed <status>: told to every client when it changes
import { fsError } from "../files/place.ts";
import { Drive, GRANT_RE, RATE_DEFAULT, RATE_MAX, RATE_MIN, READ_GRANT_RE, RESTORE_RATE, siteOrigin, VOLUME_RE } from "../drive/drive.ts";
import { ERR } from "../protocol.ts";
import { obj, VerbError, type VerbTable } from "../verbs.ts";

const bad = (m: string) => new VerbError(ERR.BAD_PARAMS, m);
type P = Record<string, unknown>;
const folder = (p: P) => { if (typeof p.folder !== "string" || !p.folder || p.folder.length > 4096) throw bad("folder: an absolute path"); return p.folder; };
const bool = (p: P, k: string) => { if (p[k] !== undefined && typeof p[k] !== "boolean") throw bad(`${k}: true or false`); return p[k] as boolean | undefined; };
const skip = (p: P) => { if (p.skip === undefined) return undefined; const s = Drive.skipList(p.skip); if (!s) throw bad("skip: at most 100 names, patterns of names or paths"); return s; };
const rate = (p: P) => { const r = p.rate; if (r === undefined) return undefined; if (!Number.isSafeInteger(r) || (r !== 0 && ((r as number) < RATE_MIN || (r as number) > RATE_MAX))) throw bad(`rate: bytes a second, from ${RATE_MIN}, or 0 for no limit`); return r as number; };

// (a copy put back has a ceiling, and "no limit" isn't under it)
const backRate = (p: P) => { const r = p.rate; if (r === undefined) return RESTORE_RATE; if (!Number.isSafeInteger(r) || (r as number) < RATE_MIN || (r as number) > RESTORE_RATE) throw bad(`rate: bytes a second, from ${RATE_MIN} to ${RESTORE_RATE}`); return r as number; };

export function registerDriveVerbs(verbs: VerbTable, drive: Drive) {
  const reg = <T>(name: string, params: (p: P) => T, run: (p: T) => unknown) =>
    verbs.register({ name, params: (raw) => params(obj(raw)), handler: async (p) => { try { return await run(p); } catch (e) { if (e instanceof VerbError) throw e; const f = fsError(e); throw new VerbError(ERR.FILE, f.message, { reason: f.reason }); } } });
  reg("drive.status", () => ({}), () => drive.status());
  reg("drive.look", (p) => ({ folder: folder(p), git: bool(p, "git") ?? false, skip: skip(p) ?? [] }), (p) => drive.look(p));
  reg("drive.reach", (p) => { const site = siteOrigin(p.site); if (!site) throw bad("site: an https address (or a localhost one)"); return site; }, async (site) => ({ reached: await drive.reach(site) }));
  reg("drive.on", (p) => {
    const site = siteOrigin(p.site);
    if (!site) throw bad("site: an https address (or a localhost one)");
    if (typeof p.volume !== "string" || !VOLUME_RE.test(p.volume)) throw bad("volume: as the site named it");
    if (typeof p.grant !== "string" || !GRANT_RE.test(p.grant)) throw bad("grant: as the site gave it");
    return { folder: folder(p), site, volume: p.volume, grant: p.grant, git: bool(p, "git") ?? false, skip: skip(p) ?? [], rate: rate(p) ?? RATE_DEFAULT, seal: bool(p, "seal") ?? false };
  }, (p) => drive.turnOn(p));
  reg("drive.sealed", (p) => {
    if (typeof p.volume !== "string" || !VOLUME_RE.test(p.volume)) throw bad("volume: as the site named it");
    if (p.grant !== undefined && (typeof p.grant !== "string" || !GRANT_RE.test(p.grant))) throw bad("grant: as the site gave it");
    return { volume: p.volume, grant: p.grant as string | undefined };
  }, (p) => drive.sealed(p.volume, p.grant));
  reg("drive.set", (p) => ({ paused: bool(p, "paused"), git: bool(p, "git"), skip: skip(p), rate: rate(p) }), (p) => drive.set(p));
  reg("drive.save", (p) => ({ emptied: bool(p, "emptied") ?? false }), (p) => drive.saveNow(p.emptied));
  reg("drive.gone", (p) => {
    const keep = bool(p, "keep"), kept = bool(p, "kept");
    if (keep === undefined) throw bad("keep: true or false");
    if (kept ? keep || p.n !== undefined : !Number.isSafeInteger(p.n)) throw bad("n: the question's number, as in the status");
    return kept ? { keep, kept: true } : { keep, n: p.n as number };
  }, (p) => drive.answer(p));
  reg("drive.made", (p) => {
    if (typeof p.path !== "string" || !p.path || p.path.length > 4096) throw bad("path: as in the status");
    if (p.keep !== null && typeof p.keep !== "boolean") throw bad("keep: true, false or null");
    return { path: p.path, keep: p.keep as boolean | null };
  }, (p) => drive.made(p.path, p.keep));
  reg("drive.access", () => ({}), () => drive.access());
  reg("drive.restore", (p) => {
    const site = siteOrigin(p.site);
    if (!site) throw bad("site: an https address (or a localhost one)");
    if (typeof p.volume !== "string" || !VOLUME_RE.test(p.volume)) throw bad("volume: as the site named it");
    if (typeof p.grant !== "string" || !READ_GRANT_RE.test(p.grant)) throw bad("grant: as the site gave it");
    if (typeof p.password !== "string" || !/^[\w-]{40,100}$/.test(p.password)) throw bad("password: as the computer that saved it gave it");
    if (p.generation !== undefined && !Number.isSafeInteger(p.generation)) throw bad("generation: a number");
    if (p.at !== undefined && !Number.isSafeInteger(p.at)) throw bad("at: a time");
    for (const k of ["snapshot", "older"] as const) if (p[k] !== undefined && !(typeof p[k] === "string" && /^[0-9a-f]{64}$/.test(p[k]))) throw bad(`${k}: a version's name`);
    return { snapshot: p.snapshot as string | undefined, older: p.older as string | undefined, folder: folder(p), site, volume: p.volume, grant: p.grant, password: p.password, generation: (p.generation as number | undefined) ?? 0, at: p.at as number | undefined, rate: backRate(p) };
  }, (p) => drive.restore(p));
  reg("drive.restoreStop", () => ({}), () => drive.restoreStop());
  reg("drive.restoreGently", () => ({}), () => drive.restoreGently());
  reg("drive.roomAsked", () => ({}), () => drive.roomAsked());
  reg("drive.off", () => ({}), () => drive.off());
}
