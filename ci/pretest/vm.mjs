// The pretest controller's VM half: everything that touches GCP or SSH. The controller logic (controller.mjs) never
// sees the GCP token or an SSH private key; it calls create, exec, fetch, destroy and capacity.
//
// - Rights: the controller's service account holds exactly pretestWorkers (instances and disks named pretest-w-*, images
//   pretest-img-*) and pretestSubnetUse on pretest-workers (the GCP setup script, step 10). It has no zone-operations
//   right, so an insert is followed by reading the instance, never its operation.
// - A worker: one spot 4-vCPU VM, no service account, no external IP, in pretest-workers, booted from the newest image of
//   family pretest-img, deleted by GCP itself at maxRunDuration (so a controller that dies leaks at most that long).
// - SSH: a fresh ed25519 key pair per VM, its private half only in a 0700 temporary directory here. The image's boot
//   service (image/boot.sh) installs the public half for the user `pretest` with `restrict` and a forced command
//   (image/ssh-entry.py), and publishes the VM's newly generated host key as the guest attribute pretest/hostkey before
//   any PR code can run. ready resolves only once that key is pinned; every connection checks against it alone.
// - Over SSH only three verbs exist (ssh-entry.py): `run <args>` (worker-run.mjs as the PR uid), `check` (SEC D2's rule
//   check, as root) and `fetch <name> <max>`.
//   Arguments are a closed character set, so nothing a caller passes is ever a shell string on either side.

import { spawn as nodeSpawn } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const DEFAULTS = Object.freeze({
  project: "sagebrush-pretest",
  region: "us-central1",
  zones: Object.freeze(["us-central1-a", "us-central1-b", "us-central1-c", "us-central1-f"]),
  // (4-vCPU spot shapes, in order of preference; CI's own runners are these sizes, so per-job timings compare. c2d first:
  //  the first Chrome-image run (6477-mxf2h0ju) had n2d-standard-4 at least ~23% slower than GitHub (engine-modes ended at
  //  its 18-min limit against a 14.6-min median), with timing-class failures; c2d's cores are faster at the same 4 vCPU)
  types: Object.freeze(["c2d-standard-4", "n2d-standard-4", "c3d-standard-4"]),
  network: "pretest-net",
  subnet: "pretest-workers",
  imageFamily: "pretest-img",
  diskGb: 100,
  maxRunSeconds: 3 * 3600,
  workers: 32,      // the 128 spot-vCPU quota (setup script SPOT_VCPUS) / 4; ci/pretest/app.json's "workers" overrides it
  dayUsd: 40,       // the $1200 monthly budget / 30
  // (a day's own cap, by UTC day, over dayUsd: the coordinator's approval of $80 for the replay and the own-CI cutover,
  //  UTC Dec 10 and 11 2026 only; every other day is dayUsd's)
  dayUsdByDay: Object.freeze({ "2026-12-10": 80, "2026-12-11": 80 }),
  readyMs: 5 * 60_000,
});
// (us-central1 spot prices, USD per hour, read by hand from the pricing page Dec 4 2026: an over-estimate is safe here,
//  it only lowers dayUsdLeft)
export const SPOT_USD_PER_HOUR = Object.freeze({ "n2d-standard-4": 0.045, "c3d-standard-4": 0.06, "c2d-standard-4": 0.06 });

// (run: "<pr>-<base36 ms>"; shard: "0".."K-1", or "<i>r" for a retry; the whole name is well under GCE's 63)
export const RUN_ID = /^[a-z0-9][a-z0-9-]{0,30}$/;
export const SHARD = /^[0-9]{1,3}r?$/;
export const NAME = /^pretest-w-[a-z0-9][a-z0-9-]{0,30}-[0-9]{1,3}r?$/;
export const ARG = /^[A-Za-z0-9._:\/=,@+-]{1,200}$/;
export const FETCH_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const HOSTKEY = /^ssh-ed25519 [A-Za-z0-9+/]{68}$/;
const SSH_USER = "pretest";
const GONE = new Set(["STOPPING", "STOPPED", "TERMINATED", "SUSPENDING", "SUSPENDED"]);

// Text for a log line made of the controller's own words (a VmError's message: fixed text, names and gcpWhy's output):
// printable characters only, clipped to `max`
export function clean(text, max = 200) {
  let m;
  try { m = String(text ?? ""); } catch { return ""; }
  m = m.replace(/[\t\n\r\f\v]/g, " ").replace(/[^\x20-\x7e]/g, "").trim();
  if (m.length <= max) return m;
  return max > 3 ? m.slice(0, max - 3) + "..." : m.slice(0, Math.max(0, max));
}

// GCP's refusal, by ALLOWLIST, never its free text (which can't be shown free of credentials by any set of patterns:
// Codex on #4644): its status code and reasons (words), the permission names its message names (compute.images.list),
// and the resource paths it names (projects/<id>/global|zones/<zone>/<kind>/<name>); anything else in the message is
// "[rest omitted]".  The words and paths are what say why a call was refused; nothing in them is a credential.
const WORD = /^[A-Za-z_]{1,40}$/;
const PERMISSION = /^[a-z]+(?:\.[a-zA-Z]+)+$/;
const RESOURCE = /^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/(?:global|zones\/[a-z]+-[a-z]+[0-9]+-[a-z])\/[a-zA-Z]+\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const safeWord = (w) => (typeof w === "string" && WORD.test(w) ? w : w ? "[omitted]" : "");
export function gcpWhy(r) {
  const e = r?.json?.error;
  if (e === null || typeof e !== "object") return "";
  const head = [];
  if (typeof e.status === "string" && /^[A-Z_]{1,40}$/.test(e.status)) head.push(e.status);
  for (const x of Array.isArray(e.errors) ? e.errors.slice(0, 5) : []) if (typeof x?.reason === "string" && WORD.test(x.reason) && !head.includes(x.reason)) head.push(x.reason);
  const msg = typeof e.message === "string" ? e.message : "";
  const words = msg.split(/[\s'"`,;()[\]{}<>]+/).map((w) => w.replace(/[.:]+$/, "")).filter(Boolean);
  const perms = [...new Set(words.filter((w) => PERMISSION.test(w)))].slice(0, 5);
  const paths = [...new Set(words.map((w) => (w.includes("projects/") ? w.slice(w.indexOf("projects/")) : w)).filter((w) => RESOURCE.test(w)))].slice(0, 3);
  const parts = [head.join(" "), perms.join(" "), paths.join(" ")].filter(Boolean);
  if (msg.trim()) parts.push("[rest omitted]");
  return parts.join("; ");
}

// (a worker's boot image, checked before any insert (sec2, Dec 6; defence in depth behind the org policy
//  compute.trustedImageProjects): only one of this project's own pretest-img-* images, by the relative path the insert
//  uses, which the API resolves in the controller's project; a family, another project's image or anything else is refused)
//  (Compute's own image-name rule, length included: [a-z]([-a-z0-9]{0,61}[a-z0-9])?, so pretest-img--x is one)
const OWN_IMAGE = /^global\/images\/([a-z](?:[-a-z0-9]{0,61}[a-z0-9])?)$/;
export const ownImage = (sourceImage) => typeof sourceImage === "string" && OWN_IMAGE.exec(sourceImage)?.[1].startsWith("pretest-img-") === true;

// (check-rules.sh's own names for its checks, as ssh-entry.py relays them: nothing else is believed)
export const CHECK_ITEMS = Object.freeze(["resolver query failed", "v4 udp 53 drop missing", "v4 tcp 53 drop missing", "v4 reject missing", "v6 reject missing",
  "resolv.conf isn't the stub", "resolv.conf names the metadata address", "a link's DNS is the metadata address", "resolved.conf isn't root's"]);
export const checkItems = (out) => [...new Set(String(out ?? "").split("\n").map((l) => l.replace(/^check-rules: /, "").trim()).filter((l) => CHECK_ITEMS.includes(l)))];
export class VmError extends Error {
  constructor(code, message) { super(`${code}: ${message}`); this.code = code; }
}

/** The SSH options every connection uses (SEC C3): no tty, no escape, no forwarding, no local command, the pinned key. */
export function sshOptions(knownHosts, identity) {
  return [
    "-F", "/dev/null", "-T", "-e", "none", "-a", "-x",
    "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes", "-o", `IdentityFile=${identity}`, "-o", "IdentityAgent=none",
    "-o", "StrictHostKeyChecking=yes", "-o", `UserKnownHostsFile=${knownHosts}`, "-o", "GlobalKnownHostsFile=/dev/null",
    "-o", "HostKeyAlgorithms=ssh-ed25519", "-o", "CheckHostIP=no", "-o", "UpdateHostKeys=no", "-o", "VerifyHostKeyDNS=no",
    "-o", "ClearAllForwardings=yes", "-o", "ForwardAgent=no", "-o", "ForwardX11=no", "-o", "PermitLocalCommand=no",
    "-o", "ControlMaster=no", "-o", "ControlPath=none", "-o", "ProxyCommand=none", "-o", "ProxyJump=none",
    "-o", "ConnectTimeout=20", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=4", "-o", "LogLevel=ERROR",
  ];
}

/** The token from the controller VM's own metadata server (its attached service account); never logged or stored. */
export async function metadataToken() {
  const r = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new VmError("auth", `metadata token ${r.status}`);
  const j = await r.json();
  return j.access_token;
}

/** The Compute API over fetch: (method, path, body?) -> { status, json }. */
// (before: the caller's last check, run after the token is fresh and before the request is sent (an insert's deadline:
//  a refresh due at the call itself, after warm(), can't send it late: Codex on #6305); a throw sends nothing)
export function computeApi({ project, token = metadataToken, now = Date.now } = {}) {
  const base = `https://compute.googleapis.com/compute/v1/projects/${project}`;
  let cached = null, at = 0;
  const refresh = async () => { if (!cached || now() - at > 30 * 60_000) { cached = await token(); at = now(); } };
  const call = async (method, path, body, { before = null } = {}) => {
    await refresh();
    before?.();
    const r = await fetch(base + path, { method, headers: { Authorization: `Bearer ${cached}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
    let json = null;
    try { json = await r.json(); } catch { json = null; }
    return { status: r.status, json };
  };
  // (warm: the token fetched now if it's due, so a caller can check its deadline after it, before a request)
  call.warm = refresh;
  return call;
}

/**
 * The VM half. o: { api (computeApi's shape), spawn (child_process.spawn's), now, sleep(ms), ledger (path of the
 * day's VM-minute ledger, JSONL), tmp (a 0700 parent for key directories), log(obj), ...DEFAULTS overrides }.
 * Returns { create, exec, check, fetch, destroy, capacity, live }.
 */
export function pretestVm(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  // (every API call bounded, whatever the transport does: a call that hangs is an "api" error, never a stuck controller)
  const rawApi = o.api ?? computeApi({ project: o.project });
  const apiMs = o.apiMs ?? 90_000;
  const bounded = (what, p) => {
    let t;
    const late = new Promise((_, rej) => { t = setTimeout(() => rej(new VmError("api", `${what} timed out`)), apiMs); });
    return Promise.race([p, late]).finally(() => clearTimeout(t));
  };
  const api = (method, path, body, opts) => bounded(method, Promise.resolve().then(() => rawApi(method, path, body, opts)));
  // (the token's warming under the same watchdog: a refresh that never settles is an "api" error, never a stuck
  //  controller: Codex on #6305)
  const warm = () => (typeof rawApi.warm === "function" ? bounded("token refresh", Promise.resolve().then(() => rawApi.warm())) : Promise.resolve());
  const spawn = o.spawn ?? nodeSpawn;
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const log = o.log ?? (() => {});
  const keyRoot = o.tmp ?? fs.mkdtempSync(join(tmpdir(), "pretest-keys-"));
  fs.mkdirSync(keyRoot, { recursive: true, mode: 0o700 });
  fs.chmodSync(keyRoot, 0o700);
  const vms = new Map(); // name -> { zone, type, ip, dir, created }

  // (DAY_USD is a hard cap only with a ledger: required, and one that can't be read is no budget, never "nothing spent")
  if (typeof o.ledger !== "string" || !o.ledger) throw new VmError("bad_form", "pretestVm needs a ledger path (DAY_USD's record)");
  // (the ledger is only appended to: its runs are kept here and only the bytes added since the last read are parsed, so a
  //  listing or a budget read costs the new lines, never the whole history (Codex on #11098). A file that shrank or was
  //  replaced is read again from its start; a line not yet ended (a write in progress) waits for the next read)
  let led = null; // { ino, off, runs: key -> run, open: name -> Set of runs without a delete record }
  const readFail = () => new VmError("capacity", "the ledger can't be read: no budget");
  function ledgerRuns() {
    let fd;
    try { fd = fs.openSync(o.ledger, "r"); } catch (e) {
      if (e?.code === "ENOENT") { led = null; return new Map(); }
      throw readFail();
    }
    try {
      let st;
      try { st = fs.fstatSync(fd); } catch { throw readFail(); }
      if (!led || led.ino !== st.ino || st.size < led.off) led = { ino: st.ino, off: 0, runs: new Map(), open: new Map() };
      if (st.size > led.off) {
        const buf = Buffer.alloc(st.size - led.off);
        for (let got = 0, n; got < buf.length; got += n) {
          try { n = fs.readSync(fd, buf, got, buf.length - got, led.off + got); } catch { led = null; throw readFail(); }
          if (n === 0) break;
        }
        const end = buf.lastIndexOf(10) + 1;
        try {
          for (let p = 0; p < end;) {
            const nl = buf.indexOf(10, p), text = buf.toString("utf8", p, nl), at = led.off + p;
            p = nl + 1;
            if (!text) continue;
            let l;
            try { l = JSON.parse(text); } catch { throw new VmError("capacity", "the ledger doesn't parse: no budget"); }
            ledgerApply(l, at);
          }
        } catch (e) { led = null; throw e; }
        led.off += end;
      }
      return led.runs;
    } finally { fs.closeSync(fd); }
  }
  /** One ledger line into the runs: a create opens a run; a delete record (the VM gone) ends it; a "deleting" record (a
   *  delete asked for, still in progress) never ends it, but keeps its byte offset (asked), which a later listing
   *  compares with its own start. A record with a zone applies to that zone's run only. */
  function ledgerApply(l, pos) {
    if (!Number.isFinite(l?.at)) throw new VmError("capacity", "a ledger record without a time: no budget");
    const open = led.open.get(l?.name);
    const mine = (r) => l.zone == null || r.zone == null || r.zone === l.zone;
    if (l.op === "create") {
      const key = l.name + "@" + l.at, run = { ...l, end: null, asked: null };
      led.open.get(led.runs.get(key)?.name)?.delete(led.runs.get(key));
      led.runs.set(key, run);
      if (open) open.add(run); else led.open.set(l.name, new Set([run]));
    }
    if (l.op === "delete") for (const r of open ?? []) if (mine(r)) { r.end = l.at; open.delete(r); }
    if (l.op === "deleting") for (const r of open ?? []) if (mine(r)) r.asked ??= pos;
  }
  /** The ledger's size now: a listing begun after it proves gone only the deletes asked for before it (-1: none). */
  function ledgerMark() {
    try { return fs.statSync(o.ledger).size; } catch (e) { return e?.code === "ENOENT" ? 0 : -1; }
  }
  const record = (line) => fs.appendFileSync(o.ledger, JSON.stringify(line) + "\n", { mode: 0o600 });

  /** Every live pretest-w-* instance, from the API (never from memory): [{ name, zone, status, labels, created }]
   *  (created: GCP's creationTimestamp in ms, NaN when it has none). */
  async function live() {
    const { out, mark } = await listing();
    // (a ledger that can't be read or written is capacity()'s error, never the listing's: a run left open is counted to
    //  its lifetime limit, never less spend)
    try { confirmGone(out, mark); } catch { /* (capacity() reports it) */ }
    return out;
  }

  // (a listing's warning that says results may be missing: at the top or in a zone, the listing is a part, never proof
  //  that a VM is gone (Codex on #11098))
  const PART_WARNINGS = new Set(["UNREACHABLE", "PARTIAL_SUCCESS", "LIST_OVERHEAD_QUOTA_EXCEED"]);
  async function listing() {
    const out = [];
    let tok = "";
    // (the ledger's end at the listing's start: a delete recorded before it and not listed is proven, confirmGone();
    //  a position, not a time, so a shared clock tick or a clock stepped back can't let an older listing prove it)
    const mark = ledgerMark();
    do {
      const r = await api("GET", `/aggregated/instances?filter=${encodeURIComponent('name eq "pretest-w-.*"')}${tok ? `&pageToken=${encodeURIComponent(tok)}` : ""}`);
      if (r.status !== 200) throw new VmError("api", `list ${r.status}${gcpWhy(r) ? `: ${gcpWhy(r)}` : ""}`);
      // (a 200 whose body couldn't be read lists nothing: it's an error, never "no VMs", so a reap can't be confirmed by it)
      if (r.json == null || typeof r.json !== "object" || Array.isArray(r.json)) throw new VmError("api", "list 200 with an unreadable body");
      // (a listing with zones it couldn't reach, or items that aren't a map of zones, lists a part: an error, never proof
      //  that a VM is gone)
      if (Array.isArray(r.json.unreachables) && r.json.unreachables.length) throw new VmError("api", "list 200 with unreachable zones");
      if (r.json.items != null && (typeof r.json.items !== "object" || Array.isArray(r.json.items))) throw new VmError("api", "list 200 with items that aren't a map of zones");
      // (a zone's own UNREACHABLE warning, with no top-level unreachables, is a part too: Compute's aggregated listing
      //  reports a zone it couldn't reach that way: Codex on #6305)
      for (const v of Object.values(r.json.items ?? {})) if (v?.warning?.code === "UNREACHABLE") throw new VmError("api", "list 200 with an unreachable zone");
      for (const w of [r.json.warning, ...Object.values(r.json.items ?? {}).map((v) => v?.warning)]) if (PART_WARNINGS.has(w?.code)) throw new VmError("api", `list 200 with a warning that results may be missing (${w.code})`);
      for (const [z, v] of Object.entries(r.json?.items ?? {})) for (const i of v.instances ?? []) if (NAME.test(i.name)) out.push({ name: i.name, zone: z.split("/").pop(), status: i.status, labels: { ...(i.labels ?? {}) }, created: Date.parse(i.creationTimestamp ?? "") });
      tok = r.json?.nextPageToken ?? "";
    } while (tok);
    return { out, mark };
  }

  /** A delete GCP accepted but hadn't done (a PENDING operation) is only asked for: its run is closed in the ledger here,
   *  once a whole listing that began after the ask was recorded no longer shows the VM in its zone (#6309). Throws a
   *  capacity error when the ledger can't be read or written. */
  function confirmGone(out, mark) {
    if (mark < 0) return;
    ledgerRuns();
    const listed = new Set(out.map((v) => v.name + "@" + v.zone)), names = new Set(out.map((v) => v.name)), done = new Set();
    for (const open of led?.open.values() ?? []) for (const r of [...open]) {
      if (r.asked === null || r.asked >= mark || (r.zone == null ? names.has(r.name) : listed.has(r.name + "@" + r.zone)) || done.has(r.name + "@" + r.zone)) continue;
      done.add(r.name + "@" + r.zone);
      try { record({ op: "delete", name: r.name, zone: r.zone, at: now() }); } catch { throw new VmError("capacity", "the ledger can't be written: no budget"); }
    }
  }

  /** Spend today (UTC), from the ledger: started VMs counted to their delete, or to now while live (a delete only
   *  asked for, still in progress, is live). */
  function spentToday() {
    const day = new Date(now()).toISOString().slice(0, 10);
    return spentSince(Date.parse(`${day}T00:00:00Z`));
  }
  // (the workers' spend since a moment, from the ledger, across days: a replay's window cap reads this, so neither a
  //  new UTC day nor a restart resets it (cx16 on #9917))
  function spentSince(start) {
    const runs = ledgerRuns();
    let usd = 0;
    for (const r of runs.values()) {
      // (a run with no delete record ended at its lifetime limit at the latest: GCP deletes it then)
      const from = Math.max(r.at, start), to = Math.min(r.end ?? now(), now(), r.at + o.maxRunSeconds * 1000);
      if (to > from) usd += ((to - from) / 3_600_000) * (SPOT_USD_PER_HOUR[r.type] ?? Math.max(...Object.values(SPOT_USD_PER_HOUR)));
    }
    return usd;
  }

  async function capacity() {
    const { out, mark } = await listing();
    confirmGone(out, mark);
    const n = out.length;
    const day = new Date(now()).toISOString().slice(0, 10);
    const cap = Object.hasOwn(o.dayUsdByDay ?? {}, day) ? o.dayUsdByDay[day] : o.dayUsd;
    return { free: Math.max(0, o.workers - n), dayUsdLeft: Math.max(0, cap - spentToday()) };
  }

  /**
   * The family's newest usable image. Read by listing, not by images/family/<f>: the role's condition is on the image's
   * own name (pretest-img-*), which a family lookup's resource name ("family/pretest-img") never matches, so GCP
   * refuses that call (403). Only READY, undeprecated pretest-img-* images of this family count.
   */
  async function newestImage() {
    const items = [];
    let tok = "";
    do {
      const r = await api("GET", `/global/images?filter=${encodeURIComponent(`family = "${o.imageFamily}"`)}&maxResults=500${tok ? `&pageToken=${encodeURIComponent(tok)}` : ""}`);
      if (r.status !== 200) throw new VmError("image", `list images: ${r.status}${gcpWhy(r) ? `: ${gcpWhy(r)}` : ""}`);
      items.push(...(r.json?.items ?? []));
      tok = r.json?.nextPageToken ?? "";
    } while (tok);
    const ok = items.filter((i) => i.family === o.imageFamily && i.status === "READY" && !i.deprecated && /^pretest-img-[a-z0-9-]+$/.test(i.name ?? ""));
    if (!ok.length) throw new VmError("image", `no READY image in family ${o.imageFamily}`);
    ok.sort((a, b) => Date.parse(b.creationTimestamp) - Date.parse(a.creationTimestamp));
    return ok[0].name;
  }

  /** The instance as GCP has it, or null when it's gone. */
  async function get(zone, name) {
    const r = await api("GET", `/zones/${zone}/instances/${name}`);
    if (r.status === 404) return null;
    if (r.status !== 200) throw new VmError("api", `get ${name} ${r.status}`);
    return r.json;
  }

  /** The re-read: what was asked for is what exists. A mismatch is deleted and thrown. */
  function mismatch(inst, want) {
    const nic = inst.networkInterfaces ?? [];
    const proj = `/projects/${o.project}/`;
    if (inst.name !== want.name) return "name";
    if (!String(inst.machineType ?? "").endsWith(`/machineTypes/${want.type}`)) return "machine type";
    if (nic.length !== 1 || !String(nic[0].subnetwork ?? "").endsWith(`${proj}regions/${o.region}/subnetworks/${o.subnet}`)) return "subnet";
    if (!String(nic[0].network ?? "").endsWith(`${proj}global/networks/${o.network}`)) return "network";
    if ((nic[0].accessConfigs ?? []).length || (nic[0].ipv6AccessConfigs ?? []).length) return "an external address";
    if ((inst.serviceAccounts ?? []).length) return "a service account";
    if ((inst.tags?.items ?? []).length) return "network tags";
    if (inst.scheduling?.provisioningModel !== "SPOT" || inst.scheduling?.instanceTerminationAction !== "DELETE") return "scheduling";
    if (String(inst.scheduling?.maxRunDuration?.seconds ?? "") !== String(o.maxRunSeconds)) return "the lifetime limit";
    if ((inst.disks ?? []).length !== 1 || inst.disks[0].boot !== true || inst.disks[0].autoDelete !== true) return "disks";
    if (!String(inst.disks[0].source ?? "").endsWith(`${proj}zones/${want.zone}/disks/${want.name}`)) return "the boot disk";
    if (inst.canIpForward === true) return "ip forwarding";
    if (inst.labels?.purpose !== "pretest-worker") return "labels";
    const md = Object.fromEntries((inst.metadata?.items ?? []).map((i) => [i.key, i.value]));
    if (md["pretest-ssh"] !== want.pub || md["enable-oslogin"] !== "FALSE" || md["block-project-ssh-keys"] !== "TRUE") return "metadata";
    // (exactly the keys asked for: no startup-script, ssh-keys or anything else a root boot step could act on)
    if (Object.keys(md).sort().join() !== ["block-project-ssh-keys", "enable-guest-attributes", "enable-oslogin", "pretest-ssh"].join()) return "metadata keys";
    return null;
  }

  async function keyPair(name) {
    const dir = fs.mkdtempSync(join(keyRoot, `${name}-`));
    fs.chmodSync(dir, 0o700);
    const r = await run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", name, "-f", join(dir, "id")], 30_000);
    if (r.code !== 0) throw new VmError("ssh", "ssh-keygen failed");
    return { dir, pub: fs.readFileSync(join(dir, "id.pub"), "utf8").trim().split(" ").slice(0, 2).join(" ") };
  }

  // (one create at a time: the capacity check and the insert decided together, so concurrent callers can't both take
  //  the last free worker)
  let creating = Promise.resolve();
  function create(args) {
    const next = creating.then(() => createOne(args));
    creating = next.then(() => {}, () => {});
    return next;
  }

  // (expired: the caller's "is the run's budget spent?", on the caller's own clock; asked before every insert, another
  //  zone's or type's included, after the API's credentials are fresh, so no insert is sent past the budget)
  async function createOne({ run: runId, shard = 0, expired = () => false }) {
    if (!RUN_ID.test(String(runId ?? "")) || runId.endsWith("-") || !SHARD.test(String(shard))) throw new VmError("bad_form", "run is [a-z0-9][a-z0-9-]{0,30}, shard 0-999 with an optional r");
    const name = `pretest-w-${runId}-${shard}`;
    const cap = await capacity();
    if (cap.free < 1) throw new VmError("capacity", "no free worker");
    if (cap.dayUsdLeft <= 0) throw new VmError("capacity", "the day's budget is spent");
    const image = await newestImage();
    // (a pinned image (a replay): the family's newest must be exactly it, so a re-bake mid-replay stops new workers
    //  instead of mixing images)
    if (o.pinImage && image !== o.pinImage) throw new VmError("image", `the newest image is ${image}, not the pinned ${o.pinImage}`);
    const { dir, pub } = await keyPair(name);
    try {
      let lastRefusal = "";
      for (const type of o.types) {
        for (const zone of o.zones) {
          const budgetOver = () => { if (expired()) throw new VmError("run_budget", `${name}: the run's budget ended before an insert`); };
          await warm();
          budgetOver();
          const want = { name, type, pub, zone };
          const body = {
            name, machineType: `zones/${zone}/machineTypes/${type}`, canIpForward: false,
            scheduling: { provisioningModel: "SPOT", instanceTerminationAction: "DELETE", automaticRestart: false, onHostMaintenance: "TERMINATE", maxRunDuration: { seconds: String(o.maxRunSeconds) } },
            disks: [{ boot: true, autoDelete: true, initializeParams: { diskName: name, sourceImage: `global/images/${image}`, diskSizeGb: String(o.diskGb), diskType: `zones/${zone}/diskTypes/pd-balanced` } }],
            networkInterfaces: [{ network: `global/networks/${o.network}`, subnetwork: `regions/${o.region}/subnetworks/${o.subnet}` }],
            serviceAccounts: [],
            metadata: { items: [{ key: "pretest-ssh", value: pub }, { key: "enable-guest-attributes", value: "TRUE" }, { key: "enable-oslogin", value: "FALSE" }, { key: "block-project-ssh-keys", value: "TRUE" }] },
            labels: { owner: "sagebrush", purpose: "pretest-worker", run: runId },
            shieldedInstanceConfig: { enableSecureBoot: true, enableVtpm: true, enableIntegrityMonitoring: true },
          };
          if (!ownImage(body.disks[0].initializeParams.sourceImage)) throw new VmError("image", "the boot image isn't one of this project's pretest-img-* images");
          // (an insert whose answer is lost, or a poll that fails, may still leave a VM: deleted by name, best effort,
          //  before the error goes up; the name is the run's own, so nothing else can be hit)
          const drop = async () => { try { await rawApi("DELETE", `/zones/${zone}/instances/${name}`); } catch { /* (the delete's own failure: maxRunDuration ends it) */ } };
          let r;
          // (asked again inside the call, after its own token check, so a refresh there can't send the insert late)
          try { r = await api("POST", `/zones/${zone}/instances`, body, { before: budgetOver }); } catch (e) { if (e?.code !== "run_budget") await drop(); throw e; }
          if (r.status === 409) throw new VmError("exists", `${name} already exists${gcpWhy(r) ? `: ${gcpWhy(r)}` : ""}`);
          if (r.status !== 200) {
            // (quota and spot capacity are back-off-and-retry for the controller, never a PR's failure; a refusal of
            //  rights is neither, and stops here: it means the project isn't as the setup script left it)
            const reason = String(r.json?.error?.errors?.[0]?.reason ?? r.json?.error?.status ?? "");
            if (r.status === 403 && !/quota|rateLimit/i.test(reason)) throw new VmError("rights", `insert ${name}: 403${gcpWhy(r) ? `: ${gcpWhy(r)}` : ""}`);
            if (r.status === 400) throw new VmError("request", `insert ${name}: 400${gcpWhy(r) ? `: ${gcpWhy(r)}` : ""}`);
            log({ vm: "insert_refused", name, zone, type, status: r.status, reason: safeWord(reason), ...(gcpWhy(r) ? { message: gcpWhy(r) } : {}) });
            lastRefusal = `${r.status}${gcpWhy(r) ? `: ${gcpWhy(r)}` : ""}`;
            continue;
          }
          // (no operations right: the instance itself says whether the insert took)
          let inst = null;
          try {
            for (let i = 0; i < 30 && !inst; i++) { await sleep(2000); inst = await get(zone, name); }
          } catch (e) { await drop(); throw e; }
          if (!inst) { log({ vm: "insert_failed", name, zone, type }); await drop(); continue; }
          record({ op: "create", name, zone, type, at: now() });
          vms.set(name, { zone, type, dir, ip: null });
          // (from here the VM exists: any failure deletes it before the error goes up, so a name the controller never
          //  learns can't leak)
          try {
            let bad = mismatch(inst, want);
            if (!bad) {
              const disk = await api("GET", `/zones/${zone}/disks/${name}`);
              if (disk.status !== 200 || disk.json?.sourceImage === undefined || !String(disk.json.sourceImage).endsWith(`/projects/${o.project}/global/images/${image}`)) bad = "the boot disk's image";
            }
            if (bad) throw new VmError("mismatch", `${name}: ${bad}`);
          } catch (e) {
            try { await destroy(name); } catch (d) { log({ vm: "destroy_failed", name, why: String(d?.message ?? d).slice(0, 120) }); }
            throw e;
          }
          return { name, type, zone, ready: ready(name) };
        }
      }
      throw new VmError("capacity", `no zone had spot capacity for any type${lastRefusal ? ` (last: ${lastRefusal})` : ""}`);
    } catch (e) {
      if (!vms.has(name)) fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }
  }

  /** RUNNING, an internal address, and the host key from the guest attribute pinned. */
  async function ready(name) {
    const v = vms.get(name);
    const end = now() + o.readyMs;
    while (now() < end) {
      const inst = await get(v.zone, name);
      if (!inst) throw new VmError("preempted", `${name} is gone`);
      if (inst.status === "RUNNING") {
        const r = await api("GET", `/zones/${v.zone}/instances/${name}/getGuestAttributes?queryPath=${encodeURIComponent("pretest/hostkey")}`);
        const item = r.status === 200 ? (r.json?.queryValue?.items ?? []).find((i) => i.namespace === "pretest" && i.key === "hostkey") : null;
        const ip = inst.networkInterfaces?.[0]?.networkIP;
        if (item && HOSTKEY.test(String(item.value)) && /^10\.64\.\d{1,3}\.\d{1,3}$/.test(ip ?? "")) {
          v.ip = ip;
          fs.writeFileSync(join(v.dir, "known_hosts"), `${ip} ${item.value}\n`, { mode: 0o600, flag: "wx" });
          return { ip };
        }
      } else if (GONE.has(inst.status)) throw new VmError("preempted", `${name} is ${inst.status}`);
      await sleep(5000);
    }
    throw new VmError("timeout", `${name} wasn't ready in ${o.readyMs} ms`);
  }

  function run(cmd, args, timeoutMs, { maxOut = 0 } = {}) {
    return new Promise((resolve) => {
      let out = Buffer.alloc(0), over = false, timedOut = false;
      const child = spawn(cmd, args, { stdio: ["ignore", maxOut ? "pipe" : "ignore", "ignore"] });
      if (maxOut) child.stdout.on("data", (b) => { if (out.length + b.length > maxOut) { over = true; out = Buffer.concat([out, b]).subarray(0, maxOut); } else out = Buffer.concat([out, b]); });
      const t = setTimeout(() => { timedOut = true; try { child.kill("SIGKILL"); } catch { /* (gone) */ } }, timeoutMs);
      child.on("error", () => { clearTimeout(t); resolve({ code: null, timedOut, out, over }); });
      child.on("close", (code) => { clearTimeout(t); resolve({ code, timedOut, out, over }); });
    });
  }

  const sshArgs = (v, words) => [...sshOptions(join(v.dir, "known_hosts"), join(v.dir, "id")), `${SSH_USER}@${v.ip}`, "--", ...words];

  /** After SSH failed: the VM reclaimed (preempted), or an infrastructure failure. Neither is ever a red. */
  async function why(v, name) {
    let inst;
    try { inst = await get(v.zone, name); } catch { return { infra: true }; }
    return !inst || GONE.has(inst.status) ? { preempted: true } : { infra: true };
  }

  async function exec(name, argv, { timeoutMs }) {
    const v = vms.get(name);
    if (!v?.ip) throw new VmError("not_ready", `${name} isn't ready`);
    if (!Array.isArray(argv) || argv.length > 64 || !argv.every((a) => typeof a === "string" && ARG.test(a))) throw new VmError("bad_form", "argv: at most 64 words of [A-Za-z0-9._:/=,@+-]");
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new VmError("bad_form", "timeoutMs");
    const r = await run("ssh", sshArgs(v, ["run", ...argv]), timeoutMs);
    if (r.timedOut) return { code: null, timedOut: true };
    // (255 is ssh's own failure; the forced command never exits 255: ssh-entry.py maps it)
    if (r.code === null || r.code === 255) return { code: null, timedOut: false, ...(await why(v, name)) };
    return { code: r.code, timedOut: false };
  }

  /** SEC D2 before each run: the image's rules are all present (check-rules.sh as root). true, or false for anything else. */
  // (the primitive true when every check holds, else the primitive false: never an object, which would be truthy (sec2).
  //  On a failure, onItems gets the names check-rules.sh gives each failed check, fixed text the worker relays
  //  (ssh-entry.py) and only from CHECK_ITEMS, so the run's record says which step failed)
  async function check(name, { onItems = null } = {}) {
    const v = vms.get(name);
    if (!v?.ip) return false;
    // (its stdout read, at most 4 KB: the failed checks' names, which ssh-entry.py relays (Codex on #6509: ignored before))
    const r = await run("ssh", sshArgs(v, ["check"]), 60_000, { maxOut: 4096 });
    if (r.code === 0 && !r.timedOut) return true;
    try { onItems?.(checkItems(r.out)); } catch { /* (a record never changes the check's answer) */ }
    return false;
  }

  async function fetchFile(name, file, maxBytes) {
    const v = vms.get(name);
    if (!v?.ip || !FETCH_NAME.test(String(file)) || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 16 << 20) return null;
    const r = await run("ssh", sshArgs(v, ["fetch", file, String(maxBytes)]), 120_000, { maxOut: maxBytes + 1 });
    if (r.code !== 0 || r.timedOut || r.over || r.out.length > maxBytes) return null;
    return r.out;
  }

  async function destroy(name) {
    if (!NAME.test(String(name))) throw new VmError("bad_form", "a pretest-w-* name");
    const v = vms.get(name);
    let zone = v?.zone;
    if (!zone) zone = (await live()).find((x) => x.name === name)?.zone;
    if (zone) {
      const r = await api("DELETE", `/zones/${zone}/instances/${name}`);
      if (r.status !== 200 && r.status !== 404) throw new VmError("api", `delete ${name} ${r.status}`);
      // (gone: a 404, or an operation already DONE without an error, structured or an httpErrorStatusCode (Codex on
      //  #11098). Otherwise (PENDING, RUNNING, an error) the VM may still run and bill: the run stays open until a
      //  listing no longer shows it (confirmGone(): #6309))
      const gone = r.status === 404 || (r.json?.status === "DONE" && r.json?.error == null && r.json?.httpErrorStatusCode == null);
      record({ op: gone ? "delete" : "deleting", name, zone, at: now() });
    }
    if (v) { fs.rmSync(v.dir, { recursive: true, force: true }); vms.delete(name); }
  }

  return { create, exec, check, fetch: fetchFile, destroy, capacity, live, newestImage, spentSince };
}
