// Upgrading the running host, and its status: from the command line on this computer (`sagebrush-host upgrade`,
// `rollback`: service.ts) through a local admin endpoint, and from the person's paired devices (the host.status,
// host.check and host.upgrade verbs, for the page's "Update").
//   - The endpoint is a Unix socket in a folder only this user can enter (ask.ts says where, and what the command line
//     checks before it trusts it): never a TCP port, which another user could take while this host restarts. Its path and
//     a token new at each start are in <dir>/state/admin.json (0600); every call carries the token (compared in constant
//     time). Where no such socket can be made the host runs without an endpoint, and says so.
//   - A host that isn't up yet (main.ts: its port is taken, say) has the endpoint too, saying what it waits for, so an
//     install with another --port can restart it.
//   - `sagebrush-host pair` (pair): a new one-time pairing link from the running host. Only here, never a verb: a link is
//     made on the host itself. The link before it dies, and a lock after too many wrong codes ends (sessions.ts newCode).
//   - `sagebrush-host install` over a running host (restart): the version it placed in versions/, or the same one again
//     for new options, started the same way as an upgrade: drained first, then with the same health check and rollback.
//   - An upgrade (or a rollback) drains: no new turn begins, the running ones end ("idle") or are cut off ("now", and go on
//     after it); then bin/current switches, the pending upgrade is written
//     (upgrade.ts: the new version has MAX_ATTEMPTS starts to come up healthy), and the host exits with RESTART_CODE for
//     its service to start the new one. What's sent meanwhile is kept, and runs then (chats.ts); only before an older
//     version, which may not know of it, is nothing taken. Asked for "idle", it first waits, for at most NOTEBOOKS_MS, while notebooks on
//     this host hold variables a restart would lose, and turns still begin meanwhile; status says how many, so the
//     person can close them, or choose "now". Only under a service (SB_HOST_SERVICE, set by the units service.ts writes, and
//     by the Docker entrypoint): without one, nothing would start the host again.
import type { ChainState } from "../link/account-chain.ts";
import type { AgentFiles } from "../agentfile/files.ts";
import type { FromProgram } from "../messages/from-program.ts";
import type { MakeAgents } from "../agents/make-agents.ts";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { command, isAlive } from "./advice.ts";
import { SOCKET_MAX, beforeBoot, clearStaleSockets, makePrivateFolder, nobodyAt, plain, socketFolders, type PairAnswer, type StopSaid } from "./ask.ts";
import { Drain, RESTART_CODE, VERSION_RE, beginTrial, compareVersions, exeOf, isInstalled, layout, linkVersion, put, readNote, restoreOlder, switchTo, type Updater, type When } from "./upgrade.ts";

/** Set in the host's environment by its service: an upgrade restarts by exiting only under it. */
export const SERVICE_ENV = "SB_HOST_SERVICE";
/** A note (an upgrade, a rollback) is shown this long after it. */
const NOTE_MS = 86_400_000;
/** An upgrade "when idle" waits at most this long for notebooks that hold variables. */
export const NOTEBOOKS_MS = 86_400_000;

export type UpgradeRequest = {
  when?: When; rollback?: boolean; cancel?: boolean;
  /** the version the person was shown and said yes to: another one that's ready by now is refused, never installed */
  expect?: string;
  /** with "now": how many running turns the person agreed to stop. With more running by then, none is stopped */
  turns?: number;
  /** the version an install placed here, started without the updater's say (only through the admin endpoint: the
   *  host.upgrade verb never passes it) */
  install?: string;
};
/** `more`: refused only because more turns run than the person agreed to stop; so many. */
export type UpgradeAnswer = { ok: true; to?: string; waiting?: number; notebooks?: number; /** everything there is stopped: it waits for Start again first */ stopped?: true; cancelled?: boolean } | { ok: false; error: string; more?: number };
export type AdminOptions = {
  dir: string;
  version: string;
  chats: { busy(): number; interruptAll(): void; paused: string | null; /** with `paused`: nothing is taken for after it either */ refuses?: boolean };
  /** everything on this computer is stopped */
  halted?: () => boolean;
  /** notebooks here that hold variables a restart would lose (kernels/kernels.ts holding), and how long "idle" waits */
  notebooks?: () => number;
  notebooksMs?: number;
  /** whether another computer asks to run as this host, and is kept out (link/relaylink.ts twice) */
  twice?: () => boolean;
  /** how many terminals run (term/terms.ts): a restart ends them */
  terminals?: () => number;
  updater: Updater | null;
  /** a new pairing link (main.ts), or null while the host isn't up */
  pair?: () => Promise<PairAnswer | null>;
  /** the browsers and apps paired with it, and forgetting one by its code (its key's fingerprint); null while it isn't up */
  browsers?: () => { fingerprint: string; name: string; kind: string; added: number; lastUsed: number; /** it has no way in any more, since then */ left?: number; idle?: true; /** nobody has said yet that it's the person's */ unanswered?: true; /** …and it asks no more */ asksNoMore?: true; via?: string; /** the code of the one that let it in */ addedBy?: string }[] | null;
  /** what it knows from the site of which of the account's browsers were removed (link/account-chain.ts); null: it doesn't ask */
  chain?: () => ChainState | null;
  /** …and that one is the person's, by the twelve characters it shows */
  answer?: (code: string) => { ok: true; name: string; kind: string; code: string } | { ok: false; error: string };
  remove?: (code: string) => { ok: true; /** what it let in, still here */ letIn?: { code: string; name: string; kind: string; lastUsed: number; /** it has no way in any more: signed out, since then */ out?: number; /** let go, as it wasn't used */ idle?: true }[] } | { ok: false; error: string };
  /** everything here stops, or goes on (link/stopping.ts) */
  stop?: (what: "pause" | "resume") => Promise<StopSaid>;
  /** what's chosen for the subscriptions, changed first by what's given (agents/accounts.ts choice) */
  subscriptions?: (c: { move?: boolean; ask?: boolean }) => { move: boolean; ask: boolean };
  /** its loopback port */
  port?: () => number | undefined;
  /** what a host that isn't up waits for */
  waiting?: { why: string; port?: number };
  /** the folders its socket may go in (default: ask.ts socketFolders) */
  folders?: string[];
  /** whether a service restarts the host when it exits (default: SB_HOST_SERVICE is set) */
  service?: boolean;
  /** agents as files (agentfile/files.ts) */
  agentFiles?: () => AgentFiles | null;
  /** agents made from a list (agents/make-agents.ts) */
  makeAgents?: () => MakeAgents | null;
  /** a program's message to agents here (messages/from-program.ts) */
  fromProgram?: () => FromProgram | null;
  /** the status changed (an upgrade started, cancelled, waiting for fewer turns) */
  onStatus?: (s: ReturnType<Admin["status"]>) => void;
  /** before the restart (the transport closed, the agents stopped) */
  beforeRestart?: () => void;
  /** default: process.exit */
  exit?: (code: number) => void;
  /** whether a process is alive (default: signal 0); a test's own */
  alive?: (pid: number) => boolean;
  /** how long until the record of its socket is tried again, when it couldn't be written (default: a minute) */
  retryMs?: number;
  log?: (s: string) => void;
};
export type Admin = ReturnType<typeof startAdmin>;

export function startAdmin(o: AdminOptions) {
  const log = o.log ?? (() => {});
  const service = o.service ?? !!process.env[SERVICE_ENV];
  const token = randomBytes(24).toString("base64url"), started = Date.now();
  let upgrading: { drain: Drain; to: string; rollback: boolean; pause: () => void } | null = null;
  const notebooks = () => o.notebooks?.() ?? 0;
  const waits = () => ({ waiting: o.chats.busy(), ...(notebooks() ? { notebooks: notebooks() } : {}), ...(o.halted?.() ? { stopped: true as const } : {}) });

  /** Everything here is stopped: a restart that isn't asked for "now" waits for Start again. What stands still would end
   *  with it, and no turn runs that it would wait for. */
  const halted = () => !!o.halted?.();

  const status = () => {
    const n = readNote(o.dir), terminals = o.terminals?.() ?? 0;
    return {
      version: o.version, dir: o.dir, pid: process.pid, service, installed: isInstalled(o.dir), turns: o.chats.busy(),
      ...(notebooks() ? { notebooks: notebooks() } : {}),
      ...(o.updater ? o.updater.snapshot() : { status: "no updates (not installed from a release)", url: false }),
      ...(upgrading ? { draining: { to: upgrading.to, when: upgrading.drain.when, waiting: o.chats.busy(), paused: !!o.chats.paused, ...(halted() ? { stopped: true } : {}) } } : {}),
      ...(terminals ? { terminals } : {}),
      ...(o.twice?.() ? { twice: true } : {}),
      // (what's sent while an update waits is kept for after it, and the turns "now" stops go on then)
      ...(upgrading && compareVersions(upgrading.to, o.version) < 0 ? {} : { keeps: true }),
      ...(n && Date.now() - n.at < NOTE_MS ? { note: n } : {}),
    };
  };
  const changed = () => { try { o.onStatus?.(status()); } catch {} };

  function upgrade(r: UpgradeRequest): UpgradeAnswer {
    if (r.cancel) {
      if (!upgrading) return { ok: false, error: "no upgrade is under way" };
      upgrading.drain.cancel();
      o.updater?.unhold?.(upgrading.to);
      upgrading = null;
      o.chats.paused = null;
      log("[upgrade] cancelled: what waited for it goes on");
      changed();
      return { ok: true, cancelled: true };
    }
    const when: When = r.when === "now" ? "now" : "idle";
    // (counted here, in the same step that would stop them: one begun in another tab since the page last asked counts)
    const more = (): UpgradeAnswer | null => {
      const n = o.chats.busy();
      return when === "now" && r.turns !== undefined && n > r.turns ? { ok: false, error: `${n} turn(s) run there now, not ${r.turns}: none was stopped`, more: n } : null;
    };
    if (upgrading) {
      // (an upgrade under way and a rollback asked for, or the other way round: refused, never turned into the other)
      if (!!r.rollback !== upgrading.rollback) return { ok: false, error: `${upgrading.rollback ? "a rollback" : "an upgrade"} to ${upgrading.to} is under way: cancel it first (${command(o.dir, "upgrade", "--cancel")})` };
      if (r.install && r.install !== upgrading.to) return { ok: false, error: `an upgrade to ${upgrading.to} is under way: let it finish, or cancel it (${command(o.dir, "upgrade", "--cancel")})` };
      if (r.expect !== undefined && r.expect !== upgrading.to) return { ok: false, error: `an upgrade to ${upgrading.to} is under way there, not to ${r.expect.slice(0, 40)}` };
      const m = more();
      if (m) return m;
      if (when === "now") { upgrading.pause(); upgrading.drain.escalate(); }
      return { ok: true, to: upgrading.to, ...waits() };
    }
    if (!service) return { ok: false, error: `Sagebrush isn't running under its service (${command(o.dir, "install")}), so nothing would start it again` };
    if (!isInstalled(o.dir)) return { ok: false, error: `Sagebrush isn't installed in ${o.dir} (${command(o.dir, "install")})` };
    if (r.install !== undefined && !(VERSION_RE.test(r.install) && existsSync(exeOf(o.dir, r.install)))) return { ok: false, error: `there's no version ${String(r.install).slice(0, 40)} in ${layout(o.dir).versions}` };
    const to = r.install ?? (r.rollback ? linkVersion(layout(o.dir).previous) : o.updater?.recheck());
    if (!to) return { ok: false, error: r.rollback ? "there's no previous version to go back to" : `no new version is downloaded yet (${command(o.dir, "upgrade", "--check")} looks for one now)` };
    if (r.expect !== undefined && to !== r.expect) return { ok: false, error: `${to} is the version ready there now, not ${r.expect.slice(0, 40)}` };
    if (to === o.version && !r.install) return { ok: false, error: `${to} is the version running` };
    const m = more();
    if (m) return m;
    const what = to === o.version ? `restarting ${to}` : `${r.rollback ? "rolling back" : "upgrading"} ${o.version} → ${to}`;
    // (turns stop beginning only from here on: not while it waits for notebooks, which may be long)
    let paused = false, hurry = when === "now";
    const pause = () => {
      if (paused) return;
      paused = true;
      const older = compareVersions(to, o.version) < 0;
      o.chats.refuses = older;
      o.chats.paused = `Sagebrush is restarting${to === o.version ? "" : ` (${r.rollback ? "rolling back" : "upgrading"} to ${to})`} once its running turns have ended: try again after that`;
      log(`[upgrade] ${what}: ${older ? "no new messages" : "new messages wait for it"}; ${o.chats.busy()} turn(s) running`);
      changed();
    };
    // (a notebook given something to run while the last turns end is waited for as the others are: turns begin
    //  again meanwhile. Not once "now" is asked for)
    const until = Date.now() + (o.notebooksMs ?? NOTEBOOKS_MS);
    const held = () => (!hurry && Date.now() < until ? notebooks() : 0);
    const busy = () => {
      if (!hurry && halted()) return Math.max(1, o.chats.busy());
      const n = held();
      if (!n) { pause(); return o.chats.busy(); }
      if (paused) { paused = false; o.chats.paused = null; log(`[upgrade] ${what}: a notebook has variables again: waiting for it, and turns begin again`); changed(); }
      return n;
    };
    log(`[upgrade] ${what} (${when})${when === "idle" && notebooks() ? `: waiting for ${notebooks()} notebook(s) that hold variables, at most a day` : ""}`);
    if (when === "now") pause();
    const drain = new Drain({ busy, when, interrupt: () => o.chats.interruptAll() });
    upgrading = { drain, to, rollback: !!r.rollback, pause: () => { hurry = true; pause(); } };
    // (the target kept while the turns drain: a newer download meanwhile doesn't prune it)
    o.updater?.hold?.(to);
    const over = () => { o.updater?.unhold?.(to); upgrading = null; o.chats.paused = null; changed(); };
    changed();
    // (a moment first, even when there's nothing to wait for: the caller gets its answer before the host exits)
    // (and looked at again after it: what follows, to the exit, leaves no gap for a notebook's run)
    const drained = async () => {
      let res = await drain.wait();
      // (the page hears that nothing is waited for any more, so it knows why its connection then drops)
      if (res !== "cancelled") changed();
      do { await new Promise((ok) => setTimeout(ok, 250)); if (drain.isCancelled) res = "cancelled"; } while (res !== "cancelled" && !hurry && busy());
      return res;
    };
    void drained().then((res) => {
      if (res === "cancelled" || upgrading?.drain !== drain) { o.updater?.unhold?.(to); return; }
      // (checked once more just before the switch: its signer still accepted, its manifest still valid)
      // (an installed one was checked by install.sh, or is the person's own choice)
      if (!r.rollback && !r.install && !(o.updater?.releasable(to) ?? false)) {
        log(`[upgrade] ${to} no longer checks out against the accepted release keys: not installed`);
        o.updater?.unhold?.(to);
        o.updater?.recheck();
        over();
        return;
      }
      // (the pending record first: if it can't be written, nothing is switched; if the switch then fails, it's removed)
      try {
        // (the same version again, for new options, has nothing to be rolled back to)
        if (to !== o.version) beginTrial(o.dir, o.version, to);
      } catch (e: any) {
        log(`[upgrade] couldn't record the upgrade to ${to}, so nothing is switched: ${e?.message ?? e}`);
        over();
        return;
      }
      try {
        switchTo(o.dir, to);
      } catch (e: any) {
        log(`[upgrade] couldn't switch to ${to}: ${e?.message ?? e}`);
        if (to !== o.version) try { unlinkSync(layout(o.dir).pending); } catch {}
        over();
        return;
      }
      log(`[upgrade] bin/current is ${to}: restarting`);
      try { o.beforeRestart?.(); } catch {}
      stop();
      // (a rollback during this version's trial: what it brought up to its own formats, as `to` can read it)
      try { restoreOlder(o.dir, to, log); } catch (e: any) { log(`[upgrade] ${e?.message ?? e}`); }
      (o.exit ?? ((c) => process.exit(c)))(RESTART_CODE);
    });
    return { ok: true, to, ...waits() };
  }

  const want = Buffer.from(`Bearer ${token}`);
  const authorized = (h: string | null) => { const got = Buffer.from(h ?? ""); return got.length === want.length && timingSafeEqual(got, want); };
  const serve = (unix: string) => Bun.serve({
    unix,
    // (a check can take as long as a download does)
    idleTimeout: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (req.method !== "POST" || !path.startsWith("/admin/")) return new Response("not found", { status: 404 });
      if (!authorized(req.headers.get("authorization"))) return new Response("forbidden", { status: 403 });
      let body: any = {};
      // (a list of agents has their first messages in it, and a message its text)
      try { const t = await req.text(); body = t.length > 4096 && path !== "/admin/agents" && path !== "/admin/send" ? {} : t ? JSON.parse(t) : {}; } catch {}
      // (started and turns: for an install over this host; a host without them is from before it could be asked to restart)
      if (path === "/admin/status") return Response.json({ ...status(), started, ...(o.port?.() ? { port: o.port() } : {}), ...(o.waiting ? { waiting: o.waiting } : {}) });
      if (path === "/admin/pair") {
        const p = await o.pair?.();
        if (!p) return new Response("not up yet", { status: 503 });
        log("[pair] a new pairing link was made on this computer (the one before it no longer works)");
        return Response.json(p);
      }
      if (path === "/admin/browsers") {
        const l = o.browsers?.();
        // (never a key: the code is enough to name one)
        return l ? Response.json({ browsers: l.map(({ fingerprint, name, kind, added, lastUsed, left, idle, unanswered, asksNoMore, via, addedBy }) => ({ code: fingerprint, name, kind, added, lastUsed, ...(via === "pair" ? { link: true } : addedBy ? { by: addedBy } : {}), ...(unanswered ? { unanswered, ...(asksNoMore ? { asksNoMore } : {}) } : {}), ...(left && !idle ? { out: left } : {}), ...(idle ? { idle } : {}) })) }) : new Response("not up yet", { status: 503 });
      }
      if (path === "/admin/chain") return Response.json(o.chain?.() ?? { state: "off" });
      if (path === "/admin/answer") {
        if (!o.answer) return new Response("not up yet", { status: 503 });
        try { return Response.json(o.answer(String(body?.code ?? ""))); } catch (e) { return Response.json({ ok: false, error: `it couldn't be written down, so nothing changed: ${(e as Error)?.message ?? e}` }); }
      }
      if (path === "/admin/pause" || path === "/admin/resume") {
        if (!o.stop) return new Response("not up yet", { status: 503 });
        try { return Response.json(await o.stop(path === "/admin/pause" ? "pause" : "resume")); } catch (e) { return Response.json({ ok: false, error: `it couldn't be written down, so nothing goes on: ${(e as Error)?.message ?? e}` }); }
      }
      if (path === "/admin/subscriptions") {
        if (!o.subscriptions) return new Response("not up yet", { status: 503 });
        const { move, ask } = body ?? {}, is = (v: unknown) => (typeof v === "boolean" ? v : undefined);
        try { return Response.json({ ok: true, ...o.subscriptions({ move: is(move), ask: is(ask) }) }); } catch (e) { return Response.json({ ok: false, error: `it couldn't be written down, so nothing changed: ${(e as Error)?.message ?? e}` }); }
      }
      if (path === "/admin/remove") {
        if (!o.remove) return new Response("not up yet", { status: 503 });
        try { return Response.json(o.remove(String(body?.code ?? ""))); } catch (e) { return Response.json({ ok: false, error: `it couldn't be written down, so nothing changed: ${(e as Error)?.message ?? e}` }); }
      }
      // (an agent's file, made here or taken in, by its path on this computer: agentfile/cli.ts)
      if (path === "/admin/agentfile") {
        const f = o.agentFiles?.();
        if (!f) return new Response("not up yet", { status: 503 });
        try { return Response.json({ ok: true, ...(body.take ? { taken: await f.take(String(body.take), body.how) } : { made: await f.make(f.find(String(body.make)), { other: body.other === true, context: body.context === true }, String(body.out)) }) }); }
        catch (e) { return Response.json({ ok: false, error: (e as Error)?.message ?? String(e) }); }
      }
      if (path === "/admin/agents") {
        const m = o.makeAgents?.();
        if (!m) return new Response("not up yet", { status: 503 });
        try { return Response.json(body?.list === true ? { ok: true, list: m.list() } : await m.make(body?.make, body?.dry === true)); }
        catch (e) { return Response.json({ ok: false, error: (e as Error)?.message ?? String(e) }); }
      }
      if (path === "/admin/send") {
        const m = o.fromProgram?.();
        if (!m) return new Response("not up yet", { status: 503 });
        try { return Response.json(m.send(body)); } catch (e) { return Response.json({ ok: false, error: `not known to be sent: ${(e as Error)?.message ?? e}` }); }
      }
      if (path === "/admin/restart") return Response.json(upgrade({ when: body?.when, install: String(body?.to ?? "") }));
      if (path === "/admin/check") { await o.updater?.check(); return Response.json({ ...status(), started }); }
      if (path === "/admin/upgrade") return Response.json(upgrade({ when: body?.when, rollback: body?.rollback === true, cancel: body?.cancel === true }));
      return new Response("not found", { status: 404 });
    },
  });
  const file = layout(o.dir).admin;
  let server: ReturnType<typeof serve> | null = null, socket: string | null = null;
  const refused: string[] = [];
  for (const folder of o.folders ?? socketFolders(o.dir)) {
    const p = join(folder, `admin-${randomBytes(4).toString("hex")}.sock`);
    if (Buffer.byteLength(p) > SOCKET_MAX) { refused.push(`${folder}: the path is too long for a socket`); continue; }
    if (!makePrivateFolder(folder)) { refused.push(`${folder}: not a folder only this user can enter`); continue; }
    try { server = serve(p); chmodSync(p, 0o600); socket = p; void clearStaleSockets(folder, p); break; } catch (e: any) { refused.push(`${folder}: ${e?.code ?? e?.message ?? e}`); }
  }
  if (!socket) log(`[upgrade] no place for Sagebrush's own socket (${plain(refused.join("; "))}): the pair, upgrade and install commands can't reach it`);
  // (another host running on this folder, its admin file there: left alone, so it stays manageable; this one isn't
  //  reachable by `sagebrush-host upgrade`, and says so. A live process with its number isn't enough: after a kill, in a
  //  container started again above all, that's soon some other program. Something must still listen where it did)
  const alive = o.alive ?? isAlive;
  let stopped = false;
  // (where it can't be written, on a full disk say, the host runs all the same, and it's tried again)
  let told = false, again: ReturnType<typeof setTimeout> | undefined;
  const claim = () => {
    if (!socket || stopped) return;
    try { put(file, JSON.stringify({ socket, token, pid: process.pid }) + "\n"); if (told) log("[upgrade] the pair and upgrade commands reach Sagebrush now"); told = false; } catch (e: any) {
      if (!told) log(`[upgrade] couldn't write ${file} (${e?.message ?? e}): the pair, upgrade and install commands can't reach Sagebrush until that works. It tries again every minute`);
      told = true;
      again = setTimeout(begin, o.retryMs ?? 60_000); again.unref?.();
    }
  };
  function begin() {
    let other: { pid: number; at: Parameters<typeof nobodyAt>[0] | null } | null = null;
    try {
      const a = JSON.parse(readFileSync(file, "utf8"));
      if (Number.isSafeInteger(a?.pid) && a.pid !== process.pid && alive(a.pid) && !beforeBoot(file)) other = { pid: a.pid, at: typeof a.socket === "string" ? { unix: a.socket } : Number.isInteger(a.port) ? { hostname: "127.0.0.1", port: a.port } : null };
    } catch {}
    if (!other?.at) claim();
    else {
      const { pid, at } = other;
      void nobodyAt(at).then((gone) => {
        if (!gone) log(`[upgrade] another sagebrush-host (pid ${pid}) is running on ${o.dir}: the pair and upgrade commands reach that one, not this`);
        else claim();
      });
    }
  }
  begin();
  // (only our own file is removed at stop: never one another host wrote since)
  const ours = () => { try { return JSON.parse(readFileSync(file, "utf8"))?.token === token; } catch { return false; } };

  function stop() {
    stopped = true; clearTimeout(again);
    try { server?.stop(true); } catch {}
    if (socket) {
      try { unlinkSync(socket); } catch {}
      // (a folder made for sockets only goes with the last of them)
      if (dirname(socket) !== dirname(file)) try { rmdirSync(dirname(socket)); } catch {}
    }
    if (ours()) try { unlinkSync(file); } catch {}
  }

  return {
    socket,
    status,
    /** something the status says is another now: tell it (onStatus) */
    changed,
    /** Look for a new version now: answered at once ("checking"), and what comes of it is told as the status changes. */
    check() { void o.updater?.check(); return status(); },
    upgrade,
    get upgrading() { return upgrading ? { to: upgrading.to, when: upgrading.drain.when } : null; },
    /** whether `sagebrush-host upgrade` reaches this host (its admin file is this one's) */
    get reachable() { return ours(); },
    stop,
  };
}
