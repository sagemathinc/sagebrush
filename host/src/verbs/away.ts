// The verbs of putting folders away and bringing them back (drive/away.ts), for the person's clients only: an agent can ask
// (drive/away-asks.ts), never decide.
// What agents asked:
//   away.requests {conversation?}    -> {requests}     (waiting and decided; one conversation's)
//   away.request {id}                -> {request}      (all it says, and the sha that says yes to just that)
//   away.approve {id, sha, folders?: [{folder, leave?, agreed?}], gently?, read?} -> {parts}   (all its folders, or those named; leave: paths of
//                                       its `again`; agreed: each `why` of its `asks`)
//   away.decline {id}                -> {declined}
// The person's own:
//   away.look {path}                 -> {look}         (begun: it can take minutes)
//   away.looked {look}               -> {seen: {files, bytes}} | {folder: what was found, measured} | {failed}
//   away.unlook {look}               -> {}
//   away.put {path, id, leave?, agreed?, gently?, read?} -> {run}   (id: of what was found, and so of what the person saw;
//                                       gently: room is left for others on the line; read: everything is read back first)
//   away.back {folder, to, version?, gently?} -> {run, waits?}
//   away.folders {}                  -> {folders, measured}   (those that are away, from every computer of the person's; measured, here
//                                       and above: {put?, back?}, how fast that went here before, drive/speed-words.ts. Absent: never)
//   away.run {run}                   -> {run}
//   away.stop {run}                  -> {}
//   away.set {run, gently}           -> {}
//   away.still {run}                 -> {still: "here" | "changed" | "unsure" | "gone"}   (asked each time before the page says that the
//                                       folder can go to the Trash: only "here" says so)
//   away.keep {run}                  -> {saved: true} | {saved: false, free}   ("It's still here, keep saving it": away.ts awayKeep)
//   away.show {run}                  -> {}             (its folder in the Finder; a run that can has `show: true`)
// What a run needs of a browser, which has the account's keys and the site's grants (away.ts AwayNeed):
//   away.needs {}                    -> {needs: [{run, folder, what: "store" | "prove" | "open" | "read", again?, sample?, number?, host?}]}
//   away.store {run, volume, grant}  -> {password}     (the account keeps it, sealed; then:)
//   away.sealed {run, volume}        -> {}             (nothing is saved before that)
//   away.proved {run, volume, snapshot, head, key, row, value, epoch, signer, sig}   (drive/signed-proof.ts), or {run, no} as below -> {}
//   away.opened {run, volume, snapshot, head, key, row, sums: [{size, sha256}], proof}   (away.ts AwayOpened), or {run, no: "none" | "device" | "keys" | "password"} -> {}
//   away.read {run, volume, grant, password} -> {}     (to bring it back: only after the person's own press)
// Notification: away.changed {} (ask again). Where this host can't do it, every one of them refuses.
import { randomBytes } from "node:crypto";
import { isAbsolute } from "node:path";
import { AWAY_ID_RE, type AwayAsks, type PutYes } from "../drive/away-asks.ts";
import type { AskWhy, AwayCalls, AwayRun, AwayUnopened } from "../drive/away.ts";
import { GRANT_RE, READ_GRANT_RE, VOLUME_RE } from "../drive/drive.ts";
import { checkSpeeds, type Speeds } from "../drive/speed-words.ts";
import { ERR } from "../protocol.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const only = (o: Record<string, unknown>, names: string[]) => { for (const k of Object.keys(o)) if (!names.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); };
const pathOf = (o: Record<string, unknown>, k: string) => { const p = str(o, k, { max: 4096 }); if (!isAbsolute(p) || p.includes("\0")) refused(`${k}: a full path`); return p; };
const wordOf = (o: Record<string, unknown>, k: string) => { const s = str(o, k, { max: 200 }); if (!s) refused(`${k}: which one?`); return s; };
const ASKS: readonly string[] = ["hard", "group", "worktree"] satisfies AskWhy[];
const yesOf = (o: Record<string, unknown>) => {
  const { leave, agreed } = o;
  if (leave !== undefined && !(Array.isArray(leave) && leave.length <= 1000 && leave.every((p) => typeof p === "string" && p.length <= 4096))) refused("leave: paths in the folder");
  if (agreed !== undefined && !(Array.isArray(agreed) && agreed.every((w) => ASKS.includes(w as string)))) refused(`agreed: of ${ASKS.join(", ")}`);
  return { ...(leave ? { leave: leave as string[] } : {}), ...(agreed ? { agreed: agreed as AskWhy[] } : {}) };
};
const VERBS = ["requests", "request", "approve", "decline", "look", "looked", "unlook", "put", "back", "folders", "run", "stop", "set", "still", "keep", "show", "needs", "store", "sealed", "proved", "opened", "read"].map((v) => `away.${v}`);
/** the person's own looks: at once, and how long one that's done is kept */
const LOOKS = 4, KEPT_MS = 60 * 60_000;
/** the files of `sample` that a browser looked at in the copy */
const SUMS = 3;

/** `away`: null where this host can't, and `off` says why. */
export function registerAwayVerbs(t: VerbTable, away: { calls: AwayCalls; asks: AwayAsks; halted(): string | null | undefined; speeds?(): Speeds; /** a file or folder shown in the computer's own file manager; none: it has none that this host can ask */ show?(path: string): void } | null, off: string) {
  if (!away) { for (const name of VERBS) t.register({ name, params: () => ({}), handler: () => { throw new VerbError(ERR.NOT_ALLOWED, off); } }); return; }
  const { calls, asks } = away;
  /** (what away.ts says of what went wrong is for the person) */
  const said = async <T>(f: () => Promise<T>): Promise<T> => { try { return await f(); } catch (e) { return refused((e as Error).message.slice(0, 300)); } };
  const measured = () => { const { put, back } = checkSpeeds(away.speeds?.()); return put || back ? { measured: { ...(put ? { put } : {}), ...(back ? { back } : {}) } } : {}; };
  const flag = (o: Record<string, unknown>, k: string) => { if (o[k] !== undefined && typeof o[k] !== "boolean") refused(`${k}: true or false`); return o[k] === true ? { [k]: true as const } : {}; };
  /** where a run's folder lies here now, if it does */
  const placeOf = (r: AwayRun) => (r.kind === "back" ? (r.state === "back" ? r.where : undefined) : ["running", "waits", "stopped", "stays", "saved"].includes(r.state) ? r.folder : undefined);
  const goes = () => { const w = away.halted(); if (w) refused(w); };
  t.register({ name: "away.requests", params: (raw) => { const o = obj(raw ?? {}); only(o, ["conversation"]); return { conversation: o.conversation === undefined ? undefined : wordOf(o, "conversation") }; }, handler: (p) => ({ requests: asks.list(p.conversation) }) });
  const idOf = (o: Record<string, unknown>) => { const id = str(o, "id", { max: 16 }); if (!AWAY_ID_RE.test(id)) refused("id: a request's id"); return id; };
  t.register({ name: "away.request", params: (raw) => { const o = obj(raw); only(o, ["id"]); return { id: idOf(o) }; }, handler: (p) => ({ request: asks.get(p.id) ?? refused("no such request") }) });
  t.register({
    name: "away.approve",
    params: (raw) => {
      const o = obj(raw); only(o, ["id", "sha", "folders", "gently", "read"]);
      const sha = str(o, "sha", { max: 64 });
      if (!/^[0-9a-f]{64}$/.test(sha)) refused("sha: the request's sha256, as away.request gave it");
      if (o.folders !== undefined && !Array.isArray(o.folders)) refused("folders: a list");
      return { id: idOf(o), sha, way: { ...flag(o, "gently"), ...flag(o, "read") }, folders: (o.folders as unknown[] | undefined)?.map((x): PutYes => { const f = obj(x); only(f, ["folder", "leave", "agreed"]); return { folder: pathOf(f, "folder"), ...yesOf(f) }; }) };
    },
    handler: async (p) => { const r = await asks.approve(p.id, p.sha, p.folders, p.way); return r.ok ? { parts: r.parts } : refused(r.why); },
  });
  t.register({ name: "away.decline", params: (raw) => { const o = obj(raw); only(o, ["id"]); return { id: idOf(o) }; }, handler: (p) => ({ declined: asks.decline(p.id) }) });

  const looks = new Map<string, { c: AbortController; seen: { files: number; bytes: number }; done?: number; found?: unknown; failed?: string }>();
  t.register({
    name: "away.look", params: (raw) => { const o = obj(raw); only(o, ["path"]); return { path: pathOf(o, "path") }; },
    handler: (p) => {
      for (const [k, l] of looks) if (l.done && Date.now() - l.done > KEPT_MS) looks.delete(k);
      if ([...looks.values()].filter((l) => !l.done).length >= LOOKS) refused(`${LOOKS} folders are being looked at already`);
      const look = randomBytes(8).toString("hex"), l: typeof looks extends Map<string, infer L> ? L : never = { c: new AbortController(), seen: { files: 0, bytes: 0 } };
      looks.set(look, l);
      void calls.awayLook(p.path, { signal: l.c.signal, seen: (files, bytes) => { l.seen = { files, bytes }; } }).then((r) => { l.found = r; }, (e) => { l.failed = (e as Error).message.slice(0, 300); }).finally(() => { l.done = Date.now(); });
      return { look };
    },
  });
  const lookOf = (raw: unknown) => { const o = obj(raw); only(o, ["look"]); return { look: wordOf(o, "look") }; };
  t.register({ name: "away.looked", params: lookOf, handler: (p) => { const l = looks.get(p.look) ?? refused("no such look: begin again"); return l.found ? { folder: l.found, ...measured() } : l.failed !== undefined ? { failed: l.failed } : { seen: l.seen }; } });
  t.register({ name: "away.unlook", params: lookOf, handler: (p) => { looks.get(p.look)?.c.abort(); looks.delete(p.look); return {}; } });
  t.register({
    name: "away.put",
    params: (raw) => { const o = obj(raw); only(o, ["path", "id", "leave", "agreed", "gently", "read"]); return { path: pathOf(o, "path"), id: wordOf(o, "id"), way: { ...flag(o, "gently"), ...flag(o, "read") }, ...yesOf(o) }; },
    handler: (p) => { goes(); return said(() => calls.awayPut({ path: p.path, id: p.id, leave: p.leave ?? [], agreed: p.agreed ?? [], by: null, ...p.way })); },
  });
  t.register({
    name: "away.back",
    params: (raw) => { const o = obj(raw); only(o, ["folder", "to", "version", "gently"]); return { folder: wordOf(o, "folder"), to: pathOf(o, "to"), ...(o.version === undefined ? {} : { version: wordOf(o, "version") }), ...flag(o, "gently") }; },
    handler: (p) => { goes(); return said(() => calls.awayBack({ ...p, by: null })); },
  });
  t.register({ name: "away.folders", params: (raw) => (only(obj(raw ?? {}), []), {}), handler: () => said(async () => ({ folders: await calls.awayList(), ...measured() })) });
  const runOf = (raw: unknown) => { const o = obj(raw); only(o, ["run"]); return { run: wordOf(o, "run") }; };
  const runNow = (run: string): AwayRun => calls.awayStatus(run) ?? refused("no such run");
  t.register({ name: "away.run", params: runOf, handler: (p) => { const r = runNow(p.run); return { run: { ...r, ...(away.show && placeOf(r) ? { show: true } : {}) } }; } });
  t.register({ name: "away.stop", params: runOf, handler: (p) => said(async () => { await calls.awayStop(p.run); return {}; }) });
  t.register({
    name: "away.set", params: (raw) => { const o = obj(raw); only(o, ["run", "gently"]); if (typeof o.gently !== "boolean") refused("gently: true or false"); return { run: wordOf(o, "run"), gently: o.gently as boolean }; },
    handler: (p) => said(async () => { runNow(p.run); await calls.awaySet(p.run, { gently: p.gently }); return {}; }),
  });
  t.register({ name: "away.still", params: runOf, handler: (p) => said(async () => { runNow(p.run); return { still: await calls.awayStill(p.run) }; }) });
  t.register({ name: "away.keep", params: runOf, handler: (p) => said(async () => { runNow(p.run); return await calls.awayKeep(p.run); }) });
  t.register({ name: "away.show", params: runOf, handler: (p) => { const at = placeOf(runNow(p.run)); if (!away.show || !at) return refused("it can't be shown here"); away.show(at); return {}; } });

  // ---- what a run needs of a browser. (No grant, and no password, in what's refused or logged)
  const fits = (o: Record<string, unknown>, k: string, re: RegExp, what: string) => { const v = o[k]; if (typeof v !== "string" || !re.test(v)) refused(`${k}: ${what}`); return v as string; };
  const HEX = /^[0-9a-f]{64}$/, NO: readonly string[] = ["none", "device", "keys", "password"] satisfies AwayUnopened[];
  const volume = (o: Record<string, unknown>) => fits(o, "volume", VOLUME_RE, "as the site named it");
  t.register({ name: "away.needs", params: (raw) => (only(obj(raw ?? {}), []), {}), handler: () => ({ needs: calls.awayNeeds() }) });
  t.register({
    name: "away.store", params: (raw) => { const o = obj(raw); only(o, ["run", "volume", "grant"]); return { run: wordOf(o, "run"), volume: volume(o), grant: fits(o, "grant", GRANT_RE, "as the site gave it") }; },
    handler: (p) => { goes(); return said(async () => { runNow(p.run); const { password } = await calls.awayStore(p.run, { volume: p.volume, grant: p.grant }); return { password }; }); },
  });
  t.register({
    name: "away.sealed", params: (raw) => { const o = obj(raw); only(o, ["run", "volume"]); return { run: wordOf(o, "run"), volume: volume(o) }; },
    handler: (p) => { goes(); return said(async () => { runNow(p.run); await calls.awaySealed(p.run, p.volume); return {}; }); },
  });
  t.register({
    name: "away.opened",
    params: (raw) => {
      const o = obj(raw), run = wordOf(o, "run");
      if (o.no !== undefined) { only(o, ["run", "no"]); if (!NO.includes(o.no as string)) refused(`no: one of ${NO.join(", ")}`); return { run, word: { no: o.no as AwayUnopened } }; }
      only(o, ["run", "volume", "snapshot", "head", "key", "row", "sums", "proof"]);
      const hex = (x: Record<string, unknown>, k: string) => fits(x, k, HEX, "64 hex digits");
      if (!Array.isArray(o.sums) || o.sums.length > SUMS) refused(`sums: of at most ${SUMS} files`);
      const sums = (o.sums as unknown[]).map((x) => {
        const f = obj(x); only(f, ["size", "sha256"]);
        if (!Number.isSafeInteger(f.size) || (f.size as number) < 0) refused("sums: each file's size");
        return { size: f.size as number, sha256: hex(f, "sha256") };
      });
      return { run, word: { volume: volume(o), snapshot: hex(o, "snapshot"), head: hex(o, "head"), key: hex(o, "key"), row: hex(o, "row"), sums, proof: hex(o, "proof") } };
    },
    handler: (p) => { goes(); return said(async () => { runNow(p.run); await calls.awayOpened(p.run, p.word); return {}; }); },
  });
  t.register({
    name: "away.proved",
    params: (raw) => {
      const o = obj(raw), run = wordOf(o, "run");
      if (o.no !== undefined) { only(o, ["run", "no"]); if (!NO.includes(o.no as string)) refused(`no: one of ${NO.join(", ")}`); return { run, word: { no: o.no as AwayUnopened } }; }
      only(o, ["run", "volume", "snapshot", "head", "key", "row", "value", "epoch", "signer", "sig"]);
      const hex = (k: string) => fits(o, k, HEX, "64 hex digits");
      if (!Number.isSafeInteger(o.epoch) || (o.epoch as number) < 0) refused("epoch: a number");
      return { run, word: { volume: volume(o), snapshot: hex("snapshot"), head: hex("head"), key: hex("key"), row: hex("row"), value: hex("value"), epoch: o.epoch as number, signer: fits(o, "signer", /^[\w-]{1,100}$/, "as the account's list names it"), sig: fits(o, "sig", /^[\w-]{86}$/, "a signature") } };
    },
    handler: (p) => { goes(); return said(async () => { runNow(p.run); await calls.awayProved(p.run, p.word); return {}; }); },
  });
  t.register({
    name: "away.read",
    params: (raw) => { const o = obj(raw); only(o, ["run", "volume", "grant", "password"]); return { run: wordOf(o, "run"), volume: volume(o), grant: fits(o, "grant", READ_GRANT_RE, "as the site gave it"), password: fits(o, "password", /^[\w-]{40,100}$/, "as the account keeps it") }; },
    handler: (p) => { goes(); return said(async () => { runNow(p.run); await calls.awayRead(p.run, { volume: p.volume, grant: p.grant, password: p.password }); return {}; }); },
  });
}
