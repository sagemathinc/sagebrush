// Upgrading the running host, and its status: from the command line on this computer (`sagebrush-host upgrade`,
// `rollback`: service.ts) through a local admin endpoint, and from the person's paired devices (the host.status and
// host.upgrade verbs, for the page's "Restart to update").
//   - The endpoint listens on 127.0.0.1 only, on a port of its own. Its address and a token new at each start are in
//     <dir>/state/admin.json (0600, in a 0700 folder), so only this user's processes can call it; every call carries
//     the token (compared in constant time).
//   - An upgrade (or a rollback) drains: no new messages are taken (chat.send says the host is restarting), the running
//     turns end ("idle") or are interrupted ("now"); then bin/current switches, the pending upgrade is written
//     (upgrade.ts: the new version has MAX_ATTEMPTS starts to come up healthy), and the host exits with RESTART_CODE for
//     its service to start the new one. Only under a service (SB_HOST_SERVICE, set by the units service.ts writes, and
//     by the Docker entrypoint): without one, nothing would start the host again.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Drain, RESTART_CODE, isInstalled, layout, linkVersion, readNote, switchTo, writePending, type Updater, type When } from "./upgrade.ts";

/** Set in the host's environment by its service: an upgrade restarts by exiting only under it. */
export const SERVICE_ENV = "SB_HOST_SERVICE";
/** A note (an upgrade, a rollback) is shown this long after it. */
const NOTE_MS = 86_400_000;

export type UpgradeRequest = { when?: When; rollback?: boolean; cancel?: boolean };
export type UpgradeAnswer = { ok: true; to?: string; waiting?: number; cancelled?: boolean } | { ok: false; error: string };
export type AdminOptions = {
  dir: string;
  version: string;
  chats: { busy(): number; interruptAll(): void; paused: string | null };
  updater: Updater | null;
  /** whether a service restarts the host when it exits (default: SB_HOST_SERVICE is set) */
  service?: boolean;
  /** the status changed (an upgrade started, cancelled, waiting for fewer turns) */
  onStatus?: (s: ReturnType<Admin["status"]>) => void;
  /** before the restart (the transport closed, the agents stopped) */
  beforeRestart?: () => void;
  /** default: process.exit */
  exit?: (code: number) => void;
  /** whether a process is alive (default: signal 0); a test's own */
  alive?: (pid: number) => boolean;
  log?: (s: string) => void;
};
export type Admin = ReturnType<typeof startAdmin>;

export function startAdmin(o: AdminOptions) {
  const log = o.log ?? (() => {});
  const service = o.service ?? !!process.env[SERVICE_ENV];
  const token = randomBytes(24).toString("base64url");
  let upgrading: { drain: Drain; to: string; rollback: boolean } | null = null;

  const status = () => {
    const n = readNote(o.dir);
    return {
      version: o.version, dir: o.dir, pid: process.pid, service, installed: isInstalled(o.dir),
      ...(o.updater ? o.updater.snapshot() : { status: "no updates (not installed from a release)", url: false }),
      ...(upgrading ? { draining: { to: upgrading.to, when: upgrading.drain.when, waiting: o.chats.busy() } } : {}),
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
      log("[upgrade] cancelled: messages are taken again");
      changed();
      return { ok: true, cancelled: true };
    }
    const when: When = r.when === "now" ? "now" : "idle";
    if (upgrading) {
      // (an upgrade under way and a rollback asked for, or the other way round: refused, never turned into the other)
      if (!!r.rollback !== upgrading.rollback) return { ok: false, error: `${upgrading.rollback ? "a rollback" : "an upgrade"} to ${upgrading.to} is under way: cancel it first (sagebrush-host upgrade --cancel)` };
      if (when === "now") upgrading.drain.escalate();
      return { ok: true, to: upgrading.to, waiting: o.chats.busy() };
    }
    if (!service) return { ok: false, error: "this host isn't running under its service (sagebrush-host install), so nothing would start it again" };
    if (!isInstalled(o.dir)) return { ok: false, error: `this host isn't installed in ${o.dir} (sagebrush-host install)` };
    const to = r.rollback ? linkVersion(layout(o.dir).previous) : o.updater?.recheck();
    if (!to) return { ok: false, error: r.rollback ? "there's no previous version to go back to" : "no new version is downloaded yet" };
    if (to === o.version) return { ok: false, error: `${to} is the version running` };
    const drain = new Drain({ busy: () => o.chats.busy(), when, interrupt: () => o.chats.interruptAll() });
    upgrading = { drain, to, rollback: !!r.rollback };
    // (the target kept while the turns drain: a newer download meanwhile doesn't prune it)
    o.updater?.hold?.(to);
    const over = () => { o.updater?.unhold?.(to); upgrading = null; o.chats.paused = null; changed(); };
    o.chats.paused = `the host is restarting (${r.rollback ? "rolling back" : "upgrading"} to ${to}): send again in a minute`;
    log(`[upgrade] ${r.rollback ? "rolling back" : "upgrading"} ${o.version} → ${to} (${when}): no new messages; ${o.chats.busy()} turn(s) running`);
    changed();
    // (a moment first, even when there's nothing to wait for: the caller gets its answer before the host exits)
    void drain.wait().then((res) => new Promise<typeof res>((ok) => setTimeout(() => ok(res), 250))).then((res) => {
      if (res === "cancelled" || upgrading?.drain !== drain) { o.updater?.unhold?.(to); return; }
      // (checked once more just before the switch: its signer still accepted, its manifest still valid)
      if (!r.rollback && !(o.updater?.releasable(to) ?? false)) {
        log(`[upgrade] ${to} no longer checks out against the accepted release keys: not installed`);
        o.updater?.unhold?.(to);
        o.updater?.recheck();
        over();
        return;
      }
      // (the pending record first: if it can't be written, nothing is switched; if the switch then fails, it's removed)
      try {
        writePending(o.dir, { from: o.version, to, attempts: 0, at: Date.now() });
      } catch (e: any) {
        log(`[upgrade] couldn't record the upgrade to ${to}, so nothing is switched: ${e?.message ?? e}`);
        over();
        return;
      }
      try {
        switchTo(o.dir, to);
      } catch (e: any) {
        log(`[upgrade] couldn't switch to ${to}: ${e?.message ?? e}`);
        try { unlinkSync(layout(o.dir).pending); } catch {}
        over();
        return;
      }
      log(`[upgrade] bin/current is ${to}: restarting`);
      try { o.beforeRestart?.(); } catch {}
      (o.exit ?? ((c) => process.exit(c)))(RESTART_CODE);
    });
    return { ok: true, to, waiting: o.chats.busy() };
  }

  const want = Buffer.from(`Bearer ${token}`);
  const authorized = (h: string | null) => { const got = Buffer.from(h ?? ""); return got.length === want.length && timingSafeEqual(got, want); };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (req.method !== "POST" || !path.startsWith("/admin/")) return new Response("not found", { status: 404 });
      if (!authorized(req.headers.get("authorization"))) return new Response("forbidden", { status: 403 });
      let body: any = {};
      try { const t = await req.text(); body = t.length > 4096 ? {} : t ? JSON.parse(t) : {}; } catch {}
      if (path === "/admin/status") return Response.json(status());
      if (path === "/admin/check") { await o.updater?.check(); return Response.json(status()); }
      if (path === "/admin/upgrade") return Response.json(upgrade({ when: body?.when, rollback: body?.rollback === true, cancel: body?.cancel === true }));
      return new Response("not found", { status: 404 });
    },
  });
  const file = layout(o.dir).admin;
  // (another host running on this folder, its admin file there: left alone, so it stays manageable; this one isn't
  //  reachable by `sagebrush-host upgrade`, and says so)
  const alive = o.alive ?? ((pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === "EPERM"; } });
  let other: number | null = null;
  try { const a = JSON.parse(readFileSync(file, "utf8")); if (Number.isSafeInteger(a?.pid) && a.pid !== process.pid && alive(a.pid)) other = a.pid; } catch {}
  if (other) log(`[upgrade] another host (pid ${other}) is running on ${o.dir}: \`sagebrush-host upgrade\` reaches that one, not this`);
  else {
    mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
    const tmp = `${file}.tmp-${randomBytes(4).toString("hex")}`;
    writeFileSync(tmp, JSON.stringify({ port: server.port, token, pid: process.pid }) + "\n", { mode: 0o600 });
    renameSync(tmp, file);
  }
  // (only our own file is removed at stop: never one another host wrote since)
  const ours = () => { try { return JSON.parse(readFileSync(file, "utf8"))?.token === token; } catch { return false; } };

  return {
    port: server.port,
    status,
    upgrade,
    get upgrading() { return upgrading ? { to: upgrading.to, when: upgrading.drain.when } : null; },
    /** whether `sagebrush-host upgrade` reaches this host (its admin file is this one's) */
    get reachable() { return ours(); },
    stop() { server.stop(true); if (ours()) try { unlinkSync(file); } catch {} },
  };
}
