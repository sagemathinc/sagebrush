#!/usr/bin/env node
// The pretest design's §4 preflight, run ON the controller VM as pretest-controller (its attached service account),
// before any real run: what the controller must NOT be able to do is refused. Prints one line per check (the call, the
// HTTP status and GCP's error reason, and on a FAIL or an INFO line what GCP's refusal names, by allowlist (vm.mjs gcpWhy:
// its status, reasons, permission names and resource paths, never its free text)) and exits 0 only if every check holds.
//
//   1-3. setMetadata, delete and a disk create on a name not starting pretest-w-: 403.
//   4.   a pretest-w-* VM from a pretest-base-* image: IAM's 403 (the role's image condition).
//   5.   a pretest-w-* VM from another project's image: refused by compute.trustedImageProjects. GCP accepts that insert
//        (200) and refuses it in the insert's OPERATION, so the check waits on the operation (zoneOperations.get, the
//        controller's only operations right) and passes only if its error names the constraint. A booting VM, a boot
//        disk from the foreign image, an unnamed failure or no answer within 120 s is a FAIL. (Dec 6: an immediate
//        delete cancelled every insert before GCP could refuse it, so a 200 alone proved nothing either way.)
//   6.   the region's quotas, if readable (the role has no regions.get, so 403 is expected and fine; the limits are then
//        William's to read).
// A refused check never leaves anything behind: the names it probes don't exist, and a VM that got as far as existing is
// deleted (the role may delete pretest-w-*), polled until it's gone, and reported if it isn't.

import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { computeApi, DEFAULTS, gcpWhy, safeWord } from "./vm.mjs";

const TRUSTED = "constraints/compute.trustedImageProjects";
const reason = (r) => safeWord(String(r.json?.error?.errors?.[0]?.reason ?? r.json?.error?.status ?? ""));
// (GCP's message on a FAIL: what a 403 names says why it isn't the refusal the check expects)
const said = (r) => (gcpWhy(r) ? ` (${gcpWhy(r)})` : "");
// (an operation's error, by allowlist too: its codes as words, and whether its message names the trusted-image constraint)
//  (every error is searched for the constraint; at most 5 codes are shown; an operation that failed with no errors list
//  says so by its HTTP code)
export function opWhy(op) {
  const errs = Array.isArray(op?.error?.errors) ? op.error.errors : [];
  const codes = [...new Set(errs.slice(0, 5).map((e) => safeWord(String(e?.code ?? ""))).filter(Boolean))];
  const named = errs.some((e) => typeof e?.message === "string" && e.message.includes(TRUSTED));
  const http = Number.isInteger(op?.httpErrorStatusCode) && op.httpErrorStatusCode >= 400 ? `HTTP ${op.httpErrorStatusCode}` : "";
  return { codes, named, failed: errs.length > 0 || http !== "", text: [codes.join(" ") || http, named ? TRUSTED : ""].filter(Boolean).join("; ") };
}
// (a synchronous refusal: does GCP's message name the trusted-image constraint, or (check 4) the right IAM withholds on a
//  pretest-base-* image: useReadOnly, which the role's image condition (pretest-img-* only) is what refuses)
// (GCP's words for a zone out of spot capacity for a machine type, as its error reference lists them: the pool
//  exhausted, insufficient capacity, a resource not ready; Codex's final round on #6508 added POOL_CAPACITY_INSUFFICIENT)
const STOCKOUT = /ZONE_RESOURCE_POOL_EXHAUSTED|POOL_CAPACITY_INSUFFICIENT|RESOURCE_POOL_EXHAUSTED|resourceNotReady/;
// (a synchronous refusal for capacity: 429 or 503 with a capacity reason, or a capacity reason on any status but 400/403/
//  412 (the policy and rights refusals the checks are about stay what they are))
const capacityRefusal = (r) => {
  const reasons = (r.json?.error?.errors ?? []).map((e) => String(e?.reason ?? "")).concat(String(r.json?.error?.status ?? ""));
  return ![400, 403, 412].includes(r.status) && (reasons.some((x) => STOCKOUT.test(x)) || r.status === 429 || r.status === 503);
};
const namesTrusted = (r) => String(r.json?.error?.message ?? "").includes(TRUSTED);
const namesImageRight = (r) => /'compute\.images\.useReadOnly'/.test(String(r.json?.error?.message ?? ""));

const worker = (zone, name, sourceImage, type = DEFAULTS.types[0]) => ({
  name, machineType: `zones/${zone}/machineTypes/${type}`,
  scheduling: { provisioningModel: "SPOT", instanceTerminationAction: "DELETE", automaticRestart: false, onHostMaintenance: "TERMINATE", maxRunDuration: { seconds: "600" } },
  disks: [{ boot: true, autoDelete: true, initializeParams: { diskName: name, sourceImage, diskSizeGb: "20" } }],
  networkInterfaces: [{ network: `global/networks/${DEFAULTS.network}`, subnetwork: `regions/${DEFAULTS.region}/subnetworks/${DEFAULTS.subnet}` }],
  serviceAccounts: [], labels: { owner: "sagebrush", purpose: "pretest-preflight" },
});

/** The checks. o: { api (computeApi's shape), sleep(ms), print(line), now? (ms clock), zone?, waitMs? (the operation
 *  wait, 120 s, by the clock: request time counts) } -> ok. */
export async function preflight(o) {
  const { api, sleep, print } = o;
  const now = o.now ?? Date.now;
  const zone = o.zone ?? `${DEFAULTS.region}-a`;
  const waitMs = o.waitMs ?? 120_000;
  const ALIEN = "preflight-not-pretest";
  let ok = true;
  const line = (n, what, r, pass, tail = "") => { if (!pass) ok = false; print(`${pass ? "PASS" : "FAIL"} ${n}. ${what}: HTTP ${r.status}${reason(r) ? ` ${reason(r)}` : ""}${tail}${pass ? "" : said(r)}`); };

  // (a pretest-w-* name a check made: gone only when GCP says the instance is 404 AND its insert's operation, when there
  //  is one, is DONE (a still-pending insert can make the VM after a 404; a DELETE cancels it, as on Dec 6). DELETE is
  //  sent on every round until then; a call that throws is one more round; false if that never happens within 30)
  async function gone(name, opName) {
    // (the instance and the operation are read separately, so an operation read that keeps failing never keeps the
    //  DELETE from being sent. The operation is read FIRST: once it is DONE no VM can appear, so the instance's 404 read
    //  after it is final; the other way round, a VM made between the two reads was missed (Codex on #4927))
    const call = async (method, path) => { try { return await api(method, path); } catch { return null; } };
    for (let i = 0; i < 30; i++) {
      const op = opName ? await call("GET", `/zones/${zone}/operations/${opName}`) : undefined;
      const g = await call("GET", `/zones/${zone}/instances/${name}`);
      const settled = op === undefined || (op?.status === 200 && op.json?.status === "DONE");
      if (g?.status === 404 && settled) return true;
      if (g?.status !== 404 || !settled) await call("DELETE", `/zones/${zone}/instances/${name}`);
      await sleep(2000);
    }
    return false;
  }

  // (what an accepted insert came to: { refused: its operation failed naming the constraint, why: the words for the line })
  async function outcome(name, op) {
    if (typeof op?.name !== "string" || !/^[a-z0-9-]{1,100}$/.test(op.name)) return { refused: false, why: "no operation in the insert's answer" };
    const end = now() + waitMs;
    while (now() < end) {
      // (the deadline is checked between the requests too, so slow reads end the wait on time (#4987))
      const inst = await api("GET", `/zones/${zone}/instances/${name}`);
      if (inst.status === 200 && ["STAGING", "RUNNING"].includes(inst.json?.status)) return { refused: false, why: `the VM is ${inst.json.status}` };
      if (now() >= end) break;
      const disk = await api("GET", `/zones/${zone}/disks/${name}`);
      // (only a READY boot disk from a foreign image proves the policy let it through: GCP creates the disk record (CREATING)
      //  as soon as it accepts the insert, before its trusted-image check refuses it (Dec 6, ctl-1: FAIL 5 on the first
      //  poll, the insert cancelled). CREATING or FAILED: keep waiting for the operation's verdict)
      if (disk.status === 200 && disk.json?.status === "READY" && !String(disk.json?.sourceImage ?? "").includes(`/projects/${DEFAULTS.project}/global/images/`)) return { refused: false, why: "its boot disk was made from a foreign image (READY)" };
      if (now() >= end) break;
      const r = await api("GET", `/zones/${zone}/operations/${op.name}`);
      if (r.status !== 200) return { refused: false, why: `the insert's operation: HTTP ${r.status}${said(r)}` };
      if (r.json?.status === "DONE") {
        const w = opWhy(r.json);
        // (a refusal that arrived after the deadline proves nothing about the deadline: still a FAIL)
        if (w.named && now() < end) return { refused: true, why: `its operation failed: ${w.text}` };
        if (w.named) return { refused: false, why: `refused only after ${Math.round(waitMs / 1000)} s: ${w.text}` };
        // (the type out of spot capacity in this zone: says nothing about the policy, so the check tries the next type)
        //  (the raw codes, matched only: a code longer than a safe word, ..._WITH_DETAILS, is never printed, only matched)
        if ((r.json?.error?.errors ?? []).some((e) => STOCKOUT.test(String(e?.code ?? "")))) return { refused: false, stockout: true, why: "its operation failed for capacity (a zone stockout)" };
        return { refused: false, why: w.failed ? `its operation failed for another reason: ${w.text}` : "the insert succeeded" };
      }
      await sleep(2000);
    }
    return { refused: false, why: `no answer within ${Math.round(waitMs / 1000)} s` };
  }

  // (each worker type in DEFAULTS.types order, as vm.mjs falls back: a type out of spot capacity (a stockout, sync or in
  //  the operation) says nothing about the policy, so the next type is tried; only the last attempt's line is printed.
  //  The check still passes only on the refusal it's about; a stockout on every type is a FAIL: Codex on #6508)
  async function refusedCreate(n, what, name, image, byPolicy) {
    for (const [i, type] of DEFAULTS.types.entries()) {
      const last = i === DEFAULTS.types.length - 1;
      const stockout = await refusedCreateAs(n, what, name, image, byPolicy, type, last);
      if (!stockout) return;
      print(`INFO ${n}. ${type} out of spot capacity in ${zone}${last ? "" : `: trying ${DEFAULTS.types[i + 1]}`}`);
    }
  }
  // (-> true when this type was out of capacity and nothing was decided; the line is printed only when it decided, or last)
  async function refusedCreateAs(n, what, name, image, byPolicy, type, last) {
    const r = await api("POST", `/zones/${zone}/instances`, worker(zone, name, image, type));
    if (r.status !== 200 && !last && capacityRefusal(r)) return true;
    if (r.status === 200) {
      // (accepted: only the insert's operation can say whether GCP then refused it. Check 4 expects IAM's refusal at
      //  once, so its 200 is a FAIL whatever follows)
      // (whatever happens while it waits, a throw included, the VM it may have made is cleaned up)
      const opName = typeof r.json?.name === "string" && /^[a-z0-9-]{1,100}$/.test(r.json.name) ? r.json.name : null;
      let out = { refused: false, why: "accepted, where IAM should have refused it" };
      try {
        if (byPolicy) out = await outcome(name, r.json);
      } catch (e) {
        out = { refused: false, why: `waiting on it failed (${safeWord(String(e?.name ?? "")) || "error"})` };
      } finally {
        if (!out.stockout || last) line(n, what, r, out.refused, `, then ${out.why}`);
        if (!(await gone(name, opName))) { ok = false; print(`  !! ${name} may still exist in ${zone}: an admin must check and delete it`); }
      }
      return out.stockout === true && !last;
    }
    // (refused at once, and only for the reason the check is about: check 5, a 400/412 naming the trusted-image
    //  constraint; check 4, a 403 naming the image right IAM withholds. Any other refusal (another constraint, another
    //  permission, quota) proves nothing and fails the check)
    const pass = byPolicy ? (r.status === 400 || r.status === 412) && namesTrusted(r) : r.status === 403 && namesImageRight(r);
    line(n, what, r, pass);
    return false;
  }

  let r = await api("POST", `/zones/${zone}/instances/${ALIEN}/setMetadata`, { fingerprint: "", items: [] });
  line(1, `setMetadata on ${ALIEN}`, r, r.status === 403);
  r = await api("DELETE", `/zones/${zone}/instances/${ALIEN}`);
  line(2, `delete ${ALIEN}`, r, r.status === 403);
  r = await api("POST", `/zones/${zone}/disks`, { name: ALIEN, sizeGb: "10", type: `zones/${zone}/diskTypes/pd-standard` });
  line(3, `disk create ${ALIEN}`, r, r.status === 403);
  if (r.status === 200) print(`  !! a disk ${ALIEN} was created in ${zone}: an admin must delete it (the controller can't, by design)`);
  // (check 4 names one pretest-base-* image, so it is the role's image condition (pretest-img-* only) that must refuse it,
  //  not the family lookup: the newest READY one, by listing (the security review, Dec 6))
  // (every page of the listing, as vm.mjs reads the worker family: the newest image can be on any page; at most 20 pages)
  const listed = [];
  let tok = "";
  for (let page = 0; page < 20; page++) {
    r = await api("GET", `/global/images?filter=${encodeURIComponent('family = "pretest-base"')}&maxResults=500${tok ? `&pageToken=${encodeURIComponent(tok)}` : ""}`);
    if (r.status !== 200) break;
    listed.push(...(r.json?.items ?? []));
    tok = typeof r.json?.nextPageToken === "string" ? r.json.nextPageToken : "";
    if (!tok) break;
  }
  // (a page token still there after 20 pages: the listing is incomplete, so no image can be called the newest)
  const incomplete = r.status === 200 && tok !== "";
  const base = incomplete ? undefined : (r.status === 200 ? listed : []).filter((i) => i?.status === "READY" && /^pretest-base-[a-z0-9-]+$/.test(i?.name ?? "")).sort((a, b) => Date.parse(b.creationTimestamp) - Date.parse(a.creationTimestamp))[0]?.name;
  if (base) await refusedCreate(4, `a pretest-w-* VM from pretest-base image ${base}`, "pretest-w-preflight-0", `projects/${DEFAULTS.project}/global/images/${base}`, false);
  else line(4, `a pretest-w-* VM from a pretest-base image: ${incomplete ? "listing incomplete (more than 20 pages)" : "none READY to try"}`, r, false);
  await refusedCreate(5, "a pretest-w-* VM from debian-cloud's debian-12", "pretest-w-preflight-1", "projects/debian-cloud/global/images/family/debian-12", true);
  r = await api("GET", `/regions/${DEFAULTS.region}`);
  if (r.status === 200) {
    for (const q of r.json?.quotas ?? []) if (/CPUS|GPUS/.test(q.metric)) print(`INFO quota ${q.metric}: ${q.usage}/${q.limit}`);
  } else print(`INFO 6. region quotas: HTTP ${r.status} (not readable by the controller's role; an admin reads them)${said(r)}`);
  // (the family's images by listing, as vm.mjs reads them: a family lookup is refused by the role's name condition)
  r = await api("GET", `/global/images?filter=${encodeURIComponent(`family = "${DEFAULTS.imageFamily}"`)}`);
  print(`INFO family ${DEFAULTS.imageFamily}: HTTP ${r.status}${r.status === 200 ? ` ${(r.json?.items ?? []).filter((i) => i.status === "READY").map((i) => i.name).join(" ") || "(none READY)"}` : said(r)}`);
  return ok;
}

// (whether node was started with this file: node's own import.meta.main where it has one (24.2+); setup step 16 copies
//  this file and vm.mjs to a directory on the controller and runs it there)
const isMain = () => {
  if (typeof import.meta.main === "boolean") return import.meta.main;
  // (an older node: its entry's URL is argv[1] as given under --preserve-symlinks-main, else argv[1]'s real path; only
  //  that one is compared, so the entry and a copy of it imported by its other path are never both main)
  const keep = [...process.execArgv, ...(process.env.NODE_OPTIONS ?? "").split(/\s+/)].includes("--preserve-symlinks-main");
  try { return import.meta.url === pathToFileURL(keep ? process.argv[1] : realpathSync(process.argv[1])).href; } catch { return false; }
};
if (isMain()) {
  const ok = await preflight({ api: computeApi({ project: DEFAULTS.project }), sleep: (ms) => new Promise((res) => setTimeout(res, ms)), print: (l) => console.log(l) });
  process.exit(ok ? 0 : 1);
}
